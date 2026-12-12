/**
 * Teste das regras do onboarding (pb_hooks/_onboarding-domain.js).
 *
 *   node tests/onboarding-domain.test.mjs
 *
 * O helper é um .js puro (carregado via require() dentro do hook), então a
 * parte com regra roda fora do PocketBase.
 *
 * O que este arquivo trava:
 *   1) o `state` do OAuth só devolve caminho INTERNO (nada de open redirect);
 *   2) o formato antigo do `state` (só o userId) continua funcionando;
 *   3) a análise das abas é a mesma regra em qualquer caixa/espaço;
 *   4) "falta configurar?" é a regra que decide wizard × dashboard.
 */

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const onboarding = require(path.join(__dirname, '../pb_hooks/_onboarding-domain.js'));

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

// ============================================================================
// ABAS DA PLANILHA
// ============================================================================

check('planilha com as três abas: compatível, nada faltando', () => {
  const r = onboarding.analisarAbas(['Lançamentos', 'Categorias', 'Contas']);
  assert.equal(r.compativel, true);
  assert.deepEqual(r.faltando, []);
  assert.deepEqual(r.abas, ['Lançamentos', 'Categorias', 'Contas']);
});

check('planilha sem abas: faltam as três', () => {
  const r = onboarding.analisarAbas([]);
  assert.equal(r.compativel, false);
  assert.deepEqual(r.faltando, ['Lançamentos', 'Categorias', 'Contas']);
});

check('só Lançamentos: faltam Categorias e Contas', () => {
  const r = onboarding.analisarAbas(['Lançamentos']);
  assert.deepEqual(r.faltando, ['Categorias', 'Contas']);
});

check('comparação ignora caixa e espaços das pontas', () => {
  const r = onboarding.analisarAbas(['  lançamentos ', 'CATEGORIAS', 'contas\t']);
  assert.equal(r.compativel, true);
  assert.deepEqual(r.faltando, []);
});

check('aba extra não atrapalha', () => {
  const r = onboarding.analisarAbas(['Sheet1', 'Lançamentos', 'Categorias', 'Contas', 'Rascunho']);
  assert.equal(r.compativel, true);
});

check('entrada inválida (null/undefined/string) não quebra', () => {
  for (const entrada of [null, undefined, 'Lançamentos', 42, {}]) {
    const r = onboarding.analisarAbas(entrada);
    assert.equal(r.compativel, false);
    assert.deepEqual(r.faltando, ['Lançamentos', 'Categorias', 'Contas']);
    assert.deepEqual(r.abas, []);
  }
});

check('aba vazia ou só espaço não conta como aba', () => {
  const r = onboarding.analisarAbas(['', '   ', null, 'Contas']);
  assert.deepEqual(r.abas, ['Contas']);
  assert.deepEqual(r.faltando, ['Lançamentos', 'Categorias']);
});

// ============================================================================
// CAMINHO INTERNO (open redirect)
// ============================================================================

check('caminhos internos válidos', () => {
  assert.equal(onboarding.ehCaminhoInterno('/onboarding.html'), true);
  assert.equal(onboarding.ehCaminhoInterno('/dashboard/configuracao.html'), true);
  assert.equal(onboarding.ehCaminhoInterno('/'), true);
});

check('caminhos que viram open redirect são recusados', () => {
  const invalidos = [
    '//evil.com',
    '//evil.com/onboarding.html',
    '/\\evil.com',
    'https://evil.com',
    'http://evil.com',
    'evil.com',
    '/../admin',
    '/dashboard/../../admin',
    '/onboarding.html?next=https://evil.com',
    '/onboarding.html#x',
    '/onboarding%2Ehtml',
    '/onboarding .html',
    '',
    null,
    undefined,
    42
  ];
  for (const caminho of invalidos) {
    assert.equal(onboarding.ehCaminhoInterno(caminho), false, 'aceitou: ' + String(caminho));
  }
});

// ============================================================================
// STATE DO OAUTH
// ============================================================================

check('state antigo (só o userId) continua funcionando e volta pro padrão', () => {
  const r = onboarding.parseOAuthState('abc123def456789');
  assert.equal(r.userId, 'abc123def456789');
  assert.equal(r.next, '/dashboard/configuracao.html');
});

