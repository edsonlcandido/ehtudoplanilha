/// <reference path="../pb_data/types.d.ts" />

/**
 * Helper do webhook n8n (análise de lançamentos).
 *
 * ARQUIVO PURO (.js, NÃO .pb.js) — carregado via require() DENTRO do handler:
 *   const n8n = require(`${__hooks}/_n8n-helper.js`);
 *
 * Por que existe:
 *  - a URL do n8n é configuração do BACKEND (variável de ambiente), nunca do
 *    frontend — nenhum app precisa conhecer a URL do agente;
 *  - o repo é PÚBLICO: não existe URL hardcoded aqui. Quem clona o repo não
 *    leva a URL do webhook junto;
 *  - cada fluxo tem a SUA URL COMPLETA, porque cada agente pode rodar num
 *    servidor diferente (o OCR num host, o chat noutro);
 *  - qualquer frontend novo (web, PWA, app nativo) reaproveita o mesmo
 *    endpoint sem duplicar lógica.
 *
 * Variáveis de ambiente (uma URL COMPLETA por fluxo):
 *   N8N_WEBHOOK_OCR_URL    URL do fluxo de OCR  (comprovante/imagem)
 *   N8N_WEBHOOK_CHAT_URL   URL do fluxo de chat (texto natural)
 *   N8N_WEBHOOK_AGENT_URL  URL do canal "API" do agente (sessão de chat,
 *                          formato OpenAI Responses — termina em /responses)
 *
 * Não existe base compartilhada: os fluxos são independentes.
 * Sem a variável do fluxo, aquele fluxo não roda — o hook responde 503.
 *
 * No Easypanel as variáveis são do serviço (container do PocketBase).
 * Em dev local, no arquivo `.env` na raiz do repo (gitignored).
 */

// Tipos de fluxo aceitos: 'upload' (OCR), 'chat' (texto natural) e 'agent'
// (canal "API" do agente — sessão de chat com memória).
// Cada um aponta pra SUA variável de ambiente — a URL é completa e pode
// apontar pra qualquer servidor.
const TIPOS = {
  upload: { env: 'N8N_WEBHOOK_OCR_URL' },
  chat: { env: 'N8N_WEBHOOK_CHAT_URL' },
  agent: { env: 'N8N_WEBHOOK_AGENT_URL' }
};

/**
 * Lê uma variável de ambiente (trim). Fora do PocketBase (testes) devolve ''.
 *
 * @param {string} nome
 * @returns {string}
 */
function env(nome) {
  try {
    const valor = $os.getenv(nome);
    return valor ? String(valor).trim() : '';
  } catch (e) {
    return '';
  }
}

/**
 * Resolve a configuração de um fluxo a partir de um leitor de env.
 * FUNÇÃO PURA (o env entra por parâmetro) — testável fora do PocketBase.
 *
 * @param {string} tipo 'upload' | 'chat'
 * @param {function(string):string} lerEnv
 * @returns {{tipo:string, url:string, configurado:boolean, origem:string, env:string}}
 */
function resolveWebhookConfig(tipo, lerEnv) {
  const cfg = TIPOS[tipo] || TIPOS.upload;
  const nomeEnv = cfg.env;
  const ler = typeof lerEnv === 'function' ? lerEnv : env;

  // o trim acontece aqui (e não só no $os.getenv) pra validação ser a mesma
  // com qualquer leitor de env
  const valor = ler(nomeEnv);
  const url = valor ? String(valor).trim() : '';

  return {
    tipo: tipo,
    url: url,
    configurado: url !== '',
    origem: url ? nomeEnv : '',
    env: nomeEnv
  };
}

/**
 * Configuração de um fluxo (tipo + URL resolvida + de onde veio).
 *
 * @param {string} tipo 'upload' | 'chat'
 * @returns {{tipo:string, url:string, configurado:boolean, origem:string, env:string}}
 */
function webhookConfig(tipo) {
  return resolveWebhookConfig(tipo, env);
}

/**
 * URL do webhook conforme o tipo ('upload' | 'chat').
 * String vazia quando o fluxo não está configurado.
 *
 * @param {string} tipo
 * @returns {string}
 */
function webhookUrl(tipo) {
  return webhookConfig(tipo).url;
}

/**
 * O fluxo está configurado (env var presente)?
 *
 * @param {string} tipo
 * @returns {boolean}
 */
function isConfigured(tipo) {
  return webhookConfig(tipo).configurado;
}

/**
 * Só o host da URL (sem o path) — pra log de diagnóstico sem expor a
 * URL completa do webhook.
 *
 * @param {string} url
 * @returns {string}
 */
function hostOf(url) {
  const match = String(url || '').match(/^https?:\/\/([^/]+)/i);
  return match ? match[1] : '';
}

/**
 * POST JSON no webhook.
 *
 * @param {string} url
 * @param {object} body
 * @param {number} [timeout] segundos (padrão do $http.send quando ausente).
 *   O canal do agente usa 120s: um LLM com tools pode passar dos 30s.
 * @returns {{ok:boolean, status:number, data:any, error:?string}}
 */
function callWebhook(url, body, timeout) {
  const opcoes = {
    url: url,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  };
  if (typeof timeout === 'number' && timeout > 0) opcoes.timeout = timeout;

  const response = $http.send(opcoes);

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
  resolveWebhookConfig: resolveWebhookConfig,
  webhookConfig: webhookConfig,
  webhookUrl: webhookUrl,
  isConfigured: isConfigured,
  hostOf: hostOf,
  callWebhook: callWebhook
};
