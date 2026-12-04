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
    adiantamento: 0,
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

check('pagamento que não bate vira ADIANTAMENTO da fatura que ainda vai fechar', () => {
  // A fatura fecha dia 25/12; o pagamento é de 01/12 (antes do fechamento).
  // Ele NÃO pode virar "pagamento" da fatura — é adiantamento (o dinheiro já
  // está no cartão, mas a fatura ainda nem fechou).
  const faturas = [faturaCrua('2026-12-25', '2027-01-05', 100)];

  const extra = contas.alocarPagamentos(
    faturas,
    [{ dataCivil: civil('2026-12-01'), valor: 60, descricao: 'Transferência' }],
    HOJE
  );

  assert.equal(faturas[0].pago, 0);
  assert.equal(faturas[0].adiantamento, 60);
  assert.equal(faturas[0].restante, 40);
  assert.equal(extra, 0);
});

check('pagamento com o valor exato de fatura que ainda não fechou vira adiantamento', () => {
  // Pagamento antecipado: o usuário paga exatamente o total da fatura em
  // curso. Como a fatura AINDA NÃO FECHOU, não é "pagamento" dela — é
  // adiantamento (a fatura fica cobrada, sem sobra).
  const faturas = [faturaCrua('2026-12-25', '2027-01-05', 100)];

  const extra = contas.alocarPagamentos(
    faturas,
    [{ dataCivil: civil('2026-12-01'), valor: 100, descricao: 'Transferência' }],
    HOJE
  );

  assert.equal(faturas[0].pago, 0);
  assert.equal(faturas[0].adiantamento, 100);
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

check('buildFaturas: Transferência não compõe a fatura (é pagamento)', () => {
  const entries = [
    lancamento('2026-11-10', -100, 'Mercado', 'Alimentação', 'Nubank'),
    lancamento('2026-11-15', -50, 'Transferência de Carteira', 'Transferência', 'Nubank')
  ];

  const cartao = contas.buildFaturas(entries, REGISTRO_CARTAO, HOJE, {})[0];

  assert.equal(cartao.faturas[0].total, 100);
  assert.equal(cartao.faturas[0].count, 1);
});

check('buildFaturas: "Saldo" compõe a fatura do ciclo (correção do emissor)', () => {
  // O "Saldo" do cartão é a correção da fatura que o emissor informou
  // ("Fatura agosto", "Atualização fatura"). Sem isso as faturas em aberto
  // não fecham com o saldo do cartão.
  const entries = [
    lancamento('2026-11-10', -100, 'Mercado', 'Alimentação', 'Nubank'),
    lancamento('2026-11-15', -80, 'Atualização fatura', 'Saldo', 'Nubank')
  ];

  const cartao = contas.buildFaturas(entries, REGISTRO_CARTAO, HOJE, {})[0];

  assert.equal(cartao.faturas[0].total, 180);
  assert.equal(cartao.faturas[0].count, 2);
  assert.equal(cartao.totalEmAberto, 180);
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

check('REGRESSÃO: pagamento NÃO quita fatura que fecha depois dele', () => {
  // Este é o bug que fazia a app mostrar "pago R$ 3.843,80" na fatura de
  // 28/11/2026: a sobra do pagamento cascateava até uma fatura que só
  // fecharia depois. Pagamento só quita o que já FECHOU.
  const faturas = [
    faturaCrua('2026-09-28', '2026-10-05', 100), // já fechada antes do pagamento
    faturaCrua('2026-11-28', '2026-12-05', 500)  // fecha DEPOIS do pagamento
  ];

  const extra = contas.alocarPagamentos(
    faturas,
    [{ dataCivil: civil('2026-10-10'), valor: 150, descricao: 'Transferência' }],
    HOJE
  );

  // a fatura que já fechou levou o pagamento
  assert.equal(faturas[0].pago, 100);
  assert.equal(faturas[0].restante, 0);

  // a que fecha depois NÃO aparece como "paga" — é adiantamento
  assert.equal(faturas[1].pago, 0);
  assert.equal(faturas[1].adiantamento, 50);
  assert.equal(faturas[1].restante, 450);
  assert.equal(extra, 0);
});

check('a sobra do pagamento vira ADIANTAMENTO da próxima fatura que fecha', () => {
  const faturas = [
    faturaCrua('2026-09-28', '2026-10-05', 100),
    faturaCrua('2026-10-28', '2026-11-05', 400),
    faturaCrua('2026-11-28', '2026-12-05', 500)
  ];

  contas.alocarPagamentos(
    faturas,
    [{ dataCivil: civil('2026-10-10'), valor: 150, descricao: 'Transferência' }],
    HOJE
  );

  // a sobra (50) cobre a fatura que fecha em 28/10 — a mais antiga em aberto
  assert.equal(faturas[1].adiantamento, 50);
  assert.equal(faturas[1].restante, 350);
  // e NÃO pula para a seguinte
  assert.equal(faturas[2].adiantamento, 0);
  assert.equal(faturas[2].restante, 500);
});

check('buildFaturas: transferência do cartão PARA ELE MESMO não quita fatura', () => {
  // NUBANK → NUBANK: as duas pernas se anulam no saldo e o dinheiro nem
  // entra no cartão — não pode virar "pagamento de fatura".
  const entries = [
    lancamento('2026-11-10', -100, 'Mercado', 'Alimentação', 'Nubank'),
    lancamento('2026-11-15', 100, 'Transferência Nubank → Nubank', 'Transferência', 'Nubank'),
    lancamento('2026-11-15', -100, 'Transferência Nubank → Nubank', 'Transferência', 'Nubank')
  ];

  const cartao = contas.buildFaturas(entries, REGISTRO_CARTAO, HOJE, {})[0];

  assert.equal(cartao.faturas[0].total, 100);
  assert.equal(cartao.faturas[0].pago, 0);
  assert.equal(cartao.faturas[0].restante, 100);
});

check('buildFaturas: pagamento com a outra perna em OUTRA conta quita a fatura', () => {
  const entries = [
    lancamento('2026-11-10', -100, 'Mercado', 'Alimentação', 'Nubank'),
    lancamento('2026-12-06', 100, 'Transferência de Carteira', 'Transferência', 'Nubank'),
    lancamento('2026-12-06', -100, 'Transferência para Nubank', 'Transferência', 'Carteira')
  ];

  const cartao = contas.buildFaturas(entries, REGISTRO_CARTAO, HOJE, {})[0];

  assert.equal(cartao.faturas[0].pago, 100);
  assert.equal(cartao.faturas[0].restante, 0);
  assert.equal(cartao.faturas[0].status, 'paga');
});

check('buildFaturas: a nota com o VENCIMENTO também marca a fatura', () => {
  // Sem a nota, o FIFO pagaria a fatura mais antiga (25/10). A nota
  // "fatura 05/12/2026" aponta o VENCIMENTO da fatura que fecha em 25/11.
  const entries = [
    lancamento('2026-10-10', -100, 'Mercado', 'Alimentação', 'Nubank'),
    lancamento('2026-11-10', -50, 'Café', 'Alimentação', 'Nubank'),
    lancamento('2026-12-01', 40, 'Transferência de Carteira — fatura 05/12/2026', 'Transferência', 'Nubank'),
    lancamento('2026-12-01', -40, 'Transferência para Nubank', 'Transferência', 'Carteira')
  ];

  const cartao = contas.buildFaturas(entries, REGISTRO_CARTAO, HOJE, {})[0];

  const alvo = cartao.faturas.filter((f) => f.fechamento === '2026-11-25')[0];
  const antiga = cartao.faturas.filter((f) => f.fechamento === '2026-10-25')[0];

  assert.equal(alvo.pago, 40);
  assert.equal(alvo.restante, 10);
  assert.equal(antiga.pago, 0);
  assert.equal(antiga.restante, 100);
});

check('CENÁRIO REAL (escala 1:10): as faturas em aberto fecham com o saldo do cartão', () => {
  // Réplica da planilha real (NUBANK, fecha 28 / vence 5):
  //   - o "Saldo" do cartão é a correção da fatura que o emissor informou;
  //   - os pagamentos são transferências de outra conta;
  //   - o saldo do cartão e as faturas em aberto têm que dar o MESMO número.
  const registro = [
    { conta: 'Nubank', tipo: 'CARTAO', isCartao: true, diaFechamento: 28, diaVencimento: 5, limite: 0 },
    { conta: 'Nuconta', tipo: 'CONTA', isCartao: false, diaFechamento: null, diaVencimento: null, limite: 0 }
  ];

  const entries = [
    // ciclo que fecha em 28/08
    lancamento('2026-08-08', -50, 'Fatura agosto', 'Saldo', 'Nubank', 1),
    lancamento('2026-08-20', -100, 'Mercado', 'Alimentação', 'Nubank', 2),
    // ciclo que fecha em 28/09
    lancamento('2026-08-31', -30, 'Atualização fatura', 'Saldo', 'Nubank', 3),
    lancamento('2026-09-15', -200, 'Restaurante', 'Alimentação', 'Nubank', 4),
    // ciclo que fecha em 28/10
    lancamento('2026-10-10', -300, 'Farmácia', 'Saúde', 'Nubank', 5),
    // pagamentos (perna positiva no cartão + perna negativa na origem)
    lancamento('2026-09-07', 200, 'Transferência de Nuconta', 'Transferência', 'Nubank', 6),
    lancamento('2026-09-07', -200, 'Transferência para Nubank', 'Transferência', 'Nuconta', 7),
    lancamento('2026-10-09', 180, 'Transferência de Nuconta', 'Transferência', 'Nubank', 8),
    lancamento('2026-10-09', -180, 'Transferência para Nubank', 'Transferência', 'Nuconta', 9),
    lancamento('2026-11-05', 300, 'Transferência de Nuconta', 'Transferência', 'Nubank', 10),
    lancamento('2026-11-05', -300, 'Transferência para Nubank', 'Transferência', 'Nuconta', 11)
  ];

  const cartao = contas.buildFaturas(entries, registro, HOJE, {})[0];

  // ciclo 28/08: 50 + 100 = 150 → pago pelo pagamento de 07/09
  const c1 = cartao.faturas.filter((f) => f.fechamento === '2026-08-28')[0];
  assert.equal(c1.total, 150);
  assert.equal(c1.pago, 150);
  assert.equal(c1.restante, 0);

  // ciclo 28/09: 30 + 200 = 230, menos o adiantamento de 50 (pago em 07/09)
  const c2 = cartao.faturas.filter((f) => f.fechamento === '2026-09-28')[0];
  assert.equal(c2.total, 230);
  assert.equal(c2.adiantamento, 50);
  assert.equal(c2.pago, 180);
  assert.equal(c2.restante, 0);

  // ciclo 28/10: 300 → pago pelo pagamento de 05/11
  const c3 = cartao.faturas.filter((f) => f.fechamento === '2026-10-28')[0];
  assert.equal(c3.total, 300);
  assert.equal(c3.pago, 300);
  assert.equal(c3.restante, 0);

  assert.equal(cartao.totalEmAberto, 0);
  assert.equal(cartao.pagamentoExtra, 0);

  // e o saldo do cartão bate com as faturas em aberto
  const saldoCartao = entries
    .filter((e) => e.conta === 'Nubank')
    .reduce((acc, e) => acc + e.valor, 0);
  assert.equal(saldoCartao, 0);
  assert.equal(cartao.totalEmAberto + saldoCartao, 0);
});

// ---------------------------------------------------------------------------
// Faturas no intervalo do dashboard (o card do cartão no dashboard)
// ---------------------------------------------------------------------------

check('faturasNoIntervalo: só devolve as faturas do período, pela data de vencimento', () => {
  const entries = [
    lancamento('2026-09-10', -100, 'Mercado', 'Alimentação', 'Nubank'),    // fecha 25/09 -> vence 05/10
    lancamento('2026-10-10', -200, 'Farmácia', 'Saúde', 'Nubank'),          // fecha 25/10 -> vence 05/11
    lancamento('2026-11-10', -300, 'Restaurante', 'Alimentação', 'Nubank'), // fecha 25/11 -> vence 05/12
    lancamento('2026-12-01', -400, 'Loja', 'Compras', 'Nubank')             // fecha 25/12 -> vence 05/01/2027
  ];

  const cartao = contas.buildFaturas(entries, REGISTRO_CARTAO, HOJE, {})[0];
  const lista = contas.faturasNoIntervalo(cartao, civil('2026-11-29'), civil('2027-01-08'));

  // só as duas faturas que vencem dentro do período, em ordem crescente
  assert.equal(lista.length, 2);
  assert.equal(lista[0].dataLabel, '05-12-2026');
  assert.equal(lista[0].total, 300);
  assert.equal(lista[1].dataLabel, '05-01-2027');
  assert.equal(lista[1].total, 400);
});

check('faturasNoIntervalo: o rótulo da fatura é DD-MM-YYYY', () => {
  const entries = [lancamento('2026-11-10', -300, 'Restaurante', 'Alimentação', 'Nubank')];
  const cartao = contas.buildFaturas(entries, REGISTRO_CARTAO, HOJE, {})[0];
  const lista = contas.faturasNoIntervalo(cartao, civil('2026-11-29'), civil('2027-01-08'));

  assert.equal(lista[0].dataLabel, '05-12-2026');
  assert.equal(lista[0].vencimento, '2026-12-05');
  assert.equal(lista[0].fechamento, '2026-11-25');
});

check('faturasNoIntervalo: cartão sem dia de vencimento usa o fechamento', () => {
  const registro = [
    { conta: 'Nubank', tipo: 'CARTAO', isCartao: true, diaFechamento: 28, diaVencimento: null, limite: 0 }
  ];
  const entries = [lancamento('2026-11-10', -100, 'Mercado', 'Alimentação', 'Nubank')];

  const cartao = contas.buildFaturas(entries, registro, HOJE, {})[0];
  const lista = contas.faturasNoIntervalo(cartao, civil('2026-11-01'), civil('2026-12-31'));

  assert.equal(lista.length, 1);
  assert.equal(lista[0].vencimento, null);
  assert.equal(lista[0].dataLabel, '28-11-2026');
});

check('faturasNoIntervalo: cartão sem fatura devolve lista vazia', () => {
  assert.deepEqual(contas.faturasNoIntervalo(undefined, civil('2026-11-01'), civil('2026-12-31')), []);
  assert.deepEqual(contas.faturasNoIntervalo({ faturas: [] }, civil('2026-11-01'), civil('2026-12-31')), []);
});

check('faturasNoIntervalo: fatura fora do período não aparece', () => {
  const entries = [lancamento('2026-09-10', -100, 'Mercado', 'Alimentação', 'Nubank')];
  const cartao = contas.buildFaturas(entries, REGISTRO_CARTAO, HOJE, {})[0];

  // vence em 05/10/2026 — fora de 29/11/2026 .. 08/01/2027
  assert.equal(contas.faturasNoIntervalo(cartao, civil('2026-11-29'), civil('2027-01-08')).length, 0);
});

check('faturasNoIntervalo: os limites do período são estritos (> hoje-5 e < hoje+35)', () => {
  // A fatura vence em 05/12/2026. Ela NÃO entra quando o limite bate
  // exatamente na data dela, e entra um dia antes do limite.
  const entries = [lancamento('2026-11-10', -300, 'Restaurante', 'Alimentação', 'Nubank')];
  const cartao = contas.buildFaturas(entries, REGISTRO_CARTAO, HOJE, {})[0];

  // vencimento exatamente no fim do período -> fora
  assert.equal(contas.faturasNoIntervalo(cartao, civil('2026-11-29'), civil('2026-12-05')).length, 0);
  // vencimento exatamente no início do período -> fora
  assert.equal(contas.faturasNoIntervalo(cartao, civil('2026-12-05'), civil('2027-01-08')).length, 0);
  // um dia antes do fim -> dentro
  assert.equal(contas.faturasNoIntervalo(cartao, civil('2026-11-29'), civil('2026-12-06')).length, 1);
  // um dia depois do início -> dentro
  assert.equal(contas.faturasNoIntervalo(cartao, civil('2026-12-04'), civil('2027-01-08')).length, 1);
});

console.log(`\n${passed} verificações passaram.\n`);
