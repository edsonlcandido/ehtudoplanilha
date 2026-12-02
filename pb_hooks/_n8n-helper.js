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
 *  - qualquer frontend novo (web, PWA, app nativo) reaproveita o mesmo
 *    endpoint sem duplicar lógica.
 *
 * Variáveis de ambiente:
 *   N8N_WEBHOOK_BASE_URL   base dos webhooks, já com o prefixo de versão
 *                          ex.: https://n8n.exemplo.com/webhook/v1
 *                          (o sufixo do fluxo é acrescentado automaticamente)
 *   N8N_WEBHOOK_OCR_URL    URL COMPLETA do fluxo de OCR  (tem prioridade)
 *   N8N_WEBHOOK_CHAT_URL   URL COMPLETA do fluxo de chat (tem prioridade)
 *
 * Ordem de resolução do fluxo:
 *   1) N8N_WEBHOOK_<TIPO>_URL  (URL completa, vence tudo)
 *   2) N8N_WEBHOOK_BASE_URL + <path do fluxo>
 *   3) nada -> fluxo marcado como NÃO configurado (o hook responde 503)
 *
 * No Easypanel as variáveis são do serviço (container do PocketBase).
 * Em dev local, no arquivo `.env` na raiz do repo (gitignored).
 */

// Sufixo (path) de cada fluxo no n8n — o que vem DEPOIS da base.
const PATH_OCR = 'planilha-eh-tudo-analise-upload';
const PATH_CHAT = 'planilha-eh-tudo-analise-chat';

// Tipos de fluxo aceitos: 'upload' (OCR) e 'chat' (texto natural).
const TIPOS = {
  upload: { path: PATH_OCR, env: 'N8N_WEBHOOK_OCR_URL' },
  chat: { path: PATH_CHAT, env: 'N8N_WEBHOOK_CHAT_URL' }
};

const ENV_BASE = 'N8N_WEBHOOK_BASE_URL';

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
 * Junta a base com o path do fluxo, normalizando as barras.
 *
 * @param {string} base
 * @param {string} path
 * @returns {string}
 */
function joinUrl(base, path) {
  const b = String(base || '').replace(/\/+$/, '');
  const p = String(path || '').replace(/^\/+/, '');
  if (!b || !p) return '';
  return b + '/' + p;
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
  const lerTrim = (nome) => {
    const valor = ler(nome);
    return valor ? String(valor).trim() : '';
  };

  const especifica = lerTrim(nomeEnv);
  if (especifica) {
    return {
      tipo: tipo,
      url: especifica,
      configurado: true,
      origem: nomeEnv,
      env: nomeEnv
    };
  }

  const base = lerTrim(ENV_BASE);
  if (base) {
    return {
      tipo: tipo,
      url: joinUrl(base, cfg.path),
      configurado: true,
      origem: ENV_BASE,
      env: nomeEnv
    };
  }

  return {
    tipo: tipo,
    url: '',
    configurado: false,
    origem: '',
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
  PATH_OCR: PATH_OCR,
  PATH_CHAT: PATH_CHAT,
  ENV_BASE: ENV_BASE,
  resolveWebhookConfig: resolveWebhookConfig,
  webhookConfig: webhookConfig,
  webhookUrl: webhookUrl,
  isConfigured: isConfigured,
  callWebhook: callWebhook
};
