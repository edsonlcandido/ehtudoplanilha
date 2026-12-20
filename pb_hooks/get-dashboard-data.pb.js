/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook com os dados agregados do Dashboard
 * Endpoint: GET /get-dashboard-data
 *
 * O dashboard NÃO faz mais nenhuma agregação no frontend: cards de orçamento,
 * saldo por conta, orçamentos em destaque e opções de filtro chegam prontos.
 *
 * Query params (todos opcionais):
 *   - hoje   "YYYY-MM-DD" dia local do cliente (define o intervalo dos
 *            orçamentos em destaque: hoje-5 .. hoje+35). Sem ele, usa o
 *            dia do servidor.
 *   - fresh  '1' ignora o cache do servidor
 *
 * Resposta:
 *   {
 *     success, hoje,
 *     intervalo: { inicioSerial, fimSerial },
 *     budgets: [{ serial, label, sum, incomes, expenses, count, inInterval }],
 *     budgetsInInterval: [serial...],
 *     accounts: [{ conta, total, count, isCartao, excluidoDoTotal,
 *                  faturas: [{ dataLabel, total, pago, restante, status,
 *                               vencimento, fechamento }] }],
 *     meta: { contas[], categorias[], descricoes[], orcamentos[] },
 *     resumo: { receitas, despesas, saldo, count },
 *     totalLancamentos
 *   }
 *
 * ⚠️ `faturas` só existe nas contas do tipo CARTAO: são as faturas do
 * intervalo do dashboard (hoje-5 .. hoje+35), pela data de VENCIMENTO.
 *
 * ⚠️ Os RESUMOS (`budgets` e `resumo`) IGNORAM a categoria "Transferência"
 * (`domain.semTransferencias`): ela não é receita nem despesa, e somar as
 * duas pernas inflava os dois lados do mês. O saldo por conta (`accounts`)
 * soma tudo — a transferência move o saldo real da conta.
 */

