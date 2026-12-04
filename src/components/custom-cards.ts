/**
 * Cards personalizados do DASHBOARD.
 *
 * Substitui a seção fixa "Gastos por contas": em vez de o app decidir quais
 * contas mostrar, o usuário monta os cards que quer ver usando as MESMAS
 * opções do filtro da página de Lançamentos (conta, categoria, orçamento,
 * período, busca e a camada de tipo consolidado/futuro).
 *
 * Ex.: escolher "conta NUBANK" + "orçamento 30/10/2026" cria o card
 * "NUBANK - 30/10/2026" com o total daquele recorte.
 *
 * ⚠️ A personalização é DO DISPOSITIVO (`localStorage`): cada navegador tem
 * a sua lista de cards. Nada é gravado na planilha nem no servidor.
 *
 * Os números vêm do BACKEND (`/get-sheet-entries`): o frontend não soma
 * nada — ele só pede o recorte e mostra o `resumo` que veio.
 */

import type { CustomCard, CustomCardFiltros, LancamentosMeta } from '../types';
import lancamentosService, { hojeLocal } from '../services/lancamentos';
import { formatarMoeda } from './financial-cards';

/** Chave da personalização no dispositivo. */
const STORAGE_KEY = 'dashboardCustomCards';

const FILTROS_VAZIOS: CustomCardFiltros = {
  conta: '',
  categoria: '',
  orcamento: '',
  dataInicio: '',
  dataFim: '',
  q: '',
  tipo: 'todos'
};

/** Título do card quando nenhum filtro foi escolhido. */
const TITULO_SEM_FILTRO = 'Todos os lançamentos';

/**
 * A camada de tipo (consolidado/futuro) **não** aparece nos `filtros.ativos`
 * do backend — ela é marcada no card pra não deixar dois cards diferentes
 * com o mesmo título (ex.: um só de futuros e um com tudo).
 */
const MARCA_TIPO: Record<CustomCardFiltros['tipo'], string> = {
  todos: '',
  consolidado: 'só consolidados',
  futuro: 'só futuros',
  nenhum: 'sem lançamentos'
};

// ============================================================================
// Persistência (dispositivo)
// ============================================================================

function carregarCards(): CustomCard[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter((item) => item && typeof item === 'object' && item.filtros)
      .map((item) => ({
        id: String(item.id || gerarId()),
        nome: item.nome ? String(item.nome) : undefined,
        filtros: { ...FILTROS_VAZIOS, ...(item.filtros || {}) }
      }));
  } catch (error) {
    console.error('[CustomCards] Erro ao ler os cards do dispositivo:', error);
    return [];
  }
}

function salvarCards(cards: CustomCard[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cards));
  } catch (error) {
    console.error('[CustomCards] Erro ao salvar os cards no dispositivo:', error);
  }
}

