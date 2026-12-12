/**
 * Página de Contas
 * Gerencia o registro de contas (aba "Contas" da planilha) e marca quais
 * são cartões de crédito — PRD-014, Fase 1.
 *
 * Também mostra as FATURAS dos cartões (PRD-014, Fase 2): a fatura é uma
 * VISÃO DERIVADA (não existe na planilha), calculada no backend a partir
 * das compras + do dia de fechamento do cartão.
 *
 * Regra de negócio que mora NO BACKEND: cartão de crédito não compõe o
 * saldo total do dashboard (o saldo dele é dívida, não dinheiro na conta) e
 * o agrupamento das compras em faturas também é do backend.
 * Aqui a tela só cadastra o registro e mostra o que o backend devolveu.
 */

import { verifyTokenValidity } from '../services/auth';
import { renderUserMenu } from '../components/user-menu';
import { showSuccessToast, showErrorToast } from '../components/toast';
import { ContasService } from '../services/contas';
import { SheetsService } from '../services/sheets';
import lancamentosService, { hojeLocal, primeiroDiaDoMes } from '../services/lancamentos';
import { initTransferEntryModal, openTransferEntryModal } from '../components/transfer-entry-modal';
import type { Conta, TipoConta, CardInvoice, Fatura } from '../types';

// ============================================================================
// Constantes do saldo inicial
// ============================================================================

/**
 * Categoria ESPECIAL do valor inicial de uma conta (tipo `SALDO` na aba
 * `Categorias` — ver AGENTS.md §6.3).
 *
 * ⚠️ NÃO confundir com o "Ajuste de Saldo" (`balance-adjust-modal.ts`): ele
 * ajusta uma conta que JÁ EXISTE e grava a categoria "Outras". O "Saldo" é
 * só o valor inicial — e, no cartão, compõe a fatura do ciclo em que foi
 * datado.
 */
const CATEGORIA_SALDO_INICIAL = 'Saldo';

/** Descrição do lançamento de saldo inicial criado junto com a conta. */
const DESCRICAO_SALDO_INICIAL = 'Saldo inicial';

// ============================================================================
// Estado da aplicação
// ============================================================================

interface ContasState {
  contas: Conta[];
  isLoading: boolean;
  isSaving: boolean;
  editIndex: number;
  deleteIndex: number;
  /** false = a planilha ainda não tem a aba "Contas" */
  tabExists: boolean;
  /** faturas dos cartões de crédito (PRD-014, Fase 2) */
  faturas: CardInvoice[];
  /** contas que existem nos lançamentos mas não estão no registro */
  contasSemRegistro: string[];
  isLoadingFaturas: boolean;
  /** erro da última carga de faturas (a seção mostra o aviso em vez de sumir) */
  faturasErro: string | null;
  /**
   * true enquanto o submit do modal está em andamento.
   *
   * O modal fecha antes de salvar, mas um Enter repetido ainda poderia
   * disparar o form de novo — e isso criaria um SEGUNDO lançamento de saldo
   * inicial na planilha.
   */
  isSubmittingConta: boolean;
}

const state: ContasState = {
  contas: [],
  isLoading: false,
  isSaving: false,
  editIndex: -1,
  deleteIndex: -1,
  tabExists: true,
  faturas: [],
  contasSemRegistro: [],
  isLoadingFaturas: false,
  faturasErro: null,
  isSubmittingConta: false
};

// ============================================================================
// Helpers
// ============================================================================

/**
 * Escapa HTML para evitar XSS
 */
function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/**
 * Escapa HTML para uso dentro de um atributo (`attr="..."`).
 *
 * O `escapeHtml` sozinho NÃO escapa aspas — um nome de conta com `"` fecharia
 * o atributo e o resto viraria HTML.
 */
function escapeAttr(text: string): string {
  return escapeHtml(text)
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Chave de comparação de nomes (case-insensitive, sem acentos) — mesma
 * regra do backend (`_contas-domain.js`).
 */
function normalizeContaKey(conta: string): string {
  const mapa: Record<string, string> = {
    'á': 'a', 'à': 'a', 'â': 'a', 'ã': 'a', 'ä': 'a',
    'é': 'e', 'è': 'e', 'ê': 'e', 'ë': 'e',
    'í': 'i', 'ì': 'i', 'î': 'i', 'ï': 'i',
    'ó': 'o', 'ò': 'o', 'ô': 'o', 'õ': 'o', 'ö': 'o',
    'ú': 'u', 'ù': 'u', 'û': 'u', 'ü': 'u',
    'ç': 'c', 'ñ': 'n'
  };

  return String(conta || '')
    .toLowerCase()
    .replace(/[áàâãäéèêëíìîïóòôõöúùûüçñ]/g, (c) => mapa[c] || c)
    .replace(/\s+/g, ' ')
    .trim();
}

function formatarMoeda(valor: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  }).format(valor || 0);
}

// ============================================================================
// Saldo inicial da conta (só na CRIAÇÃO)
// ============================================================================

/**
 * Resultado da leitura do campo "Saldo inicial".
 *
 * - `{ ok: true, valor: null }` → campo vazio: cria a conta sem lançamento;
 * - `{ ok: true, valor }` → valor informado (0 = não cria lançamento);
 * - `{ ok: false }` → valor inválido: o toast de erro já foi exibido.
 */
