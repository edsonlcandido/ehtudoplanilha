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

// ============================================================================
// FATURAS DE CARTÃO DE CRÉDITO (PRD-014, Fase 2)
// ============================================================================

/**
 * Data civil no formato do domínio ({y, m, d}).
 */
function civil(iso) {
  const partes = iso.split('-');
  return { y: parseInt(partes[0], 10), m: parseInt(partes[1], 10), d: parseInt(partes[2], 10) };
}

/**
 * Lançamento normalizado (o mesmo DTO que o `normalizeRows` devolve).
 */
function lancamento(data, valor, descricao, categoria, conta, rowIndex) {
  return {
    rowIndex: rowIndex === undefined ? 1 : rowIndex,
    conta: conta,
    valor: valor,
    descricao: descricao,
    categoria: categoria,
    dataCivil: civil(data),
    dataLabel: data.split('-').reverse().join('/')
  };
}

/**
 * Fatura crua (pra testar a alocação isoladamente).
 */
function faturaCrua(fechamento, vencimento, total) {
  return {
    fechamento: fechamento,
    vencimento: vencimento,
    total: total,
    pago: 0,
    restante: total,
    status: 'aberta',
    parcial: false,
    count: 0
  };
}

// ---------------------------------------------------------------------------
// Resolução da fatura (data da compra -> data de fechamento)
// ---------------------------------------------------------------------------

check('compra até o dia do fechamento cai na fatura que fecha no mês', () => {
  assert.equal(contas.resolveFatura(civil('2026-11-20'), 25).fechamento, '2026-11-25');
  assert.equal(contas.resolveFatura(civil('2026-11-25'), 25).fechamento, '2026-11-25');
});

check('compra depois do fechamento vai para a fatura do mês seguinte', () => {
  assert.equal(contas.resolveFatura(civil('2026-11-26'), 25).fechamento, '2026-12-25');
  assert.equal(contas.resolveFatura(civil('2026-12-01'), 25).fechamento, '2026-12-25');
});

check('fechamento inexistente (dia sem fechamento) não gera fatura', () => {
  assert.equal(contas.resolveFatura(civil('2026-11-20'), null), null);
  assert.equal(contas.resolveFatura(civil('2026-11-20'), 0), null);
  assert.equal(contas.resolveFatura(civil('2026-11-20'), 32), null);
  assert.equal(contas.resolveFatura(null, 25), null);
});

check('fechamento no fim do mês é limitado ao último dia', () => {
  // dia 31 em fevereiro não existe -> fecha 28/02
  assert.equal(contas.resolveFatura(civil('2026-02-10'), 31).fechamento, '2026-02-28');
  // dia 31 em janeiro existe
  assert.equal(contas.resolveFatura(civil('2026-01-10'), 31).fechamento, '2026-01-31');
});

// ---------------------------------------------------------------------------
// Vencimento
// ---------------------------------------------------------------------------

check('vencimento menor que o fechamento cai no mês seguinte', () => {
  // fecha 25, vence 5 -> vence 05 do mês seguinte
  assert.equal(contas.resolveVencimento('2026-11-25', 5, 25), '2026-12-05');
  assert.equal(contas.resolveVencimento('2026-12-25', 5, 25), '2027-01-05');
});

check('vencimento maior que o fechamento cai no mesmo mês', () => {
  // fecha 1, vence 10 -> vence 10 do mesmo mês
  assert.equal(contas.resolveVencimento('2026-11-01', 10, 1), '2026-11-10');
  // fecha 25, vence 28 -> vence 28 do mesmo mês
  assert.equal(contas.resolveVencimento('2026-11-25', 28, 25), '2026-11-28');
});

check('vencimento sem dia configurado é nulo', () => {
  assert.equal(contas.resolveVencimento('2026-11-25', null, 25), null);
  assert.equal(contas.resolveVencimento('2026-11-25', 0, 25), null);
  assert.equal(contas.resolveVencimento(null, 5, 25), null);
});

check('vencimento é limitado ao último dia do mês', () => {
  // fecha 28 de fevereiro, vence 31 -> 28/02 (mesmo mês, dia limitado)
  assert.equal(contas.resolveVencimento('2026-02-28', 31, 28), '2026-02-28');
});

// ---------------------------------------------------------------------------
// Status da fatura
// ---------------------------------------------------------------------------

