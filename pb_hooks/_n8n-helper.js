/// <reference path="../pb_data/types.d.ts" />

/**
 * Helper do webhook n8n (análise de lançamentos).
 *
 * ARQUIVO PURO (.js, NÃO .pb.js) — carregado via require() DENTRO do handler:
 *   const n8n = require(`${__hooks}/_n8n-helper.js`);
 *
 * Por que existe:
 *  - a URL do n8n é configuração do BACKEND (env), não do frontend;
 *  - o payload montado aqui é o MESMO que o frontend mandava antes
 *    (mesmas chaves), então a fórmula do n8n não precisa mudar;
 *  - qualquer frontend novo (web, PWA, app nativo) reaproveita o mesmo
 *    endpoint sem duplicar lógica.
 *
 * Variáveis de ambiente (opcionais — tem fallback hardcoded):
 *   N8N_WEBHOOK_OCR_URL   -> webhook de análise de imagem (OCR)
 *   N8N_WEBHOOK_CHAT_URL  -> webhook de análise de texto natural
 */

const DEFAULT_WEBHOOK_OCR =
  'https://ehtudo-n8n-2.pfdgdz.easypanel.host/webhook/v1/planilha-eh-tudo-analise-upload';

const DEFAULT_WEBHOOK_CHAT =
  'https://ehtudo-n8n-2.pfdgdz.easypanel.host/webhook/v1/planilha-eh-tudo-analise-chat';

/**
 * URL do webhook conforme o tipo ('upload' | 'chat').
 * Env wins; senão usa o fallback.
 *
 * @param {string} tipo
 * @returns {string}
 */
function webhookUrl(tipo) {
  if (tipo === 'chat') {
    return $os.getenv('N8N_WEBHOOK_CHAT_URL') || DEFAULT_WEBHOOK_CHAT;
  }
  return $os.getenv('N8N_WEBHOOK_OCR_URL') || DEFAULT_WEBHOOK_OCR;
}

/**
 * POST JSON no webhook.
 *
 * @param {string} url
 * @param {object} body
 * @returns {{ok:boolean, status:number, data:any, error:?string}}
 */
function callWebhook(url, body) {
  const response = $http.send({
    url: url,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  const ok = response.statusCode >= 200 && response.statusCode < 300;

  let data = null;
  try {
    data = response.json !== undefined ? response.json : null;
  } catch (e) {
    data = null;
  }

  return {
    ok: ok,
    status: response.statusCode,
    data: ok ? data : null,
    error: ok ? null : (response.raw || ('HTTP ' + response.statusCode))
  };
}

module.exports = {
  DEFAULT_WEBHOOK_OCR: DEFAULT_WEBHOOK_OCR,
  DEFAULT_WEBHOOK_CHAT: DEFAULT_WEBHOOK_CHAT,
  webhookUrl: webhookUrl,
  callWebhook: callWebhook
};