type LeituraSaldoInicial =
  | { ok: true; valor: number | null }
  | { ok: false };

/**
 * Mostra o campo "Saldo inicial" só na CRIAÇÃO da conta.
 *
 * Na edição ele fica escondido: o saldo inicial é um LANÇAMENTO na planilha,
 * e reenviar o valor a cada edição criaria lançamentos repetidos. Para
 * corrigir o saldo de uma conta que já existe, o caminho é o "Ajuste de
 * Saldo" do dashboard.
 */
function updateSaldoInicialField(): void {
  const field = document.getElementById('saldoInicialField');
  if (!field) return;

  field.style.display = state.editIndex === -1 ? 'flex' : 'none';
}

/**
 * Lê o saldo inicial informado no modal.
 */
function lerSaldoInicialDoForm(): LeituraSaldoInicial {
  const input = document.getElementById('contaSaldoInicial') as HTMLInputElement | null;
  const raw = (input?.value || '').trim();

  if (!raw) return { ok: true, valor: null };

  const valor = Number(raw.replace(',', '.'));
  if (!Number.isFinite(valor)) {
    showErrorToast('O saldo inicial deve ser um número (ex.: 1500 ou -1500)');
    return { ok: false };
  }

  return { ok: true, valor };
}

/**
 * Data/hora atual no formato do formulário ("YYYY-MM-DDTHH:MM") — o backend
 * normaliza pra planilha.
 */
function formatarDataHoraAgora(): string {
  const agora = new Date();
  const pad = (n: number): string => String(n).padStart(2, '0');

  return `${agora.getFullYear()}-${pad(agora.getMonth() + 1)}-${pad(agora.getDate())}T${pad(agora.getHours())}:${pad(agora.getMinutes())}`;
}

/**
 * Data-chave (orçamento) do lançamento de saldo inicial.
 *
 * A REGRA é do backend (`meta.orcamentoMesAtual`): a data-chave que já existe
 * no mês corrente; se não houver, o primeiro dia do mês. O `hoje` enviado é o
 * dia LOCAL do cliente. Se a consulta falhar, cai no primeiro dia do mês.
 */
async function resolverOrcamentoMesAtual(): Promise<string> {
  try {
    const data = await lancamentosService.fetchDashboardData(hojeLocal());
    return data.meta?.orcamentoMesAtual || primeiroDiaDoMes();
  } catch (error) {
    console.warn('[Contas] Não foi possível resolver a data-chave do mês; usando o dia 1.', error);
    return primeiroDiaDoMes();
  }
}

/**
 * Cria o lançamento de SALDO INICIAL da conta recém-criada.
 *
 * @returns true se o lançamento foi criado; false se falhou (erro já exibido)
 */
async function criarLancamentoSaldoInicial(conta: string, valor: number): Promise<boolean> {
  try {
    await SheetsService.appendEntry({
      data: formatarDataHoraAgora(),
      conta,
      valor,
      descricao: DESCRICAO_SALDO_INICIAL,
      categoria: CATEGORIA_SALDO_INICIAL,
      orcamento: await resolverOrcamentoMesAtual()
    });

    return true;
  } catch (error: unknown) {
    const mensagem = error instanceof Error ? error.message : 'Erro desconhecido';
    console.error('[Contas] Erro ao lançar o saldo inicial:', error);
    showErrorToast(`Não foi possível lançar o saldo inicial: ${mensagem}`);
    return false;
  }
}

// ============================================================================
// UI — loading, status e prompt
// ============================================================================

function showLoading(): void {
  const indicator = document.getElementById('loadingIndicator');
  const container = document.getElementById('contasContainer');
  if (indicator) indicator.style.display = 'flex';
  if (container) container.style.display = 'none';
}

function hideLoading(): void {
  const indicator = document.getElementById('loadingIndicator');
  const container = document.getElementById('contasContainer');
  if (indicator) indicator.style.display = 'none';
  if (container) container.style.display = 'flex';
}

function updateSaveStatus(status: 'saving' | 'saved' | 'error' | 'hidden'): void {
  const statusContainer = document.getElementById('saveStatus');
  const statusText = document.getElementById('saveStatusText');
  if (!statusContainer || !statusText) return;

  statusContainer.classList.remove(
    'contas__status--saving',
    'contas__status--saved',
    'contas__status--error'
  );

  switch (status) {
    case 'saving':
      statusContainer.style.display = 'flex';
      statusContainer.classList.add('contas__status--saving');
      statusText.textContent = '⏳ Salvando...';
      break;
    case 'saved':
      statusContainer.style.display = 'flex';
      statusContainer.classList.add('contas__status--saved');
      statusText.textContent = '✅ Salvo';
      setTimeout(() => updateSaveStatus('hidden'), 2000);
      break;
    case 'error':
      statusContainer.style.display = 'flex';
      statusContainer.classList.add('contas__status--error');
      statusText.textContent = '❌ Erro ao salvar';
      break;
    case 'hidden':
      statusContainer.style.display = 'none';
      break;
  }
}

/**
 * Mostra/esconde o prompt "criar aba Contas" (planilha antiga).
 */