const HOJE = civil('2026-12-03');

check('status: aberta (ainda fechando), aguardando, vencida e paga', () => {
  assert.equal(
    contas.statusFatura({ fechamento: '2026-12-25', vencimento: '2027-01-05', restante: 100 }, HOJE),
    'aberta'
  );
  assert.equal(
    contas.statusFatura({ fechamento: '2026-11-25', vencimento: '2026-12-05', restante: 100 }, HOJE),
    'aguardando'
  );
  assert.equal(
    contas.statusFatura({ fechamento: '2026-11-25', vencimento: '2026-12-05', restante: 100 }, civil('2026-12-06')),
    'vencida'
  );
  assert.equal(
    contas.statusFatura({ fechamento: '2026-11-25', vencimento: '2026-12-05', restante: 0 }, HOJE),
    'paga'
  );
});

check('status: fatura sem vencimento continua fechada/aguardando', () => {
  assert.equal(
    contas.statusFatura({ fechamento: '2026-11-25', vencimento: null, restante: 100 }, HOJE),
    'aguardando'
  );
});

// ---------------------------------------------------------------------------
// Alocação dos pagamentos
// ---------------------------------------------------------------------------

check('a descrição do pagamento marca a fatura (regra determinística)', () => {
  assert.equal(
    contas.extrairFaturaDaDescricao('Transferência de Carteira — fatura 25/11/2026'),
    '2026-11-25'
  );
  assert.equal(
    contas.extrairFaturaDaDescricao('Pagamento FATURA 05/12/2026'),
    '2026-12-05'
  );
  assert.equal(contas.extrairFaturaDaDescricao('Transferência de Carteira'), null);
  assert.equal(contas.extrairFaturaDaDescricao(''), null);
  assert.equal(contas.extrairFaturaDaDescricao(null), null);
});

check('a nota da fatura é tolerante ao formato (1 dígito, com ou sem ":")', () => {
  assert.equal(contas.extrairFaturaDaDescricao('fatura 5/12/2026'), '2026-12-05');
  assert.equal(contas.extrairFaturaDaDescricao('fatura: 05/12/2026'), '2026-12-05');
  assert.equal(contas.extrairFaturaDaDescricao('Fatura 05/12/2026'), '2026-12-05');
  // formato inválido não pode virar data
  assert.equal(contas.extrairFaturaDaDescricao('fatura 25-11-2026'), null);
  assert.equal(contas.extrairFaturaDaDescricao('fatura 32/12/2026'), null);
  assert.equal(contas.extrairFaturaDaDescricao('fatura 05/13/2026'), null);
});

check('pagamento sem marca vai pra fatura mais antiga em aberto (FIFO)', () => {
  const faturas = [
    faturaCrua('2026-11-25', '2026-12-05', 100),
    faturaCrua('2026-10-25', '2026-11-05', 200)
  ];

  const extra = contas.alocarPagamentos(
    faturas,
    [{ dataCivil: civil('2026-12-01'), valor: 150, descricao: 'Transferência' }],
    HOJE
  );

  // FIFO: a mais antiga (25/10) leva o pagamento inteiro (150 de 200)
  assert.equal(faturas[1].pago, 150);
  assert.equal(faturas[1].restante, 50);
  // a mais nova (25/11) não foi tocada — FIFO, não "a mais recente"
  assert.equal(faturas[0].pago, 0);
  assert.equal(faturas[0].restante, 100);
  assert.equal(extra, 0);
});

check('pagamento com valor exato vai pra fatura de mesmo valor', () => {
  const faturas = [
    faturaCrua('2026-10-25', '2026-11-05', 100),
    faturaCrua('2026-11-25', '2026-12-05', 50)
  ];

  contas.alocarPagamentos(
    faturas,
    [{ dataCivil: civil('2026-12-01'), valor: 50, descricao: 'Transferência' }],
    HOJE
  );

  assert.equal(faturas[1].pago, 50);
  assert.equal(faturas[1].restante, 0);
  assert.equal(faturas[0].pago, 0);
});

