/// <reference path="../pb_data/types.d.ts" />

/**
 * Endpoints que chamam a fórmula do n8n para análise de lançamentos.
 *
 * A REGRA do produto: a chamada ao n8n mora no BACKEND. O frontend
 * (dashboard web, PWA ou app nativo) só manda o que é da tela e recebe o
 * resultado pronto — sem duplicar lógica e sem conhecer a URL do n8n.
 *
 * O CONTEXTO que o agente precisa também é montado AQUI (o antigo "Code"
 * node do n8n virou este helper): o backend lê a planilha do próprio
 * usuário e manda pro n8n só o contexto, não a lista crua de lançamentos.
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
 * Configuração (variáveis de ambiente — ver `pb_hooks/_n8n-helper.js`):
 *   N8N_WEBHOOK_OCR_URL    URL completa do fluxo de OCR  (ex.: https://n8n.exemplo.com/webhook/v1/planilha-eh-tudo-analise-upload)
 *   N8N_WEBHOOK_CHAT_URL   URL completa do fluxo de chat (ex.: https://n8n.exemplo.com/webhook/v1/planilha-eh-tudo-analise-chat)
 * Cada fluxo tem a sua URL — os agentes podem rodar em servidores diferentes.
 * Sem a variável do fluxo, ele responde 503 (nada de URL hardcoded no repo).
 *
 * Payload enviado ao n8n (contexto que o agente usa):
 *   - csvDescricaoCategoria: CSV "descricao,categoria" (referência de descrições)
 *   - categorias_unicas:    categorias usadas nos lançamentos
 *   - contas_unicas:         contas existentes
 *   - orcamentosUnicos:      datas-chave existentes ("DD/MM/YYYY")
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
 * Monta o CONTEXTO que o agente (n8n) precisa, a partir da planilha do
 * usuário. É o mesmo cálculo do antigo "Code in JavaScript" do workflow n8n
 * (movido para o backend).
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
  const page = limit > 0 ? sorted.slice(0, limit) : sorted;

  // O cálculo puro do contexto mora no domain (buildAgentContext) — é o
  // antigo node "Code in JavaScript" do workflow n8n, movido pra cá.
  const context = domain.buildAgentContext(page);

  return {
    ok: true,
    status: 200,
    csvDescricaoCategoria: context.csvDescricaoCategoria,
    categorias_unicas: context.categorias_unicas,
    contas_unicas: context.contas_unicas,
    orcamentosUnicos: context.orcamentosUnicos,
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

    // A URL do n8n é configuração do servidor (env var). Se não estiver
    // configurada, o fluxo não pode rodar — erro claro em vez de tentar
    // chamar uma URL vazia.
    const wf = n8n.webhookConfig('upload');
    if (!wf.configurado) {
      console.log('[analyze-upload] n8n não configurado. Defina ' + wf.env);
      return c.json(503, {
        error: 'Análise por IA indisponível: integração n8n não configurada no servidor',
        message: 'Análise por IA indisponível: integração n8n não configurada no servidor'
      });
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

    const context = buildAgentContext(googleInfo, limit);
    if (!context.ok) {
      const status = context.status >= 400 && context.status < 600 ? context.status : 500;
      return c.json(status, { error: 'Erro ao buscar dados da planilha' });
    }

    // Categorias da ABA "Categorias" (com tipo e orçamento) — o agente pode
    // usar pra validar a categoria escolhida.
    const catResult = gsheets.getCategoriasCompletas(googleInfo, {});
    const categoriasCompletas = catResult.ok ? catResult.categorias : [];

    const payload = {
      'upload-uri': uploadUri,
      'record-id': recordId,
      'csvDescricaoCategoria': context.csvDescricaoCategoria,
      'categorias_unicas': context.categorias_unicas,
      'contas_unicas': context.contas_unicas,
      'orcamentosUnicos': context.orcamentosUnicos,
      'categories': categoriasCompletas.map(function (c) { return c.categoria; }),
      'categoriasCompletas': categoriasCompletas
    };

    const result = n8n.callWebhook(wf.url, payload);
    if (!result.ok) {
      console.log('[analyze-upload] Falha no webhook (' + n8n.hostOf(wf.url) + '):', result.status, result.error);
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

    // A URL do n8n é configuração do servidor (env var). Se não estiver
    // configurada, o fluxo não pode rodar — erro claro em vez de tentar
    // chamar uma URL vazia.
    const wf = n8n.webhookConfig('chat');
    if (!wf.configurado) {
      console.log('[analyze-chat] n8n não configurado. Defina ' + wf.env);
      return c.json(503, {
        error: 'Análise por IA indisponível: integração n8n não configurada no servidor',
        message: 'Análise por IA indisponível: integração n8n não configurada no servidor'
      });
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

    const context = buildAgentContext(googleInfo, limit);
    if (!context.ok) {
      const status = context.status >= 400 && context.status < 600 ? context.status : 500;
      return c.json(status, { error: 'Erro ao buscar dados da planilha' });
    }

    // Só o contexto que o agente precisa — a lista crua de lançamentos NÃO
    // vai mais pelo wire.
    const payload = {
      userMessage: String(userMessage),
      csvDescricaoCategoria: context.csvDescricaoCategoria,
      categorias_unicas: context.categorias_unicas,
      contas_unicas: context.contas_unicas,
      orcamentosUnicos: context.orcamentosUnicos
    };

    const result = n8n.callWebhook(wf.url, payload);
    if (!result.ok) {
      console.log('[analyze-chat] Falha no webhook (' + n8n.hostOf(wf.url) + '):', result.status, result.error);
      const status = result.status >= 400 && result.status < 600 ? result.status : 502;
      return c.json(status, { error: 'Falha ao analisar a mensagem' });
    }

    return c.json(200, result.data);
  } catch (e) {
    console.log('[analyze-chat] EXCEÇÃO não tratada:', e && e.message, e && e.stack);
    return c.json(500, { error: 'Erro interno do servidor', detail: e && e.message });
  }
}, $apis.requireAuth());