function updateTabPrompt(): void {
  const prompt = document.getElementById('createTabPrompt');
  if (!prompt) return;

  prompt.style.display = state.tabExists ? 'none' : 'flex';
}

// ============================================================================
// Renderização da lista
// ============================================================================

/**
 * Renderiza o badge de tipo da conta.
 */
function renderTypeBadge(conta: Conta): string {
  if (conta.isCartao) {
    return `<span class="conta-card__type-badge conta-card__type-badge--cartao">💳 Cartão de crédito</span>`;
  }
  return `<span class="conta-card__type-badge conta-card__type-badge--conta">Conta</span>`;
}

/**
 * Renderiza os detalhes de fatura (só aparecem se preenchidos).
 */
function renderFaturaInfo(conta: Conta): string {
  const partes: string[] = [];

  if (conta.diaFechamento) partes.push(`fecha dia ${conta.diaFechamento}`);
  if (conta.diaVencimento) partes.push(`vence dia ${conta.diaVencimento}`);
  if (conta.limite > 0) partes.push(`limite ${formatarMoeda(conta.limite)}`);

  if (partes.length === 0) return '';

  return `<div class="conta-card__fatura">🧾 ${escapeHtml(partes.join(' • '))}</div>`;
}

function renderContas(): void {
  const container = document.getElementById('contasContainer');
  if (!container) return;

  if (state.contas.length === 0) {
    container.innerHTML = `
      <div class="contas__empty" style="grid-column: 1 / -1;">
        <div class="contas__empty-icon">🏦</div>
        <p class="contas__empty-text">Nenhuma conta cadastrada</p>
        <p>Clique em "Nova Conta" para adicionar a primeira.</p>
      </div>
    `;
    return;
  }

  const cardsHTML = state.contas.map((conta, index) => `
    <div class="conta-card ${conta.isCartao ? 'conta-card--cartao' : ''}" data-index="${index}">
      <div class="conta-card__icon">${conta.isCartao ? '💳' : '🏦'}</div>
      <div class="conta-card__content">
        <div class="conta-card__name">${escapeHtml(conta.conta)}</div>
        <div class="conta-card__type">
          ${renderTypeBadge(conta)}
        </div>
        ${renderFaturaInfo(conta)}
        ${conta.isCartao
          ? '<div class="conta-card__note">Fora da soma do saldo total</div>'
          : ''}
      </div>
      <div class="conta-card__actions">
        <button class="conta-card__action conta-card__action--edit"
                title="Editar conta"
                data-action="edit"
                data-index="${index}">
          ✏️
        </button>
        <button class="conta-card__action conta-card__action--delete"
                title="Excluir conta"
                data-action="delete"
                data-index="${index}">
          🗑️
        </button>
      </div>
    </div>
  `).join('');

  const addCardHTML = `
    <button class="contas__add-card" data-action="add">
      <span class="contas__add-card-icon">➕</span>
      <span>Nova Conta</span>
    </button>
  `;

  container.innerHTML = cardsHTML + addCardHTML;

  setupActionHandlers();
}

// ============================================================================
// FATURAS DOS CARTÕES (PRD-014, Fase 2)
// ============================================================================

/**
 * Rótulo e classe de cada status de fatura.
 * O status (e o texto) é decidido pelo BACKEND — aqui é só a apresentação.
 */
const STATUS_FATURA: Record<Fatura['status'], { rotulo: string; classe: string }> = {
  aberta: { rotulo: 'Em aberto', classe: 'fatura-item__badge--aberta' },
  aguardando: { rotulo: 'Aguardando vencimento', classe: 'fatura-item__badge--aguardando' },
  vencida: { rotulo: 'Vencida', classe: 'fatura-item__badge--vencida' },
  paga: { rotulo: 'Paga', classe: 'fatura-item__badge--paga' }
};

/**
 * Lista de compras que compõem a fatura (só vem nas faturas em aberto).
 */
function renderFaturaCompras(fatura: Fatura): string {
  if (!fatura.itens || fatura.itens.length === 0) return '';

  const compras = fatura.itens
    .map(
      (item) => `
        <li class="fatura-item__compra">
          <span class="fatura-item__compra-data">${escapeHtml(item.data || '')}</span>
          <span class="fatura-item__compra-desc">${escapeHtml(item.descricao || item.categoria || '')}</span>
          <span class="fatura-item__compra-valor">${formatarMoeda(Math.abs(item.valor))}</span>
        </li>
      `
    )
    .join('');

  const plural = fatura.count === 1 ? 'compra' : 'compras';

  return `
    <details class="fatura-item__detalhes">
      <summary>${fatura.count} ${plural} nesta fatura</summary>
      <ul class="fatura-item__compras">${compras}</ul>
    </details>
  `;
}

/**
 * Renderiza uma fatura (com botão de pagar quando ainda falta).
 *
 * ⚠️ O TÍTULO usa o VENCIMENTO (é como o usuário pensa: "a fatura de
 * dezembro"), e a linha de baixo mostra o FECHAMENTO (que é a identidade
 * real da fatura no app).
 */
