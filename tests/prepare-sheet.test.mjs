/**
 * Teste da PREPARAÇÃO DE PLANILHA ADOTADA (pb_hooks/_google-sheets-helper.js).
 *
 *   node tests/prepare-sheet.test.mjs
 *
 * O helper usa `$app`/`$http` (JSVM do PocketBase), então aqui eles são
 * STUBADOS com um Google Sheets falso: o teste exercita o `ensureAppTabs` de
 * verdade (inclusive o `require()` dos outros helpers) sem tocar na API real.
 *
 * O que este arquivo trava (regra do produto: adotar planilha existente NUNCA
 * pode apagar nada):
 *   1) aba que falta → é criada;
 *   2) aba existente com a 1ª linha vazia → ganha SÓ o cabeçalho;
 *   3) aba com dados → NÃO É TOCADA (nenhuma escrita);
 *   4) rodar de novo é idempotente;
 *   5) planilha candidata pode ser inspecionada sem ser a configurada.
 */

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HOOKS = path.join(__dirname, '../pb_hooks');

// ============================================================================
// STUBS DO JSVM (precisam existir ANTES do require do helper)
// ============================================================================

globalThis.__hooks = HOOKS;

const store = new Map();
globalThis.$app = {
  store() {
    return {
      get: (chave) => (store.has(chave) ? store.get(chave) : undefined),
      set: (chave, valor) => { store.set(chave, valor); }
    };
  },
  save() {}
};

globalThis.$os = { getenv: () => '' };

/** Estado do "Google" no teste: { [sheetId]: { abas: { [titulo]: linhas[] } } } */
let planilhas = {};
let chamadas = [];
/** Quando preenchido, o próximo POST :batchUpdate falha com esta resposta. */
let falhaBatchUpdate = null;

function resp(statusCode, json) {
  return { statusCode, json, raw: JSON.stringify(json) };
}

function colToNum(col) {
  let n = 0;
  for (const ch of col) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n; // 1-based
}

function parseRange(range) {
  const [aba, celulas] = range.split('!');
  const [ini, fim] = celulas.split(':');
  const p = (ref) => {
    const m = ref.match(/^([A-Z]+)(\d+)$/);
    return { col: colToNum(m[1]), row: parseInt(m[2], 10) };
  };
  return { aba, ini: p(ini), fim: p(fim || ini) };
}

/** A API do Sheets resolve o nome da aba sem diferenciar caixa. */
function abaDe(planilha, nome) {
  const alvo = String(nome).trim().toLowerCase();
  const chave = Object.keys(planilha.abas).find((t) => t.trim().toLowerCase() === alvo);
  return chave ? planilha.abas[chave] : null;
}

function fakeSend(req) {
  chamadas.push({ method: req.method, url: req.url });

  // `:` fora do grupo do id: o ":batchUpdate" é sufixo LITERAL do path, não
  // faz parte do id da planilha.
  const m = req.url.match(/^https:\/\/sheets\.googleapis\.com\/v4\/spreadsheets\/([^/?:]+)(.*)$/);
  if (!m) return resp(404, { error: { message: 'URL inesperada: ' + req.url } });

  const planilha = planilhas[m[1]];
  if (!planilha) return resp(404, { error: { message: 'Requested entity was not found.' } });

  const resto = m[2];

  // Metadados (títulos das abas)
  if (resto.indexOf('?fields=') === 0) {
    return resp(200, {
      sheets: Object.keys(planilha.abas).map((titulo) => ({ properties: { title: titulo } }))
    });
  }

  // Criação de abas
  if (resto.indexOf(':batchUpdate') === 0) {
    if (falhaBatchUpdate) {
      const falha = falhaBatchUpdate;
      falhaBatchUpdate = null;
      return falha;
    }

    const body = JSON.parse(req.body);
    const criadas = [];
    for (const r of body.requests || []) {
      if (!r.addSheet) continue;
      const titulo = r.addSheet.properties.title;
      if (abaDe(planilha, titulo)) {
        return resp(400, { error: { message: 'A sheet with the name "' + titulo + '" already exists.' } });
      }
      planilha.abas[titulo] = [];
      criadas.push(titulo);
    }
    return resp(200, { replies: criadas.map(() => ({ addSheet: { properties: {} } })) });
  }

  // values: GET / PUT
  const mv = resto.match(/^\/values\/([^?]+)(\?.*)?$/);
  if (!mv) return resp(404, { error: { message: 'Rota inesperada: ' + resto } });

  const range = decodeURI(mv[1]);
  const { aba, ini, fim } = parseRange(range);
  const linhas = abaDe(planilha, aba);
  if (!linhas) return resp(400, { error: { message: 'Unable to parse range: ' + range } });

  if (req.method === 'GET') {
    const values = [];
    for (let r = ini.row; r <= fim.row; r++) {
      const linha = linhas[r - 1];
      if (linha === undefined) break; // o Google omite as linhas vazias do fim
      values.push(linha.slice(ini.col - 1, fim.col));
    }
    // range vazio = 200 SEM a chave `values`
    return resp(200, values.length > 0 ? { range, values } : { range });
  }

  if (req.method === 'PUT') {
    const body = JSON.parse(req.body);
    (body.values || []).forEach((linha, i) => {
      const r = ini.row - 1 + i;
      while (linhas.length <= r) linhas.push([]);
      linha.forEach((celula, j) => { linhas[r][ini.col - 1 + j] = celula; });
    });
    return resp(200, { updatedRange: range, updatedCells: (body.values || []).length });
  }

  return resp(405, { error: { message: 'Método não suportado no fake: ' + req.method } });
}

