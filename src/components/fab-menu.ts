/**
 * Componente FAB + modal com abas de tipo de lançamento
 *
 * Um clique no botão flutuante (+) abre direto o modal de novo
 * lançamento (sem menu expansível). Dentro do modal, abas no topo
 * permitem trocar o tipo: Receita/Despesa | Futuro | Transferência |
 * Ajuste. Cada aba corresponde ao formulário já existente daquele tipo
 * (entry-modal, future-entry-modal, transfer-entry-modal e
 * balance-adjust-modal), com sua lógica, validação e submit intactos;
 * trocar de aba apenas esconde o formulário atual e mostra o do tipo
 * escolhido, sem limpar o que já foi digitado.
 */

type EntryType = 'entry' | 'future' | 'transfer' | 'balanceAdjust';

interface TypeTab {
  type: EntryType;
  modalId: string;
  label: string;
  icon: string;
}

const TYPE_TABS: TypeTab[] = [
  { type: 'entry', modalId: 'entryModal', label: 'Receita/Despesa', icon: '💲' },
  { type: 'future', modalId: 'futureEntryModal', label: 'Futuro', icon: '📅' },
  { type: 'transfer', modalId: 'transferEntryModal', label: 'Transferência', icon: '⇄' },
  { type: 'balanceAdjust', modalId: 'balanceAdjustModal', label: 'Ajuste', icon: '⚖️' }
];

// Singleton instance
let fabMenuInstance: FabMenu | null = null;

/**
 * FAB que abre o modal de novo lançamento e injeta as abas de tipo
 * no topo de cada formulário.
 */
class FabMenu {
  private fabButton: HTMLElement | null = null;
  private openers: Record<EntryType, (() => void) | undefined> = {
    entry: undefined,
    future: undefined,
    transfer: undefined,
    balanceAdjust: undefined
  };

  /**
   * Inicializa o FAB e as abas de tipo nos modais já presentes no DOM
   * (os modais são inicializados antes do FAB nas páginas).
   */
  init(
    onEntryClick: () => void,
    onFutureClick: () => void,
    onTransferClick: () => void,
    onBalanceAdjustClick?: () => void
  ): void {
    console.log('[FabMenu] Inicializando...');

    this.openers = {
      entry: onEntryClick,
      future: onFutureClick,
      transfer: onTransferClick,
      balanceAdjust: onBalanceAdjustClick
    };

    this.fabButton = document.getElementById('openEntryModal');

    if (!this.fabButton) {
      throw new Error('[FabMenu] Botão FAB não encontrado');
    }

    // Substitui o texto do botão FAB por um ícone
    this.fabButton.innerHTML = '+';

    this.injectTypeTabs();
    this.setupEventListeners();

    console.log('[FabMenu] ✅ Inicializado com sucesso');
  }

  /**
   * Injeta a barra de abas de tipo logo abaixo do título de cada
   * formulário e unifica o título do modal.
   */
  private injectTypeTabs(): void {
    TYPE_TABS.forEach(({ type, modalId }) => {
      const modal = document.getElementById(modalId);
      const title = modal?.querySelector('.entry-modal__title');
      if (!modal || !title || modal.querySelector('.entry-type-tabs')) return;

      title.textContent = 'Novo lançamento';

      const tabs = document.createElement('div');
      tabs.className = 'entry-type-tabs';
      tabs.setAttribute('role', 'tablist');
      tabs.setAttribute('aria-label', 'Tipo de lançamento');

      TYPE_TABS.forEach((tab) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'entry-type-tabs__tab';
        button.dataset.entryType = tab.type;
        button.setAttribute('role', 'tab');
        const isActive = tab.type === type;
        button.classList.toggle('entry-type-tabs__tab--active', isActive);
        button.setAttribute('aria-selected', isActive ? 'true' : 'false');
        button.innerHTML = `<span aria-hidden="true">${tab.icon}</span> ${tab.label}`;
        button.addEventListener('click', () => this.switchType(tab.type));
        tabs.appendChild(button);
      });

      title.insertAdjacentElement('afterend', tabs);
    });
  }

  /**
   * Troca o formulário exibido dentro do modal: esconde o atual
   * (sem limpar os campos) e abre o do tipo escolhido.
   */
  private switchType(type: EntryType): void {
    const opener = this.openers[type];
    if (!opener) return;

    TYPE_TABS.forEach(({ modalId }) => {
      const modal = document.getElementById(modalId);
      if (modal && modal.style.display === 'flex') {
        modal.style.display = 'none';
        modal.setAttribute('aria-hidden', 'true');
      }
    });

    opener();
  }

  private setupEventListeners(): void {
    if (!this.fabButton) return;

    // Um clique no FAB abre direto o modal (aba Receita/Despesa).
    // Se já houver um modal aberto, o clique fecha (comportamento atual).
    this.fabButton.addEventListener('click', (e) => {
      e.stopPropagation();

      if (this.hasOpenModal()) {
        this.closeOpenModals();
        return;
      }

      this.openers.entry?.();
    });
  }

  /**
   * Verifica se há algum modal aberto
   */
  private hasOpenModal(): boolean {
    return this.openModalIds().some((id) => {
      const modal = document.getElementById(id);
      return modal && modal.style.display === 'flex';
    });
  }

  /**
   * Fecha todos os modais abertos
   */
  private closeOpenModals(): void {
    const closeButtons: Record<string, string> = {
      entryModal: 'closeEntryModal',
      futureEntryModal: 'closeFutureEntryModal',
      transferEntryModal: 'closeTransferEntryModal',
      editEntryModal: 'closeEditEntryModal',
      balanceAdjustModal: 'closeBalanceAdjustModal'
    };

    this.openModalIds().forEach((id) => {
      const modal = document.getElementById(id);
      if (modal && modal.style.display === 'flex') {
        const closeBtnEl = document.getElementById(closeButtons[id]);
        if (closeBtnEl) {
          closeBtnEl.click();
        } else {
          modal.style.display = 'none';
          modal.setAttribute('aria-hidden', 'true');
        }
      }
    });
  }

  private openModalIds(): string[] {
    return [...TYPE_TABS.map((tab) => tab.modalId), 'editEntryModal'];
  }
}

// ============================================================================
// API Pública
// ============================================================================

/**
 * Inicializa o FAB com modal de abas de tipo de lançamento
 */
export function initFabMenu(
  onEntryClick: () => void,
  onFutureClick: () => void,
  onTransferClick: () => void,
  onBalanceAdjustClick?: () => void
): FabMenu {
  if (fabMenuInstance) {
    console.warn('[FabMenu] FAB já inicializado');
    return fabMenuInstance;
  }

  fabMenuInstance = new FabMenu();
  fabMenuInstance.init(onEntryClick, onFutureClick, onTransferClick, onBalanceAdjustClick);

  return fabMenuInstance;
}
