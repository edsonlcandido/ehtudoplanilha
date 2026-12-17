/**
 * Teste do canal "API" do agente no n8n (pb_hooks/_agent-reply.js +
 * pb_hooks/agent-chat.pb.js).
 *
 *   node tests/agent-chat.test.mjs
 *
 * O helper é um .js puro (carregado via require() dentro do hook), então a
 * montagem da mensagem e a leitura da resposta rodam fora do PocketBase.
 *
 * Regras que este arquivo trava:
 *   1) o token do PocketBase vai ANEXADO AO TEXTO da mensagem, no formato
 *      "<mensagem>\n\nAuthorization: <token>" (é assim que o agente lê a
 *      planilha do usuário via GET /agent-context);
 *   2) `conversation` só vai no body quando existe (a memória fica no
 *      agente);
 *   3) da resposta do agente sai SÓ o texto + o id da conversa — o payload
 *      cru não é repassado (ele pode ecoar o `input`, que carrega o token);
 *   4) o token nunca aparece em log nem na resposta do hook;
 *   5) o hook é autenticado, usa require() DENTRO do handler e não tem URL
 *      do n8n hardcoded (o repo é público).
 */

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.join(__dirname, '..');

const agent = require(path.join(raiz, 'pb_hooks/_agent-reply.js'));
const n8n = require(path.join(raiz, 'pb_hooks/_n8n-helper.js'));

let passed = 0;
function check(nome, fn) {
  try {
    fn();
    console.log('  ok  ' + nome);
    passed++;
  } catch (e) {
    console.log('  FAIL ' + nome);
    console.log('       ' + (e && e.message));
    process.exitCode = 1;
  }
}

const TOKEN = 'pb-token-de-exemplo';

function envDe(vars) {
  return (nome) => (vars && Object.prototype.hasOwnProperty.call(vars, nome) ? vars[nome] : '');
}

// ============================================================================
// MONTAGEM DA MENSAGEM (input)
// ============================================================================

check('o token vai anexado ao texto, no formato "Authorization: <token>"', () => {
  const input = agent.buildAgentInput('quanto gastei em mercado?', TOKEN);
  assert.equal(input, 'quanto gastei em mercado?\n\nAuthorization: ' + TOKEN);
  assert.ok(input.startsWith('quanto gastei em mercado?'));
  assert.ok(input.endsWith('Authorization: ' + TOKEN));
});

check('mensagem e token são normalizados (trim)', () => {
  const input = agent.buildAgentInput('  oi  ', '  ' + TOKEN + '  ');
  assert.equal(input, 'oi\n\nAuthorization: ' + TOKEN);
});

check('sem token, o input é só a mensagem (não inventa linha vazia)', () => {
  assert.equal(agent.buildAgentInput('oi', ''), 'oi');
  assert.equal(agent.buildAgentInput('oi', null), 'oi');
  assert.equal(agent.buildAgentInput('oi', undefined), 'oi');
});

check('buildAgentBody monta { input } sem conversation na 1ª mensagem', () => {
  const body = agent.buildAgentBody('oi', TOKEN, '');
  assert.deepEqual(Object.keys(body), ['input']);
  assert.equal(body.input, 'oi\n\nAuthorization: ' + TOKEN);
});

check('buildAgentBody manda o id da conversa quando existe', () => {
  const body = agent.buildAgentBody('e agora?', TOKEN, 'conv_123');
  assert.deepEqual(Object.keys(body), ['input', 'conversation']);
  assert.equal(body.conversation, 'conv_123');
});

check('conversation em branco/null não vira campo no body', () => {
  assert.equal('conversation' in agent.buildAgentBody('oi', TOKEN, '   '), false);
  assert.equal('conversation' in agent.buildAgentBody('oi', TOKEN, null), false);
  assert.equal('conversation' in agent.buildAgentBody('oi', TOKEN, undefined), false);
});

// ============================================================================
// HEADER
// ============================================================================

check('pickHeader acha o Authorization independente da caixa', () => {
  assert.equal(agent.pickHeader({ Authorization: TOKEN }, 'authorization'), TOKEN);
  assert.equal(agent.pickHeader({ authorization: TOKEN }, 'Authorization'), TOKEN);
  assert.equal(agent.pickHeader({ AUTHORIZATION: ' ' + TOKEN + ' ' }, 'authorization'), TOKEN);
});