function renderFaturaItem(conta: string, fatura: Fatura): string {
  const status = STATUS_FATURA[fatura.status] || STATUS_FATURA.aberta;
  const emAberto = fatura.restante > 0.009;

  const valores: string[] = [`Total ${formatarMoeda(fatura.total)}`];
  if (fatura.pago > 0.009) {
    valores.push(`pago ${formatarMoeda(fatura.pago)}`);
  }
  if (fatura.pago > 0.009 || (fatura.adiantamento && fatura.adiantamento > 0.009)) {
    valores.push(`falta ${formatarMoeda(fatura.restante)}`);
  }

  // Com vencimento: título = vencimento, linha de baixo = fechamento.
  // Sem vencimento: título = fechamento (e a linha de baixo some, seria repetição).
  const titulo = fatura.vencimentoLabel || fatura.fechamentoLabel;
  const linhaFechamento = fatura.vencimentoLabel
    ? `<div class="fatura-item__fechamento">Fechamento ${escapeHtml(fatura.fechamentoLabel)}</div>`
    : '';

  const credito =
    fatura.credito && fatura.credito > 0
      ? `<div class="fatura-item__credito">Crédito de ${formatarMoeda(fatura.credito)}</div>`
      : '';

  // Adiantamento: o usuário pagou essa fatura ANTES do fechamento (o
  // dinheiro já está no cartão). Não é "pagamento" da fatura — é o que
  // explica por que ela não aparece totalmente em aberto.
  const adiantamento =
    fatura.adiantamento && fatura.adiantamento > 0.009
      ? `<div class="fatura-item__adiantamento">Adiantamento de ${formatarMoeda(fatura.adiantamento)} (pago antes do fechamento)</div>`
      : '';

  const acao = emAberto
    ? `<button class="fatura-item__pagar"
             data-action="pay"
             data-conta="${escapeAttr(conta)}"
             data-fechamento="${escapeAttr(fatura.fechamento)}"
             data-valor="${fatura.restante}">
         💳 Pagar fatura
       </button>`
    : '';

  return `
    <div class="fatura-item fatura-item--${escapeHtml(fatura.status)}">
      <div class="fatura-item__info">
        <div class="fatura-item__titulo">
          Fatura ${escapeHtml(titulo)}
          <span class="fatura-item__badge ${status.classe}">${status.rotulo}</span>
        </div>
        <div class="fatura-item__valores">${escapeHtml(valores.join(' • '))}</div>
        ${linhaFechamento}
        ${adiantamento}
        ${credito}
        ${renderFaturaCompras(fatura)}
      </div>
      <div class="fatura-item__acoes">${acao}</div>
    </div>
  `;
}

/**
 * Renderiza a seção inteira de faturas.
 */
function renderFaturas(): void {
  const section = document.getElementById('faturasSection');
  const container = document.getElementById('faturasContainer');
  const aviso = document.getElementById('contasSemRegistro');

  if (!section || !container) return;

  const cartoes = state.faturas;

  // Erro na carga: mostra o aviso em vez de esconder a seção (senão um 500
  // seria indistinguível de "não tenho cartão cadastrado")
  if (state.faturasErro) {
    section.style.display = 'block';
    container.innerHTML = `<div class="faturas__erro">⚠️ ${escapeHtml(state.faturasErro)}</div>`;
    if (aviso) aviso.style.display = 'none';
    return;
  }

  // Sem cartão no registro = a seção não existe
  if (cartoes.length === 0) {
    section.style.display = 'none';
    if (aviso) aviso.style.display = 'none';
    return;
  }

  section.style.display = 'block';

  const cardsHTML = cartoes
    .map((cartao) => {
      const meta: string[] = [];
      if (cartao.diaFechamento) meta.push(`fecha dia ${cartao.diaFechamento}`);
      if (cartao.diaVencimento) meta.push(`vence dia ${cartao.diaVencimento}`);
      if (cartao.limite > 0) meta.push(`limite ${formatarMoeda(cartao.limite)}`);

      // Cartão sem dia de fechamento: não dá pra fechar fatura
      if (cartao.semFechamento) {
        return `
          <div class="fatura-cartao">
            <div class="fatura-cartao__topo">
              <div class="fatura-cartao__nome">💳 ${escapeHtml(cartao.conta)}</div>
              <div class="fatura-cartao__meta">${escapeHtml(meta.join(' • '))}</div>
            </div>
            <div class="fatura-cartao__sem-fechamento">
              <span>⚠️ Falta o <strong>dia de fechamento</strong> — sem ele o app não sabe
              em qual fatura cada compra cai.</span>
              <button class="fatura-cartao__editar"
                      data-action="edit-cartao"
                      data-conta="${escapeAttr(cartao.conta)}">
                Editar cartão
              </button>
            </div>
          </div>
        `;
      }

      const resumo: string[] = [];
      resumo.push(`${cartao.qtdEmAberto} ${cartao.qtdEmAberto === 1 ? 'fatura em aberto' : 'faturas em aberto'}`);
      if (cartao.limiteDisponivel !== null) {
        resumo.push(`limite disponível ${formatarMoeda(cartao.limiteDisponivel)}`);
      }
      if (cartao.pagamentoExtra > 0) {
        resumo.push(`crédito de ${formatarMoeda(cartao.pagamentoExtra)}`);
      }

      const faturasHTML = cartao.faturas.length
        ? cartao.faturas.map((f) => renderFaturaItem(cartao.conta, f)).join('')
        : '<div class="fatura-cartao__vazio">Nenhuma compra neste cartão ainda.</div>';

      return `
        <div class="fatura-cartao">
          <div class="fatura-cartao__topo">
            <div class="fatura-cartao__nome">💳 ${escapeHtml(cartao.conta)}</div>
            <div class="fatura-cartao__meta">${escapeHtml(meta.join(' • '))}</div>
          </div>
          <div class="fatura-cartao__resumo">
            <div class="fatura-cartao__em-aberto">
              <span class="fatura-cartao__em-aberto-label">Em aberto</span>
              <span class="fatura-cartao__em-aberto-valor">${formatarMoeda(cartao.totalEmAberto)}</span>
            </div>
            <div class="fatura-cartao__resumo-meta">${escapeHtml(resumo.join(' • '))}</div>
          </div>
          <div class="fatura-cartao__faturas">${faturasHTML}</div>
        </div>
      `;
    })
    .join('');

  container.innerHTML = cardsHTML;

  // Aviso: contas que existem nos lançamentos mas não estão no registro.
  // É a explicação mais comum de "minha fatura está vazia".
  if (aviso) {
    if (state.contasSemRegistro.length > 0) {
      const lista = state.contasSemRegistro.slice(0, 10).map((c) => escapeHtml(c)).join(', ');
      const extra = state.contasSemRegistro.length > 10 ? ` e mais ${state.contasSemRegistro.length - 10}` : '';
      aviso.innerHTML = `
        <strong>⚠️ Contas fora do registro:</strong> ${lista}${extra}.
        Se alguma delas for um cartão de crédito, cadastre com o <strong>mesmo nome</strong>
        usado nos lançamentos — senão as compras não entram em nenhuma fatura.
      `;
      aviso.style.display = 'block';
    } else {
      aviso.style.display = 'none';
    }
  }

  setupFaturaHandlers();
}

