'use strict';

const { regionLabel, lookupDdd, MODES } = require('./regions');

const NAO_IDENTIFICADO = 'Não identificado';

/**
 * Agrupa os contatos por região de acordo com o modo escolhido.
 *
 * Regra de região (confirmada com o usuário):
 *   1) Calcula a região a partir do DDD do número.
 *   2) Se o DDD não for válido, usa o valor da coluna 'região' da planilha (fallback).
 *   3) Se nada resolver, vai para o bucket "Não identificado" (não vira grupo).
 *
 * @param {Array} contacts  linhas válidas vindas de parseSpreadsheet
 * @param {string} mode     'estado' | 'macro' | 'area'
 * @returns {{ buckets: Array, unresolved: Array }}
 *   buckets: [{ regiao, groupName, description, contacts: [...] }]
 *   unresolved: contatos sem região (DDD inválido e sem coluna de fallback)
 */
function groupByRegion(contacts, mode) {
  const useMode = MODES[mode] ? mode : MODES.estado;
  const map = new Map();
  const unresolved = [];

  for (const c of contacts) {
    let regiao = regionLabel(c.ddd, useMode);

    if (!regiao) {
      // Fallback para a coluna 'região' da planilha.
      if (c.regiaoPlanilha) {
        regiao = c.regiaoPlanilha;
        c.regiaoOrigem = 'planilha';
      } else {
        unresolved.push(c);
        continue;
      }
    } else {
      c.regiaoOrigem = 'ddd';
    }

    c.regiao = regiao;
    if (!map.has(regiao)) {
      map.set(regiao, []);
    }
    map.get(regiao).push(c);
  }

  const buckets = [];
  for (const [regiao, list] of map.entries()) {
    buckets.push({
      regiao,
      groupName: `Oferta de Cargas ${regiao}`,
      description: `Grupo destinado a oferta de cargas na região ${regiao}`,
      contacts: list,
    });
  }

  // Ordena por região (alfabético) para previsibilidade.
  buckets.sort((a, b) => a.regiao.localeCompare(b.regiao, 'pt-BR'));

  return { buckets, unresolved };
}

/**
 * Agrupa por BASES de origem selecionadas em UM ÚNICO grupo.
 *  - Nome do grupo = "Oferta de Cargas " + nomes das bases (UF + cidade) unidos por " | ".
 *  - Match por UF: entra no grupo todo condutor cujo DDD pertença a uma UF de base selecionada.
 *  - DDD inválido ou UF sem base selecionada => unresolved (só relatório).
 *
 * @param {Array} contacts  linhas válidas
 * @param {Array} selectedBases  objetos { id, label, uf, raw }
 * @returns {{ buckets: Array, unresolved: Array }}
 */
function groupByBases(contacts, selectedBases) {
  if (!selectedBases || selectedBases.length === 0) {
    return { buckets: [], unresolved: contacts.slice() };
  }

  // Nome do grupo: só as cidades-chave, sem repetir.
  const cidades = [];
  const vistas = new Set();
  for (const b of selectedBases) {
    const c = b.cidade || b.label;
    const key = c.toLowerCase();
    if (!vistas.has(key)) { vistas.add(key); cidades.push(c); }
  }
  const nomes = cidades.join(' | ');
  const ufs = new Set(selectedBases.map((b) => b.uf).filter(Boolean));

  const bucket = {
    regiao: nomes,
    groupName: `Oferta de Cargas ${nomes}`,
    description: `Grupo destinado a oferta de cargas nas regiões: ${nomes}`,
    contacts: [],
  };

  const unresolved = [];
  for (const c of contacts) {
    const info = lookupDdd(c.ddd);
    const uf = info ? info.uf : null;
    if (uf && ufs.has(uf)) {
      c.regiao = info.estado;
      c.regiaoOrigem = 'ddd';
      bucket.contacts.push(c);
    } else {
      unresolved.push(c);
    }
  }

  return { buckets: [bucket], unresolved };
}

module.exports = { groupByRegion, groupByBases, NAO_IDENTIFICADO };
