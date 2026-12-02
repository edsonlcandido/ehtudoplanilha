/// <reference path="../pb_data/types.d.ts" />

/**
 * Endpoints que chamam a fórmula do n8n para análise de lançamentos.
 *
 * A REGRA do produto: a chamada ao n8n mora no BACKEND. O frontend
 * (dashboard web, PWA ou app nativo) só manda o que é da tela e recebe o
 * resultado pronto — sem duplicar lógica e sem conhecer a URL do n8n.
 *
 * O contexto (lançamentos e categorias da planilha do usuário) é montado
 * AQUI, usando o token Google do próprio usuário — o frontend não precisa
 * baixar a planilha.
 *
 * Endpoints:
 *   - POST /analyze-upload   OCR de comprovante (imagem) -> webhook .../analise-upload
 *   - POST /analyze-chat     Texto natural              -> webhook .../analise-chat
 *
 * Body:
 *   /analyze-upload: { "upload-uri": "https://...", "record-id": "..." }
 *   /analyze-chat:   { "userMessage": "texto..." }
 *
 * Query (ambos): limit (int, default 100; 0 = todos os lançamentos)
 *
 * Resposta: repassa o JSON do n8n como veio (o frontend sabe ler array,
 * { cartoes: [] } ou { data: [] }).
 *
 * Helpers:
 *   - _n8n-helper.js          (URL do webhook + POST)
 *   - _google-sheets-helper.js (leitura da planilha + cache)
 *   - _lancamentos-domain.js   (normalização dos lançamentos)
 */

const DEFAULT_LIMIT = 100;

/**
 * Monta o contexto da planilha (mesmo formato que o /get-sheet-entries
 * devolvia ao frontend): lançamentos serializados + categorias.
 *
 * @param {*} googleInfo registro google_infos do usuário
 * @param {number} limit máximo de lançamentos (0 = todos)
 * @returns {{ok:boolean, status:number, entries:Array<object>,
 *            categories:Array<string>, categoriasCompletas:Array<object>, error:?string}}
 */
function buildContext(googleInfo, limit) {
  const gsheets = require(`${__hooks}/_google-sheets-helper.js`);
  const domain = require(`${__hooks}/_lancamentos-domain.js`);

  const sheet = gsheets.getLancamentosRows(googleInfo, {});
  if (!sheet.ok) {
    return {
      ok: false,
      status: sheet.status,
      entries: [],
      categories: [],
      categoriasCompletas: [],
      error: sheet.error
    };
  }

  const entries = domain.normalizeRows(sheet.rows);
  // mesma ordenação do /get-sheet-entries com sort=original (rowIndex desc)
  const sorted = domain.sortEntries(entries, 'original');
  const page = limit > 0 ? sorted.slice(0, limit) : sorted;

  const catResult = gsheets.getCategoriasCompletas(googleInfo, {});
  const categoriasCompletas = catResult.ok ? catResult.categorias : [];

  return {
    ok: true,
    status: 200,
    entries: page.map(domain.serializeEntry),
    categories: categoriasCompletas.map(function (c) { return c.categoria; }),
    categoriasCompletas: categoriasCompletas,
    error: null
  };
}

/**
 * POST /analyze-upload — OCR de comprovante.
 *
 * Body: { "upload-uri": "https://...", "record-id": "..." }
 */