check('pickHeader devolve vazio quando não existe', () => {
  assert.equal(agent.pickHeader({ 'content-type': 'application/json' }, 'authorization'), '');
  assert.equal(agent.pickHeader(null, 'authorization'), '');
  assert.equal(agent.pickHeader(undefined, 'authorization'), '');
});

// ============================================================================
// LEITURA DA RESPOSTA DO AGENTE (formato OpenAI Responses)
// ============================================================================

check('lê output_text (atalho do SDK)', () => {
  assert.equal(agent.extractText({ output_text: '  oi  ' }), 'oi');
});

check('lê output[].content[].text (formato cru do Responses)', () => {
  const data = {
    id: 'resp_1',
    output: [
      {
        type: 'message',
        role: 'assistant',
        content: [{ type: 'output_text', text: 'Você gastou R$ 150 no mercado.' }]
      }
    ]
  };
  assert.equal(agent.extractText(data), 'Você gastou R$ 150 no mercado.');
});

check('junta várias partes de texto com quebra de linha', () => {
  const data = {
    output: [
      { type: 'message', content: [{ type: 'output_text', text: 'linha 1' }, { type: 'output_text', text: 'linha 2' }] }
    ]
  };
  assert.equal(agent.extractText(data), 'linha 1\nlinha 2');
});

check('ignora itens que não são message (ex.: reasoning)', () => {
  const data = {
    output: [
      { type: 'reasoning', content: [{ type: 'output_text', text: 'pensando...' }] },
      { type: 'message', content: [{ type: 'output_text', text: 'resposta' }] }
    ]
  };
  assert.equal(agent.extractText(data), 'resposta');
});

check('aceita content como string', () => {
  assert.equal(agent.extractText({ output: [{ type: 'message', content: 'texto solto' }] }), 'texto solto');
});

check('cai pra campos simples quando não há output', () => {
  assert.equal(agent.extractText({ text: 'a' }), 'a');
  assert.equal(agent.extractText({ reply: 'b' }), 'b');
  assert.equal(agent.extractText({ message: 'c' }), 'c');
  assert.equal(agent.extractText({ answer: 'd' }), 'd');
});

check('sem texto reconhecível devolve string vazia', () => {
  assert.equal(agent.extractText({ output: [] }), '');
  assert.equal(agent.extractText({ output: [{ type: 'reasoning' }] }), '');
  assert.equal(agent.extractText({}), '');
  assert.equal(agent.extractText(null), '');
  assert.equal(agent.extractText('texto cru'), '');
});

check('lê o id da conversa como string, como { id } e nos aliases', () => {
  assert.equal(agent.extractConversationId({ conversation: 'conv_1' }), 'conv_1');
  assert.equal(agent.extractConversationId({ conversation: { id: 'conv_2' } }), 'conv_2');
  assert.equal(agent.extractConversationId({ conversation_id: 'conv_3' }), 'conv_3');
  assert.equal(agent.extractConversationId({ conversationId: 'conv_4' }), 'conv_4');
  assert.equal(agent.extractConversationId({}), '');
  assert.equal(agent.extractConversationId(null), '');
});

