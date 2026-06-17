'use strict';

const path = require('path');
const fs = require('fs');
const http = require('http');
const express = require('express');
const multer = require('multer');
const { Server } = require('socket.io');
const XLSX = require('xlsx');

const { WhatsAppManager, sleep, jidDigits, clampSubject, normSubject, brKey, classifyAdd } = require('./src/whatsapp');
const { parseSpreadsheet } = require('./src/spreadsheet');
const { groupByRegion, groupByBases } = require('./src/grouping');
const { BASES, resolveBases } = require('./src/bases');

const PORT = process.env.PORT || 3000;
const UPLOAD_DIR = path.join(__dirname, 'uploads');
const DATA_DIR = path.join(__dirname, 'data');

for (const dir of [UPLOAD_DIR, DATA_DIR]) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

const upload = multer({
  dest: UPLOAD_DIR,
  limits: { fileSize: 10 * 1024 * 1024 },
});

// Estado em memória (app local, um usuário).
let currentData = null; // { rows, invalid, duplicates }
let running = false;

const wa = new WhatsAppManager();

// Repassa eventos do WhatsApp para todos os clientes conectados.
wa.on('status', (payload) => io.emit('wa:status', payload));
wa.on('qr', (payload) => io.emit('wa:qr', payload));
wa.on('log', (payload) => io.emit('log', payload));

// Monta os grupos de acordo com o modo escolhido.
// mode: 'estado' | 'macro' | 'area' | 'bases'
function buildGroups(rows, mode, baseIds) {
  if (mode === 'bases') {
    return groupByBases(rows, resolveBases(baseIds));
  }
  return groupByRegion(rows, mode);
}

// ---------- Rotas HTTP ----------

// Lista das bases de origem para a busca/seleção na tela.
app.get('/bases', (req, res) => {
  res.json(BASES.map((b) => ({ id: b.id, raw: b.raw, label: b.label, uf: b.uf, ufNome: b.ufNome })));
});

