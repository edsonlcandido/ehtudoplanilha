/**
 * Teste da resolução da URL do n8n (pb_hooks/_n8n-helper.js).
 *
 *   node tests/n8n-helper.test.mjs
 *
 * O helper é um .js puro (carregado via require() dentro do hook), então a
 * resolução de URL — que é a parte com regra — roda fora do PocketBase.
 *
 * Regra que este arquivo trava:
 *   1) cada fluxo tem a SUA URL COMPLETA, numa variável própria
 *      (N8N_WEBHOOK_OCR_URL / N8N_WEBHOOK_CHAT_URL) — não existe base
 *      compartilhada, porque cada agente pode rodar num servidor diferente;
 *   2) sem a variável do fluxo, aquele fluxo NÃO está configurado (o hook
 *      devolve 503) e o OUTRO fluxo continua funcionando;
 *   3) não existe fallback hardcoded (o repo é público e a URL do webhook
 *      é credencial).
 */

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const n8n = require(path.join(__dirname, '../pb_hooks/_n8n-helper.js'));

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

/** Cria um leitor de env a partir de um objeto. */
function envDe(vars) {
  return (nome) => (vars && Object.prototype.hasOwnProperty.call(vars, nome) ? vars[nome] : '');
}

const URL_OCR = 'https://n8n.exemplo.com/webhook/v1/planilha-eh-tudo-analise-upload';
const URL_CHAT = 'https://n8n.exemplo.com/webhook/v1/planilha-eh-tudo-analise-chat';

// ============================================================================
// RESOLUÇÃO DA URL
// ============================================================================

check('sem env var: o fluxo de chat NÃO está configurado', () => {
  const cfg = n8n.resolveWebhookConfig('chat', envDe({}));
  assert.equal(cfg.configurado, false);
  assert.equal(cfg.url, '');
  assert.equal(cfg.env, 'N8N_WEBHOOK_CHAT_URL');
});

check('sem env var: o fluxo de OCR também não está configurado', () => {
  const cfg = n8n.resolveWebhookConfig('upload', envDe({}));
  assert.equal(cfg.configurado, false);
  assert.equal(cfg.url, '');
  assert.equal(cfg.env, 'N8N_WEBHOOK_OCR_URL');
});

check('a URL do chat vem inteira da env var (sem base, sem path montado)', () => {
  const cfg = n8n.resolveWebhookConfig('chat', envDe({ N8N_WEBHOOK_CHAT_URL: URL_CHAT }));
  assert.equal(cfg.configurado, true);
  assert.equal(cfg.url, URL_CHAT);
  assert.equal(cfg.origem, 'N8N_WEBHOOK_CHAT_URL');
});

check('a URL do OCR vem inteira da env var', () => {
  const cfg = n8n.resolveWebhookConfig('upload', envDe({ N8N_WEBHOOK_OCR_URL: URL_OCR }));
  assert.equal(cfg.configurado, true);
  assert.equal(cfg.url, URL_OCR);
  assert.equal(cfg.origem, 'N8N_WEBHOOK_OCR_URL');
});

check('cada agente pode rodar num SERVIDOR diferente', () => {
  const vars = {
    N8N_WEBHOOK_OCR_URL: 'https://ocr.n8n.exemplo.com/webhook/v1/planilha-eh-tudo-analise-upload',
    N8N_WEBHOOK_CHAT_URL: 'https://chat.n8n.exemplo.com/webhook/v1/planilha-eh-tudo-analise-chat'
  };
  const ocr = n8n.resolveWebhookConfig('upload', envDe(vars));
  const chat = n8n.resolveWebhookConfig('chat', envDe(vars));
  assert.equal(ocr.url, vars.N8N_WEBHOOK_OCR_URL);
  assert.equal(chat.url, vars.N8N_WEBHOOK_CHAT_URL);
  assert.notEqual(ocr.url, chat.url);
});

check('um fluxo configurado não depende do outro (independência)', () => {
  // só o chat configurado: o OCR continua NÃO configurado
  const chat = n8n.resolveWebhookConfig('chat', envDe({ N8N_WEBHOOK_CHAT_URL: URL_CHAT }));
  const ocr = n8n.resolveWebhookConfig('upload', envDe({ N8N_WEBHOOK_CHAT_URL: URL_CHAT }));
  assert.equal(chat.configurado, true);
  assert.equal(ocr.configurado, false);
});

check('env var com espaço em volta é normalizada (trim)', () => {
  const cfg = n8n.resolveWebhookConfig('chat', envDe({ N8N_WEBHOOK_CHAT_URL: '  ' + URL_CHAT + '  ' }));
  assert.equal(cfg.url, URL_CHAT);
});

check('env var vazia conta como NÃO configurada', () => {
  const cfg = n8n.resolveWebhookConfig('chat', envDe({ N8N_WEBHOOK_CHAT_URL: '   ' }));
  assert.equal(cfg.configurado, false);
  assert.equal(cfg.url, '');
});

check('não existe base compartilhada: N8N_WEBHOOK_BASE_URL não configura nada', () => {
  const cfg = n8n.resolveWebhookConfig(
    'chat',
    envDe({ N8N_WEBHOOK_BASE_URL: 'https://n8n.exemplo.com/webhook/v1' })
  );
  assert.equal(cfg.configurado, false);
  assert.equal(cfg.url, '');
});

check('tipo desconhecido cai no fluxo de OCR', () => {
  const cfg = n8n.resolveWebhookConfig('desconhecido', envDe({ N8N_WEBHOOK_OCR_URL: URL_OCR }));
  assert.equal(cfg.url, URL_OCR);
});

// ============================================================================
// HOST (log de diagnóstico, sem expor a URL completa)
// ============================================================================

check('hostOf extrai só o host da URL', () => {
  assert.equal(n8n.hostOf(URL_CHAT), 'n8n.exemplo.com');
  assert.equal(n8n.hostOf('https://ocr.n8n.exemplo.com/webhook/v1/x'), 'ocr.n8n.exemplo.com');
  assert.equal(n8n.hostOf(''), '');
});

// ============================================================================
// SEM URL HARDCODED NO REPO
// ============================================================================

check('o repo não tem URL do n8n hardcoded (nem no helper, nem nos docs)', () => {
  const fs = require('node:fs');
  const raiz = path.join(__dirname, '..');
  const alvos = [
    'pb_hooks/_n8n-helper.js',
    'pb_hooks/analyze.pb.js',
    'pb_hooks/agent-chat.pb.js',
    '.env.example',
    'AGENTS.md',
    'n8n/README.md',
    'n8n/planilha-eh-tudo-analise-chat.json',
    'docs/prd/PRD-011-ocr-comprovantes.md',
    'docs/prd/PRD-012-chat-ia.md'
  ];
  const padrao = /https?:\/\/[^\s'"`]*easypanel\.host[^\s'"`]*/i;
  for (const alvo of alvos) {
    const conteudo = fs.readFileSync(path.join(raiz, alvo), 'utf8');
    const achado = conteudo.match(padrao);
    assert.equal(achado, null, 'URL do n8n encontrada em ' + alvo + ': ' + (achado && achado[0]));
  }
});

console.log(`\n${passed} verificações passaram.\n`);