routerAdd('POST', '/analyze-upload', (c) => {
  try {
    const n8n = require(`${__hooks}/_n8n-helper.js`);
    const gsheets = require(`${__hooks}/_google-sheets-helper.js`);

    const auth = c.auth;
    if (!auth || !auth.id) {
      return c.json(401, { error: 'Usuário não autenticado' });
    }

    const body = c.requestInfo().body || {};
    const uploadUri = body['upload-uri'] || body.uploadUri;
    if (!uploadUri) {
      return c.json(400, { error: "Campo 'upload-uri' é obrigatório" });
    }

    const recordId = body['record-id'] || body.recordId || '';

    const googleInfo = gsheets.getGoogleInfo(auth.id);
    if (!googleInfo) {
      return c.json(404, { error: 'Informações do Google não encontradas. Execute a autorização OAuth.' });
    }

    const query = c.requestInfo().query || {};
    let limit = DEFAULT_LIMIT;
    if (query.limit !== undefined) {
      const parsed = parseInt(query.limit, 10);
      if (!isNaN(parsed) && parsed >= 0) limit = parsed;
    }

    const context = buildContext(googleInfo, limit);
    if (!context.ok) {
      const status = context.status >= 400 && context.status < 600 ? context.status : 500;
      return c.json(status, { error: 'Erro ao buscar dados da planilha' });
    }

    // Payload idêntico ao que o frontend mandava direto pro n8n
    const payload = {
      'upload-uri': uploadUri,
      'record-id': recordId,
      'entries': context.entries,
      'categories': context.categories,
      'categoriasCompletas': context.categoriasCompletas
    };

    const result = n8n.callWebhook(n8n.webhookUrl('upload'), payload);
    if (!result.ok) {
      console.log('[analyze-upload] Falha no webhook:', result.status, result.error);
      const status = result.status >= 400 && result.status < 600 ? result.status : 502;
      return c.json(status, { error: 'Falha ao analisar o documento' });
    }

    return c.json(200, result.data);
  } catch (e) {
    console.log('[analyze-upload] EXCEÇÃO não tratada:', e && e.message, e && e.stack);
    return c.json(500, { error: 'Erro interno do servidor', detail: e && e.message });
  }
}, $apis.requireAuth());

/**
 * POST /analyze-chat — texto natural ("crie um lançamento de 50 reais no
 * mercado").
 *
 * Body: { "userMessage": "..." }
 */
routerAdd('POST', '/analyze-chat', (c) => {
  try {
    const n8n = require(`${__hooks}/_n8n-helper.js`);
    const gsheets = require(`${__hooks}/_google-sheets-helper.js`);

    const auth = c.auth;
    if (!auth || !auth.id) {
      return c.json(401, { error: 'Usuário não autenticado' });
    }

    const body = c.requestInfo().body || {};
    const userMessage = body.userMessage || body.message || body['user-message'];
    if (!userMessage || !String(userMessage).trim()) {
      return c.json(400, { error: "Campo 'userMessage' é obrigatório" });
    }

    const googleInfo = gsheets.getGoogleInfo(auth.id);
    if (!googleInfo) {
      return c.json(404, { error: 'Informações do Google não encontradas. Execute a autorização OAuth.' });
    }

    const query = c.requestInfo().query || {};
    let limit = DEFAULT_LIMIT;
    if (query.limit !== undefined) {
      const parsed = parseInt(query.limit, 10);
      if (!isNaN(parsed) && parsed >= 0) limit = parsed;
    }

    const context = buildContext(googleInfo, limit);
    if (!context.ok) {
      const status = context.status >= 400 && context.status < 600 ? context.status : 500;
      return c.json(status, { error: 'Erro ao buscar dados da planilha' });
    }

    // Payload idêntico ao que o frontend mandava direto pro n8n
    const payload = {
      userMessage: String(userMessage),
      entries: context.entries,
      categories: context.categories
    };

    const result = n8n.callWebhook(n8n.webhookUrl('chat'), payload);
    if (!result.ok) {
      console.log('[analyze-chat] Falha no webhook:', result.status, result.error);
      const status = result.status >= 400 && result.status < 600 ? result.status : 502;
      return c.json(status, { error: 'Falha ao analisar a mensagem' });
    }

    return c.json(200, result.data);
  } catch (e) {
    console.log('[analyze-chat] EXCEÇÃO não tratada:', e && e.message, e && e.stack);
    return c.json(500, { error: 'Erro interno do servidor', detail: e && e.message });
  }
}, $apis.requireAuth());