// ============================================================================
// API
// ============================================================================

/**
 * Carrega as contas do backend
 */
async function loadContas(forceRefresh = false): Promise<void> {
  if (state.isLoading) return;

  state.isLoading = true;
  showLoading();

  try {
    const data = await ContasService.getContas(forceRefresh);

    state.contas = data.contas || [];
    state.tabExists = data.tabExists !== false;

    updateTabPrompt();
    renderContas();

    if (forceRefresh) {
      showSuccessToast('Contas atualizadas com sucesso');
    }
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : 'Erro desconhecido';
    console.error('Erro ao carregar contas:', error);
    showErrorToast('Erro ao carregar contas: ' + errorMessage);
    state.contas = [];
    state.tabExists = true;
    updateTabPrompt();
    renderContas();
  } finally {
    state.isLoading = false;
    hideLoading();
  }
}

/**
 * Carrega as faturas dos cartões de crédito.
 *
 * A fatura é DERIVADA no backend (nada é lido da planilha além dos
 * lançamentos e do registro de contas).
 */
async function loadFaturas(forceRefresh = false): Promise<void> {
  if (state.isLoadingFaturas) return;

  state.isLoadingFaturas = true;

  try {
    const data = await ContasService.getCardInvoices(forceRefresh);

    state.faturas = data.faturas || [];
    state.contasSemRegistro = data.contasSemRegistro || [];
    state.faturasErro = data.success === false
      ? 'Não foi possível carregar as faturas agora. Tente atualizar a página.'
      : null;

    renderFaturas();
  } catch (error: unknown) {
    console.error('Erro ao carregar faturas:', error);
    state.faturas = [];
    state.contasSemRegistro = [];
    state.faturasErro = 'Não foi possível carregar as faturas agora. Tente atualizar a página.';
    renderFaturas();
  } finally {
    state.isLoadingFaturas = false;
  }
}

/**
 * Salva o registro de contas no backend
 */
async function saveContas(): Promise<boolean> {  if (state.isSaving) return false;

  state.isSaving = true;
  updateSaveStatus('saving');

  try {
    const data = await ContasService.saveContas(state.contas);

    if (!data.success) {
      throw new Error('Erro ao salvar contas');
    }

    updateSaveStatus('saved');
    return true;
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : 'Erro desconhecido';
    console.error('Erro ao salvar contas:', error);
    updateSaveStatus('error');
    showErrorToast('Erro ao salvar contas: ' + errorMessage);
    return false;
  } finally {
    state.isSaving = false;
  }
}

/**
 * Cria a aba "Contas" na planilha (planilha antiga)
 */
async function createContasTab(): Promise<void> {
  const btn = document.getElementById('createTabBtn') as HTMLButtonElement | null;
  if (btn) {
    btn.disabled = true;
    btn.textContent = '⏳ Criando...';
  }

  try {
    const data = await ContasService.ensureContasTab();

    state.contas = data.contas || [];
    state.tabExists = true;

    updateTabPrompt();
    renderContas();

    showSuccessToast('Aba de contas criada na sua planilha');
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : 'Erro desconhecido';
    console.error('Erro ao criar a aba de contas:', error);
    showErrorToast('Erro ao criar a aba de contas: ' + errorMessage);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '🆕 Criar aba Contas na planilha';
    }
  }
}

// ============================================================================
// Modal de adicionar/editar
// ============================================================================