check('extractReply devolve texto + conversa e sinaliza quando não achou texto', () => {
  const ok = agent.extractReply({
    conversation: { id: 'conv_9' },
    output: [{ type: 'message', content: [{ type: 'output_text', text: 'pronto' }] }]
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.text, 'pronto');
  assert.equal(ok.conversationId, 'conv_9');

  const semTexto = agent.extractReply({ conversation: { id: 'conv_9' }, output: [] });
  assert.equal(semTexto.ok, false);
  assert.equal(semTexto.text, '');
  assert.equal(semTexto.conversationId, 'conv_9');
});

check('shapeOf lista só as chaves (nunca os valores)', () => {
  assert.equal(agent.shapeOf({ a: 'segredo', b: 1 }), 'a, b');
  assert.equal(agent.shapeOf([1, 2, 3]), 'array[3]');
  assert.equal(agent.shapeOf(null), 'object');
  assert.equal(agent.shapeOf('texto'), 'string');
});

// ============================================================================
// FLUXO DO AGENTE NO HELPER DO n8n
// ============================================================================

check('o fluxo do agente tem a SUA env var (URL completa)', () => {
  const URL_AGENTE = 'https://n8n.exemplo.com/agent-webhook/abc123/responses';
  const cfg = n8n.resolveWebhookConfig('agent', envDe({ N8N_WEBHOOK_AGENT_URL: URL_AGENTE }));
  assert.equal(cfg.configurado, true);
  assert.equal(cfg.url, URL_AGENTE);
  assert.equal(cfg.env, 'N8N_WEBHOOK_AGENT_URL');
});

check('sem a env var do agente, só ele fica indisponível (503)', () => {
  const vars = {
    N8N_WEBHOOK_OCR_URL: 'https://n8n.exemplo.com/webhook/v1/ocr',
    N8N_WEBHOOK_CHAT_URL: 'https://n8n.exemplo.com/webhook/v1/chat'
  };
  assert.equal(n8n.resolveWebhookConfig('agent', envDe(vars)).configurado, false);
  assert.equal(n8n.resolveWebhookConfig('upload', envDe(vars)).configurado, true);
  assert.equal(n8n.resolveWebhookConfig('chat', envDe(vars)).configurado, true);
});

// ============================================================================
// O HOOK (checagens estáticas)
// ============================================================================

const hook = fs.readFileSync(path.join(raiz, 'pb_hooks/agent-chat.pb.js'), 'utf8');

check('agent-chat.pb.js: existe POST /agent-chat autenticado', () => {
  assert.match(hook, /routerAdd\('POST', '\/agent-chat'/);
  assert.match(hook, /routerAdd\('POST', '\/agent-chat'[\s\S]*?\$apis\.requireAuth\(\)\);/);
});

check('agent-chat.pb.js: os helpers vêm via require() DENTRO do handler', () => {
  assert.match(hook, /require\(`\$\{__hooks\}\/_n8n-helper\.js`\)/);
  assert.match(hook, /require\(`\$\{__hooks\}\/_agent-reply\.js`\)/);
});

check('agent-chat.pb.js: usa o fluxo "agent" e o helper de resposta', () => {
  assert.match(hook, /webhookConfig\('agent'\)/);
  assert.match(hook, /buildAgentBody\(/);
  assert.match(hook, /extractReply\(/);
});

check('agent-chat.pb.js: o token NUNCA aparece em log', () => {
  const logs = hook.split('\n').filter((linha) => linha.includes('console.log'));
  assert.ok(logs.length > 0, 'esperava logs de diagnóstico no hook');
  for (const linha of logs) {
    assert.equal(/token/i.test(linha), false, 'log menciona token: ' + linha.trim());
  }
});

check('agent-chat.pb.js: a resposta 200 não carrega o token nem o payload cru', () => {
  const bloco = /return c\.json\(200, \{([\s\S]*?)\}\);/.exec(hook);
  assert.ok(bloco, 'não achei o return c.json(200, {...})');
  assert.equal(/token/i.test(bloco[1]), false, 'resposta 200 menciona token');
  assert.equal(/result\.data/.test(bloco[1]), false, 'resposta 200 repassa o payload cru do n8n');
  assert.match(bloco[1], /reply: reply\.text/);
  assert.match(bloco[1], /conversationId: reply\.conversationId/);
});

check('o repo não tem URL do agente hardcoded nos arquivos novos', () => {
  const alvos = ['pb_hooks/agent-chat.pb.js', 'pb_hooks/_agent-reply.js', 'tests/agent-chat.test.mjs'];
  const padrao = /https?:\/\/[^\s'"`]*easypanel\.host[^\s'"`]*/i;
  for (const alvo of alvos) {
    const conteudo = fs.readFileSync(path.join(raiz, alvo), 'utf8');
    const achado = conteudo.match(padrao);
    assert.equal(achado, null, 'URL do n8n encontrada em ' + alvo + ': ' + (achado && achado[0]));
  }
});

console.log(`\n${passed} verificações passaram.\n`);