check('state com destino: volta pro wizard', () => {
  const r = onboarding.parseOAuthState('abc123def456789|/onboarding.html');
  assert.equal(r.userId, 'abc123def456789');
  assert.equal(r.next, '/onboarding.html');
});

check('state com destino inválido: cai no padrão (não no destino do atacante)', () => {
  for (const next of ['//evil.com', 'https://evil.com', '/../admin', '']) {
    const r = onboarding.parseOAuthState('abc123def456789|' + next);
    assert.equal(r.userId, 'abc123def456789');
    assert.equal(r.next, '/dashboard/configuracao.html', 'next aceito: ' + next);
  }
});

check('state vazio ou nulo: userId vazio e destino padrão', () => {
  for (const state of ['', null, undefined]) {
    const r = onboarding.parseOAuthState(state);
    assert.equal(r.userId, '');
    assert.equal(r.next, '/dashboard/configuracao.html');
  }
});

check('buildOAuthState + parseOAuthState: ida e volta', () => {
  const state = onboarding.buildOAuthState('abc123def456789', '/onboarding.html');
  assert.equal(state, 'abc123def456789|/onboarding.html');
  assert.deepEqual(onboarding.parseOAuthState(state), {
    userId: 'abc123def456789',
    next: '/onboarding.html'
  });
});

check('buildOAuthState com destino inválido usa o padrão', () => {
  assert.equal(
    onboarding.buildOAuthState('abc123def456789', '//evil.com'),
    'abc123def456789|/dashboard/configuracao.html'
  );
});

// ============================================================================
// REDIRECT DO CALLBACK
// ============================================================================

check('montarRedirect: sucesso', () => {
  assert.equal(
    onboarding.montarRedirect('/onboarding.html', { success: 'true' }),
    '/onboarding.html?success=true'
  );
});

check('montarRedirect: erro é escapado', () => {
  assert.equal(
    onboarding.montarRedirect('/onboarding.html', { error: 'Falha ao obter tokens do Google' }),
    '/onboarding.html?error=Falha%20ao%20obter%20tokens%20do%20Google'
  );
});

check('montarRedirect: sem params e com destino inválido', () => {
  assert.equal(onboarding.montarRedirect('/onboarding.html', {}), '/onboarding.html');
  assert.equal(onboarding.montarRedirect('//evil.com', { success: 'true' }), '/dashboard/configuracao.html?success=true');
});

// ============================================================================
// SHEET_ID (inspeção de planilha candidata)
// ============================================================================

check('sheet_id no formato do Drive passa', () => {
  assert.equal(onboarding.ehSheetIdValido('1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-'), true);
  assert.equal(onboarding.ehSheetIdValido('abcdefghij'), true);
});

check('sheet_id que viraria path/query na URL da API é recusado', () => {
  const invalidos = [
    'abc/values/A1',
    'abc?fields=x',
    'abc&x=1',
    '../abcdefghij',
    'abc def',
    'abc%2Fdef',
    'https://evil.com',
    'curto',
    '',
    null,
    undefined,
    42,
    {}
  ];
  for (const id of invalidos) {
    assert.equal(onboarding.ehSheetIdValido(id), false, 'aceitou: ' + String(id));
  }
});

// ============================================================================
// PRECISA CONFIGURAR?
// ============================================================================

check('precisaConfigurar: só com token E planilha é que não precisa', () => {
  assert.equal(onboarding.precisaConfigurar({ hasRefreshToken: true, hasSheetId: true }), false);
  assert.equal(onboarding.precisaConfigurar({ hasRefreshToken: true, hasSheetId: false }), true);
  assert.equal(onboarding.precisaConfigurar({ hasRefreshToken: false, hasSheetId: true }), true);
  assert.equal(onboarding.precisaConfigurar({ hasRefreshToken: false, hasSheetId: false }), true);
  assert.equal(onboarding.precisaConfigurar({}), true);
  assert.equal(onboarding.precisaConfigurar(null), true);
});

check('precisaConfigurar: valor "truthy" que não é booleano não engana', () => {
  assert.equal(onboarding.precisaConfigurar({ hasRefreshToken: 'sim', hasSheetId: 'sim' }), true);
  assert.equal(onboarding.precisaConfigurar({ hasRefreshToken: 1, hasSheetId: 1 }), true);
});

console.log('');
console.log(passed + ' verificações passaram');