/**
 * Mostra/esconde os campos de fatura conforme o tipo da conta.
 */
function updateCartaoFields(): void {
  const tipoSelect = document.getElementById('contaTipo') as HTMLSelectElement | null;
  const fields = document.getElementById('cartaoFields');
  if (!tipoSelect || !fields) return;

  fields.style.display = tipoSelect.value === 'CARTAO' ? 'flex' : 'none';
}

function openAddModal(): void {
  state.editIndex = -1;

  const modal = document.getElementById('contaModal');
  const title = document.getElementById('contaModalTitle');
  const nameInput = document.getElementById('contaName') as HTMLInputElement;
  const typeSelect = document.getElementById('contaTipo') as HTMLSelectElement;
  const indexInput = document.getElementById('contaEditIndex') as HTMLInputElement;
  const diaFechamento = document.getElementById('contaDiaFechamento') as HTMLInputElement;
  const diaVencimento = document.getElementById('contaDiaVencimento') as HTMLInputElement;
  const limite = document.getElementById('contaLimite') as HTMLInputElement;
  const saldoInicial = document.getElementById('contaSaldoInicial') as HTMLInputElement;

  if (title) title.textContent = 'Nova Conta';
  if (nameInput) nameInput.value = '';
  if (typeSelect) typeSelect.value = 'CONTA';
  if (indexInput) indexInput.value = '-1';
  if (diaFechamento) diaFechamento.value = '';
  if (diaVencimento) diaVencimento.value = '';
  if (limite) limite.value = '';
  if (saldoInicial) saldoInicial.value = '';

  updateCartaoFields();
  updateSaldoInicialField();

  if (modal) modal.classList.add('conta-modal--visible');
  if (nameInput) nameInput.focus();
}

function openEditModal(index: number): void {
  const conta = state.contas[index];
  if (!conta) return;

  state.editIndex = index;

  const modal = document.getElementById('contaModal');
  const title = document.getElementById('contaModalTitle');
  const nameInput = document.getElementById('contaName') as HTMLInputElement;
  const typeSelect = document.getElementById('contaTipo') as HTMLSelectElement;
  const indexInput = document.getElementById('contaEditIndex') as HTMLInputElement;
  const diaFechamento = document.getElementById('contaDiaFechamento') as HTMLInputElement;
  const diaVencimento = document.getElementById('contaDiaVencimento') as HTMLInputElement;
  const limite = document.getElementById('contaLimite') as HTMLInputElement;
  const saldoInicial = document.getElementById('contaSaldoInicial') as HTMLInputElement;

  if (title) title.textContent = 'Editar Conta';
  if (nameInput) nameInput.value = conta.conta;
  if (typeSelect) typeSelect.value = conta.tipo === 'CARTAO' ? 'CARTAO' : 'CONTA';
  if (indexInput) indexInput.value = String(index);
  if (diaFechamento) diaFechamento.value = conta.diaFechamento ? String(conta.diaFechamento) : '';
  if (diaVencimento) diaVencimento.value = conta.diaVencimento ? String(conta.diaVencimento) : '';
  if (limite) limite.value = conta.limite > 0 ? String(conta.limite) : '';
  // Saldo inicial é só da criação: aqui o campo fica escondido e limpo
  if (saldoInicial) saldoInicial.value = '';

  updateCartaoFields();
  updateSaldoInicialField();

  if (modal) modal.classList.add('conta-modal--visible');
  if (nameInput) nameInput.focus();
}

function closeContaModal(): void {
  const modal = document.getElementById('contaModal');
  if (modal) modal.classList.remove('conta-modal--visible');
  state.editIndex = -1;
}

/**
 * Lê e valida os campos do modal.
 * @returns A conta montada ou null (com toast de erro já exibido)
 */
function readContaFromForm(): Partial<Conta> | null {
  const nameInput = document.getElementById('contaName') as HTMLInputElement;
  const typeSelect = document.getElementById('contaTipo') as HTMLSelectElement;
  const diaFechamento = document.getElementById('contaDiaFechamento') as HTMLInputElement;
  const diaVencimento = document.getElementById('contaDiaVencimento') as HTMLInputElement;
  const limite = document.getElementById('contaLimite') as HTMLInputElement;
  const indexInput = document.getElementById('contaEditIndex') as HTMLInputElement;

  const nome = nameInput?.value.trim() || '';
  const index = parseInt(indexInput?.value || '-1', 10);
  const tipo: TipoConta = typeSelect?.value === 'CARTAO' ? 'CARTAO' : 'CONTA';

  if (!nome) {
    showErrorToast('O nome da conta é obrigatório');
    return null;
  }

  // duplicidade (case-insensitive, sem acentos) — exceto a própria conta em edição
  const existente = state.contas.findIndex(
    (c, i) => normalizeContaKey(c.conta) === normalizeContaKey(nome) && i !== index
  );
  if (existente !== -1) {
    showErrorToast('Já existe uma conta com este nome');
    return null;
  }

  // dias: só 1–31
  const parseDia = (raw: string): number | null => {
    if (!raw.trim()) return null;
    const n = Number(raw);
    if (!Number.isFinite(n)) {
      showErrorToast('Dia de fechamento/vencimento inválido');
      return null;
    }
    const dia = Math.round(n);
    if (dia < 1 || dia > 31) {
      showErrorToast('O dia deve estar entre 1 e 31');
      return null;
    }
    return dia;
  };

  const diaF = parseDia(diaFechamento?.value || '');
  if (diaFechamento?.value.trim() && diaF === null) return null;

  const diaV = parseDia(diaVencimento?.value || '');
  if (diaVencimento?.value.trim() && diaV === null) return null;

  // limite: >= 0
  let limiteValor = 0;
  if (limite?.value.trim()) {
    limiteValor = Number(limite.value.replace(',', '.'));
    if (!Number.isFinite(limiteValor) || limiteValor < 0) {
      showErrorToast('O limite deve ser um número maior ou igual a zero');
      return null;
    }
  }

  return {
    conta: nome,
    tipo,
    isCartao: tipo === 'CARTAO',
    diaFechamento: diaF,
    diaVencimento: diaV,
    limite: limiteValor
  };
}

