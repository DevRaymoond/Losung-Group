'use strict';

/**
 * Normalização de números de telefone brasileiros para o formato do WhatsApp.
 *
 * Formato final esperado: 55 + DDD(2) + número(8 ou 9 dígitos), sem símbolos.
 * Ex.: "(11) 98765-4321" -> "5511987654321"
 */

/** Remove tudo que não for dígito. */
function onlyDigits(value) {
  return String(value == null ? '' : value).replace(/\D+/g, '');
}

/**
 * Normaliza um número brasileiro.
 * Retorna { ok, e164, ddd, error }.
 *   - e164: string só de dígitos começando em 55 (sem o "+").
 *   - ddd: os 2 dígitos do DDD.
 */
function normalizeBR(raw) {
  let digits = onlyDigits(raw);

  if (!digits) {
    return { ok: false, error: 'vazio' };
  }

  // Remove zeros à esquerda (ex.: 0 de operadora) — não fazem parte do número.
  digits = digits.replace(/^0+/, '');

  // Se vier com código do país 55, separa.
  if (digits.startsWith('55') && digits.length >= 12) {
    digits = digits.slice(2);
  }

  // Agora 'digits' deve ser DDD(2) + assinante(8 ou 9).
  if (digits.length < 10 || digits.length > 11) {
    return { ok: false, error: `quantidade de dígitos inválida (${digits.length})` };
  }

  const ddd = digits.slice(0, 2);
  let subscriber = digits.slice(2);

  // Celular: 9 dígitos começando em 9. Fixo: 8 dígitos.
  // Se vier celular com 8 dígitos iniciando em 6/7/8/9, adiciona o 9º dígito.
  if (subscriber.length === 8 && /^[6-9]/.test(subscriber)) {
    subscriber = '9' + subscriber;
  }

  if (subscriber.length !== 8 && subscriber.length !== 9) {
    return { ok: false, error: 'número do assinante inválido' };
  }

  const e164 = '55' + ddd + subscriber;
  return { ok: true, e164, ddd };
}

/** Extrai o DDD de um número já normalizado (ou tenta normalizar antes). */
function extractDdd(raw) {
  const n = normalizeBR(raw);
  return n.ok ? n.ddd : null;
}

/** Converte o número normalizado no JID do WhatsApp. */
function toJid(e164) {
  return `${e164}@s.whatsapp.net`;
}

module.exports = { onlyDigits, normalizeBR, extractDdd, toJid };
