/**
 * Teste do domínio de contas (aba "Contas") — PRD-014 Fase 1.
 *
 *   node tests/contas-domain.test.mjs
 *
 * Cobre o registro de contas (normalização da aba, parse de tipo/dias/limite),
 * a comparação de nomes de conta (case-insensitive, sem acentos) e a REGRA DE
 * NEGÓCIO da Fase 1: conta marcada como cartão de crédito fica FORA da soma
 * do saldo total.
 *
 * O arquivo testado (pb_hooks/_contas-domain.js) é JS puro — roda fora do
 * PocketBase.
 */

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const contas = require(path.join(__dirname, '../pb_hooks/_contas-domain.js'));

// ============================================================================
// TESTES
// ============================================================================

let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`  FAIL ${name}`);
    console.error(`       ${err.message}`);
    process.exitCode = 1;
  }
}

// ---------------------------------------------------------------------------
// Chave de comparação de nomes
// ---------------------------------------------------------------------------

check('chave de conta ignora caixa, acentos e espaços extras', () => {
  assert.equal(contas.normalizeContaKey('Nubank'), 'nubank');
  assert.equal(contas.normalizeContaKey('nubank'), 'nubank');
  assert.equal(contas.normalizeContaKey('  Nubank  '), 'nubank');
  assert.equal(contas.normalizeContaKey('NUBANK'), 'nubank');
  assert.equal(contas.normalizeContaKey('Cartão'), 'cartao');
  assert.equal(contas.normalizeContaKey('Poupança'), 'poupanca');
  assert.equal(contas.normalizeContaKey('Ação'), 'acao');
  assert.equal(contas.normalizeContaKey(''), '');
  assert.equal(contas.normalizeContaKey(null), '');
});

check('remoção de acentos não depende de String.normalize (goja)', () => {
  // goja (JSVM do PocketBase) não implementa String.prototype.normalize —
  // o domínio não pode usar. Verifica que a dobra é feita por tabela.
  assert.equal(contas.removeAcentos('Çç'), 'cc');
  assert.equal(contas.removeAcentos('ÃÕÁÉÍÓÚ'), 'aoaeiou');
});

// ---------------------------------------------------------------------------
// Normalização dos campos
// ---------------------------------------------------------------------------

check('tipo: só CARTAO marca cartão, o resto vira CONTA', () => {
  assert.equal(contas.normalizeTipoConta('CARTAO'), 'CARTAO');
  assert.equal(contas.normalizeTipoConta('cartao'), 'CARTAO');
  assert.equal(contas.normalizeTipoConta('Cartão'), 'CARTAO');
  assert.equal(contas.normalizeTipoConta('CONTA'), 'CONTA');
  assert.equal(contas.normalizeTipoConta(''), 'CONTA');
  assert.equal(contas.normalizeTipoConta(null), 'CONTA');
  assert.equal(contas.normalizeTipoConta('PIX'), 'CONTA');
  assert.equal(contas.normalizeTipoConta('cartão de crédito'), 'CONTA');
});

check('dia do mês só aceita 1–31', () => {
  assert.equal(contas.normalizeDia(1), 1);
  assert.equal(contas.normalizeDia(25), 25);
  assert.equal(contas.normalizeDia('25'), 25);
  assert.equal(contas.normalizeDia('5,0'), 5);
  assert.equal(contas.normalizeDia(0), null);
  assert.equal(contas.normalizeDia(32), null);
  assert.equal(contas.normalizeDia(-3), null);
  assert.equal(contas.normalizeDia(''), null);
  assert.equal(contas.normalizeDia(null), null);
});

check('limite nunca é negativo', () => {
  assert.equal(contas.normalizeLimite(5000), 5000);
  assert.equal(contas.normalizeLimite('5000'), 5000);
  assert.equal(contas.normalizeLimite('5.000,50'), 5000.5);
  assert.equal(contas.normalizeLimite(0), 0);
  assert.equal(contas.normalizeLimite(-100), 0);
  assert.equal(contas.normalizeLimite(''), 0);
  assert.equal(contas.normalizeLimite('abc'), 0);
});

