/**
 * GUARDA do escopo do JSVM do PocketBase (pb_hooks/*.pb.js).
 *
 *   node tests/pb-hooks-escopo.test.mjs
 *
 * A REGRA (AGENTS.md §6 regra 1 e §13 — 1ª linha da tabela de gotchas):
 *
 *   No JSVM do PocketBase cada handler roda em CONTEXTO ISOLADO. O top-level
 *   de um .pb.js NÃO é visível dentro do callback do handler — em produção
 *   isso dá `ReferenceError: X is not defined` (e só em produção: localmente
 *   pode "funcionar" por acaso, ou o handler nem ser exercido).
 *
 *   Logo: uma constante/função declarada no TOP-LEVEL de um .pb.js só pode
 *   ser usada no próprio top-level. Qualquer uso DENTRO de um corpo de função
 *   (o handler da rota, um callback, um helper inline) é bug.
 *
 *   A saída correta é: declarar DENTRO do handler, ou mover para um helper
 *   `.js` puro e carregar com `require()` DENTRO do handler.
 *
 * ESTE ARQUIVO é a regra automática: falha se alguém reintroduzir a
 * armadilha. Já aconteceu de verdade em 2026-12-01 — `DEFAULT_LIMIT is not
 * defined` no /analyze-chat e /analyze-upload (500 em produção/staging).
 */

import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HOOKS_DIR = path.join(__dirname, '../pb_hooks');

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
// ANÁLISE LEVÉRICA (sem parser completo: comentário/string/template + chaves)
// ============================================================================

/** Caracteres que podem fazer parte de um identificador. */
function ehPalavra(c) {
  return !!c && /[A-Za-z0-9_$]/.test(c);
}

/**
 * Remove comentários e o CONTEÚDO de strings/template, preservando a
 * contagem de linhas e o balanceamento de chaves.
 */
function limpar(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  let modo = 'codigo';
  let interp = 0;

  while (i < n) {
    const c = src[i];
    const d = src[i + 1];

    if (modo === 'codigo') {
      if (c === '/' && d === '/') { modo = 'linha'; i += 2; continue; }
      if (c === '/' && d === '*') { modo = 'bloco'; i += 2; continue; }
      if (c === "'") { modo = 'sq'; i += 1; continue; }
      if (c === '"') { modo = 'dq'; i += 1; continue; }
      if (c === '`') { modo = 'tpl'; interp = 0; i += 1; continue; }
      out += c; i += 1; continue;
    }
    if (modo === 'linha') {
      if (c === '\n') { modo = 'codigo'; out += c; }
      i += 1; continue;
    }
    if (modo === 'bloco') {
      if (c === '*' && d === '/') { modo = 'codigo'; i += 2; continue; }
      if (c === '\n') out += c;
      i += 1; continue;
    }
    if (modo === 'sq' || modo === 'dq') {
      const aspa = modo === 'sq' ? "'" : '"';
      if (c === '\\') { i += 2; continue; }
      if (c === aspa) { modo = 'codigo'; i += 1; continue; }
      if (c === '\n') out += c;
      i += 1; continue;
    }
    // template literal
    if (c === '\\') { i += 2; continue; }
    if (c === '`') { modo = 'codigo'; i += 1; continue; }
    if (c === '$' && d === '{') { interp += 1; out += '{'; i += 2; continue; }
    if (c === '}' && interp > 0) { interp -= 1; out += '}'; i += 1; continue; }
    if (interp > 0) { out += c; i += 1; continue; }
    if (c === '\n') out += c;
    i += 1;
  }
  return out;
}

/** Profundidade de chaves ANTES de cada caractere. */
function profundidades(codigo) {
  const prof = new Array(codigo.length);
  let d = 0;
  for (let i = 0; i < codigo.length; i++) {
    prof[i] = d;
    if (codigo[i] === '{') d++;
    else if (codigo[i] === '}') { d--; if (d < 0) d = 0; }
  }
  return prof;
}

/** Índice de cada quebra de linha. */
function linhasDe(codigo) {
  const idx = [0];
  for (let i = 0; i < codigo.length; i++) if (codigo[i] === '\n') idx.push(i + 1);
  return idx;
}

/** Número da linha (1-based) de um índice. */
function linhaDe(inicios, pos) {
  let lo = 0;
  let hi = inicios.length - 1;
  while (lo < hi) {
    const meio = Math.ceil((lo + hi) / 2);
    if (inicios[meio] <= pos) lo = meio; else hi = meio - 1;
  }
  return lo + 1;
}

