/// <reference path="../pb_data/types.d.ts" />

/**
 * Contexto do agente (n8n) montado a partir da planilha do usuário.
 *
 * ARQUIVO PURO (.js, NÃO .pb.js) — carregado via require() DENTRO do handler:
 *   const ctx = require(`${__hooks}/_analyze-context.js`);
 *
 * POR QUE ESTE ARQUIVO EXISTE (e não a função no próprio .pb.js):
 *  - no JSVM do PocketBase cada handler roda em CONTEXTO ISOLADO: o
 *    top-level de um .pb.js NÃO é visível dentro do callback do handler
 *    (AGENTS.md §6 regra 1 e §13). Uma `function`/`const` declarada no topo
 *    do hook só funciona "por acaso" em teste e quebra em produção com
 *    `ReferenceError: X is not defined`;
 *  - helper compartilhado tem que ser .js PURO (AGENTS.md §6 regra 3) —
 *    .pb.js é rejeitado pelo PB com `module is not defined`;
 *  - dentro de um .js puro, o require() funciona normalmente, inclusive
 *    aninhado (helper → helper) e com os globals do JSVM ($app, $os, $http).
 *
 * O QUE É MONTADO AQUI:
 *  - csvDescricaoCategoria: CSV "descricao,categoria" (aspas escapadas) —
 *    referência de descrições pra o agente classificar. É uma AMOSTRA dos
 *    lançamentos mais recentes (limit) — mandar a planilha inteira estouraria
 *    o prompt do agente;
 *  - categorias_unicas:    TODAS as categorias usadas nos lançamentos;
 *  - contas_unicas:         TODAS as contas existentes;
 *  - orcamentosUnicos:      TODAS as datas-chave existentes ("DD/MM/YYYY").
 *
 * As listas saem da PLANILHA INTEIRA, não da amostra: o recorte das "últimas
 * 100" era artefato do Code node do n8n, que recebia os lançamentos já
 * cortados. No backend a leitura é completa.
 *
 * A lista CRUA de lançamentos NÃO sai daqui — só o contexto.
 * É o antigo node "Code in JavaScript" do workflow n8n, movido pro backend.
 */

/**
 * Máximo de lançamentos considerados na montagem do contexto.
 * 0 = todos (sem corte).
 */
const DEFAULT_LIMIT = 100;

/**
 * Monta o CONTEXTO que o agente (n8n) precisa, a partir da planilha do
 * usuário.
 *
 * @param {*} googleInfo registro google_infos do usuário
 * @param {number} limit máximo de lançamentos considerados (0 = todos)
 * @returns {{ok:boolean, status:number, csvDescricaoCategoria:string,
 *            categorias_unicas:Array<string>, contas_unicas:Array<string>,
 *            orcamentosUnicos:Array<string>, error:?string}}
 */
function buildAgentContext(googleInfo, limit) {
  const gsheets = require(`${__hooks}/_google-sheets-helper.js`);
  const domain = require(`${__hooks}/_lancamentos-domain.js`);

  const sheet = gsheets.getLancamentosRows(googleInfo, {});
  if (!sheet.ok) {
    return {
      ok: false,
      status: sheet.status,
      csvDescricaoCategoria: '',
      categorias_unicas: [],
      contas_unicas: [],
      orcamentosUnicos: [],
      error: sheet.error
    };
  }

  const entries = domain.normalizeRows(sheet.rows);
  // mesma ordenação do /get-sheet-entries com sort=original (rowIndex desc)
  const sorted = domain.sortEntries(entries, 'original');

  // O limite (limit) corta só a AMOSTRA do CSV de referência
  // "descricao,categoria". As LISTAS (categorias, contas, datas-chave) saem
  // da planilha INTEIRA — antes elas vinham só das últimas 100, porque era
  // o Code node do n8n que recebia os lançamentos recortados. No backend a
  // leitura é completa, então o agente conhece todas as categorias e contas
  // que o usuário realmente usa.
  const page = limit > 0 ? sorted.slice(0, limit) : sorted;

  // O cálculo puro do contexto mora no domain (buildAgentContext) — é o
  // antigo node "Code in JavaScript" do workflow n8n, movido pra cá.
  const context = domain.buildAgentContext(sorted, page);

  return {
    ok: true,
    status: 200,
    csvDescricaoCategoria: context.csvDescricaoCategoria,
    categorias_unicas: context.categorias_unicas,
    contas_unicas: context.contas_unicas,
    orcamentosUnicos: context.orcamentosUnicos,
    proximoOrcamento: domain.resolveProximoOrcamento(entries),
    error: null
  };
}

/**
 * Normaliza o query param `limit` usado pelos endpoints de análise.
 * Valores inválidos ou negativos usam o limite padrão.
 *
 * @param {*} value
 * @returns {number}
 */
function parseLimit(value) {
  if (value === undefined || value === null || value === '') return DEFAULT_LIMIT;
  const parsed = parseInt(value, 10);
  if (isNaN(parsed) || parsed < 0) return DEFAULT_LIMIT;
  return parsed;
}

/**
 * Monta o mesmo contexto completo enviado pelo fluxo de OCR.
 *
 * Inclui o contexto da planilha e os dados completos da aba Categorias.
 *
 * @param {*} googleInfo registro google_infos do usuário
 * @param {number} limit máximo de lançamentos considerados na amostra
 * @returns {object}
 */
function buildUploadAgentPayload(googleInfo, limit) {
  const gsheets = require(`${__hooks}/_google-sheets-helper.js`);
  const context = buildAgentContext(googleInfo, limit);
  if (!context.ok) return context;

  const catResult = gsheets.getCategoriasCompletas(googleInfo, {});
  const categoriasCompletas = catResult.ok ? catResult.categorias : [];

  return {
    ok: true,
    status: 200,
    csvDescricaoCategoria: context.csvDescricaoCategoria,
    categorias_unicas: context.categorias_unicas,
    contas_unicas: context.contas_unicas,
    orcamentosUnicos: context.orcamentosUnicos,
    proximoOrcamento: context.proximoOrcamento,
    categories: categoriasCompletas.map(function (categoria) {
      return categoria.categoria;
    }),
    categoriasCompletas: categoriasCompletas,
    error: null
  };
}

module.exports = {
  DEFAULT_LIMIT: DEFAULT_LIMIT,
  buildAgentContext: buildAgentContext,
  parseLimit: parseLimit,
  buildUploadAgentPayload: buildUploadAgentPayload
};