async function saveContaFromModal(): Promise<void> {
  // O modal fecha antes de salvar, mas um Enter repetido ainda poderia
  // disparar o form de novo — e isso criaria um SEGUNDO lançamento de saldo
  // inicial na planilha.
  if (state.isSubmittingConta) return;

  const indexInput = document.getElementById('contaEditIndex') as HTMLInputElement;
  const index = parseInt(indexInput?.value || '-1', 10);

  const conta = readContaFromForm();
  if (!conta) return;

  // Saldo inicial: só na CRIAÇÃO (na edição o campo nem aparece)
  let saldoInicial: number | null = null;
  if (index === -1) {
    const leitura = lerSaldoInicialDoForm();
    if (!leitura.ok) return;
    saldoInicial = leitura.valor;
  }

  const completa: Conta = {
    conta: conta.conta || '',
    tipo: conta.tipo || 'CONTA',
    isCartao: conta.isCartao === true,
    diaFechamento: conta.diaFechamento ?? null,
    diaVencimento: conta.diaVencimento ?? null,
    limite: conta.limite ?? 0
  };

  if (index === -1) {
    state.contas.push(completa);
  } else {
    state.contas[index] = completa;
  }

  closeContaModal();
  renderContas();

  state.isSubmittingConta = true;
  try {
    const success = await saveContas();
    if (!success) return;

    // Lançamento de saldo inicial: valor zero não muda nada, então não cria.
    const temSaldo = saldoInicial !== null && saldoInicial !== 0;
    let saldoLancado = false;
    if (temSaldo && saldoInicial !== null) {
      saldoLancado = await criarLancamentoSaldoInicial(completa.conta, saldoInicial);
    }

    if (index === -1 && temSaldo && !saldoLancado) {
      // O erro do lançamento já foi mostrado no toast
      showSuccessToast('Conta adicionada, mas o saldo inicial não foi lançado');
    } else if (index === -1 && temSaldo && saldoInicial !== null) {
      showSuccessToast(`Conta adicionada com saldo inicial de ${formatarMoeda(saldoInicial)}`);
    } else {
      showSuccessToast(index === -1 ? 'Conta adicionada com sucesso' : 'Conta atualizada com sucesso');
    }

    // O registro mudou (tipo/dia de fechamento) e o saldo inicial é um
    // lançamento novo → as faturas mudam junto
    loadFaturas(true);
  } finally {
    state.isSubmittingConta = false;
  }
}

// ============================================================================
// Modal de deletar
// ============================================================================

function openDeleteModal(index: number): void {
  const conta = state.contas[index];
  if (!conta) return;

  state.deleteIndex = index;

  const modal = document.getElementById('deleteContaModal');
  const nameDisplay = document.getElementById('deleteContaName');
  const indexInput = document.getElementById('deleteContaIndex') as HTMLInputElement;

  if (nameDisplay) nameDisplay.textContent = conta.conta;
  if (indexInput) indexInput.value = String(index);

  if (modal) modal.classList.add('conta-modal--visible');
}

function closeDeleteModal(): void {
  const modal = document.getElementById('deleteContaModal');
  if (modal) modal.classList.remove('conta-modal--visible');
  state.deleteIndex = -1;
}

async function confirmDelete(): Promise<void> {
  if (state.deleteIndex === -1) return;

  state.contas.splice(state.deleteIndex, 1);

  closeDeleteModal();
  renderContas();

  const success = await saveContas();
  if (success) {
    showSuccessToast('Conta excluída com sucesso');
    loadFaturas(true);
  }
}

// ============================================================================
// Event delegation
// ============================================================================

function setupActionHandlers(): void {
  const container = document.getElementById('contasContainer');
  if (!container) return;

  container.removeEventListener('click', handleActionClick);
  container.addEventListener('click', handleActionClick);
}

function handleActionClick(e: Event): void {
  const target = e.target as HTMLElement;
  const button = target.closest('[data-action]') as HTMLElement;

  if (!button) return;

  const action = button.dataset.action;
  const index = button.dataset.index ? parseInt(button.dataset.index, 10) : -1;

  switch (action) {
    case 'edit':
      if (index >= 0) openEditModal(index);
      break;
    case 'delete':
      if (index >= 0) openDeleteModal(index);
      break;
    case 'add':
      openAddModal();
      break;
  }
}

