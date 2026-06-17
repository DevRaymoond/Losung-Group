'use strict';

const path = require('path');
const fs = require('fs');
const { EventEmitter } = require('events');
const QRCode = require('qrcode');
const pino = require('pino');

const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  Browsers,
  jidNormalizedUser,
} = require('@whiskeysockets/baileys');

const AUTH_DIR = path.join(__dirname, '..', 'auth');

/** Espera ms milissegundos. */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Gerencia a conexão com o WhatsApp via Baileys.
 * Emite eventos: 'status', 'qr', 'log'.
 */
class WhatsAppManager extends EventEmitter {
  constructor() {
    super();
    this.sock = null;
    this.status = 'disconnected'; // disconnected | connecting | qr | connected
    this.me = null;
    this.starting = false;
    this.loggingOut = false;
    this.epoch = 0;
    this.loggedOutRetries = 0;
    this.reconnectAttempts = 0;
  }

  setStatus(status, extra = {}) {
    this.status = status;
    this.emit('status', { status, me: this.me, ...extra });
  }

  log(level, message) {
    this.emit('log', { level, message, ts: Date.now() });
  }

  /** Remove listeners e encerra o socket atual, se houver. */
  _teardownSocket() {
    if (this.sock) {
      try { this.sock.ev.removeAllListeners(); } catch (_) { /* ignora */ }
      try { if (typeof this.sock.end === 'function') this.sock.end(undefined); } catch (_) { /* ignora */ }
    }
    this.sock = null;
  }

  /** Apaga a sessão salva (auth/). Retorna true se conseguiu. */
  _clearAuth() {
    try {
      if (fs.existsSync(AUTH_DIR)) fs.rmSync(AUTH_DIR, { recursive: true, force: true });
      return true;
    } catch (err) {
      this.log('warn', 'Não foi possível apagar a sessão salva: ' + err.message);
      return false;
    }
  }

