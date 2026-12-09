/**
 * Módulo para gerenciamento da seção de detalhes
 * Mostra top 10 categorias, gráfico por tipo e lançamentos da categoria
 *
 * Todos os agregados vêm do BACKEND (/get-dashboard-details): aqui é só
 * renderização e seleção de estado (qual orçamento está selecionado).
 */

import type { AccountSummary, CategoriaAggregate, DashboardDetails, SheetEntry } from '../types';
import { formatarMoeda } from './financial-cards';
import { renderCategoryBudgetChart } from './category-budget-chart';
import lancamentosService from '../services/lancamentos';

/**
 * Template HTML para a seção de detalhes
 * Nota: "Saldo e contas" agora fica fora desta seção, no dashboard__balance-section
 */
const detailsTemplate = `
  <!-- Gráfico de Despesas por Tipo -->
  <div id="categoryBudgetChart" style="margin-top:1rem;"></div>

  <div class="details__top-categories" style="margin-top:1rem;">
    <h3 class="details__title">Top 10 Gastos por Categoria</h3>
    <div class="category-cards" id="detail-categories-cards">
      <!-- Cards de categorias serão renderizados aqui -->
    </div>
  </div>

  <div class="details__category-entries details__category-entries--hidden" id="detail-entries">
    <h3 class="details__title" id="detail-entries-title">
      <span id="lancamentos">Lançamentos</span>
    </h3>
    <div class="category-entries-list" id="entries-list">
      <!-- Lançamentos serão renderizados aqui -->
    </div>
  </div>
`;

/**
 * Inicializa a seção de detalhes
 * @param budgetsInInterval - Seriais dos orçamentos em destaque (seleção inicial)
 * @param accounts - Saldo por conta (todas as contas)
 */