// ============================================================================
// Ações das faturas
// ============================================================================

/**
 * Índice da conta no registro (comparação case-insensitive, sem acentos).
 */
function findContaIndex(nome: string): number {
  const chave = normalizeContaKey(nome);
  return state.contas.findIndex((c) => normalizeContaKey(c.conta) === chave);
}

function setupFaturaHandlers(): void {
  const container = document.getElementById('faturasContainer');
  if (!container) return;

  container.removeEventListener('click', handleFaturaClick);
  container.addEventListener('click', handleFaturaClick);
}

/**
 * "Pagar fatura" abre a Transferência já preenchida: valor, cartão de
 * destino e a nota que amarra o pagamento àquela fatura (é ela que faz o
 * backend alocar o pagamento na fatura certa, e não na mais antiga).
 *
 * O que falta pro usuário é só a conta de ORIGEM do dinheiro.
 */
function handleFaturaClick(e: Event): void {
  const target = e.target as HTMLElement;
  const button = target.closest('[data-action]') as HTMLElement;

  if (!button) return;

  const action = button.dataset.action;

  if (action === 'edit-cartao') {
    const nome = button.dataset.conta || '';
    const index = findContaIndex(nome);
    if (index !== -1) openEditModal(index);
    return;
  }

  if (action !== 'pay') return;

  const nome = button.dataset.conta || '';
  const fechamento = button.dataset.fechamento || '';

  const cartao = state.faturas.find((c) => normalizeContaKey(c.conta) === normalizeContaKey(nome));
  if (!cartao) return;

  const fatura = cartao.faturas.find((f) => f.fechamento === fechamento);
  if (!fatura) return;

  openTransferEntryModal({
    valor: fatura.restante,
    contaEntrada: cartao.conta,
    // A nota usa o VENCIMENTO (é o que aparece no título da fatura). O
    // backend aceita o vencimento OU o fechamento.
    nota: `fatura ${fatura.vencimentoLabel || fatura.fechamentoLabel}`
  });
}

// ============================================================================
// Inicialização
// ============================================================================

async function init(): Promise<void> {
  console.log('[Contas] Inicializando página...');

  const isTokenValid = await verifyTokenValidity();
  if (!isTokenValid) {
    console.warn('⚠️ Token inválido ou usuário não autenticado');
    return;
  }

  renderUserMenu();

  const refreshBtn = document.getElementById('refreshContasBtn') as HTMLButtonElement;
  if (refreshBtn) {
    refreshBtn.addEventListener('click', async () => {
      const originalText = refreshBtn.innerHTML;
      refreshBtn.disabled = true;
      refreshBtn.innerHTML = '⏳ Atualizando...';

      try {
        await loadContas(true);
        await loadFaturas(true);
      } finally {
        refreshBtn.disabled = false;
        refreshBtn.innerHTML = originalText;
      }
    });
  }

  const addBtn = document.getElementById('addContaBtn');
  if (addBtn) {
    addBtn.addEventListener('click', openAddModal);
  }

  const createTabBtn = document.getElementById('createTabBtn');
  if (createTabBtn) {
    createTabBtn.addEventListener('click', createContasTab);
  }

  // --- modal de conta ---
  const closeContaModalBtn = document.getElementById('closeContaModal');
  const cancelContaBtn = document.getElementById('cancelContaBtn');
  const contaForm = document.getElementById('contaForm');
  const typeSelect = document.getElementById('contaTipo') as HTMLSelectElement;

  if (closeContaModalBtn) {
    closeContaModalBtn.addEventListener('click', closeContaModal);
  }
  if (cancelContaBtn) {
    cancelContaBtn.addEventListener('click', closeContaModal);
  }
  if (contaForm) {
    contaForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      await saveContaFromModal();
    });
  }
  if (typeSelect) {
    typeSelect.addEventListener('change', updateCartaoFields);
  }

  // --- modal de exclusão ---
  const closeDeleteModalBtn = document.getElementById('closeDeleteContaModal');
  const cancelDeleteBtn = document.getElementById('cancelDeleteContaBtn');
  const confirmDeleteBtn = document.getElementById('confirmDeleteContaBtn');

  if (closeDeleteModalBtn) {
    closeDeleteModalBtn.addEventListener('click', closeDeleteModal);
  }
  if (cancelDeleteBtn) {
    cancelDeleteBtn.addEventListener('click', closeDeleteModal);
  }
  if (confirmDeleteBtn) {
    confirmDeleteBtn.addEventListener('click', confirmDelete);
  }

  // fecha modais ao clicar fora
  const contaModal = document.getElementById('contaModal');
  const deleteModal = document.getElementById('deleteContaModal');

  if (contaModal) {
    contaModal.addEventListener('click', (e) => {
      if (e.target === contaModal) closeContaModal();
    });
  }
  if (deleteModal) {
    deleteModal.addEventListener('click', (e) => {
      if (e.target === deleteModal) closeDeleteModal();
    });
  }

  // Modal de transferência — é ele que faz o "pagar fatura"
  await initTransferEntryModal(() => {
    showSuccessToast('Pagamento registrado');
    loadFaturas(true);
  });

  await loadContas();
  await loadFaturas();

  console.log('✅ Página de contas inicializada');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