// ---------------------------------------------------------------------------
// Leitura da aba
// ---------------------------------------------------------------------------

check('normalizeContasRows lê A:E e normaliza tudo', () => {
  const rows = [
    ['Nubank', 'CARTAO', 25, 5, 5000],
    ['Carteira', 'CONTA', '', '', 0],
    ['Poupança', 'cartao ', '10', '15', '1.200,00']
  ];

  const lista = contas.normalizeContasRows(rows);

  assert.equal(lista.length, 3);

  assert.equal(lista[0].conta, 'Nubank');
  assert.equal(lista[0].tipo, 'CARTAO');
  assert.equal(lista[0].isCartao, true);
  assert.equal(lista[0].diaFechamento, 25);
  assert.equal(lista[0].diaVencimento, 5);
  assert.equal(lista[0].limite, 5000);

  assert.equal(lista[1].conta, 'Carteira');
  assert.equal(lista[1].tipo, 'CONTA');
  assert.equal(lista[1].isCartao, false);
  assert.equal(lista[1].diaFechamento, null);
  assert.equal(lista[1].diaVencimento, null);
  assert.equal(lista[1].limite, 0);

  assert.equal(lista[2].tipo, 'CARTAO');
  assert.equal(lista[2].diaFechamento, 10);
  assert.equal(lista[2].diaVencimento, 15);
  assert.equal(lista[2].limite, 1200);
});

check('normalizeContasRows ignora linhas vazias', () => {
  const lista = contas.normalizeContasRows([
    [],
    [''],
    ['   '],
    [null],
    ['Carteira', 'CONTA', '', '', 0]
  ]);

  assert.equal(lista.length, 1);
  assert.equal(lista[0].conta, 'Carteira');
});

check('normalizeContasRows mantém a PRIMEIRA ocorrência de nome duplicado', () => {
  const lista = contas.normalizeContasRows([
    ['Nubank', 'CONTA', '', '', 0],
    ['nubank', 'CARTAO', 25, 5, 5000]
  ]);

  assert.equal(lista.length, 1);
  assert.equal(lista[0].tipo, 'CONTA');
});

// ---------------------------------------------------------------------------
// REGRA DE NEGÓCIO: cartão fora do saldo total
// ---------------------------------------------------------------------------

const REGISTRO = [
  { conta: 'Nubank', tipo: 'CARTAO', isCartao: true, diaFechamento: 25, diaVencimento: 5, limite: 5000 },
  { conta: 'Carteira', tipo: 'CONTA', isCartao: false, diaFechamento: null, diaVencimento: null, limite: 0 }
];

check('cartão de crédito fica fora do saldo total', () => {
  const accounts = [
    { conta: 'Carteira', total: 500, count: 3 },
    { conta: 'Nubank', total: -1200, count: 5 }
  ];

  const anotadas = contas.annotateAccounts(accounts, REGISTRO);

  assert.equal(anotadas.length, 2);

  const carteira = anotadas.find((a) => a.conta === 'Carteira');
  assert.equal(carteira.tipo, 'CONTA');
  assert.equal(carteira.isCartao, false);
  assert.equal(carteira.excluidoDoTotal, false);
  assert.equal(carteira.total, 500);

  const nubank = anotadas.find((a) => a.conta === 'Nubank');
  assert.equal(nubank.tipo, 'CARTAO');
  assert.equal(nubank.isCartao, true);
  assert.equal(nubank.excluidoDoTotal, true);
  assert.equal(nubank.total, -1200);
});

check('conta fora do registro é tratada como CONTA', () => {
  const accounts = [{ conta: 'Poupança', total: 80, count: 1 }];
  const anotadas = contas.annotateAccounts(accounts, REGISTRO);

  assert.equal(anotadas[0].tipo, 'CONTA');
  assert.equal(anotadas[0].isCartao, false);
  assert.equal(anotadas[0].excluidoDoTotal, false);
});

