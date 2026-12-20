/**
 * Helper do canal "API" do agente no n8n (sessão de chat).
 *
 * ARQUIVO PURO (.js, NÃO .pb.js) — carregado via require() DENTRO do handler:
 *   const agent = require(`${__hooks}/_agent-reply.js`);
 *
 * Por que existe (mesma razão dos outros helpers, AGENTS.md §6):
 *  - no JSVM cada handler roda em CONTEXTO ISOLADO: nada declarado no
 *    top-level de um .pb.js é visível dentro do callback (dá
 *    `ReferenceError` em produção);
 *  - helper `.js` puro é carregado com require() e roda/testa fora do PB.
 *
 * O QUE ESTE ARQUIVO FAZ:
 *  - monta o `input` da mensagem no formato do canal "API" do n8n, com o
 *    token do PocketBase ANEXADO ao texto (decisão do produto: o agente
 *    usa esse token pra chamar `GET /agent-context` e ler a planilha do
 *    próprio usuário);
 *  - monta o body do POST (`{ input, conversation? }`);
 *  - extrai da resposta (formato OpenAI Responses) só o TEXTO do agente e
 *    o id da conversa — o payload cru NUNCA é repassado ao cliente, porque
 *    ele pode ecoar o `input` (e o `input` carrega o token).
 *
 * ⚠️ SEGURANÇA: com o token anexado ao texto, ele entra no prompt do LLM e
 * fica no histórico de execução do n8n. Nada aqui loga token, e o
 * `shapeOf()` existe pra diagnosticar formato sem despejar valor.
 *
 * Sintaxe conservadora de propósito (goja): sem spread de objeto, sem
 * optional chaining, sem `for...of`.
 */

/** Rótulo da linha de credencial anexada à mensagem. */
const AUTH_LABEL = 'Authorization:';

/**
 * Monta o `input` do canal "API": a mensagem do usuário + a linha de
 * credencial com o token do PocketBase.
 *
 * @param {*} message texto digitado pelo usuário
 * @param {*} token token de sessão do PocketBase (header Authorization)
 * @returns {string}
 */
function buildAgentInput(message, token) {
  const texto = String(message === undefined || message === null ? '' : message).trim();
  const credencial = String(token === undefined || token === null ? '' : token).trim();
  if (!credencial) return texto;
  return texto + '\n\n' + AUTH_LABEL + ' ' + credencial;
}

/**
 * Body do POST no canal "API" do n8n.
 *
 * `conversation` só vai quando existe — a memória da conversa fica no
 * agente, então o cliente manda só a mensagem nova + o id da conversa.
 *
 * @param {*} message texto digitado pelo usuário
 * @param {*} token token de sessão do PocketBase
 * @param {*} conversation id da conversa (opcional)
 * @returns {{input:string, conversation?:string}}
 */
function buildAgentBody(message, token, conversation) {
  const body = { input: buildAgentInput(message, token) };
  const conversa = String(conversation === undefined || conversation === null ? '' : conversation).trim();
  if (conversa) body.conversation = conversa;
  return body;
}

/**
 * Lê um header sem depender da caixa (o Go canonicaliza `Authorization`,
 * mas o mapa pode chegar com outra capitalização).
 *
 * @param {*} headers mapa de headers da requisição
 * @param {string} nome nome do header
 * @returns {string}
 */
function pickHeader(headers, nome) {
  if (!headers || typeof headers !== 'object') return '';
  const alvo = String(nome || '').toLowerCase();
  for (const chave in headers) {
    if (String(chave).toLowerCase() === alvo) {
      const valor = headers[chave];
      if (valor === undefined || valor === null) return '';
      return String(valor).trim();
    }
  }
  return '';
}

/**
 * Id da conversa na resposta do agente.
 *
 * Aceita `conversation` como string, como `{ id }` (formato do SDK) e os
 * aliases `conversation_id` / `conversationId`.
 *
 * @param {*} data resposta JSON do agente
 * @returns {string}
 */
function extractConversationId(data) {
  if (!data || typeof data !== 'object') return '';

  const conversa = data.conversation;
  if (typeof conversa === 'string' && conversa.trim()) return conversa.trim();
  if (conversa && typeof conversa === 'object') {
    const id = conversa.id;
    if (typeof id === 'string' && id.trim()) return id.trim();
  }

  const aliases = ['conversation_id', 'conversationId'];
  for (let i = 0; i < aliases.length; i++) {
    const valor = data[aliases[i]];
    if (typeof valor === 'string' && valor.trim()) return valor.trim();
  }

  return '';
}

/**
 * Texto da resposta do agente.
 *
 * Ordem de leitura:
 *  1) `output_text` (atalho do SDK OpenAI / alguns gateways);
 *  2) `output[]` → itens `message` → `content[]` → `text`;
 *  3) campos simples (`text`, `reply`, `message`, `answer`).
 *
 * Itens que não são `message` (ex.: `reasoning`) são ignorados.
 *
 * @param {*} data resposta JSON do agente
 * @returns {string} texto, ou '' quando não achou
 */
function extractText(data) {
  if (!data || typeof data !== 'object') return '';

  if (typeof data.output_text === 'string' && data.output_text.trim()) {
    return data.output_text.trim();
  }

  const output = data.output;
  if (Array.isArray(output)) {
    const partes = [];
    for (let i = 0; i < output.length; i++) {
      const item = output[i];
      if (!item || typeof item !== 'object') continue;
      if (item.type && item.type !== 'message') continue;

      const content = item.content;
      if (typeof content === 'string') {
        if (content.trim()) partes.push(content.trim());
        continue;
      }
      if (Array.isArray(content)) {
        for (let j = 0; j < content.length; j++) {
          const parte = content[j];
          if (!parte || typeof parte !== 'object') continue;
          if (typeof parte.text === 'string' && parte.text.trim()) {
            partes.push(parte.text.trim());
          }
        }
      }
    }
    if (partes.length) return partes.join('\n').trim();
  }

  const simples = ['text', 'reply', 'message', 'answer'];
  for (let i = 0; i < simples.length; i++) {
    const valor = data[simples[i]];
    if (typeof valor === 'string' && valor.trim()) return valor.trim();
  }

  return '';
}

/**
 * Resposta do agente já reduzida ao que o app precisa.
 *
 * @param {*} data resposta JSON do agente
 * @returns {{ok:boolean, text:string, conversationId:string}}
 */
function extractReply(data) {
  const text = extractText(data);
  return {
    ok: text !== '',
    text: text,
    conversationId: extractConversationId(data)
  };
}

/**
 * Só as CHAVES de topo da resposta (nunca os valores) — pra log de
 * diagnóstico quando o formato não é o esperado, sem risco de despejar
 * token no log do PocketBase.
 *
 * @param {*} data resposta JSON do agente
 * @returns {string}
 */
function shapeOf(data) {
  if (data === undefined || data === null) return typeof data;
  if (Array.isArray(data)) return 'array[' + data.length + ']';
  if (typeof data !== 'object') return typeof data;
  const chaves = [];
  for (const chave in data) chaves.push(chave);
  return chaves.join(', ');
}

module.exports = {
  AUTH_LABEL: AUTH_LABEL,
  buildAgentInput: buildAgentInput,
  buildAgentBody: buildAgentBody,
  pickHeader: pickHeader,
  extractConversationId: extractConversationId,
  extractText: extractText,
  extractReply: extractReply,
  shapeOf: shapeOf
};
