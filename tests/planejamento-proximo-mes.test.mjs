/**
 * Teste do planejamento do próximo mês (rascunho de previsões pro agente).
 *
 *   node tests/planejamento-proximo-mes.test.mjs
 *
 * A regra mora em `buildPlanejamentoProximoMes`
 * (pb_hooks/_lancamentos-domain.js) e o endpoint
 * GET /planejamento-proximo-mes só lê a planilha e repassa. Nada é gravado
 * no rascunho: o agente apresenta, o usuário aprova no chat e só então
 * grava via /append-entry (sem data e sem conta).
 */

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const domain = require(path.join(__dirname, '../pb_hooks/_lancamentos-domain.js'));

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

// Linha crua da aba Lançamentos: data, conta, valor, descrição, categoria,
// orçamento, observação. Previsão = sem data e sem conta.
function linha(data, conta, valor, descricao, categoria, orcamento, obs = '') {
  return [data, conta, valor, descricao, categoria, orcamento, obs];
}

const categorias = [
  { categoria: 'Salário', tipo: 'RENDA' },
  { categoria: 'Moradia', tipo: 'PRECISO' },
  { categoria: 'Empréstimos', tipo: 'PRECISO' },
  { categoria: 'Assinaturas', tipo: 'QUERO' },
  { categoria: 'Academia', tipo: 'QUERO' },
  { categoria: 'Restaurantes', tipo: 'QUERO' },
  { categoria: 'Outras', tipo: 'QUERO' },
  { categoria: 'Transferência', tipo: 'TRANSFERÊNCIA' }
];

// Histórico out/nov + origem dez/2026 + uma previsão já existente em jan/2027.
const rows = [
  // outubro e novembro (histórico de recorrência)
  linha('05/10/2026', 'ITAU', 5625, 'Salário', 'Salário', '31/10/2026'),
  linha('10/10/2026', 'ITAU', -2960, 'Aluguel', 'Moradia', '31/10/2026'),
  linha('15/10/2026', 'NUBANK', -53.90, 'YouTube Premium', 'Assinaturas', '31/10/2026'),
  linha('05/11/2026', 'ITAU', 5625, 'Salário', 'Salário', '30/11/2026'),
  linha('10/11/2026', 'ITAU', -2960, 'Aluguel', 'Moradia', '30/11/2026'),
  linha('15/11/2026', 'NUBANK', -53.90, 'YouTube Premium', 'Assinaturas', '30/11/2026'),
  linha('20/11/2026', 'NUBANK', -219.90, 'Academia', 'Academia', '30/11/2026'),
  // dezembro (origem)
  linha('05/12/2026', 'ITAU', 5625, 'Salário', 'Salário', '31/12/2026'),
  linha('10/12/2026', 'ITAU', -2960, 'Aluguel', 'Moradia', '31/12/2026'),
  linha('', '', -383, 'Empréstimo caução 9/12', 'Empréstimos', '31/12/2026'),
  linha('', '', -450, 'Seguro carro 10/10', 'Moradia', '31/12/2026'),
  linha('15/12/2026', 'NUBANK', -53.90, 'YouTube Premium', 'Assinaturas', '31/12/2026'),
  linha('20/12/2026', 'NUBANK', -219.90, 'Academia', 'Academia', '31/12/2026'),
  linha('12/12/2026', 'NUBANK', -180, 'Restaurante X', 'Restaurantes', '31/12/2026'),
  linha('18/12/2026', 'ITAU', -700, 'Conserto encanamento', 'Moradia', '31/12/2026'),
  linha('', '', 0, '13º salário', 'Salário', '31/12/2026'),
  linha('01/12/2026', 'ITAU', -1000, 'Transferência para poupança', 'Transferência', '31/12/2026'),
  // janeiro/2027: previsão já existente (não duplicar)
  linha('', '', -219.90, 'Academia', 'Academia', '31/01/2027')
];

const entries = domain.normalizeRows(rows);
const rascunho = domain.buildPlanejamentoProximoMes(entries, categorias, {
  orcamentoOrigem: '31/12/2026',
  hoje: '2026-12-25'
});

const porDescricao = (lista, trecho) =>
  lista.find((i) => i.descricao.toLowerCase().includes(trecho.toLowerCase()));

check('alvo default é o mês seguinte mantendo o dia (31/12 -> 31/01)', () => {
  assert.equal(rascunho.orcamentoOrigem.label, '31/12/2026');
  assert.equal(rascunho.orcamentoAlvo.label, '31/01/2027');
});

check('recorrente RENDA/PRECISO entra (salário e aluguel)', () => {
  assert.ok(porDescricao(rascunho.itens, 'Salário'));
  assert.ok(porDescricao(rascunho.itens, 'Aluguel'));
});