check('registro sem nenhuma conta não exclui nada', () => {
  const accounts = [
    { conta: 'Carteira', total: 500, count: 3 },
    { conta: 'Nubank', total: -1200, count: 5 }
  ];
  const anotadas = contas.annotateAccounts(accounts, []);

  assert.equal(anotadas.every((a) => a.excluidoDoTotal === false), true);
});

check('a conta do lançamento casa com o registro sem acento e sem caixa', () => {
  const accounts = [{ conta: 'cartao nubank', total: -1200, count: 5 }];
  const registro = [
    { conta: 'Cartão Nubank', tipo: 'CARTAO', isCartao: true, diaFechamento: 25, diaVencimento: 5, limite: 5000 }
  ];

  const anotadas = contas.annotateAccounts(accounts, registro);

  assert.equal(anotadas[0].isCartao, true);
  assert.equal(anotadas[0].excluidoDoTotal, true);
});

check('trocar CARTAO por CONTA faz a conta voltar pro total', () => {
  const accounts = [{ conta: 'Nubank', total: -1200, count: 5 }];

  const comoCartao = contas.annotateAccounts(accounts, [
    { conta: 'Nubank', tipo: 'CARTAO', isCartao: true, diaFechamento: 25, diaVencimento: 5, limite: 5000 }
  ]);
  assert.equal(comoCartao[0].excluidoDoTotal, true);

  const comoConta = contas.annotateAccounts(accounts, [
    { conta: 'Nubank', tipo: 'CONTA', isCartao: false, diaFechamento: null, diaVencimento: null, limite: 0 }
  ]);
  assert.equal(comoConta[0].excluidoDoTotal, false);
});

check('anotar não altera os campos originais da conta', () => {
  const accounts = [{ conta: 'Nubank', total: -1200, count: 5 }];
  const anotadas = contas.annotateAccounts(accounts, REGISTRO);

  assert.equal(anotadas[0].conta, 'Nubank');
  assert.equal(anotadas[0].total, -1200);
  assert.equal(anotadas[0].count, 5);
});

check('contas sem movimento no dashboard são identificáveis', () => {
  const accounts = [{ conta: 'Carteira', total: 500, count: 3 }];
  const registro = [
    { conta: 'Carteira', tipo: 'CONTA', isCartao: false, diaFechamento: null, diaVencimento: null, limite: 0 },
    { conta: 'Nubank', tipo: 'CARTAO', isCartao: true, diaFechamento: 25, diaVencimento: 5, limite: 5000 }
  ];

  const semMovimento = contas.findContasSemMovimento(accounts, registro);

  assert.equal(semMovimento.length, 1);
  assert.equal(semMovimento[0].conta, 'Nubank');
});

// ---------------------------------------------------------------------------
// Escrita na planilha
// ---------------------------------------------------------------------------

check('buildContasSheetRows monta A:E no formato da planilha', () => {
  const rows = contas.buildContasSheetRows([
    { conta: 'Nubank', tipo: 'CARTAO', diaFechamento: 25, diaVencimento: 5, limite: 5000 },
    { conta: 'Carteira', tipo: 'CONTA', diaFechamento: null, diaVencimento: null, limite: 0 }
  ]);

  assert.deepEqual(rows[0], ['Nubank', 'CARTAO', 25, 5, 5000]);
  assert.deepEqual(rows[1], ['Carteira', 'CONTA', '', '', 0]);
});

check('buildContasSheetRows normaliza tipo e limite na escrita', () => {
  const rows = contas.buildContasSheetRows([
    { conta: '  Nubank  ', tipo: 'cartao', diaFechamento: '25', diaVencimento: '5', limite: -10 }
  ]);

  assert.deepEqual(rows[0], ['Nubank', 'CARTAO', 25, 5, 0]);
});

check('header da aba Contas é A1:E1', () => {
  assert.deepEqual(contas.buildContasHeader(), [
    ['conta', 'tipo', 'dia_fechamento', 'dia_vencimento', 'limite']
  ]);
});

console.log(`\n${passed} verificações passaram.\n`);
