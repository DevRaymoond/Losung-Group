'use strict';

/**
 * Mapeamento completo dos DDDs do Brasil.
 * Cada DDD aponta para:
 *   uf     -> sigla do estado (ex: "SP")
 *   estado -> nome do estado (ex: "São Paulo")
 *   macro  -> macrorregião (Norte/Nordeste/Centro-Oeste/Sudeste/Sul)
 *   area   -> nome da área de cobertura do DDD (ex: "Campinas")
 */
const DDD_MAP = {
  // --- Sudeste ---
  '11': { uf: 'SP', estado: 'São Paulo', macro: 'Sudeste', area: 'Região Metropolitana de São Paulo' },
  '12': { uf: 'SP', estado: 'São Paulo', macro: 'Sudeste', area: 'Vale do Paraíba (São José dos Campos)' },
  '13': { uf: 'SP', estado: 'São Paulo', macro: 'Sudeste', area: 'Baixada Santista (Santos)' },
  '14': { uf: 'SP', estado: 'São Paulo', macro: 'Sudeste', area: 'Bauru / Marília' },
  '15': { uf: 'SP', estado: 'São Paulo', macro: 'Sudeste', area: 'Sorocaba' },
  '16': { uf: 'SP', estado: 'São Paulo', macro: 'Sudeste', area: 'Ribeirão Preto' },
  '17': { uf: 'SP', estado: 'São Paulo', macro: 'Sudeste', area: 'São José do Rio Preto' },
  '18': { uf: 'SP', estado: 'São Paulo', macro: 'Sudeste', area: 'Presidente Prudente' },
  '19': { uf: 'SP', estado: 'São Paulo', macro: 'Sudeste', area: 'Campinas' },
  '21': { uf: 'RJ', estado: 'Rio de Janeiro', macro: 'Sudeste', area: 'Região Metropolitana do Rio de Janeiro' },
  '22': { uf: 'RJ', estado: 'Rio de Janeiro', macro: 'Sudeste', area: 'Campos dos Goytacazes' },
  '24': { uf: 'RJ', estado: 'Rio de Janeiro', macro: 'Sudeste', area: 'Volta Redonda / Petrópolis' },
  '27': { uf: 'ES', estado: 'Espírito Santo', macro: 'Sudeste', area: 'Grande Vitória' },
  '28': { uf: 'ES', estado: 'Espírito Santo', macro: 'Sudeste', area: 'Cachoeiro de Itapemirim' },
  '31': { uf: 'MG', estado: 'Minas Gerais', macro: 'Sudeste', area: 'Belo Horizonte' },
  '32': { uf: 'MG', estado: 'Minas Gerais', macro: 'Sudeste', area: 'Juiz de Fora' },
  '33': { uf: 'MG', estado: 'Minas Gerais', macro: 'Sudeste', area: 'Governador Valadares' },
  '34': { uf: 'MG', estado: 'Minas Gerais', macro: 'Sudeste', area: 'Uberlândia' },
  '35': { uf: 'MG', estado: 'Minas Gerais', macro: 'Sudeste', area: 'Poços de Caldas / Varginha' },
  '37': { uf: 'MG', estado: 'Minas Gerais', macro: 'Sudeste', area: 'Divinópolis' },
  '38': { uf: 'MG', estado: 'Minas Gerais', macro: 'Sudeste', area: 'Montes Claros' },

  // --- Sul ---
  '41': { uf: 'PR', estado: 'Paraná', macro: 'Sul', area: 'Curitiba' },
  '42': { uf: 'PR', estado: 'Paraná', macro: 'Sul', area: 'Ponta Grossa' },
  '43': { uf: 'PR', estado: 'Paraná', macro: 'Sul', area: 'Londrina' },
  '44': { uf: 'PR', estado: 'Paraná', macro: 'Sul', area: 'Maringá' },
  '45': { uf: 'PR', estado: 'Paraná', macro: 'Sul', area: 'Cascavel / Foz do Iguaçu' },
  '46': { uf: 'PR', estado: 'Paraná', macro: 'Sul', area: 'Pato Branco / Francisco Beltrão' },
  '47': { uf: 'SC', estado: 'Santa Catarina', macro: 'Sul', area: 'Joinville / Blumenau' },
  '48': { uf: 'SC', estado: 'Santa Catarina', macro: 'Sul', area: 'Florianópolis' },
  '49': { uf: 'SC', estado: 'Santa Catarina', macro: 'Sul', area: 'Chapecó / Lages' },
  '51': { uf: 'RS', estado: 'Rio Grande do Sul', macro: 'Sul', area: 'Porto Alegre' },
  '53': { uf: 'RS', estado: 'Rio Grande do Sul', macro: 'Sul', area: 'Pelotas' },
  '54': { uf: 'RS', estado: 'Rio Grande do Sul', macro: 'Sul', area: 'Caxias do Sul' },
  '55': { uf: 'RS', estado: 'Rio Grande do Sul', macro: 'Sul', area: 'Santa Maria / Uruguaiana' },

  // --- Centro-Oeste ---
  '61': { uf: 'DF', estado: 'Distrito Federal', macro: 'Centro-Oeste', area: 'Brasília (DF)' },
  '62': { uf: 'GO', estado: 'Goiás', macro: 'Centro-Oeste', area: 'Goiânia' },
  '64': { uf: 'GO', estado: 'Goiás', macro: 'Centro-Oeste', area: 'Rio Verde' },
  '65': { uf: 'MT', estado: 'Mato Grosso', macro: 'Centro-Oeste', area: 'Cuiabá' },
  '66': { uf: 'MT', estado: 'Mato Grosso', macro: 'Centro-Oeste', area: 'Rondonópolis' },
  '67': { uf: 'MS', estado: 'Mato Grosso do Sul', macro: 'Centro-Oeste', area: 'Campo Grande' },

  // --- Norte ---
  '63': { uf: 'TO', estado: 'Tocantins', macro: 'Norte', area: 'Palmas (Tocantins)' },
  '68': { uf: 'AC', estado: 'Acre', macro: 'Norte', area: 'Rio Branco (Acre)' },
  '69': { uf: 'RO', estado: 'Rondônia', macro: 'Norte', area: 'Porto Velho (Rondônia)' },
  '91': { uf: 'PA', estado: 'Pará', macro: 'Norte', area: 'Belém' },
  '93': { uf: 'PA', estado: 'Pará', macro: 'Norte', area: 'Santarém' },
  '94': { uf: 'PA', estado: 'Pará', macro: 'Norte', area: 'Marabá' },
  '92': { uf: 'AM', estado: 'Amazonas', macro: 'Norte', area: 'Manaus' },
  '97': { uf: 'AM', estado: 'Amazonas', macro: 'Norte', area: 'Interior do Amazonas (Coari)' },
  '95': { uf: 'RR', estado: 'Roraima', macro: 'Norte', area: 'Boa Vista (Roraima)' },
  '96': { uf: 'AP', estado: 'Amapá', macro: 'Norte', area: 'Macapá (Amapá)' },

  // --- Nordeste ---
  '71': { uf: 'BA', estado: 'Bahia', macro: 'Nordeste', area: 'Salvador' },
  '73': { uf: 'BA', estado: 'Bahia', macro: 'Nordeste', area: 'Ilhéus / Itabuna' },
  '74': { uf: 'BA', estado: 'Bahia', macro: 'Nordeste', area: 'Juazeiro' },
  '75': { uf: 'BA', estado: 'Bahia', macro: 'Nordeste', area: 'Feira de Santana' },
  '77': { uf: 'BA', estado: 'Bahia', macro: 'Nordeste', area: 'Vitória da Conquista / Barreiras' },
  '79': { uf: 'SE', estado: 'Sergipe', macro: 'Nordeste', area: 'Aracaju (Sergipe)' },
  '81': { uf: 'PE', estado: 'Pernambuco', macro: 'Nordeste', area: 'Recife' },
  '87': { uf: 'PE', estado: 'Pernambuco', macro: 'Nordeste', area: 'Petrolina' },
  '82': { uf: 'AL', estado: 'Alagoas', macro: 'Nordeste', area: 'Maceió (Alagoas)' },
  '83': { uf: 'PB', estado: 'Paraíba', macro: 'Nordeste', area: 'João Pessoa (Paraíba)' },
  '84': { uf: 'RN', estado: 'Rio Grande do Norte', macro: 'Nordeste', area: 'Natal' },
  '85': { uf: 'CE', estado: 'Ceará', macro: 'Nordeste', area: 'Fortaleza' },
  '88': { uf: 'CE', estado: 'Ceará', macro: 'Nordeste', area: 'Juazeiro do Norte' },
  '86': { uf: 'PI', estado: 'Piauí', macro: 'Nordeste', area: 'Teresina' },
  '89': { uf: 'PI', estado: 'Piauí', macro: 'Nordeste', area: 'Picos' },
  '98': { uf: 'MA', estado: 'Maranhão', macro: 'Nordeste', area: 'São Luís' },
  '99': { uf: 'MA', estado: 'Maranhão', macro: 'Nordeste', area: 'Imperatriz' },
};

/** Modos de agrupamento suportados pela tela. */
const MODES = {
  estado: 'estado',
  macro: 'macro',
  area: 'area',
};

/** Verifica se o DDD informado existe. */
function isValidDdd(ddd) {
  return Object.prototype.hasOwnProperty.call(DDD_MAP, String(ddd));
}

/** Retorna os dados completos de um DDD (ou null). */
function lookupDdd(ddd) {
  return DDD_MAP[String(ddd)] || null;
}

/**
 * Resolve o NOME da região (rótulo do grupo) a partir do DDD e do modo.
 * Modos: 'estado' -> nome do estado, 'macro' -> macrorregião, 'area' -> área do DDD.
 * Retorna null se o DDD não for válido.
 */
function regionLabel(ddd, mode) {
  const info = lookupDdd(ddd);
  if (!info) return null;
  switch (mode) {
    case MODES.macro:
      return info.macro;
    case MODES.area:
      return info.area;
    case MODES.estado:
    default:
      return info.estado;
  }
}

module.exports = { DDD_MAP, MODES, isValidDdd, lookupDdd, regionLabel };