check('a marca da descrição vence a FIFO (pagamento parcial na fatura certa)', () => {
  const faturas = [
    faturaCrua('2026-10-25', '2026-11-05', 100),
    faturaCrua('2026-11-25', '2026-12-05', 50)
  ];

  contas.alocarPagamentos(
    faturas,
    [{
      dataCivil: civil('2026-12-01'),
      valor: 40,
      descricao: 'Transferência de Carteira — fatura 25/11/2026'
    }],
    HOJE
  );

  assert.equal(faturas[1].pago, 40);
  assert.equal(faturas[1].restante, 10);
  assert.equal(faturas[0].pago, 0);
});

check('pagamento em excesso vira pagamentoExtra', () => {
  const faturas = [faturaCrua('2026-10-25', '2026-11-05', 100)];

  const extra = contas.alocarPagamentos(
    faturas,
    [{ dataCivil: civil('2026-12-01'), valor: 150, descricao: 'Transferência' }],
    HOJE
  );

  assert.equal(faturas[0].pago, 100);
  assert.equal(faturas[0].restante, 0);
  assert.equal(extra, 50);
});

check('pagamento abaixo da tolerância não some (vira pagamentoExtra)', () => {
  // o centavo não pode evaporar: nem quita fatura nem some do sistema
  const faturas = [faturaCrua('2026-10-25', '2026-11-05', 100)];

  const extra = contas.alocarPagamentos(
    faturas,
    [{ dataCivil: civil('2026-12-01'), valor: 0.01, descricao: 'Transferência' }],
    HOJE
  );

  assert.equal(faturas[0].pago, 0);
  assert.equal(faturas[0].restante, 100);
  assert.equal(extra, 0.01);
});

check('pagamento que não bate não entra em fatura que ainda não fechou', () => {
  const faturas = [faturaCrua('2026-12-25', '2027-01-05', 100)];

  const extra = contas.alocarPagamentos(
    faturas,
    [{ dataCivil: civil('2026-12-01'), valor: 60, descricao: 'Transferência' }],
    HOJE
  );

  assert.equal(faturas[0].pago, 0);
  assert.equal(faturas[0].restante, 100);
  assert.equal(extra, 60);
});

check('pagamento com o valor exato quita a fatura que ainda está fechando', () => {
  // Pagamento antecipado: o usuário paga exatamente o total da fatura em
  // curso. O valor bate -> a fatura é quitada (é o que ele quis dizer).
  const faturas = [faturaCrua('2026-12-25', '2027-01-05', 100)];

  const extra = contas.alocarPagamentos(
    faturas,
    [{ dataCivil: civil('2026-12-01'), valor: 100, descricao: 'Transferência' }],
    HOJE
  );

  assert.equal(faturas[0].pago, 100);
  assert.equal(faturas[0].restante, 0);
  assert.equal(extra, 0);
});

check('alocação funciona sem dia de vencimento (fatura sem vencimento)', () => {
  const faturas = [faturaCrua('2026-10-25', null, 100)];

  const extra = contas.alocarPagamentos(
    faturas,
    [{ dataCivil: civil('2026-12-01'), valor: 100, descricao: 'Transferência' }],
    HOJE
  );

  assert.equal(faturas[0].pago, 100);
  assert.equal(faturas[0].restante, 0);
  assert.equal(extra, 0);
});

// ---------------------------------------------------------------------------
// buildFaturas (a visão completa)
// ---------------------------------------------------------------------------

const REGISTRO_CARTAO = [
  { conta: 'Nubank', tipo: 'CARTAO', isCartao: true, diaFechamento: 25, diaVencimento: 5, limite: 5000 },
  { conta: 'Carteira', tipo: 'CONTA', isCartao: false, diaFechamento: null, diaVencimento: null, limite: 0 }
];

check('buildFaturas agrupa as compras pela data de fechamento', () => {
  const entries = [
    lancamento('2026-11-10', -100, 'Mercado', 'Alimentação', 'Nubank'),
    lancamento('2026-11-20', -200, 'Gasolina', 'Transporte', 'Nubank'),
    lancamento('2026-12-02', -50, 'Café', 'Alimentação', 'Nubank')
  ];

  const resultado = contas.buildFaturas(entries, REGISTRO_CARTAO, HOJE, {});

  assert.equal(resultado.length, 1);
  const cartao = resultado[0];
  assert.equal(cartao.conta, 'Nubank');
  assert.equal(cartao.semFechamento, false);
  assert.equal(cartao.faturas.length, 2);

  // aberta primeiro (fechamento mais recente), histórico depois
  const aberta = cartao.faturas[0];
  assert.equal(aberta.fechamento, '2026-12-25');
  assert.equal(aberta.total, 50);
  assert.equal(aberta.status, 'aberta');
  assert.equal(aberta.count, 1);

  const antiga = cartao.faturas[1];
  assert.equal(antiga.fechamento, '2026-11-25');
  assert.equal(antiga.total, 300);
  assert.equal(antiga.vencimento, '2026-12-05');
  assert.equal(antiga.status, 'aguardando');
  assert.equal(antiga.count, 2);
});