function gerarId(): string {
  return `card-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// ============================================================================
// Componente
// ============================================================================

/** Cards do dispositivo (estado do módulo — a renderização é idempotente). */
let cards: CustomCard[] = [];
let inicializado = false;

/**
 * Inicializa a seção de cards personalizados do dashboard.
 *
 * @param fresh ignora o cache (botão "Atualizar" do dashboard)
 */
export async function inicializarCustomCards(fresh: boolean = false): Promise<void> {
  const container = document.getElementById('customCardsContainer') as HTMLElement | null;
  const addBtn = document.getElementById('addCustomCardBtn') as HTMLButtonElement | null;

  if (!container) return;

  if (!inicializado) {
    cards = carregarCards();
    inicializado = true;

    if (addBtn) {
      addBtn.addEventListener('click', () => abrirModalCards());
    }
  }

  renderizar(fresh);
}

/**
 * Renderiza a seção inteira (cards do dispositivo).
 */
function renderizar(fresh: boolean = false): void {
  const container = document.getElementById('customCardsContainer') as HTMLElement | null;
  if (!container) return;

  container.innerHTML = '';

  if (cards.length === 0) {
    const vazio = document.createElement('p');
    vazio.className = 'custom-cards__empty';
    vazio.textContent = 'Nenhum card ainda. Use o botão + para criar um com os filtros que você quiser.';
    container.appendChild(vazio);
    return;
  }

  cards.forEach((card) => {
    container.appendChild(criarCard(card, fresh));
  });
}

/**
 * Cria o elemento de um card. O valor é preenchido depois (a chamada é
 * assíncrona) — enquanto isso mostra o esqueleto de carregamento.
 */
function criarCard(card: CustomCard, fresh: boolean = false): HTMLElement {
  const el = document.createElement('div');
  el.className = 'details__card custom-card';
  el.dataset.cardId = card.id;

  const info = document.createElement('div');
  info.className = 'details__card-info';

  const titulo = document.createElement('span');
  titulo.className = 'details__card-title';
  // O título definitivo vem do BACKEND (filtros ativos) — enquanto isso, carregando.
  titulo.textContent = card.nome || '…';

  const valor = document.createElement('span');
  valor.className = 'details__card-value custom-card__value';
  valor.textContent = '…';

  info.appendChild(titulo);
  info.appendChild(valor);

  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'details__card-adjust custom-card__remove';
  removeBtn.title = 'Remover card';
  removeBtn.setAttribute('aria-label', 'Remover card');
  removeBtn.textContent = '✕';
  removeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    cards = cards.filter((c) => c.id !== card.id);
    salvarCards(cards);
    renderizar();
  });

  el.appendChild(info);
  el.appendChild(removeBtn);

  // Carrega o valor do recorte (o backend soma — o frontend só mostra)
  carregarValorCard(card, titulo, valor, fresh);

  return el;
}

/**
 * Busca o total do recorte do card.
 *
 * `limit=1` porque o que interessa é o `resumo` (soma do conjunto filtrado
 * inteiro, não da página) — o backend devolve o resumo do conjunto todo,
 * então não precisa baixar os lançamentos.
 */
async function carregarValorCard(
  card: CustomCard,
  elTitulo: HTMLElement,
  elValor: HTMLElement,
  fresh: boolean = false
): Promise<void> {
  try {
    const response = await lancamentosService.fetchEntries({
      limit: 1,
      conta: card.filtros.conta,
      categoria: card.filtros.categoria,
      orcamento: card.filtros.orcamento,
      dataInicio: card.filtros.dataInicio,
      dataFim: card.filtros.dataFim,
      q: card.filtros.q,
      tipo: card.filtros.tipo,
      hoje: hojeLocal(),
      fresh
    });

    // O título é montado com o texto que o BACKEND devolveu nos filtros
    // ativos (o orçamento vira "30/10/2026", o período vira
    // "01/01/2026 — 31/01/2026", etc.) + a marca da camada de tipo.
    const ativos = response.filtros?.ativos || [];
    if (!card.nome) {
      const partes = ativos.map((a) => a.valor);
      const marca = MARCA_TIPO[card.filtros.tipo] || '';
      if (marca) partes.push(marca);
      elTitulo.textContent = partes.length > 0 ? partes.join(' - ') : TITULO_SEM_FILTRO;
    }

    elValor.textContent = formatarMoeda(response.resumo?.saldo ?? 0);
  } catch (error) {
    console.error('[CustomCards] Erro ao carregar o valor do card:', error);
    if (!card.nome) elTitulo.textContent = '—';
    elValor.textContent = '—';
  }
}

// ============================================================================
// Modal de criação do card
// ============================================================================

/**
 * Abre o modal com as opções do filtro de Lançamentos.
 */
function abrirModalCards(): void {
  const existente = document.getElementById('customCardModal');
  if (existente) {
    existente.remove();
  }

  const modal = document.createElement('div');
  modal.id = 'customCardModal';
  modal.className = 'entry-modal';
  modal.setAttribute('aria-hidden', 'false');
  modal.style.display = 'flex';
  modal.innerHTML = `
    <div class="entry-modal__content">
      <button id="closeCustomCardModal" class="entry-modal__close" aria-label="Fechar">×</button>
      <h3 class="entry-modal__title">Novo card</h3>
      <form id="customCardForm" class="entry-modal__form">
        <fieldset>
          <div class="form-group">
            <label for="customCardConta">Conta</label>
            <select id="customCardConta" name="conta" class="form-control">
              <option value="">Todas as contas</option>
            </select>
          </div>
          <div class="form-group">
            <label for="customCardCategoria">Categoria</label>
            <select id="customCardCategoria" name="categoria" class="form-control">
              <option value="">Todas as categorias</option>
            </select>
          </div>
          <div class="form-group">
            <label for="customCardOrcamento">Orçamento</label>
            <select id="customCardOrcamento" name="orcamento" class="form-control">
              <option value="">Todos os orçamentos</option>
            </select>
          </div>
          <div class="form-group">
            <label for="customCardBusca">Busca</label>
            <input
              type="text"
              id="customCardBusca"
              name="q"
              class="form-control"
              placeholder="Descrição, categoria, conta..."
              autocomplete="off"
            />
          </div>
          <div class="form-group">
            <label for="customCardDataInicio">Data início</label>
            <input type="date" id="customCardDataInicio" name="dataInicio" class="form-control">
          </div>
          <div class="form-group">
            <label for="customCardDataFim">Data fim</label>
            <input type="date" id="customCardDataFim" name="dataFim" class="form-control">
          </div>
          <div class="form-group">
            <label class="checkable">
              <input type="checkbox" id="customCardConsolidados" checked>
              <span class="checkable">Somar lançamentos consolidados</span>
            </label>
            <label class="checkable">
              <input type="checkbox" id="customCardFuturos" checked>
              <span class="checkable">Somar lançamentos futuros</span>
            </label>
          </div>
          <div id="customCardFeedback" class="modal-feedback" style="display: none;"></div>
          <div class="form-actions">
            <button type="button" id="cancelCustomCardBtn" class="button">Cancelar</button>
            <button type="submit" class="button primary">Criar card</button>
          </div>
        </fieldset>
      </form>
    </div>
  `;

  document.body.appendChild(modal);

  const fechar = (): void => {
    modal.remove();
  };

  const feedback = modal.querySelector('#customCardFeedback') as HTMLElement;
  const mostrarFeedback = (mensagem: string, tipo: 'info' | 'error'): void => {
    if (!feedback) return;
    feedback.textContent = mensagem;
    feedback.className = `modal-feedback modal-feedback--${tipo}`;
    feedback.style.display = 'block';
  };

  // Carrega as opções (contas, categorias e orçamentos) do backend
  preencherOpcoes(modal).catch((error) => {
    console.error('[CustomCards] Erro ao carregar as opções do filtro:', error);
    mostrarFeedback('Não foi possível carregar as opções. Tente novamente.', 'error');
  });

  (modal.querySelector('#closeCustomCardModal') as HTMLElement)?.addEventListener('click', fechar);
  (modal.querySelector('#cancelCustomCardBtn') as HTMLElement)?.addEventListener('click', fechar);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) fechar();
  });

  (modal.querySelector('#customCardForm') as HTMLFormElement)?.addEventListener('submit', async (e) => {
    e.preventDefault();

    const conta = (modal.querySelector('#customCardConta') as HTMLSelectElement).value;
    const categoria = (modal.querySelector('#customCardCategoria') as HTMLSelectElement).value;
    const orcamento = (modal.querySelector('#customCardOrcamento') as HTMLSelectElement).value;
    const dataInicio = (modal.querySelector('#customCardDataInicio') as HTMLInputElement).value;
    const dataFim = (modal.querySelector('#customCardDataFim') as HTMLInputElement).value;
    const q = (modal.querySelector('#customCardBusca') as HTMLInputElement).value.trim();
    const consolidados = (modal.querySelector('#customCardConsolidados') as HTMLInputElement).checked;
    const futuros = (modal.querySelector('#customCardFuturos') as HTMLInputElement).checked;

    const filtros: CustomCardFiltros = {
      conta,
      categoria,
      orcamento,
      dataInicio,
      dataFim,
      q,
      tipo: consolidados && futuros ? 'todos' : consolidados ? 'consolidado' : futuros ? 'futuro' : 'nenhum'
    };

    cards.push({ id: gerarId(), filtros });
    salvarCards(cards);

    fechar();

    // Atualiza a seção com o card novo
    renderizar();
  });
}

/**
 * Preenche os selects do modal com as opções do filtro de Lançamentos
 * (as mesmas que o backend devolve em `meta`).
 */
async function preencherOpcoes(modal: HTMLElement): Promise<void> {
  const response = await lancamentosService.fetchEntries({ limit: 1, hoje: hojeLocal() });
  const meta: LancamentosMeta = response.meta;

  const selectConta = modal.querySelector('#customCardConta') as HTMLSelectElement;
  (meta.contas || []).forEach((conta) => {
    const option = document.createElement('option');
    option.value = conta;
    option.textContent = conta;
    selectConta.appendChild(option);
  });

  const selectCategoria = modal.querySelector('#customCardCategoria') as HTMLSelectElement;
  (meta.categorias || []).forEach((categoria) => {
    const option = document.createElement('option');
    option.value = categoria;
    option.textContent = categoria;
    selectCategoria.appendChild(option);
  });

  const selectOrcamento = modal.querySelector('#customCardOrcamento') as HTMLSelectElement;
  // O value é o SERIAL da data-chave (é assim que o backend identifica o
  // orçamento); o texto é a data completa ("30/10/2026").
  (meta.orcamentos || []).forEach((orc) => {
    const option = document.createElement('option');
    option.value = String(orc.serial);
    option.textContent = orc.label;
    selectOrcamento.appendChild(option);
  });
}