  async connect(opts = {}) {
    if (this.starting || this.status === 'connected') return;
    this.starting = true;
    this.loggingOut = false;
    // Tentativa manual/normal zera os contadores; reconexão automática preserva.
    if (!opts.auto) { this.loggedOutRetries = 0; this.reconnectAttempts = 0; }
    this.setStatus('connecting');

    // Nova "época": eventos de sockets anteriores passam a ser ignorados.
    const epoch = ++this.epoch;
    const isStale = () => epoch !== this.epoch;

    this._teardownSocket();

    try {
      const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);

      if (isStale()) return; // foi desconectado/reconectado nesse meio tempo

      // Config alinhada ao projeto de referência (BotAdc): sem fetch de versão,
      // sem marcar online, browser Windows/Desktop.
      this.sock = makeWASocket({
        auth: state,
        logger: pino({ level: 'silent' }),
        browser: Browsers.windows('Desktop'),
        printQRInTerminal: false,
        syncFullHistory: false,
        markOnlineOnConnect: false,
        generateHighQualityLinkPreview: false,
      });

      this.sock.ev.on('creds.update', saveCreds);

      this.sock.ev.on('connection.update', async (update) => {
        if (isStale()) return; // evento de um socket antigo — ignora
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          try {
            const dataUrl = await QRCode.toDataURL(qr, { margin: 1, width: 300 });
            this.emit('qr', { qr: dataUrl });
            this.setStatus('qr', { qr: dataUrl });
            this.log('info', 'QR Code gerado. Escaneie com o WhatsApp do celular.');
          } catch (err) {
            this.log('error', 'Falha ao gerar QR Code: ' + err.message);
          }
        }

        if (connection === 'open') {
          this.me = this.sock.user || null;
          this.starting = false;
          this.reconnectAttempts = 0;
          this.loggedOutRetries = 0;
          this.setStatus('connected');
          this.log('success', 'WhatsApp conectado com sucesso.');
        }

        if (connection === 'close') {
          this.starting = false;
          const code = lastDisconnect?.error?.output?.statusCode;
          const motivo = disconnectReasonText(code);
          this.me = null;
          this.setStatus('disconnected');

          if (this.loggingOut || isStale()) return; // desconexão proposital
          this.log('warn', `Conexão encerrada (código ${code ?? '—'}: ${motivo}).`);

          if (code === DisconnectReason.loggedOut) {
            // Credenciais inválidas/expiradas: limpa a sessão e reabre para mostrar novo QR.
            this._teardownSocket();
            const limpou = this._clearAuth();
            if (limpou && this.loggedOutRetries < 1) {
              this.loggedOutRetries++;
              this.log('warn', 'Sessão expirada. Gerando novo QR Code...');
              await sleep(600);
              if (!isStale()) this.connect({ auto: true }).catch((e) => this.log('error', 'Erro ao reconectar: ' + e.message));
            } else {
              this.log('error', 'Não foi possível renovar a sessão automaticamente. Feche o servidor, apague a pasta "auth" e abra novamente.');
            }
          } else if (code === DisconnectReason.connectionReplaced) {
            this.log('error', 'Outra sessão assumiu este WhatsApp (o aparelho foi conectado em outro lugar). Não vou reconectar automaticamente — clique em Conectar se quiser retomar.');
          } else if (code === DisconnectReason.forbidden) {
            this.log('error', 'Conexão recusada pelo WhatsApp (possível bloqueio do número). Não vou reconectar automaticamente.');
          } else if (code === DisconnectReason.restartRequired || code === 515) {
            // Normal logo após parear: reconecta rápido (não conta como falha).
            this.log('info', 'Reinício necessário (normal). Reconectando...');
            await sleep(1500);
            if (!isStale()) this.connect({ auto: true }).catch((e) => this.log('error', 'Erro ao reconectar: ' + e.message));
          } else {
            // Quedas transitórias (rede/timeout): reconecta com backoff GENTIL
            // (reconectar rápido demais após bloqueio piora o problema).
            if (this.reconnectAttempts < 5) {
              this.reconnectAttempts++;
              const wait = Math.min(5000 * this.reconnectAttempts, 60000);
              this.log('warn', `Reconectando (tentativa ${this.reconnectAttempts}/5) em ${wait / 1000}s...`);
              await sleep(wait);
              if (!isStale()) this.connect({ auto: true }).catch((e) => this.log('error', 'Erro ao reconectar: ' + e.message));
            } else {
              this.log('error', 'Não consegui reconectar após várias tentativas. Aguarde alguns minutos e clique em Conectar (evite reconectar repetidamente).');
            }
          }
        }
      });
    } catch (err) {
      this.starting = false;
      this.setStatus('disconnected');
      this.log('error', 'Falha ao iniciar conexão: ' + err.message);
    }
  }

  isConnected() {
    return this.status === 'connected' && this.sock;
  }

  /** Aguarda a conexão voltar (em caso de queda durante o processo). */
  async _ensureReady(timeoutMs = 90000) {
    if (this.status === 'connected' && this.sock) return;
    this.log('warn', 'WhatsApp não está conectado — aguardando reconexão...');
    const start = Date.now();
    while (!(this.status === 'connected' && this.sock)) {
      if (Date.now() - start > timeoutMs) {
        throw new Error('WhatsApp desconectado (tempo esgotado aguardando reconexão)');
      }
      await sleep(2000);
    }
    this.log('info', 'Conexão restabelecida — retomando.');
  }

  /**
   * Executa uma operação do WhatsApp com retry/backoff.
   * Trata especialmente "rate-overlimit" (espera longa) e aguarda reconexão se cair.
   */
  async _withRetry(label, fn, { retries = 4 } = {}) {
    let attempt = 0;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      await this._ensureReady();
      try {
        return await fn();
      } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        const isRate = /rate.?over.?limit|too.?many|429/i.test(msg);
        attempt++;
        if (attempt > retries) throw err;
        const wait = isRate ? Math.min(20000 * attempt, 90000) : Math.min(4000 * attempt, 20000);
        this.log('warn', `${label} falhou (${msg}). Nova tentativa em ${Math.round(wait / 1000)}s [${attempt}/${retries}]...`);
        await sleep(wait);
      }
    }
  }

  /**
   * Desconecta e desvincula o WhatsApp: encerra a sessão e apaga as credenciais
   * salvas, de modo que a próxima conexão exija um novo QR Code.
   */
  async logout() {
    this.loggingOut = true;
    this.epoch++; // invalida os handlers do socket atual
    try {
      if (this.sock) await this.sock.logout();
    } catch (err) {
      this.log('warn', 'Aviso ao desconectar: ' + err.message);
    }
    this._teardownSocket();
    this.me = null;
    this.starting = false;
    this.loggedOutRetries = 0;

    // Apaga a sessão salva para forçar novo QR na próxima conexão.
    await sleep(300); // dá tempo de liberar os arquivos antes de apagar (Windows)
    this._clearAuth();

    this.setStatus('disconnected');
    this.log('info', 'WhatsApp desconectado. Para reconectar, clique em Conectar e escaneie o QR.');
    this.loggingOut = false;
  }

  /**
   * Verifica quais números existem no WhatsApp.
   * @param {string[]} e164List números só de dígitos (55...)
   * @returns {Map<string,{exists:boolean, jid:string}>} chaveado pelo e164
   */
  async checkNumbers(e164List) {
    const result = new Map();
    const CHUNK = 50;
    const debug = e164List.length <= 10; // log detalhado só para testes pequenos
    // O próprio número da conta é sempre válido (e já entra como membro/admin do grupo).
    const ownKey = this.me && this.me.id ? brKey(jidDigits(this.me.id)) : null;

    for (let i = 0; i < e164List.length; i += CHUNK) {
      const slice = e164List.slice(i, i + CHUNK);
      let res = null;
      try {
        res = await this.sock.onWhatsApp(...slice);
      } catch (err) {
        this.log('error', 'Erro ao consultar onWhatsApp: ' + err.message);
      }
      if (debug) this.log('info', 'Diagnóstico onWhatsApp: ' + JSON.stringify(res));

      // Indexa as respostas pela "chave BR" (ignora o 9º dígito opcional).
      const byKey = new Map();
      for (const r of res || []) {
        if (!r || !r.jid) continue;
        byKey.set(brKey(jidDigits(r.jid)), r);
      }

      for (const num of slice) {
        const key = brKey(num);
        let hit = byKey.get(key);

        // Fallback individual (com/sem 9º dígito) SÓ para listas pequenas:
        // em listas grandes isso gera chamadas demais e causa rate-overlimit/desconexão.
        if (!(hit && hit.exists) && debug) {
          for (const variant of numberVariants(num)) {
            try {
              const r2 = await this.sock.onWhatsApp(variant);
              if (debug) this.log('info', `Diagnóstico ${variant}: ` + JSON.stringify(r2));
              const found = (r2 || []).find((x) => x && x.jid && x.exists);
              if (found) { hit = found; break; }
            } catch (e) {
              if (debug) this.log('warn', `Erro ao consultar ${variant}: ` + e.message);
            }
          }
        }

        if (hit && hit.exists) {
          result.set(num, { exists: true, jid: hit.jid, lid: hit.lid ? jidDigits(hit.lid) : null });
        } else if (ownKey && key === ownKey) {
          result.set(num, { exists: true, jid: `${num}@s.whatsapp.net`, lid: null });
        } else {
          result.set(num, { exists: false, jid: `${num}@s.whatsapp.net`, lid: null });
        }
      }
    }
    return result;
  }

  /**
   * Busca TODOS os grupos da conta como uma lista (sem perder grupos de mesmo nome).
   * Cada item: { id, subject, isAdmin, members:Set<brKey> }.
   */
  async _fetchGroups(opts = {}) {
    const maxAgeMs = opts.maxAgeMs != null ? opts.maxAgeMs : 0;

    // Reaproveita a última busca recente (evita re-buscar e falhar no meio do processo).
    if (maxAgeMs > 0 && this._groupsCache && Date.now() - this._groupsCache.ts < maxAgeMs) {
      return this._groupsCache.list;
    }

    if (!this.sock) {
      this.log('warn', 'Sem conexão para listar grupos.');
      return [];
    }

    // Igual ao projeto de referência (BotAdc): normaliza o próprio id com jidNormalizedUser.
    const myId = this.sock.user && this.sock.user.id ? jidNormalizedUser(this.sock.user.id) : null;
    const myLid = this.sock.user && this.sock.user.lid ? jidNormalizedUser(this.sock.user.lid) : null;

    const out = [];
    let groups;
    try {
      // Chamada DIRETA, sem timeout/retry (como no BotAdc, que funciona).
      groups = await this.sock.groupFetchAllParticipating();
    } catch (err) {
      this.log('warn', 'Não foi possível listar grupos existentes: ' + err.message);
      return out;
    }
    this.log('info', `${Object.keys(groups || {}).length} grupo(s) retornado(s) pelo WhatsApp.`);
    for (const id of Object.keys(groups || {})) {
      const g = groups[id];
      if (!g || !g.subject) continue;

      const members = new Set();
      let isAdmin = false;
      for (const p of g.participants || []) {
        // Considera p.id E p.jid: quando o id vem como @lid, o telefone real
        // costuma estar em p.jid. Indexar ambos resolve grupos no modo LID.
        for (const raw of [p.id, p.jid].filter(Boolean)) {
          const norm = jidNormalizedUser(raw);
          members.add(brKey(jidDigits(norm)));
          if ((norm === myId || norm === myLid) && (p.admin === 'admin' || p.admin === 'superadmin')) {
            isAdmin = true;
          }
        }
      }
      out.push({ id, subject: g.subject, isAdmin, members, size: (g.participants || []).length });
    }
    this._groupsCache = { ts: Date.now(), list: out };
    return out;
  }

  /**
   * Mapa de grupos indexado por NOME normalizado (para NÃO recriar um grupo existente).
   * Em caso de nomes repetidos, mantém o último (o lookup é só por nome).
   * @returns {Promise<Map<string,object>>}
   */
  async getExistingGroups() {
    const map = new Map();
    for (const g of await this._fetchGroups()) {
      map.set(normSubject(g.subject), g);
    }
    return map;
  }

  /**
   * Adiciona participantes em lotes, com delays HUMANIZADOS (aleatórios) para
   * reduzir o risco de bloqueio/desconexão do WhatsApp.
   * @param {object} opts { batchSize, delayMs }
   */
  async _addInBatches(id, jids, opts = {}) {
    const batchSize = Math.max(1, Number(opts.batchSize) || 20);
    const delayMs = Math.max(0, Number(opts.delayMs) || 0);
    const results = [];

    let desdeDescanso = 0;
    // A cada 8–12 adições, faz uma pausa maior (parecer humano).
    let descansarA = 8 + Math.floor(Math.random() * 5);

    for (let i = 0; i < jids.length; i += batchSize) {
      const slice = jids.slice(i, i + batchSize);
      const debug = jids.length <= 20;

      // Simula presença "digitando/online" antes de agir (mais humano).
      try { await this.sock.sendPresenceUpdate('available'); } catch (_) { /* ignora */ }

      try {
        const res = await this._withRetry('Adicionar membros', () => this.sock.groupParticipantsUpdate(id, slice, 'add'), { retries: 1 });
        if (debug) this.log('info', 'Diagnóstico add: ' + JSON.stringify(res));
        const byJid = new Map((res || []).map((p) => [jidDigits(p.jid), p]));
        for (const j of slice) {
          const p = byJid.get(jidDigits(j));
          results.push(classifyAdd(j, p ? p.status : '200'));
        }
      } catch (err) {
        // Lote inteiro falhou: tenta um a um (mais lento, mas resgata quem der).
        this.log('warn', `Erro no lote (${err.message}). Tentando um a um...`);
        for (const j of slice) {
          try {
            const r = await this._withRetry('Adicionar membro', () => this.sock.groupParticipantsUpdate(id, [j], 'add'));
            const p = (r || [])[0];
            results.push(classifyAdd(j, p ? p.status : '200'));
          } catch (e2) {
            results.push(classifyAdd(j, 'erro', e2.message));
          }
          if (delayMs > 0) await sleep(humanizeDelay(delayMs));
        }
      }

      // Delay humanizado após cada adição (não após o último).
      const processados = Math.min(i + batchSize, jids.length);
      desdeDescanso += slice.length;
      if (processados < jids.length && delayMs > 0) {
        let espera = humanizeDelay(delayMs);
        if (desdeDescanso >= descansarA) {
          // Pausa maior (4x–7x o delay base) para imitar comportamento humano.
          espera = humanizeDelay(delayMs * (4 + Math.random() * 3));
          desdeDescanso = 0;
          descansarA = 8 + Math.floor(Math.random() * 5);
          this.log('info', `${processados}/${jids.length} adicionado(s). Pausa maior de ${Math.round(espera / 1000)}s (anti-bloqueio)...`);
        } else {
          this.log('info', `${processados}/${jids.length} adicionado(s). Aguardando ${Math.round(espera / 1000)}s...`);
        }
        await sleep(espera);
      }
    }
    return results;
  }

  /**
   * Cria um grupo NOVO e adiciona os participantes.
   * @param {object} opts { batchSize, delayMs }
   * @returns {{ id:string, results:Array<{jid,code,ok,already,reason}> }}
   */
  async createGroup(subject, description, jids, opts = {}) {
    const nome = clampSubject(subject);
    const results = [];
    let id;
    let toAdd = jids.slice();

    // Cria o grupo VAZIO e adiciona depois (mais leve, evita rate-overlimit na criação).
    try {
      const meta = await this._withRetry('Criar grupo', () => this.sock.groupCreate(nome, []));
      id = meta.id;
    } catch (err) {
      // Algumas contas não criam grupo vazio: cria com o primeiro contato.
      this.log('warn', `Criar grupo vazio falhou (${err.message}). Tentando com 1 contato...`);
      if (!toAdd.length) throw err;
      const firstJid = toAdd[0];
      const meta = await this._withRetry('Criar grupo', () => this.sock.groupCreate(nome, [firstJid]));
      id = meta.id;
      if (meta.participants && meta.participants.length) {
        for (const p of meta.participants) results.push(classifyAdd(p.jid, p.status));
      } else {
        results.push(classifyAdd(firstJid, '200'));
      }
      toAdd = toAdd.slice(1);
    }

    if (description) {
      try {
        await this._withRetry('Definir descrição', () => this.sock.groupUpdateDescription(id, description), { retries: 2 });
      } catch (err) {
        this.log('warn', `Não foi possível definir a descrição de "${subject}": ${err.message}`);
      }
    }

    results.push(...(await this._addInBatches(id, toAdd, opts)));
    return { id, results };
  }

  /**
   * Adiciona participantes a um grupo JÁ EXISTENTE (não cria outro).
   * @param {object} opts { batchSize, delayMs }
   * @returns {{ id:string, results:Array<{jid,code,ok,already,reason}> }}
   */
  async addToExistingGroup(id, jids, opts = {}) {
    return { id, results: await this._addInBatches(id, jids, opts) };
  }

  /** Lista os grupos da conta para seleção na interface (inclui nomes repetidos). */
  async listGroups() {
    const list = (await this._fetchGroups()).map((g) => ({
      id: g.id,
      subject: g.subject,
      isAdmin: g.isAdmin,
      size: g.size != null ? g.size : (g.members ? g.members.size : 0),
    }));
    list.sort((a, b) => a.subject.localeCompare(b.subject, 'pt-BR'));
    return list;
  }

  /** Busca os dados de um grupo existente pelo id (reaproveita a lista recente). */
  async getGroupById(id) {
    let list = await this._fetchGroups({ maxAgeMs: 120000 });
    let found = list.find((g) => g.id === id);
    if (!found) {
      // Não estava no cache — força uma busca nova.
      list = await this._fetchGroups({ maxAgeMs: 0 });
      found = list.find((g) => g.id === id);
    }
    return found || null;
  }

  /** Adiciona à lista de membros conhecidos (telefone + lid) de um grupo do cache, para checagem. */
  isMemberOf(group, jid, lid) {
    if (!group || !group.members) return false;
    if (group.members.has(brKey(jidDigits(jid)))) return true;
    if (lid && group.members.has(brKey(String(lid)))) return true;
    return false;
  }
}