check('buildFaturas ignora Transferência e Saldo na composição da fatura', () => {
  const entries = [
    lancamento('2026-11-10', -100, 'Mercado', 'Alimentação', 'Nubank'),
    lancamento('2026-11-15', -50, 'Transferência de Carteira', 'Transferência', 'Nubank'),
    lancamento('2026-11-15', -80, 'Ajuste', 'Saldo', 'Nubank')
  ];

  const cartao = contas.buildFaturas(entries, REGISTRO_CARTAO, HOJE, {})[0];

  assert.equal(cartao.faturas[0].total, 100);
  assert.equal(cartao.faturas[0].count, 1);
});

check('buildFaturas quita a fatura com o pagamento (Transferência positiva)', () => {
  const entries = [
    lancamento('2026-11-10', -100, 'Mercado', 'Alimentação', 'Nubank'),
    lancamento('2026-11-20', -200, 'Gasolina', 'Transporte', 'Nubank'),
    lancamento('2026-12-06', 300, 'Transferência de Carteira', 'Transferência', 'Nubank')
  ];

  const cartao = contas.buildFaturas(entries, REGISTRO_CARTAO, HOJE, {})[0];

  const paga = cartao.faturas.filter((f) => f.fechamento === '2026-11-25')[0];
  assert.equal(paga.total, 300);
  assert.equal(paga.pago, 300);
  assert.equal(paga.restante, 0);
  assert.equal(paga.status, 'paga');

  // a fatura paga não carrega os itens (é histórico)
  assert.equal(paga.itens, undefined);

  assert.equal(cartao.totalEmAberto, 0);
  assert.equal(cartao.qtdEmAberto, 0);
  assert.equal(cartao.limiteDisponivel, 5000);
});

check('buildFaturas: a perna NEGATIVA da transferência não quita fatura', () => {
  const entries = [
    lancamento('2026-11-10', -100, 'Mercado', 'Alimentação', 'Nubank'),
    lancamento('2026-11-20', -50, 'Transferência para Nubank', 'Transferência', 'Nubank')
  ];

  const cartao = contas.buildFaturas(entries, REGISTRO_CARTAO, HOJE, {})[0];

  assert.equal(cartao.faturas[0].total, 100);
  assert.equal(cartao.faturas[0].pago, 0);
});

check('buildFaturas: pagamento marcado na descrição quita a fatura certa', () => {
  const entries = [
    lancamento('2026-10-10', -100, 'Mercado', 'Alimentação', 'Nubank'),
    lancamento('2026-11-10', -50, 'Café', 'Alimentação', 'Nubank'),
    lancamento('2026-12-01', 40, 'Transferência de Carteira — fatura 25/11/2026', 'Transferência', 'Nubank')
  ];

  const cartao = contas.buildFaturas(entries, REGISTRO_CARTAO, HOJE, {})[0];

  const alvo = cartao.faturas.filter((f) => f.fechamento === '2026-11-25')[0];
  const outra = cartao.faturas.filter((f) => f.fechamento === '2026-10-25')[0];

  assert.equal(alvo.pago, 40);
  assert.equal(alvo.restante, 10);
  assert.equal(alvo.parcial, true);
  assert.equal(outra.pago, 0);
  assert.equal(outra.restante, 100);
});

check('buildFaturas: cartão SEM dia de fechamento aparece com aviso', () => {
  const registro = [
    { conta: 'Nubank', tipo: 'CARTAO', isCartao: true, diaFechamento: null, diaVencimento: 5, limite: 5000 }
  ];
  const entries = [lancamento('2026-11-10', -100, 'Mercado', 'Alimentação', 'Nubank')];

  const resultado = contas.buildFaturas(entries, registro, HOJE, {});

  assert.equal(resultado.length, 1);
  assert.equal(resultado[0].semFechamento, true);
  assert.equal(resultado[0].faturas.length, 0);
  assert.equal(resultado[0].totalEmAberto, 0);
});