globalThis.$http = { send: fakeSend };

const gsheets = require(path.join(HOOKS, '_google-sheets-helper.js'));
const provision = require(path.join(HOOKS, '_provision-helper.js'));
const contasDomain = require(path.join(HOOKS, '_contas-domain.js'));

// ============================================================================
// Utilidades
// ============================================================================

function googleInfo(sheetId) {
  return {
    get(campo) {
      if (campo === 'sheet_id') return sheetId;
      if (campo === 'access_token') return 'token-fake';
      return '';
    }
  };
}

function cenario(abas, sheetId = 'ID_PLANILHA') {
  planilhas = { [sheetId]: { abas: structuredClone(abas) } };
  chamadas = [];
  falhaBatchUpdate = null;
  store.clear();
  return planilhas[sheetId].abas;
}

function escritas() {
  return chamadas.filter((c) => c.method === 'PUT' || c.url.indexOf(':batchUpdate') !== -1);
}

const HEADER = ['data', 'conta', 'valor', 'descrição', 'categoria', 'orçamento', 'observação'];
const LINHA = [45961.6, 'Carteira', -150.5, 'Mercado', 'Alimentação', 45961, 'compras'];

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
// INSPEÇÃO DE PLANILHA CANDIDATA (ainda não configurada)
// ============================================================================

check('listSheetTitlesById lê uma planilha que NÃO é a configurada', () => {
  cenario({ Lançamentos: [], Sheet1: [] }, 'CANDIDATA');
  const r = gsheets.listSheetTitlesById(googleInfo(''), 'CANDIDATA');
  assert.equal(r.ok, true);
  assert.deepEqual(r.titles.slice().sort(), ['Lançamentos', 'Sheet1']);
});

check('listSheetTitlesById sem id: erro 400, sem chamar o Google', () => {
  cenario({});
  const r = gsheets.listSheetTitlesById(googleInfo(''), '');
  assert.equal(r.ok, false);
  assert.equal(r.status, 400);
  assert.equal(chamadas.length, 0);
});

check('planilha inacessível: o erro do Google é propagado', () => {
  cenario({});
  const r = gsheets.listSheetTitlesById(googleInfo(''), 'NAO_EXISTE');
  assert.equal(r.ok, false);
  assert.equal(r.status, 404);
});

// ============================================================================
// ensureAppTabs — ABA QUE FALTA
// ============================================================================

check('planilha nova (só Sheet1): cria as 3 abas + cabeçalho + categorias padrão', () => {
  const abas = cenario({ Sheet1: [] });
  const r = gsheets.ensureAppTabs(googleInfo('ID_PLANILHA'));

  assert.equal(r.ok, true);
  assert.deepEqual(r.criadas.slice().sort(), ['Categorias', 'Contas', 'Lançamentos']);
  assert.deepEqual(r.escritas, ['Lançamentos', 'Categorias']);

  assert.deepEqual(abas['Lançamentos'], [HEADER]);
  assert.equal(abas['Categorias'].length, provision.CATEGORIAS_PADRAO.length);
  assert.deepEqual(abas['Categorias'][0], ['Categoria', 'Tipo']);
  assert.deepEqual(abas['Categorias'], provision.CATEGORIAS_PADRAO);
  assert.deepEqual(abas['Contas'], contasDomain.buildContasHeader());
  // a aba que já existia não foi tocada
  assert.deepEqual(abas['Sheet1'], []);
});

check('aba com dados NUNCA é sobrescrita; só as que faltam são criadas', () => {
  const abas = cenario({ Lançamentos: [HEADER, LINHA] });
  const lancamentosAntes = structuredClone(abas['Lançamentos']);

  const r = gsheets.ensureAppTabs(googleInfo('ID_PLANILHA'));

  assert.equal(r.ok, true);
  assert.deepEqual(r.criadas.slice().sort(), ['Categorias', 'Contas']);
  assert.deepEqual(r.escritas, ['Categorias']); // só a aba nova recebe padrão
  assert.deepEqual(abas['Lançamentos'], lancamentosAntes);
});