// Upload e parse da planilha.
app.post('/upload', upload.single('planilha'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Nenhum arquivo enviado.' });
  }
  try {
    const parsed = parseSpreadsheet(req.file.path);
    currentData = parsed;
    res.json({
      total: parsed.rows.length,
      invalid: parsed.invalid,
      duplicates: parsed.duplicates,
      headerMap: parsed.headerMap,
      sample: parsed.rows.slice(0, 5).map((r) => ({
        nome: r.nome,
        numero: r.e164,
        ddd: r.ddd,
        cavalo: r.cavalo,
        carreta: r.carreta,
      })),
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  } finally {
    fs.unlink(req.file.path, () => {});
  }
});

// Preview de agrupamento para um modo escolhido.
app.get('/preview', (req, res) => {
  if (!currentData || currentData.rows.length === 0) {
    return res.status(400).json({ error: 'Nenhuma planilha carregada.' });
  }
  const mode = req.query.mode || 'estado';
  const baseIds = req.query.bases ? String(req.query.bases).split(',').filter(Boolean) : [];
  const { buckets, unresolved } = buildGroups(currentData.rows, mode, baseIds);
  res.json({
    mode,
    totalContatos: currentData.rows.length,
    totalGrupos: buckets.length,
    unresolved: unresolved.length,
    buckets: buckets.map((b) => ({
      regiao: b.regiao,
      groupName: b.groupName,
      qtd: b.contacts.length,
    })),
  });
});

// ---------- Socket.io ----------

io.on('connection', (socket) => {
  // Envia o estado atual ao cliente que acabou de conectar.
  socket.emit('wa:status', { status: wa.status, me: wa.me });

  socket.on('wa:connect', () => {
    if (wa.status === 'disconnected' || wa.status === 'connecting') {
      wa.connect().catch((e) => io.emit('log', { level: 'error', message: e.message, ts: Date.now() }));
    }
  });

  socket.on('wa:disconnect', async () => {
    if (running) {
      socket.emit('log', { level: 'warn', message: 'Aguarde o processo atual terminar antes de desconectar.', ts: Date.now() });
      return;
    }
    await wa.logout();
  });

  socket.on('wa:groups', async () => {
    if (!wa.isConnected()) {
      socket.emit('wa:groups', { error: 'WhatsApp não está conectado.' });
      return;
    }
    try {
      log('info', 'Buscando grupos existentes...');
      const list = await wa.listGroups();
      log('info', `${list.length} grupo(s) disponível(is) para seleção.`);
      socket.emit('wa:groups', { groups: list });
    } catch (err) {
      log('error', 'Erro ao listar grupos: ' + err.message);
      socket.emit('wa:groups', { error: err.message });
    }
  });

  socket.on('start', async (opts) => {
    if (running) {
      socket.emit('log', { level: 'warn', message: 'Já existe um processo em andamento.', ts: Date.now() });
      return;
    }
    if (!wa.isConnected()) {
      socket.emit('log', { level: 'error', message: 'WhatsApp não está conectado.', ts: Date.now() });
      return;
    }
    if (!currentData || currentData.rows.length === 0) {
      socket.emit('log', { level: 'error', message: 'Carregue uma planilha antes de iniciar.', ts: Date.now() });
      return;
    }
    running = true;
    try {
      await runCreation(opts || {});
    } catch (err) {
      io.emit('log', { level: 'error', message: 'Erro fatal: ' + err.message, ts: Date.now() });
    } finally {
      running = false;
    }
  });
});

// ---------- Lógica de criação ----------

const log = (level, message) => io.emit('log', { level, message, ts: Date.now() });

async function runCreation(opts) {
  const operationMode = opts.operationMode === 'existente' ? 'existente' : 'criar';
  const mode = opts.mode || 'estado';
  const delayMs = Math.max(0, Number(opts.delaySeconds) || 8) * 1000;
  const memberOpts = {
    batchSize: Math.max(1, Number(opts.memberBatchSize) || 20),
    delayMs: Math.max(0, Number(opts.memberDelaySeconds) || 0) * 1000,
  };

  log('info', `Ação: ${operationMode === 'existente' ? 'adicionar a grupo existente' : 'criar grupos novos'}`);
  log('info', `Membros: até ${memberOpts.batchSize} por vez | Delay entre lotes: ${memberOpts.delayMs / 1000}s`);

  // Verifica quais números existem no WhatsApp (uma vez só).
  log('info', 'Verificando números no WhatsApp...');
  const allE164 = currentData.rows.map((r) => r.e164);
  const checked = await wa.checkNumbers(allE164);
  const notOnWa = currentData.rows.filter((r) => !(checked.get(r.e164) || {}).exists);
  if (notOnWa.length) {
    log('warn', `${notOnWa.length} número(s) não estão no WhatsApp e serão ignorados.`);
  }

  const report = {
    geradoEm: new Date().toISOString(),
    acao: operationMode,
    modo: mode,
    grupos: [],
    naoNoWhatsApp: notOnWa.map((r) => ({ nome: r.nome, numero: r.e164, cavalo: r.cavalo, carreta: r.carreta })),
    invalidos: currentData.invalid,
    duplicados: currentData.duplicates,
    semRegiao: [],
  };

  // Registra o resultado de uma operação de grupo no log e no relatório.
  const registrar = (subject, regiao, idGrupo, validContacts, results, acaoTxt) => {
    const byDigits = new Map(validContacts.map((c) => [jidDigits((checked.get(c.e164) || {}).jid), c]));
    const nomeDe = (jid) => {
      const c = byDigits.get(jidDigits(jid));
      return c ? (c.nome || c.e164) : jidDigits(jid);
    };
    const added = results.filter((x) => x.ok);
    const already = results.filter((x) => x.already);
    const failed = results.filter((x) => !x.ok && !x.already);

    log('success', `Grupo "${subject}" ${acaoTxt}. Adicionados: ${added.length} | Já no grupo: ${already.length} | Falhas: ${failed.length}`);
    for (const a of already) log('warn', `${nomeDe(a.jid)} já está no grupo "${subject}".`);
    for (const f of failed) log('warn', `${nomeDe(f.jid)} não adicionado: ${f.reason}.`);

    report.grupos.push({
      nome: subject,
      regiao: regiao || '',
      id: idGrupo,
      membros: validContacts.map((c) => ({ nome: c.nome, numero: c.e164, cavalo: c.cavalo, carreta: c.carreta })),
      adicionados: added.length,
      jaNoGrupo: already.map((a) => ({ nome: nomeDe(a.jid), numero: jidDigits(a.jid) })),
      falhas: failed.map((f) => ({ nome: nomeDe(f.jid), numero: jidDigits(f.jid), motivo: f.reason })),
    });
  };

  if (operationMode === 'existente') {
    // ----- Adicionar a um grupo JÁ EXISTENTE escolhido -----
    if (!opts.targetGroupId) {
      log('error', 'Selecione o grupo existente de destino antes de iniciar.');
    } else {
      log('info', 'Consultando o grupo de destino...');
      const grupo = await wa.getGroupById(opts.targetGroupId);
      if (!grupo) {
        log('error', 'Grupo de destino não encontrado. Atualize a lista de grupos e tente de novo.');
      } else {
        const valid = currentData.rows.filter((c) => (checked.get(c.e164) || {}).exists);
        const jaNoGrupo = [];
        const aAdicionar = [];
        for (const c of valid) {
          const info = checked.get(c.e164) || {};
          if (wa.isMemberOf(grupo, info.jid, info.lid)) jaNoGrupo.push(info.jid);
          else aAdicionar.push(info.jid);
        }
        log('info', `Grupo "${grupo.subject}" (${grupo.members ? grupo.members.size : '?'} membros) — ${aAdicionar.length} a adicionar, ${jaNoGrupo.length} já no grupo.`);

        const results = jaNoGrupo.map((j) => classifyAdd(j, '409'));
        if (aAdicionar.length) {
          // Sempre tenta adicionar; se o robô não for admin, o WhatsApp recusa e a falha é reportada.
          const rr = await wa.addToExistingGroup(grupo.id, aAdicionar, memberOpts);
          results.push(...rr.results);
        }
        io.emit('progress', { current: 1, total: 1 });
        registrar(grupo.subject, '', grupo.id, valid, results, 'atualizado');
      }
    }
  } else {
    // ----- Criar grupos NOVOS por região/base -----
    const { buckets, unresolved } = buildGroups(currentData.rows, mode, opts.bases || []);
    report.modo = mode;
    report.semRegiao = unresolved.map((r) => ({ nome: r.nome, numero: r.e164 }));

    log('info', `Modo: ${mode} | Delay entre grupos: ${delayMs / 1000}s`);
    log('info', `${buckets.length} grupo(s) a criar | ${currentData.rows.length} contato(s).`);
    if (unresolved.length) log('warn', `${unresolved.length} contato(s) sem região (DDD inválido e sem coluna 'região').`);

    // Para não recriar um grupo que já existe com o mesmo nome.
    log('info', 'Consultando grupos já existentes...');
    const existingGroups = await wa.getExistingGroups();

    let i = 0;
    for (const bucket of buckets) {
      i += 1;
      const valid = bucket.contacts.filter((c) => (checked.get(c.e164) || {}).exists);
      const jids = valid.map((c) => (checked.get(c.e164) || {}).jid);

      if (jids.length === 0) {
        log('warn', `[${i}/${buckets.length}] "${bucket.groupName}" sem contatos válidos — pulado.`);
        io.emit('progress', { current: i, total: buckets.length });
        continue;
      }

      const subject = clampSubject(bucket.groupName);
      if (subject !== bucket.groupName.trim()) {
        log('warn', `Nome encurtado para caber no limite do WhatsApp: "${subject}"`);
      }

      // Se já existe um grupo com esse nome, NÃO recria (use a ação "adicionar a existente").
      if (existingGroups.get(normSubject(subject))) {
        log('warn', `[${i}/${buckets.length}] "${subject}" já existe — pulado. Para adicionar condutores nele, use a ação "Adicionar a grupo existente".`);
        io.emit('progress', { current: i, total: buckets.length });
        continue;
      }

      try {
        log('info', `[${i}/${buckets.length}] Criando "${subject}" com ${jids.length} membro(s)...`);
        const r = await wa.createGroup(subject, bucket.description, jids, memberOpts);
        registrar(subject, bucket.regiao, r.id, valid, r.results, 'criado');
      } catch (err) {
        log('error', `Falha no grupo "${subject}": ${err.message}`);
        report.grupos.push({ nome: subject, erro: err.message });
      }

      io.emit('progress', { current: i, total: buckets.length });

      // Delay entre criação de grupos (não no último).
      if (i < buckets.length && delayMs > 0) {
        log('info', `Aguardando ${delayMs / 1000}s antes do próximo grupo...`);
        await sleep(delayMs);
      }
    }
  }

  const reportPath = saveReport(report);
  log('success', `Processo concluído. Relatório salvo em: ${reportPath}`);
  io.emit('done', { reportPath, totalGrupos: report.grupos.length });
}

function saveReport(report) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const jsonPath = path.join(DATA_DIR, `relatorio-${stamp}.json`);
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), 'utf8');

  // Também gera um .xlsx amigável com os membros por grupo.
  try {
    const rows = [];
    for (const g of report.grupos) {
      for (const m of g.membros || []) {
        rows.push({
          Grupo: g.nome,
          Regiao: g.regiao || '',
          Nome: m.nome,
          Numero: m.numero,
          Cavalo: m.cavalo,
          Carreta: m.carreta,
        });
      }
    }
    for (const n of report.naoNoWhatsApp) {
      rows.push({ Grupo: 'NÃO ESTÁ NO WHATSAPP', Regiao: '', Nome: n.nome, Numero: n.numero, Cavalo: n.cavalo, Carreta: n.carreta });
    }
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Relatorio');
    XLSX.writeFile(wb, path.join(DATA_DIR, `relatorio-${stamp}.xlsx`));
  } catch (_) {
    /* xlsx é opcional */
  }

  return jsonPath;
}

server.listen(PORT, () => {
  console.log(`\n  Criador de Grupos por Região`);
  console.log(`  Abra no navegador: http://localhost:${PORT}\n`);
});