/** Extrai só os dígitos do número de um JID (ignora sufixo de device). */
function jidDigits(jid) {
  return String(jid || '').split('@')[0].split(':')[0];
}

/** Aleatoriza um delay em ~±40% para parecer humano (evita padrão robótico). */
function humanizeDelay(baseMs) {
  const fator = 0.6 + Math.random() * 0.8; // 0.6x a 1.4x
  return Math.round(baseMs * fator);
}

/** Rejeita a promise se ela não resolver dentro de ms (evita travar para sempre). */
function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label}: tempo esgotado (${ms / 1000}s)`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Texto explicativo para o código de desconexão do WhatsApp. */
function disconnectReasonText(code) {
  switch (code) {
    case DisconnectReason.loggedOut: // 401
      return 'sessão encerrada/desvinculada';
    case DisconnectReason.connectionReplaced: // 440
      return 'sessão substituída por outro aparelho';
    case DisconnectReason.connectionClosed: // 428
      return 'conexão fechada (rede/idle)';
    case DisconnectReason.timedOut: // 408
      return 'tempo esgotado (rede)';
    case DisconnectReason.restartRequired: // 515
      return 'reinício necessário (normal após parear)';
    case DisconnectReason.badSession: // 500
      return 'sessão corrompida';
    case DisconnectReason.multideviceMismatch: // 411
      return 'incompatibilidade multi-dispositivo';
    case DisconnectReason.forbidden: // 403
      return 'acesso proibido (possível bloqueio)';
    case DisconnectReason.unavailableService: // 503
      return 'serviço indisponível';
    default:
      return 'motivo desconhecido';
  }
}

/**
 * "Chave BR" para comparar números ignorando o 9º dígito opcional de celular.
 * Ex.: 5585996040148 (com 9) e 558596040148 (sem 9) geram a MESMA chave.
 * Resolve o caso de números registrados no WhatsApp sem o 9.
 */
function brKey(digits) {
  let d = String(digits || '');
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) {
    const ddd = d.slice(2, 4);
    let sub = d.slice(4);
    if (sub.length === 9 && sub[0] === '9') sub = sub.slice(1);
    return '55' + ddd + sub;
  }
  // Sem código de país (10/11 dígitos): DDD + assinante.
  if (d.length === 10 || d.length === 11) {
    const ddd = d.slice(0, 2);
    let sub = d.slice(2);
    if (sub.length === 9 && sub[0] === '9') sub = sub.slice(1);
    return '55' + ddd + sub;
  }
  return d;
}

/**
 * Variantes de um número e164 para tentar no onWhatsApp:
 * com/sem o 9º dígito e com/sem o "+".
 */
function numberVariants(num) {
  const d = String(num || '');
  const forms = new Set();
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) {
    const ddd = d.slice(2, 4);
    const sub = d.slice(4);
    if (sub.length === 9 && sub[0] === '9') {
      forms.add('55' + ddd + sub); // com 9
      forms.add('55' + ddd + sub.slice(1)); // sem 9
    } else if (sub.length === 8) {
      forms.add('55' + ddd + sub); // sem 9
      forms.add('55' + ddd + '9' + sub); // com 9
    } else {
      forms.add(d);
    }
  } else {
    forms.add(d);
  }
  const out = [];
  for (const f of forms) { out.push('+' + f); out.push(f); }
  return out;
}

/** Limite de caracteres do nome de grupo no WhatsApp. */
const WA_SUBJECT_MAX = 100;

/** Garante que o nome do grupo cabe no limite do WhatsApp. */
function clampSubject(subject) {
  const s = String(subject || '').trim();
  return s.length > WA_SUBJECT_MAX ? s.slice(0, WA_SUBJECT_MAX - 1).trimEnd() + '…' : s;
}

/** Normaliza um nome de grupo para comparação (sem acento, minúsculo, espaços colapsados). */
function normSubject(subject) {
  return clampSubject(subject)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * Traduz o código de status da adição de participante do WhatsApp.
 * 200 = ok | 409 = já está no grupo | 403 = privacidade | 408 = indisponível | 401 = bloqueado.
 */
function classifyAdd(jid, code, errMsg) {
  const c = String(code);
  let ok = false;
  let already = false;
  let reason;
  switch (c) {
    case '200':
      ok = true; reason = 'adicionado'; break;
    case '409':
      already = true; reason = 'já está no grupo'; break;
    case '403':
      reason = 'privacidade impede a adição (envie convite por link)'; break;
    case '408':
      reason = 'temporariamente indisponível'; break;
    case '401':
      reason = 'bloqueado pelo contato'; break;
    case '400':
      reason = 'número não pôde ser adicionado'; break;
    case 'erro':
      reason = errMsg || 'erro ao adicionar'; break;
    default:
      reason = `status ${c}`;
  }
  return { jid, code: c, ok, already, reason };
}

module.exports = {
  WhatsAppManager, sleep, AUTH_DIR,
  classifyAdd, jidDigits, clampSubject, normSubject, brKey, WA_SUBJECT_MAX,
};
