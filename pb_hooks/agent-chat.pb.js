/// <reference path="../pb_data/types.d.ts" />

/**
 * POST /agent-chat — sessão de chat com o agente do n8n (canal "API").
 *
 * A REGRA do produto (AGENTS.md §6.2): a chamada ao n8n mora no BACKEND.
 * O frontend manda só a mensagem e recebe a resposta pronta — sem conhecer
 * a URL do agente.
 *
 * O canal "API" do agente (antigo "Webhook") fala o formato OpenAI
 * Responses: `POST <url>/responses` com `{ input, conversation? }`. A
 * MEMÓRIA da conversa fica no agente, então o app manda só a mensagem nova
 * + o id da conversa.
 *
 * Body: { "message": "texto...", "conversation": "id-opcional" }
 *   (aceita também `userMessage` / `input` como alias de `message`)
 *
 * Resposta: { success, reply, conversationId }
 *
 * TOKEN: o token de sessão do PocketBase (header Authorization desta
 * requisição) vai ANEXADO AO TEXTO da mensagem, no formato
 *
 *   <mensagem do usuário>
 *
 *   Authorization: <pb-token>
 *
 * pra que o agente possa chamar `GET /agent-context` e ler a planilha do
 * próprio usuário. ⚠️ Com isso o token entra no prompt do LLM e fica no
 * histórico de execução do n8n — decisão do produto, documentada em
 * `n8n/README.md`.
 *
 * Configuração: `N8N_WEBHOOK_AGENT_URL` (URL completa do canal, com o
 * `/responses`) — ver `pb_hooks/_n8n-helper.js`. Sem a variável, 503.
 * Nada de URL hardcoded: o repo é público e a URL do canal é credencial.
 *
 * ⚠️ REGRA DO JSVM: nada de `const`/`let`/`function` no TOP-LEVEL deste
 * arquivo — o handler roda em contexto isolado e NÃO enxerga o top-level
 * (AGENTS.md §6 regra 1). Tudo que o handler usa é declarado DENTRO dele
 * ou vem de um helper `.js` puro via `require()` DENTRO do handler. O
 * teste `tests/pb-hooks-escopo.test.mjs` trava essa regra.
 */

routerAdd('POST', '/agent-chat', (c) => {
  try {
    const n8n = require(`${__hooks}/_n8n-helper.js`);
    const agent = require(`${__hooks}/_agent-reply.js`);

    const auth = c.auth;
    if (!auth || !auth.id) {
      return c.json(401, { error: 'Usuário não autenticado' });
    }

    // A URL do agente é configuração do servidor (env var). Sem ela o
    // fluxo não roda — erro claro em vez de chamar uma URL vazia.
    const wf = n8n.webhookConfig('agent');
    if (!wf.configurado) {
      console.log('[agent-chat] n8n não configurado. Defina ' + wf.env);
      return c.json(503, {
        error: 'Agente indisponível: integração n8n não configurada no servidor',
        message: 'Agente indisponível: integração n8n não configurada no servidor'
      });
    }

    const info = c.requestInfo();
    const body = info.body || {};
    const message = body.message || body.userMessage || body.input;
    if (!message || !String(message).trim()) {
      return c.json(400, { error: "Campo 'message' é obrigatório" });
    }

    // O token vai no TEXTO da mensagem (decisão do produto). Ele NUNCA é
    // logado aqui — nem em caso de erro.
    const token = agent.pickHeader(info.headers, 'authorization');
    if (!token) {
      return c.json(401, { error: 'Token de sessão ausente' });
    }

    const payload = agent.buildAgentBody(String(message), token, body.conversation);

    // Agente com LLM pode demorar mais que o padrão do $http.send (30s).
    const result = n8n.callWebhook(wf.url, payload, 120);
    if (!result.ok) {
      console.log('[agent-chat] Falha no agente (' + n8n.hostOf(wf.url) + '):', result.status);
      const status = result.status >= 400 && result.status < 600 ? result.status : 502;
      return c.json(status, { error: 'Falha ao falar com o agente' });
    }

    const reply = agent.extractReply(result.data);
    if (!reply.ok) {
      console.log('[agent-chat] Resposta sem texto. Chaves:', agent.shapeOf(result.data));
      return c.json(502, { error: 'Resposta do agente em formato inesperado' });
    }

    return c.json(200, {
      success: true,
      reply: reply.text,
      conversationId: reply.conversationId
    });
  } catch (e) {
    console.log('[agent-chat] EXCEÇÃO não tratada:', e && e.message, e && e.stack);
    return c.json(500, { error: 'Erro interno do servidor', detail: e && e.message });
  }
}, $apis.requireAuth());
