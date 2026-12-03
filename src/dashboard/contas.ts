/**
 * Página de Contas
 * Gerencia o registro de contas (aba "Contas" da planilha) e marca quais
 * são cartões de crédito — PRD-014, Fase 1.
 *
 * Regra de negócio que mora NO BACKEND: cartão de crédito não compõe o
 * saldo total do dashboard (o saldo dele é dívida, não dinheiro na conta).
 * Aqui a tela só cadastra o registro e mostra o que o backend devolveu.
 */

import { verifyTokenValidity } from '../services/auth';
import { renderUserMenu } from '../components/user-menu';
import { showSuccessToast, showErrorToast } from '../components/toast';
import { ContasService } from '../services/contas';
import type { Conta, TipoConta } from '../types';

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
}

const state: ContasState = {
  contas: [],
  isLoading: false,
  isSaving: false,
  editIndex: -1,
  deleteIndex: -1,
  tabExists: true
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
 * Salva o registro de contas no backend
 */
async function saveContas(): Promise<boolean> {
  if (state.isSaving) return false;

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

  if (title) title.textContent = 'Nova Conta';
  if (nameInput) nameInput.value = '';
  if (typeSelect) typeSelect.value = 'CONTA';
  if (indexInput) indexInput.value = '-1';
  if (diaFechamento) diaFechamento.value = '';
  if (diaVencimento) diaVencimento.value = '';
  if (limite) limite.value = '';

  updateCartaoFields();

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

  if (title) title.textContent = 'Editar Conta';
  if (nameInput) nameInput.value = conta.conta;
  if (typeSelect) typeSelect.value = conta.tipo === 'CARTAO' ? 'CARTAO' : 'CONTA';
  if (indexInput) indexInput.value = String(index);
  if (diaFechamento) diaFechamento.value = conta.diaFechamento ? String(conta.diaFechamento) : '';
  if (diaVencimento) diaVencimento.value = conta.diaVencimento ? String(conta.diaVencimento) : '';
  if (limite) limite.value = conta.limite > 0 ? String(conta.limite) : '';

  updateCartaoFields();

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
  const indexInput = document.getElementById('contaEditIndex') as HTMLInputElement;
  const index = parseInt(indexInput?.value || '-1', 10);

  const conta = readContaFromForm();
  if (!conta) return;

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

  const success = await saveContas();
  if (success) {
    showSuccessToast(index === -1 ? 'Conta adicionada com sucesso' : 'Conta atualizada com sucesso');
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

  await loadContas();

  console.log('✅ Página de contas inicializada');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