export async function inicializarDetalhes(
  budgetsInInterval: number[],
  accounts: AccountSummary[]
): Promise<void> {
  const container = document.querySelector('.details') as HTMLElement;
  if (!container) return;

  // Estado de orçamentos selecionados
  let selectedBudgets: number[] = [...(budgetsInInterval || [])];

  // Últimos detalhes recebidos do backend (pra desenhar os lançamentos da categoria)
  let currentDetails: DashboardDetails | null = null;

  /*
   * ⚠️ REMOVIDO (PRD-014): a exclusão MANUAL de contas do saldo total.
   *
   * Antes, clicar no card de uma conta a tirava do total, e a lista ficava
   * salva no localStorage (`excludedAccounts`). Isso dava dois problemas:
   * a exclusão era por navegador (não viajava entre dispositivos) e não
   * tinha relação nenhuma com a conta ser um cartão de crédito.
   *
   * Agora a única conta fora do saldo total é o CARTÃO DE CRÉDITO — e essa
   * marca vem do BACKEND (registro de contas, aba "Contas" → `excluidoDoTotal`).
   * O card não é mais clicável.
   *
   * A chave antiga é removida do localStorage pra não deixar lixo.
   */
  const STORAGE_KEY_LEGADO = 'excludedAccounts';
  try {
    localStorage.removeItem(STORAGE_KEY_LEGADO);
  } catch (error) {
    console.error('Erro ao limpar contas excluídas (legado):', error);
  }

  /**
   * Renderiza o gráfico de despesas por tipo
   * @param grafico - fatias já calculadas pelo backend
   */
  const renderizarGraficoRosca = async (
    grafico: DashboardDetails['grafico'],
    retryCount: number = 0
  ): Promise<void> => {
    const MAX_RETRIES = 3;

    const chartContainer = document.getElementById('categoryBudgetChart');
    if (!chartContainer) {
      if (retryCount < MAX_RETRIES) {
        setTimeout(() => renderizarGraficoRosca(grafico, retryCount + 1), 200);
        return;
      }
      console.warn('[Details] Container categoryBudgetChart não encontrado. Gráfico não será renderizado.');
      return;
    }

    renderCategoryBudgetChart('categoryBudgetChart', grafico || []);
  };

  /**
   * Soma o saldo das contas que COMPÕEM o saldo total.
   *
   * A única conta fora do total é o CARTÃO DE CRÉDITO — o saldo de um cartão
   * é DÍVIDA (fatura em aberto), não dinheiro na conta. A marca vem do
   * BACKEND (`excluidoDoTotal` no DTO das contas, PRD-014): a regra é do
   * servidor, o frontend só obedece.
   */
  const somarSaldoTotal = (): number => {
    return accounts.reduce((acc, item) => {
      if (item.excluidoDoTotal) return acc;
      return acc + item.total;
    }, 0);
  };

  /**
   * ✨ Renderiza TODAS as contas (sem filtro de budget)
   * Agora renderiza na seção dashboard__balance-section ao invés de dentro do container details
   */
  const renderizarTodasAsContas = (): void => {
    const elSaldo = document.querySelector('#detail-saldo') as HTMLElement;
    const elAccounts = document.querySelector('#detail-accounts-cards') as HTMLElement;
    const elAggregates = document.querySelector('.dashboard__balance-section .details__aggregates') as HTMLElement;

    // Remove classe de loading
    if (elAggregates) {
      elAggregates.classList.remove('loading');
    }

    // Calcula saldo total (cartões de crédito e exclusões manuais fora)
    const saldoTotal = somarSaldoTotal();

    if (elSaldo) {
      elSaldo.textContent = formatarMoeda(saldoTotal);
    }

    // Renderiza cards de contas
    if (elAccounts) {
      elAccounts.innerHTML = '';

      accounts.forEach((item) => {
        const conta = item.conta;
        const total = item.total;
        const isCartao = item.isCartao === true;

        const card = document.createElement('div');
        // O card NÃO é clicável: a única conta fora do saldo total é o
        // cartão de crédito, e isso é decidido pelo backend.
        card.className = `details__card${isCartao ? ' details__card--cartao' : ''}`;
        card.dataset.conta = conta;

        // Cria estrutura do card com checkbox
        const cardContent = document.createElement('div');
        cardContent.className = 'details__card-content';

        if (isCartao) {
          // CARTÃO DE CRÉDITO: no lugar do saldo, o card mostra as FATURAS
          // do período (hoje-5 .. hoje+35) — o saldo de um cartão é DÍVIDA
          // (fatura em aberto), não dinheiro na conta, então ele não compõe
          // o saldo total. As faturas chegam prontas do backend.
          card.title =
            'Cartão de crédito: faturas do período. O saldo é uma fatura em aberto, então fica fora do saldo total';

          const info = document.createElement('div');
          info.className = 'details__card-info';
          info.innerHTML = `
            <span class="details__card-icon">💳</span>
            <span class="details__card-title">${conta}</span>
          `;
          cardContent.appendChild(info);

          const faturas = item.faturas || [];
          const lista = document.createElement('div');
          lista.className = 'details__card-faturas';

          if (faturas.length === 0) {
            const aviso = document.createElement('span');
            aviso.className = 'details__card-faturas__vazio';
            aviso.textContent = item.semFechamento
              ? 'Sem dia de fechamento configurado'
              : 'Nenhuma fatura no período';
            lista.appendChild(aviso);
          } else {
            faturas.forEach((fatura) => {
              const linha = document.createElement('div');
              linha.className = 'details__card-fatura';

              const data = document.createElement('span');
              data.className = 'details__card-fatura__data';
              data.textContent = `fatura ${fatura.dataLabel}`;

              const valor = document.createElement('span');
              valor.className = 'details__card-fatura__valor';
              valor.textContent = formatarMoeda(fatura.total);

              linha.appendChild(data);
              linha.appendChild(valor);
              lista.appendChild(linha);
            });
          }

          cardContent.appendChild(lista);
          card.appendChild(cardContent);

          // ⚠️ Sem botão de ajuste de saldo no cartão: o ajuste é da conta
          // (caixa), e o cartão só tem fatura.
          elAccounts.appendChild(card);
          return;
        }

        cardContent.innerHTML = `
          <div class="details__card-info">
            <span class="details__card-icon"></span>
            <span class="details__card-title">${conta}</span>
            <span class="details__card-value">${formatarMoeda(total)}</span>
          </div>
        `;

        card.appendChild(cardContent);

        // Botão de ajuste de saldo da conta (dispara o modal de ajuste)
        const adjustBtn = document.createElement('button');
        adjustBtn.type = 'button';
        adjustBtn.className = 'details__card-adjust';
        adjustBtn.title = `Ajustar saldo de ${conta}`;
        adjustBtn.setAttribute('aria-label', `Ajustar saldo de ${conta}`);
        adjustBtn.textContent = '⚖️';
        adjustBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          document.dispatchEvent(new CustomEvent('balance:adjust', {
            detail: { conta }
          }));
        });
        card.appendChild(adjustBtn);

        elAccounts.appendChild(card);
      });

      // Configura o botão de toggle
      const toggleBtn = document.querySelector('#toggle-accounts-btn') as HTMLButtonElement;
      if (toggleBtn && elAccounts) {
        const updateToggleButton = () => {
          const isHidden = elAccounts.classList.contains('details__cards--hidden');
          toggleBtn.textContent = isHidden ? '👁️ Mostrar contas' : '🙈 Ocultar contas';
        };

        // Remove listener anterior se existir
        const oldListener = (toggleBtn as any)._toggleListener;
        if (oldListener) {
          toggleBtn.removeEventListener('click', oldListener);
        }

        // Adiciona novo listener
        const toggleListener = () => {
          elAccounts.classList.toggle('details__cards--hidden');
          updateToggleButton();
        };
        (toggleBtn as any)._toggleListener = toggleListener;
        toggleBtn.addEventListener('click', toggleListener);

        // Atualiza texto inicial
        updateToggleButton();
      }
    }
  };

  /**
   * Renderiza lançamentos de uma categoria específica
   */
  const renderizarLancamentosCategoria = (categoria: string): void => {
    const elEntries = container.querySelector('#detail-entries') as HTMLElement;
    const elEntriesTitle = container.querySelector('#detail-entries-title') as HTMLElement;
    const elEntriesList = container.querySelector('#entries-list') as HTMLElement;

    if (!elEntries || !elEntriesList || !elEntriesTitle) return;

    // Atualiza título
    elEntriesTitle.innerHTML = `<span id="lancamentos">Lançamentos da Categoria: ${categoria}</span>`;

    // Lançamentos da categoria (já filtrados pelo backend)
    const lancamentos: SheetEntry[] = (currentDetails?.entradasPorCategoria || {})[categoria] || [];

    // Mostra seção e renderiza lançamentos
    elEntries.classList.remove('details__category-entries--hidden');
    elEntriesList.innerHTML = '';

    if (lancamentos.length === 0) {
      elEntriesList.innerHTML = '<p class="category-entries-empty">Nenhum lançamento encontrado nesta categoria.</p>';
      return;
    }

    lancamentos.forEach(lancamento => {
      const entryCard = document.createElement('div');
      entryCard.className = 'category-entry-card';

      entryCard.innerHTML = `
        <div class="category-entry-card__date">${lancamento.dataLabel || '--'}</div>
        <div class="category-entry-card__description">${lancamento.descricao || 'Sem descrição'}</div>
        <div class="category-entry-card__value">${formatarMoeda(lancamento.valor || 0)}</div>
      `;

      elEntriesList.appendChild(entryCard);
    });

    // Faz scroll suave até a seção de lançamentos
    setTimeout(() => {
      const lancamentosAnchor = document.getElementById('lancamentos');
      if (lancamentosAnchor) {
        lancamentosAnchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 100);
  };

  /**
   * Renderiza os cards das top categorias
   */
  const renderizarTopCategorias = (topCategorias: CategoriaAggregate[]): void => {
    const elCategoriesCards = container.querySelector('#detail-categories-cards') as HTMLElement;
    if (!elCategoriesCards) return;

    elCategoriesCards.innerHTML = '';

    topCategorias.forEach((item, idx) => {
      const card = document.createElement('div');
      card.className = 'category-card';
      card.dataset.categoria = item.categoria;

      card.innerHTML = `
        <div class="category-card__rank">#${idx + 1}</div>
        <div class="category-card__content">
          <div class="category-card__name">${item.categoria}</div>
          <div class="category-card__value">${formatarMoeda(item.total)}</div>
        </div>
      `;

      // Adiciona evento de clique para mostrar lançamentos e fazer scroll
      card.addEventListener('click', () => {
        // Remove seleção anterior dos cards de categorias
        elCategoriesCards.querySelectorAll('.category-card').forEach(c => {
          c.classList.remove('category-card--selected');
        });

        // Remove seleção dos cards de contas
        const elAccounts = document.querySelector('#detail-accounts-cards') as HTMLElement;
        if (elAccounts) {
          elAccounts.querySelectorAll('.details__card').forEach(c => {
            c.classList.remove('details__card--selected');
          });
        }

        // Adiciona seleção ao card clicado
        card.classList.add('category-card--selected');

        // Renderiza lançamentos da categoria e faz scroll
        renderizarLancamentosCategoria(item.categoria);
      });

      elCategoriesCards.appendChild(card);
    });
  };

  /**
   * Busca no backend os detalhes dos orçamentos selecionados e renderiza
   */
  const renderizarDetalhes = async (orcamentos: number[]): Promise<void> => {
    // Injeta template e mostra container
    container.innerHTML = detailsTemplate;
    container.style.display = '';

    // Seletores do DOM
    const elCategoriesCards = container.querySelector('#detail-categories-cards') as HTMLElement;

    let details: DashboardDetails;
    try {
      details = await lancamentosService.fetchDashboardDetails(orcamentos);
    } catch (error) {
      console.error('[Details] Erro ao buscar detalhes:', error);
      return;
    }

    currentDetails = details;

    // Atualiza top 10 categorias como cards (já vem filtrado/ordenado do backend)
    if (elCategoriesCards) {
      renderizarTopCategorias(details.topCategorias || []);
    }

    // Renderiza gráfico de despesas por tipo (mesmos orçamentos filtrados)
    await renderizarGraficoRosca(details.grafico || []);
  };

  // ✨ Renderização inicial
  // 1. Renderiza detalhes (gráfico e top 10) no container details para budgets selecionados
  await renderizarDetalhes(selectedBudgets);

  // 2. Renderiza TODAS as contas na seção dashboard__balance-section
  renderizarTodasAsContas();

  // Toggle de seleção ao clicar no card
  document.addEventListener('detail:show', async (ev) => {
    const customEv = ev as CustomEvent<{ orcamento: number }>;
    const orc = customEv.detail.orcamento;

    if (selectedBudgets.includes(orc)) {
      selectedBudgets = selectedBudgets.filter(x => x !== orc);
    } else {
      selectedBudgets.push(orc);
    }

    await renderizarDetalhes(selectedBudgets);
  });

}