check('planilha completa com dados: não cria nem escreve nada', () => {
  const abas = cenario({
    Lançamentos: [HEADER, LINHA],
    Categorias: [['Categoria', 'Tipo'], ['Alimentação', 'PRECISO']],
    Contas: [['conta', 'tipo', 'dia_fechamento', 'dia_vencimento', 'limite'], ['Carteira', 'CONTA', '', '', 0]]
  });
  const antes = structuredClone(abas);

  const r = gsheets.ensureAppTabs(googleInfo('ID_PLANILHA'));

  assert.equal(r.ok, true);
  assert.deepEqual(r.criadas, []);
  assert.deepEqual(r.escritas, []);
  assert.deepEqual(abas, antes);
  assert.equal(escritas().length, 0, 'houve escrita na planilha');
});

// ============================================================================
// ensureAppTabs — ABA VAZIA
// ============================================================================

check('aba existente com a 1ª linha vazia ganha só o cabeçalho', () => {
  const abas = cenario({
    Lançamentos: [['', '', '']],
    Categorias: [['', '']],
    Contas: []
  });

  const r = gsheets.ensureAppTabs(googleInfo('ID_PLANILHA'));

  assert.equal(r.ok, true);
  assert.deepEqual(r.criadas, []);
  assert.deepEqual(r.escritas, ['Lançamentos', 'Categorias']);
  assert.deepEqual(abas['Lançamentos'][0], HEADER);
  assert.deepEqual(abas['Categorias'][0], ['Categoria', 'Tipo']);
});

check('aba vazia com linhas em branco no fim: só a 1ª linha recebe o cabeçalho', () => {
  const abas = cenario({ Lançamentos: [[], []], Categorias: [], Contas: [] });

  const r = gsheets.ensureAppTabs(googleInfo('ID_PLANILHA'));

  assert.equal(r.ok, true);
  assert.deepEqual(abas['Lançamentos'][0], HEADER);
  assert.deepEqual(abas['Lançamentos'][1], []);
});

check('nome de aba em outra caixa não duplica nem é sobrescrito', () => {
  const abas = cenario({
    'lançamentos': [HEADER, LINHA],
    'CATEGORIAS': [['Categoria', 'Tipo'], ['Alimentação', 'PRECISO']],
    'contas': [['conta', 'tipo', 'dia_fechamento', 'dia_vencimento', 'limite']]
  });
  const antes = structuredClone(abas);

  const r = gsheets.ensureAppTabs(googleInfo('ID_PLANILHA'));

  assert.equal(r.ok, true);
  assert.deepEqual(r.criadas, []);
  assert.deepEqual(r.escritas, []);
  assert.equal(Object.keys(abas).length, 3);
  assert.deepEqual(abas, antes);
});

// ============================================================================
// ensureAppTabs — IDEMPOTÊNCIA E ERROS
// ============================================================================

check('rodar de novo não muda nada (idempotente)', () => {
  const abas = cenario({ Sheet1: [] });
  gsheets.ensureAppTabs(googleInfo('ID_PLANILHA'));
  const depois = structuredClone(abas);

  const r2 = gsheets.ensureAppTabs(googleInfo('ID_PLANILHA'));

  assert.equal(r2.ok, true);
  assert.deepEqual(r2.criadas, []);
  assert.deepEqual(r2.escritas, []);
  assert.deepEqual(abas, depois);
});

check('sem planilha configurada: erro 400, sem chamar o Google', () => {
  cenario({});
  const r = gsheets.ensureAppTabs(googleInfo(''));
  assert.equal(r.ok, false);
  assert.equal(r.status, 400);
  assert.equal(chamadas.length, 0);
});

check('sem registro do Google: erro 404', () => {
  cenario({});
  const r = gsheets.ensureAppTabs(null);
  assert.equal(r.ok, false);
  assert.equal(r.status, 404);
  assert.equal(chamadas.length, 0);
});

check('Google recusa criar a aba: erro e NENHUMA escrita de cabeçalho', () => {
  const abas = cenario({ Sheet1: [] });
  falhaBatchUpdate = resp(403, { error: { message: 'The caller does not have permission' } });

  const r = gsheets.ensureAppTabs(googleInfo('ID_PLANILHA'));

  assert.equal(r.ok, false);
  assert.equal(r.status, 403);
  assert.deepEqual(abas, { Sheet1: [] });
  assert.equal(chamadas.filter((c) => c.method === 'PUT').length, 0);
});

check('cache de leitura é invalidado depois de preparar', () => {
  cenario({ Sheet1: [] });
  store.set('sheet:ID_PLANILHA:rows', { t: Date.now(), data: [['velho']] });
  store.set('sheet:ID_PLANILHA:categorias', { t: Date.now(), data: [{ categoria: 'velha' }] });
  store.set('sheet:ID_PLANILHA:contas', { t: Date.now(), data: { rows: [['velha']], tabExists: false } });

  gsheets.ensureAppTabs(googleInfo('ID_PLANILHA'));

  assert.equal(store.get('sheet:ID_PLANILHA:rows'), null);
  assert.equal(store.get('sheet:ID_PLANILHA:categorias'), null);
  assert.equal(store.get('sheet:ID_PLANILHA:contas'), null);
});

console.log('');
console.log(passed + ' verificações passaram');