check('parcela no meio avança (9/12 -> 10/12)', () => {
  const item = porDescricao(rascunho.itens, 'Empréstimo caução');
  assert.ok(item);
  assert.equal(item.descricao, 'Empréstimo caução 10/12');
  assert.deepEqual(item.parcela, { atual: 9, total: 12, proxima: 10 });
});

check('parcela final não repete (10/10 fora, com motivo)', () => {
  assert.equal(porDescricao(rascunho.itens, 'Seguro carro'), undefined);
  const ignorado = porDescricao(rascunho.ignorados, 'Seguro carro');
  assert.equal(ignorado.motivo, 'parcela-final');
});

check('pontual sem recorrência fica fora (conserto)', () => {
  assert.equal(porDescricao(rascunho.itens, 'Conserto'), undefined);
  assert.equal(porDescricao(rascunho.ignorados, 'Conserto').motivo, 'sem-recorrencia');
});

check('QUERO comprometido estável entra (YouTube Premium)', () => {
  const item = porDescricao(rascunho.itens, 'YouTube');
  assert.ok(item);
  assert.equal(item.motivo, 'quero-comprometido');
});

check('QUERO do dia a dia não vira previsão (restaurante)', () => {
  assert.equal(porDescricao(rascunho.itens, 'Restaurante'), undefined);
  assert.equal(porDescricao(rascunho.ignorados, 'Restaurante').motivo, 'quero-dia-a-dia');
});

check('receita zerada não entra nem conta como disponível (13º)', () => {
  assert.equal(porDescricao(rascunho.itens, '13º'), undefined);
  assert.equal(porDescricao(rascunho.ignorados, '13º').motivo, 'valor-zerado');
  assert.equal(rascunho.resumo.rendaPrevista, 5625);
});

check('transferência fica fora', () => {
  assert.equal(porDescricao(rascunho.itens, 'Transferência'), undefined);
  assert.equal(porDescricao(rascunho.ignorados, 'Transferência').motivo, 'transferencia-ou-saldo');
});

check('previsão já existente no mês alvo não duplica (academia)', () => {
  assert.equal(porDescricao(rascunho.itens, 'Academia'), undefined);
  const existente = porDescricao(rascunho.jaExistentes, 'Academia');
  assert.ok(existente);
  assert.equal(existente.isFuturo, true);
});

check('itens vêm no formato do append-entry (sem data/conta, orçamento alvo)', () => {
  for (const item of rascunho.itens) {
    assert.equal(item.data, '');
    assert.equal(item.conta, '');
    assert.equal(item.orcamento, '31/01/2027');
    assert.ok(item.descricao && item.categoria && item.valor !== 0);
  }
});

check('resumo separa renda, PRECISO, QUERO comprometido e saldo base', () => {
  assert.equal(rascunho.resumo.rendaPrevista, 5625);
  assert.equal(rascunho.resumo.preciso, 2960 + 383);
  assert.equal(rascunho.resumo.queroComprometido, 53.90);
  assert.equal(rascunho.resumo.saldoBase, 5625 - 3343 - 53.90);
  // com a academia já existente, o QUERO comprometido sobe
  assert.equal(rascunho.resumoComExistentes.queroComprometido, 53.90 + 219.90);
});

check('clamp de fim de mês (31/01 -> 28/02)', () => {
  const r = domain.buildPlanejamentoProximoMes(entries, categorias, {
    orcamentoOrigem: '31/01/2027'
  });
  assert.equal(r.orcamentoAlvo.label, '28/02/2027');
});

check('sem histórico, PRECISO sem parcela vai pra duvidosos (não pros totais)', () => {
  const semHistorico = domain.normalizeRows([
    linha('05/12/2026', 'ITAU', 5000, 'Salário', 'Salário', '31/12/2026'),
    linha('10/12/2026', 'ITAU', -2000, 'Aluguel', 'Moradia', '31/12/2026'),
    linha('', '', -300, 'Geladeira 1/10', 'Moradia', '31/12/2026')
  ]);
  const r = domain.buildPlanejamentoProximoMes(semHistorico, categorias, {
    orcamentoOrigem: '31/12/2026'
  });
  assert.equal(r.itens.length, 1); // só a parcela
  assert.equal(r.itens[0].descricao, 'Geladeira 2/10');
  assert.equal(r.duvidosos.length, 2);
  assert.equal(r.resumo.rendaPrevista, 0);
});

check('detectarParcela ignora data e total implausível', () => {
  assert.equal(domain.detectarParcela('Fatura 12/2026', ''), null);
  assert.equal(domain.detectarParcela('Algo 3/99', ''), null);
  assert.deepEqual(
    domain.detectarParcela('Parcela 3 de 12 do sofá', ''),
    { atual: 3, total: 12, trecho: 'Parcela 3 de 12', indice: 0, fonte: 0 }
  );
});

console.log('');
console.log(passed + ' verificações passaram');
