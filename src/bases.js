'use strict';

/**
 * Lista das bases de origem (hubs/rotas).
 * Cada item: { raw: nome original, cidade: palavra-chave usada no nome do grupo }.
 * A UF é detectada automaticamente a partir do nome original.
 */
const RAW_BASES = [
  { raw: 'FM Hub_3PL_PR_Londrina_01', cidade: 'Londrina' },
  { raw: 'FM Hub_3PL_SP_Pedreira_01', cidade: 'Pedreira' },
  { raw: 'FM Hub_3PL_SP_SJ_Rio_Preto-02', cidade: 'São José do Rio Preto' },
  { raw: 'FM Hub_3PL_SP_SJ_Rio_Preto-03', cidade: 'São José do Rio Preto' },
  { raw: 'FM Hub_CE_Fortaleza-02 ( Itaitinga )', cidade: 'Fortaleza' },
  { raw: 'FM Hub_PB_João Pessoa_03', cidade: 'João Pessoa' },
  { raw: 'FM Hub_PE_Caruaru_Cidade_Alta', cidade: 'Caruaru' },
  { raw: 'FM Hub_PR_Londrina', cidade: 'Londrina' },
  { raw: 'FM Hub_RJ_CB_GIG', cidade: 'Rio de Janeiro' },
  { raw: 'FM Hub_SP_Campinas', cidade: 'Campinas' },
  { raw: 'FM Hub_SP_Franca_Dst Ind Antonio', cidade: 'Franca' },
  { raw: 'FM Hub_SP_FRANCO DA ROCHA', cidade: 'Franco da Rocha' },
  { raw: 'FM Hub_SP_Parque Novo Mundo', cidade: 'Parque Novo Mundo' },
  { raw: 'FM Hub_SP_Ribeirão_Preto', cidade: 'Ribeirão Preto' },
  { raw: 'FM Hub_SP_SJ_Rio_Pt_Vila_Toninho', cidade: 'São José do Rio Preto' },
  { raw: 'LM Hub_AL_Arapiraca', cidade: 'Arapiraca' },
  { raw: 'LM Hub_AL_Maceió', cidade: 'Maceió' },
  { raw: 'LM Hub_AL_Maceió_02', cidade: 'Maceió' },
  { raw: 'LM Hub_BA_Itabuna', cidade: 'Itabuna' },
  { raw: 'LM Hub_BA_Juazeiro', cidade: 'Juazeiro' },
  { raw: 'LM Hub_CE_JUAZEIRO DO NORTE', cidade: 'Juazeiro do Norte' },
  { raw: 'LM Hub_MA_São Luís', cidade: 'São Luís' },
  { raw: 'LM Hub_PB_JoãoPessoa_Industrial', cidade: 'João Pessoa' },
  { raw: 'LM Hub_PI_Teresina', cidade: 'Teresina' },
  { raw: 'LM Hub_RJ_Rio de Janeiro_Campo Grande', cidade: 'Rio de Janeiro' },
  { raw: 'LM Hub_RJ_São João do Meriti', cidade: 'São João de Meriti' },
  { raw: 'LM Hub_SE_Aracaju_02', cidade: 'Aracaju' },
  { raw: 'LM Hub_SP_Araçatuba', cidade: 'Araçatuba' },
  { raw: 'LM Hub_SP_Artur Alvim', cidade: 'Artur Alvim' },
  { raw: 'LM Hub_SP_Ribeirão Preto', cidade: 'Ribeirão Preto' },
  { raw: 'LM Hub_SP_VilaGuilherme', cidade: 'Vila Guilherme' },
  { raw: 'SOC_PE02_ Jaboatão', cidade: 'Jaboatão' },
  { raw: 'SoC_AM_Manaus', cidade: 'Manaus' },
  { raw: 'SoC_BA_Salvador', cidade: 'Salvador' },
  { raw: 'SoC_GO_Goiânia_02', cidade: 'Goiânia' },
  { raw: 'SoC_MG_Betim', cidade: 'Betim' },
  { raw: 'SoC_PR_Curitiba', cidade: 'Curitiba' },
  { raw: 'SoC_RJ_Duque de Caxias', cidade: 'Duque de Caxias' },
  { raw: 'SoC_RJ_Rio de Janeiro', cidade: 'Rio de Janeiro' },
  { raw: 'SOC_SP_Louveira', cidade: 'Louveira' },
  { raw: 'SoC_SP_Cravinhos', cidade: 'Cravinhos' },
  { raw: 'SoC_SP_Cumbica_Guarulhos', cidade: 'Guarulhos' },
  { raw: 'SoC_SP_Guarulhos', cidade: 'Guarulhos' },
  { raw: 'SoC_SP_Santana', cidade: 'Santana' },
  { raw: 'SoC_SP_São Bernardo do Campo', cidade: 'São Bernardo do Campo' },
  { raw: 'XPT_BA_Guanambi_02', cidade: 'Guanambi' },
  { raw: 'XPT_MG_Almenara', cidade: 'Almenara' },
  { raw: 'XPT_SE_Lagarto', cidade: 'Lagarto' },
];

const UFS = {
  AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia',
  CE: 'Ceará', DF: 'Distrito Federal', ES: 'Espírito Santo', GO: 'Goiás',
  MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul', MG: 'Minas Gerais',
  PA: 'Pará', PB: 'Paraíba', PR: 'Paraná', PE: 'Pernambuco', PI: 'Piauí',
  RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RS: 'Rio Grande do Sul',
  RO: 'Rondônia', RR: 'Roraima', SC: 'Santa Catarina', SP: 'São Paulo',
  SE: 'Sergipe', TO: 'Tocantins',
};

const ORG_PREFIX = /^(FM Hub|LM Hub|SoC|SOC|XPT)[_\s]+/i;

/** Detecta a UF a partir do nome da base (primeiro token que for uma UF válida). */
function detectUf(raw) {
  const tokens = raw.split(/[_\s\-()]+/).filter(Boolean);
  for (const t of tokens) {
    const two = t.slice(0, 2).toUpperCase();
    if (UFS[two] && (t.length === 2 || /^\d+$/.test(t.slice(2)))) {
      return two;
    }
  }
  return null;
}

/** Remove o prefixo da operação e troca "_" por espaço. Mantém UF + cidade. */
function cleanBaseName(raw) {
  return raw
    .replace(ORG_PREFIX, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Lista parseada: { id, raw, label, uf, ufNome, cidade }. */
const BASES = RAW_BASES.map((item, i) => {
  const uf = detectUf(item.raw);
  return {
    id: String(i),
    raw: item.raw,
    label: cleanBaseName(item.raw),
    uf,
    ufNome: uf ? UFS[uf] : null,
    cidade: item.cidade,
  };
});

/** Resolve IDs selecionados em objetos de base. */
function resolveBases(ids) {
  const set = new Set((ids || []).map(String));
  return BASES.filter((b) => set.has(b.id));
}

module.exports = { BASES, RAW_BASES, UFS, detectUf, cleanBaseName, resolveBases };
