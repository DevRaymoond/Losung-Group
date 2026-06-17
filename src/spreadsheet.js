'use strict';

const XLSX = require('xlsx');
const { normalizeBR } = require('./phone');

/** Normaliza um cabeçalho: minúsculo, sem acento, sem espaços extras. */
function normHeader(h) {
  return String(h == null ? '' : h)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();
}

// Sinônimos aceitos para cada coluna esperada.
const COLUMN_ALIASES = {
  nome: ['nome', 'condutor', 'motorista', 'name'],
  numero: ['numero', 'numero', 'telefone', 'celular', 'whatsapp', 'fone', 'contato'],
  cavalo: ['cavalo', 'placa cavalo', 'placa do cavalo', 'placacavalo'],
  carreta: ['carreta', 'placa carreta', 'placa da carreta', 'placacarreta', 'reboque'],
  regiao: ['regiao', 'região', 'regiao planilha', 'uf', 'estado'],
};

/** Dado o mapa de cabeçalhos normalizados -> chave original, encontra a coluna. */
function findColumn(headerKeys, aliases) {
  for (const alias of aliases) {
    const a = normHeader(alias);
    if (headerKeys[a]) return headerKeys[a];
  }
  return null;
}

/**
 * Lê a planilha (xlsx/csv) e retorna:
 *   { rows, invalid, duplicates, headerMap }
 *   - rows: contatos válidos { nome, numeroRaw, e164, ddd, cavalo, carreta, regiaoPlanilha, jid }
 *   - invalid: linhas com número inválido { linha, nome, numeroRaw, motivo }
 *   - duplicates: e164 repetidos (mantém o primeiro em rows)
 */
function parseSpreadsheet(filePath) {
  const wb = XLSX.readFile(filePath, { cellDates: false });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    throw new Error('Planilha sem abas.');
  }
  const sheet = wb.Sheets[sheetName];
  const json = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false });

  if (json.length === 0) {
    return { rows: [], invalid: [], duplicates: [], headerMap: {} };
  }

  // Mapa: cabeçalho normalizado -> nome original da coluna na planilha.
  const headerKeys = {};
  for (const key of Object.keys(json[0])) {
    headerKeys[normHeader(key)] = key;
  }

  const headerMap = {
    nome: findColumn(headerKeys, COLUMN_ALIASES.nome),
    numero: findColumn(headerKeys, COLUMN_ALIASES.numero),
    cavalo: findColumn(headerKeys, COLUMN_ALIASES.cavalo),
    carreta: findColumn(headerKeys, COLUMN_ALIASES.carreta),
    regiao: findColumn(headerKeys, COLUMN_ALIASES.regiao),
  };

  if (!headerMap.numero) {
    throw new Error(
      "Coluna de número não encontrada. Use um cabeçalho como 'numero', 'telefone' ou 'whatsapp'."
    );
  }

  const rows = [];
  const invalid = [];
  const duplicates = [];
  const seen = new Set();

  json.forEach((r, idx) => {
    const linha = idx + 2; // +1 cabeçalho, +1 base-1
    const nome = String(headerMap.nome ? r[headerMap.nome] : '').trim();
    const numeroRaw = String(r[headerMap.numero]).trim();
    const cavalo = String(headerMap.cavalo ? r[headerMap.cavalo] : '').trim().toUpperCase();
    const carreta = String(headerMap.carreta ? r[headerMap.carreta] : '').trim().toUpperCase();
    const regiaoPlanilha = String(headerMap.regiao ? r[headerMap.regiao] : '').trim();

    // Linha totalmente vazia -> ignora.
    if (!numeroRaw && !nome) return;

    const norm = normalizeBR(numeroRaw);
    if (!norm.ok) {
      invalid.push({ linha, nome, numeroRaw, motivo: norm.error });
      return;
    }

    if (seen.has(norm.e164)) {
      duplicates.push({ linha, nome, e164: norm.e164 });
      return;
    }
    seen.add(norm.e164);

    rows.push({
      linha,
      nome,
      numeroRaw,
      e164: norm.e164,
      ddd: norm.ddd,
      cavalo,
      carreta,
      regiaoPlanilha,
      jid: `${norm.e164}@s.whatsapp.net`,
    });
  });

  return { rows, invalid, duplicates, headerMap };
}

module.exports = { parseSpreadsheet, normHeader };