/** Declarações do top-level: {nome, pos, tipo}. */
function declaracoesTopLevel(codigo, prof, inicios) {
  const decls = [];
  const re = /^(?:async\s+)?(const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/;

  for (let k = 0; k < inicios.length; k++) {
    const ini = inicios[k];
    let fim = k + 1 < inicios.length ? inicios[k + 1] - 1 : codigo.length;
    if (prof[ini] !== 0) continue;
    const trecho = codigo.slice(ini, fim);
    const m = re.exec(trecho.trim());
    if (!m) continue;
    const pos = ini + trecho.indexOf(m[2]);
    decls.push({ nome: m[2], tipo: m[1], pos });
  }
  return decls;
}

/** Ocorrências de um identificador como palavra inteira. */
function ocorrencias(codigo, nome) {
  const out = [];
  let i = codigo.indexOf(nome);
  while (i !== -1) {
    const antes = i > 0 ? codigo[i - 1] : '';
    const depois = codigo[i + nome.length] || '';
    if (!ehPalavra(antes) && !ehPalavra(depois)) out.push(i);
    i = codigo.indexOf(nome, i + 1);
  }
  return out;
}

/** Fim do corpo `{...}` que começa depois de `pos` (ou -1). */
function fimDoCorpo(codigo, pos) {
  let i = pos;
  while (i < codigo.length && codigo[i] !== '{' && codigo[i] !== ';') i++;
  if (i >= codigo.length || codigo[i] !== '{') return -1;
  let d = 0;
  for (let j = i; j < codigo.length; j++) {
    if (codigo[j] === '{') d++;
    else if (codigo[j] === '}') { d--; if (d === 0) return j; }
  }
  return -1;
}

/**
 * VIOLAÇÕES de escopo num código .pb.js: identificador declarado no
 * top-level e usado dentro de um corpo de função (invisível no JSVM).
 */
function violacoesDeEscopo(codigoLimpo) {
  const prof = profundidades(codigoLimpo);
  const inicios = linhasDe(codigoLimpo);
  const declaracoes = declaracoesTopLevel(codigoLimpo, prof, inicios);
  const violacoes = [];

  for (const decl of declaracoes) {
    // o próprio corpo da função declarada é "uso interno" (recursão)
    const corpoFim = decl.tipo === 'function' ? fimDoCorpo(codigoLimpo, decl.pos) : -1;

    for (const pos of ocorrencias(codigoLimpo, decl.nome)) {
      if (pos === decl.pos) continue;                       // a declaração
      if (corpoFim !== -1 && pos > decl.pos && pos < corpoFim) continue; // recursão
      if (prof[pos] >= 1) {
        violacoes.push({ nome: decl.nome, linha: linhaDe(inicios, pos) });
      }
    }
  }
  return violacoes;
}

// ============================================================================
// 1. O DETECTOR FUNCIONA? (auto-teste — um guard que nunca falha não vale nada)
// ============================================================================

check('detector: uso de const top-level DENTRO do handler é violação', () => {
  const codigo = limpar([
    'const DEFAULT_LIMIT = 100;',
    '',
    "routerAdd('POST', '/x', (c) => {",
    '  let limit = DEFAULT_LIMIT;',
    '  return c.json(200, { limit });',
    '});'
  ].join('\n'));
  const v = violacoesDeEscopo(codigo);
  assert.equal(v.length, 1);
  assert.equal(v[0].nome, 'DEFAULT_LIMIT');
});

check('detector: função top-level chamada DENTRO do handler é violação', () => {
  const codigo = limpar([
    'function buildAgentContext(info, limit) {',
    '  return { ok: true };',
    '}',
    '',
    "routerAdd('POST', '/y', (c) => {",
    '  return c.json(200, buildAgentContext(c, 10));',
    '});'
  ].join('\n'));
  const v = violacoesDeEscopo(codigo);
  assert.equal(v.length, 1);
  assert.equal(v[0].nome, 'buildAgentContext');
});

check('detector: uso no MESMO top-level NÃO é violação', () => {
  const codigo = limpar([
    "const PWA_DIR = __hooks + '/../pb_public/pwa';",
    "routerAdd('GET', '/pwa/{path...}', $apis.static(PWA_DIR, true));"
  ].join('\n'));
  assert.equal(violacoesDeEscopo(codigo).length, 0);
});

check('detector: constante DENTRO do handler NÃO é violação', () => {
  const codigo = limpar([
    "routerAdd('POST', '/z', (c) => {",
    '  const DEFAULT_LIMIT = 100;',
    '  let limit = DEFAULT_LIMIT;',
    '  return c.json(200, { limit });',
    '});'
  ].join('\n'));
  assert.equal(violacoesDeEscopo(codigo).length, 0);
});

check('detector: comentário/string com o nome não conta como uso', () => {
  const codigo = limpar([
    '// DEFAULT_LIMIT e buildAgentContext mentions',
    "const texto = 'DEFAULT_LIMIT';",
    "routerAdd('POST', '/w', (c) => {",
    '  return c.json(200, { ok: 1 });',
    '});'
  ].join('\n'));
  assert.equal(violacoesDeEscopo(codigo).length, 0);
});

// ============================================================================
// 2. A REGRA VALE PARA TODOS OS HOOKS DO REPO
// ============================================================================

const hooks = fs
  .readdirSync(HOOKS_DIR)
  .filter((n) => n.endsWith('.pb.js'))
  .sort();

check('existe pelo menos um hook .pb.js para checar', () => {
  assert.ok(hooks.length > 0, 'nenhum .pb.js encontrado em pb_hooks/');
});

for (const arquivo of hooks) {
  check('escopo do JSVM: ' + arquivo, () => {
    const bruto = fs.readFileSync(path.join(HOOKS_DIR, arquivo), 'utf8');
    const violacoes = violacoesDeEscopo(limpar(bruto));
    assert.equal(
      violacoes.length,
      0,
      violacoes
        .map((v) => `      ${v.nome} usado dentro de função (linha ${v.linha}) — invisível no handler do JSVM`)
        .join('\n')
    );
  });
}

// ============================================================================
// 3. O BUG CONCRETO (regressão do /analyze-chat)
// ============================================================================

check('analyze.pb.js: DEFAULT_LIMIT e buildAgentContext saíram do top-level', () => {
  const bruto = fs.readFileSync(path.join(HOOKS_DIR, 'analyze.pb.js'), 'utf8');
  const codigo = limpar(bruto);
  const prof = profundidades(codigo);
  const inicios = linhasDe(codigo);
  const nomes = declaracoesTopLevel(codigo, prof, inicios).map((d) => d.nome);
  assert.equal(nomes.includes('DEFAULT_LIMIT'), false, 'DEFAULT_LIMIT ainda está no top-level');
  assert.equal(nomes.includes('buildAgentContext'), false, 'buildAgentContext ainda está no top-level');
});

check('analyze.pb.js: o contexto vem do helper .js via require() no handler', () => {
  const bruto = fs.readFileSync(path.join(HOOKS_DIR, 'analyze.pb.js'), 'utf8');
  assert.match(bruto, /require\(`\$\{__hooks\}\/_analyze-context\.js`\)/);
  const helper = fs.readFileSync(path.join(HOOKS_DIR, '_analyze-context.js'), 'utf8');
  assert.match(helper, /module\.exports/);
  assert.match(helper, /buildAgentContext/);
});

check('analyze.pb.js: existe GET /agent-context autenticado', () => {
  const bruto = fs.readFileSync(path.join(HOOKS_DIR, 'analyze.pb.js'), 'utf8');
  assert.match(bruto, /routerAdd\('GET', '\/agent-context'/);
  assert.match(bruto, /routerAdd\('GET', '\/agent-context'[\s\S]*?\$apis\.requireAuth\(\)\);/);
});

check('/agent-context: retorna o payload completo do fluxo de OCR', () => {
  const bruto = fs.readFileSync(path.join(HOOKS_DIR, 'analyze.pb.js'), 'utf8');
  const helper = fs.readFileSync(path.join(HOOKS_DIR, '_analyze-context.js'), 'utf8');
  assert.match(bruto, /buildUploadAgentPayload/);
  assert.match(bruto, /categoriasCompletas: payload\.categoriasCompletas/);
  assert.match(bruto, /categories: payload\.categories/);
  assert.match(bruto, /proximoOrcamento: payload\.proximoOrcamento/);
  assert.match(helper, /getCategoriasCompletas/);
  assert.match(helper, /buildUploadAgentPayload/);
  assert.match(helper, /domain\.resolveProximoOrcamento\(entries\)/);
  assert.match(helper, /proximoOrcamento: context\.proximoOrcamento/);
});

check('/agent-context: usa o parser compartilhado de limit', () => {
  const helper = fs.readFileSync(path.join(HOOKS_DIR, '_analyze-context.js'), 'utf8');
  assert.match(helper, /function parseLimit/);
  assert.match(helper, /return DEFAULT_LIMIT/);
  assert.match(helper, /parseLimit: parseLimit/);
});

check('/analyze-upload: reutiliza o payload completo compartilhado', () => {
  const bruto = fs.readFileSync(path.join(HOOKS_DIR, 'analyze.pb.js'), 'utf8');
  assert.match(bruto, /const contextPayload = ctxHelper\.buildUploadAgentPayload/);
  assert.match(bruto, /'categoriasCompletas': contextPayload\.categoriasCompletas/);
});

console.log('');
console.log(passed + ' verificações passaram');
