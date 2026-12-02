/**
 * Teste da resolução da URL do n8n (pb_hooks/_n8n-helper.js).
 *
 *   node tests/n8n-helper.test.mjs
 *
 * O helper é um .js puro (carregado via require() dentro do hook), então a
 * resolução de URL — que é a parte com regra — roda fora do PocketBase.
 *
 * Regra que este arquivo trava:
 *   1) N8N_WEBHOOK_<TIPO>_URL (URL completa) tem prioridade sobre a base;
 *   2) sem URL específica, N8N_WEBHOOK_BASE_URL + <path do fluxo> resolve;
 *   3) sem nenhuma das duas, o fluxo NÃO está configurado (o hook devolve
 *      503) — não existe fallback hardcoded (o repo é público e a URL do
 *      webhook é credencial).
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

// ============================================================================
// RESOLUÇÃO DA URL
// ============================================================================

check('sem env var: o fluxo NÃO está configurado', () => {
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

check('base: monta a URL do chat (base + path do fluxo)', () => {
  const cfg = n8n.resolveWebhookConfig(
    'chat',
    envDe({ N8N_WEBHOOK_BASE_URL: 'https://n8n.exemplo.com/webhook/v1' })
  );
  assert.equal(cfg.configurado, true);
  assert.equal(cfg.url, 'https://n8n.exemplo.com/webhook/v1/planilha-eh-tudo-analise-chat');
  assert.equal(cfg.origem, 'N8N_WEBHOOK_BASE_URL');
});

check('base: monta a URL do OCR (base + path do fluxo)', () => {
  const cfg = n8n.resolveWebhookConfig(
    'upload',
    envDe({ N8N_WEBHOOK_BASE_URL: 'https://n8n.exemplo.com/webhook/v1' })
  );
  assert.equal(cfg.configurado, true);
  assert.equal(cfg.url, 'https://n8n.exemplo.com/webhook/v1/planilha-eh-tudo-analise-upload');
});

check('base: normaliza barra no fim (não duplica "/")', () => {
  const cfg = n8n.resolveWebhookConfig(
    'chat',
    envDe({ N8N_WEBHOOK_BASE_URL: 'https://n8n.exemplo.com/webhook/v1/' })
  );
  assert.equal(cfg.url, 'https://n8n.exemplo.com/webhook/v1/planilha-eh-tudo-analise-chat');
});

check('URL específica tem prioridade sobre a base', () => {
  const cfg = n8n.resolveWebhookConfig(
    'chat',
    envDe({
      N8N_WEBHOOK_BASE_URL: 'https://base.exemplo.com/webhook/v1',
      N8N_WEBHOOK_CHAT_URL: 'https://especifico.exemplo.com/webhook/v2/planilha-eh-tudo-analise-chat'
    })
  );
  assert.equal(cfg.url, 'https://especifico.exemplo.com/webhook/v2/planilha-eh-tudo-analise-chat');
  assert.equal(cfg.origem, 'N8N_WEBHOOK_CHAT_URL');
});

check('URL específica do OCR não é afetada pela base', () => {
  const cfg = n8n.resolveWebhookConfig(
    'upload',
    envDe({
      N8N_WEBHOOK_BASE_URL: 'https://base.exemplo.com/webhook/v1',
      N8N_WEBHOOK_OCR_URL: 'https://especifico.exemplo.com/webhook/v2/planilha-eh-tudo-analise-upload'
    })
  );
  assert.equal(cfg.url, 'https://especifico.exemplo.com/webhook/v2/planilha-eh-tudo-analise-upload');
  assert.equal(cfg.origem, 'N8N_WEBHOOK_OCR_URL');
});

check('env var com espaço em volta é normalizada (trim)', () => {
  const cfg = n8n.resolveWebhookConfig(
    'chat',
    envDe({ N8N_WEBHOOK_BASE_URL: '  https://n8n.exemplo.com/webhook/v1  ' })
  );
  assert.equal(cfg.url, 'https://n8n.exemplo.com/webhook/v1/planilha-eh-tudo-analise-chat');
});

check('env var vazia conta como NÃO configurada', () => {
  const cfg = n8n.resolveWebhookConfig('chat', envDe({ N8N_WEBHOOK_BASE_URL: '   ' }));
  assert.equal(cfg.configurado, false);
  assert.equal(cfg.url, '');
});

check('tipo desconhecido cai no fluxo de OCR', () => {
  const cfg = n8n.resolveWebhookConfig(
    'desconhecido',
    envDe({ N8N_WEBHOOK_BASE_URL: 'https://n8n.exemplo.com/webhook/v1' })
  );
  assert.equal(cfg.url, 'https://n8n.exemplo.com/webhook/v1/planilha-eh-tudo-analise-upload');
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