check('buildFaturas: estorno maior que as compras vira crédito (nada a pagar)', () => {
  const entries = [
    lancamento('2026-11-10', -100, 'Mercado', 'Alimentação', 'Nubank'),
    lancamento('2026-11-15', 150, 'Estorno', 'Alimentação', 'Nubank')
  ];

  const cartao = contas.buildFaturas(entries, REGISTRO_CARTAO, HOJE, {})[0];

  assert.equal(cartao.faturas[0].total, 0);
  assert.equal(cartao.faturas[0].credito, 50);
  assert.equal(cartao.faturas[0].restante, 0);
  assert.equal(cartao.faturas[0].status, 'paga');
  // o crédito em favor LIBERA limite (o cartão usou menos do que o total)
  assert.equal(cartao.limiteDisponivel, 5050);
});

check('buildFaturas: conta que não é cartão não gera fatura', () => {
  const entries = [lancamento('2026-11-10', -100, 'Mercado', 'Alimentação', 'Carteira')];

  const resultado = contas.buildFaturas(entries, REGISTRO_CARTAO, HOJE, {});

  assert.equal(resultado.length, 1);
  assert.equal(resultado[0].conta, 'Nubank');
});

check('buildFaturas: limite disponível desconta as faturas em aberto', () => {
  const entries = [
    lancamento('2026-11-10', -100, 'Mercado', 'Alimentação', 'Nubank'),
    lancamento('2026-12-02', -50, 'Café', 'Alimentação', 'Nubank')
  ];

  const cartao = contas.buildFaturas(entries, REGISTRO_CARTAO, HOJE, {})[0];

  assert.equal(cartao.totalEmAberto, 150);
  assert.equal(cartao.limite, 5000);
  assert.equal(cartao.limiteDisponivel, 4850);
});

check('buildFaturas: as compras da fatura vêm ordenadas pela DATA, não pela linha', () => {
  // A linha 1 da planilha é a compra de 20/11 e a linha 2 é a de 10/11:
  // a lista precisa sair na ordem em que o usuário GASTOU (10/11 primeiro).
  const entries = [
    lancamento('2026-11-20', -200, 'Gasolina', 'Transporte', 'Nubank', 1),
    lancamento('2026-11-10', -100, 'Mercado', 'Alimentação', 'Nubank', 2),
    lancamento('2026-11-15', -50, 'Café', 'Alimentação', 'Nubank', 3)
  ];

  const cartao = contas.buildFaturas(entries, REGISTRO_CARTAO, HOJE, {})[0];
  const fatura = cartao.faturas.filter((f) => f.fechamento === '2026-11-25')[0];

  assert.equal(fatura.itens.length, 3);
  assert.deepEqual(
    fatura.itens.map((i) => i.descricao),
    ['Mercado', 'Café', 'Gasolina']
  );
  assert.deepEqual(
    fatura.itens.map((i) => i.rowIndex),
    [2, 3, 1]
  );
  assert.equal(fatura.total, 350);
});

check('buildFaturas: empate de data desempata pela linha (ordem estável)', () => {
  const entries = [
    lancamento('2026-11-10', -100, 'Mercado', 'Alimentação', 'Nubank', 5),
    lancamento('2026-11-10', -50, 'Café', 'Alimentação', 'Nubank', 2)
  ];

  const cartao = contas.buildFaturas(entries, REGISTRO_CARTAO, HOJE, {})[0];
  const fatura = cartao.faturas.filter((f) => f.fechamento === '2026-11-25')[0];

  assert.deepEqual(
    fatura.itens.map((i) => i.descricao),
    ['Café', 'Mercado']
  );
});

check('findContasSemRegistro aponta as contas dos lançamentos fora do registro', () => {
  const entries = [
    lancamento('2026-11-10', -100, 'Mercado', 'Alimentação', 'nubank'),
    lancamento('2026-11-11', -50, 'Farmácia', 'Saúde', 'Poupança')
  ];

  const semRegistro = contas.findContasSemRegistro(entries, REGISTRO_CARTAO);

  assert.deepEqual(semRegistro, ['Poupança']);
});

console.log(`\n${passed} verificações passaram.\n`);