routerAdd('GET', '/get-dashboard-data', (c) => {
  try {
    const gsheets = require(`${__hooks}/_google-sheets-helper.js`);
    const domain = require(`${__hooks}/_lancamentos-domain.js`);
    const contasDomain = require(`${__hooks}/_contas-domain.js`);

    const auth = c.auth;
    if (!auth || !auth.id) {
      return c.json(401, { error: 'Usuário não autenticado' });
    }

    const query = c.requestInfo().query || {};
    const fresh = query.fresh === '1' || query.fresh === 'true';

    const googleInfo = gsheets.getGoogleInfo(auth.id);
    if (!googleInfo) {
      return c.json(404, { error: 'Informações do Google não encontradas. Execute a autorização OAuth.' });
    }

    const sheet = gsheets.getLancamentosRows(googleInfo, { fresh: fresh });
    if (!sheet.ok) {
      console.log('[get-dashboard-data] Falha ao buscar:', sheet.status, sheet.error);
      const status = sheet.status >= 400 && sheet.status < 600 ? sheet.status : 500;
      return c.json(status, { error: 'Erro ao buscar dados da planilha' });
    }

    const entries = domain.normalizeRows(sheet.rows);

    // Os RESUMOS do dashboard (cards por orçamento + resumo geral) IGNORAM a
    // categoria "Transferência": é dinheiro trocando de conta, não receita nem
    // despesa — somar as duas pernas inflava os dois lados do mês.
    // O saldo por conta e os orçamentos em destaque continuam com tudo.
    const entriesResumo = domain.semTransferencias(entries);

    // Intervalo de referência (orçamentos "em destaque")
    const hoje = query.hoje ? String(query.hoje) : domain.formatDateInput(domain.civilToday());
    const hojeCivil = domain.parseDateValue(hoje) || domain.civilToday();

    const meta = domain.buildMeta(entries, hojeCivil);
    const intervalo = domain.intervalSerials(hoje);

    const entriesInInterval = domain.filterByInterval(entries, intervalo.startSerial, intervalo.endSerial);

    // Orçamentos com lançamentos dentro do intervalo
    const budgetsInInterval = [];
    const inIntervalSet = {};
    domain.aggregateByBudget(entriesInInterval).forEach(function (b) {
      budgetsInInterval.push(b.serial);
      inIntervalSet[b.serial] = true;
    });

    // Cards de orçamento (todos, com flag dos que estão no intervalo).
    // Sem transferência: um orçamento que só tem transferência não gera card.
    const budgets = domain.aggregateByBudget(entriesResumo).map(function (b) {
      return {
        serial: b.serial,
        label: b.label,
        sum: b.sum,
        incomes: b.incomes,
        expenses: b.expenses,
        count: b.count,
        inInterval: inIntervalSet[b.serial] === true
      };
    });

    // Saldo por conta (todos os lançamentos, inclusive futuros)
    //
    // Anotado com o REGISTRO DE CONTAS (aba "Contas"): uma conta marcada
    // como CARTAO recebe `excluidoDoTotal: true` — o saldo de um cartão de
    // crédito é DÍVIDA (fatura em aberto), não dinheiro na conta, então não
    // compõe o saldo total. Quem soma é o frontend, obedecendo a marca.
    //
    // Se a aba "Contas" não existir (planilha antiga), a lista vem vazia e
    // nenhuma conta é tratada como cartão — o comportamento é o de sempre.
    const contasSheet = gsheets.getContasRows(googleInfo, {});
    const contas = contasSheet.ok ? contasDomain.normalizeContasRows(contasSheet.rows) : [];
    const accounts = contasDomain.annotateAccounts(
        domain.aggregateByAccount(entries),
        contas
    );

    // Faturas dos CARTÕES no intervalo do dashboard (hoje-5 .. hoje+35).
    //
    // O card do cartão no dashboard não mostra o saldo (o saldo de um cartão
    // é DÍVIDA, não dinheiro na conta): ele mostra as FATURAS do período,
    // uma linha por fatura ("fatura 05-12-2026 R$ 6.994,00").
    //
    // A fatura é DERIVADA (nada é armazenado) e o filtro de intervalo é a
    // MESMA regra dos orçamentos em destaque — o "hoje" é o do CLIENTE.
    const faturasPorCartao = contasDomain.buildFaturas(entries, contas, hojeCivil, { maxFaturas: 60 });
    const cartoesPorChave = {};
    faturasPorCartao.forEach(function (cartao) {
        cartoesPorChave[contasDomain.normalizeContaKey(cartao.conta)] = cartao;
    });

    const intervaloCivil = domain.intervalCivil(hoje);
    const accountsComFaturas = accounts.map(function (acc) {
        if (!acc.isCartao) return acc;

        const cartao = cartoesPorChave[contasDomain.normalizeContaKey(acc.conta)];
        const faturas = contasDomain.faturasNoIntervalo(cartao, intervaloCivil.inicio, intervaloCivil.fim);

        return Object.assign({}, acc, {
            // Cartão SEM dia de fechamento não tem fatura (o app avisa na
            // tela de Contas). Aqui a lista vem vazia.
            semFechamento: !cartao || cartao.semFechamento === true,
            faturas: faturas
        });
    });

    return c.json(200, {
      success: true,
      hoje: hoje,
      intervalo: {
        inicioSerial: intervalo.startSerial,
        fimSerial: intervalo.endSerial
      },
      budgets: budgets,
      budgetsInInterval: budgetsInInterval,
      accounts: accountsComFaturas,
      meta: meta,
      // O dashboard não tem filtro de tipo: o total soma tudo, inclusive os
      // lançamentos futuros, MENOS a categoria "Transferência" (mesma base
      // dos cards por orçamento). O saldo por conta soma tudo.
      resumo: domain.summarize(entriesResumo),
      totalLancamentos: entries.length
    });
  } catch (e) {
    console.log('[get-dashboard-data] EXCEÇÃO não tratada:', e && e.message, e && e.stack);
    return c.json(500, { error: 'Erro interno do servidor', detail: e && e.message });
  }
}, $apis.requireAuth());
