/**
 * Página de Configuração
 * Gerencia autorização Google OAuth e criação de planilha
 */

import { verifyTokenValidity } from '../services/auth';
import { renderUserMenu } from '../components/user-menu';
import { GoogleOAuthService } from '../services/google-oauth';
import { SheetsService } from '../services/sheets';
import { pb } from '../main';
import { showSuccessToast, showErrorToast } from '../components/toast';

// ============================================================================
// Estado da Página
// ============================================================================

interface PageState {
  hasRefreshToken: boolean;
  hasSheetId: boolean;
  sheetId?: string;
  sheetName?: string;
}

let pageState: PageState = {
  hasRefreshToken: false,
  hasSheetId: false,
};

// ============================================================================
// Elementos do DOM
// ============================================================================

const elements = {
  // Cartão 1: Autorização Google
  googleAuthButton: document.getElementById('google-auth-button') as HTMLButtonElement,
  revokeAuthButton: document.getElementById('revoke-auth-button') as HTMLButtonElement,
  
  // Cartão 2: Planilha
  currentSheetName: document.getElementById('current-sheet-name') as HTMLParagraphElement,
  currentSheetDescription: document.getElementById('current-sheet-description') as HTMLParagraphElement,
  openSheetLink: document.getElementById('openSheetLink') as HTMLAnchorElement,
  createSheetButton: document.getElementById('create-sheet-button') as HTMLButtonElement,
  sheetsList: document.getElementById('sheets-list') as HTMLDivElement,
  loadSheetsButton: document.getElementById('load-sheets-button') as HTMLButtonElement,
  
  // Modal de revogação
  revokeModal: document.getElementById('revokeModal') as HTMLDivElement,
  closeRevokeModal: document.getElementById('closeRevokeModal') as HTMLButtonElement,
  cancelRevokeBtn: document.getElementById('cancelRevokeBtn') as HTMLButtonElement,
  confirmRevokeBtn: document.getElementById('confirmRevokeBtn') as HTMLButtonElement,
};

// ============================================================================
// Funções de UI
// ============================================================================

/**
 * Atualiza o botão de autorização Google
 */
function updateGoogleAuthButton(): void {
  if (!elements.googleAuthButton) return;

  if (pageState.hasRefreshToken) {
    elements.googleAuthButton.textContent = '✅ Conectado ao Google Drive';
    elements.googleAuthButton.classList.remove('primary');
    elements.googleAuthButton.classList.add('success');
    elements.googleAuthButton.disabled = true;
    
    // Mostrar botão de revogar
    if (elements.revokeAuthButton) {
      elements.revokeAuthButton.style.display = 'block';
    }
  } else {
    elements.googleAuthButton.textContent = '🔑 Autorizar com Google';
    elements.googleAuthButton.classList.remove('success');
    elements.googleAuthButton.classList.add('primary');
    elements.googleAuthButton.disabled = false;
    
    // Esconder botão de revogar
    if (elements.revokeAuthButton) {
      elements.revokeAuthButton.style.display = 'none';
    }
  }
}

/**
 * Atualiza as informações da planilha
 */
function updateSheetInfo(): void {
  if (!elements.currentSheetName || !elements.currentSheetDescription) return;

  if (pageState.hasSheetId && pageState.sheetName) {
    // Tem planilha configurada
    elements.currentSheetName.textContent = pageState.sheetName;
    elements.currentSheetName.style.color = '#059669';
    
    elements.currentSheetDescription.textContent = 
      'Sua planilha está pronta para uso. Clique no botão abaixo para abrir no Google Drive ou alterar a planilha vinculada.';
    
    // Mostrar link para abrir planilha
    if (elements.openSheetLink && pageState.sheetId) {
      elements.openSheetLink.href = `https://docs.google.com/spreadsheets/d/${pageState.sheetId}`;
      elements.openSheetLink.style.display = 'block';
    }
    
    // Esconder botão de criar, MAS MOSTRAR botão de carregar planilhas
    if (elements.createSheetButton) {
      elements.createSheetButton.style.display = 'none';
    }
    if (elements.loadSheetsButton) {
      elements.loadSheetsButton.style.display = 'block'; // SEMPRE MOSTRAR para permitir trocar
    }
    if (elements.sheetsList) {
      elements.sheetsList.style.display = 'none';
    }
  } else {
    // Não tem planilha
    elements.currentSheetName.textContent = 'Nenhuma planilha configurada';
    elements.currentSheetName.style.color = '#dc2626';
    
    if (pageState.hasRefreshToken) {
      elements.currentSheetDescription.textContent = 
        'Crie uma nova planilha ou selecione uma existente no seu Google Drive.';
      
      // Mostrar botões de criar/selecionar
      if (elements.createSheetButton) {
        elements.createSheetButton.style.display = 'block';
      }
      if (elements.loadSheetsButton) {
        elements.loadSheetsButton.style.display = 'block';
      }
    } else {
      elements.currentSheetDescription.textContent = 
        'Autorize o Google Drive primeiro para gerenciar suas planilhas.';
      
      // Esconder botões de criar/selecionar
      if (elements.createSheetButton) {
        elements.createSheetButton.style.display = 'none';
      }
      if (elements.loadSheetsButton) {
        elements.loadSheetsButton.style.display = 'none';
      }
    }
    
    // Esconder link
    if (elements.openSheetLink) {
      elements.openSheetLink.style.display = 'none';
    }
  }
}

// Funções de mensagem descontinuadas - agora usamos o componente toast importado
// showSuccessMessage e showErrorMessage foram substituídas por showSuccessToast e showErrorToast

// ============================================================================
// Funções de Negócio
// ============================================================================

/**
 * Carrega o status de configuração do usuário
 */
async function loadConfigStatus(): Promise<void> {
  try {
    console.log('🔍 [loadConfigStatus] Iniciando...');
    const status = await SheetsService.getConfigStatus();
    
    console.log('📊 [loadConfigStatus] Status recebido do backend:', status);
    
    pageState = {
      hasRefreshToken: status.hasRefreshToken,
      hasSheetId: status.hasSheetId,
      sheetId: status.sheetId,
      sheetName: status.sheetName,
    };
    
    console.log('📊 [loadConfigStatus] PageState atualizado:', pageState);
    
    updateGoogleAuthButton();
    updateSheetInfo();
    
    console.log('✅ Status carregado:', pageState);
  } catch (error) {
    console.error('❌ Erro ao carregar status:', error);
    showErrorToast('Erro ao carregar configurações. Tente recarregar a página.');
  }
}

/**
 * Cria uma nova planilha
 */
async function handleCreateNewSheet(): Promise<void> {
  try {
    // Atualizar UI para mostrar que está criando
    if (elements.currentSheetDescription) {
      elements.currentSheetDescription.textContent = '⏳ Criando sua planilha...';
    }
    
    console.log('📋 Criando nova planilha...');
    const result = await SheetsService.provisionSheet();
    
    console.log('✅ Planilha criada:', result);
    
    // Backend retorna sheet_name (snake_case), converter para sheetName (camelCase)
    const sheetName = (result as any).sheet_name || result.sheetName || 'Planilha Eh Tudo';
    const sheetId = (result as any).sheet_id || result.sheetId;
    
    // Atualizar estado local
    pageState.hasSheetId = true;
    pageState.sheetId = sheetId;
    pageState.sheetName = sheetName;
    
    updateSheetInfo();
    
    showSuccessToast(`Planilha "${sheetName}" criada com sucesso! Você já pode começar a usar.`);
    
  } catch (error: any) {
    console.error('❌ Erro ao criar nova planilha:', error);

    // O backend devolve o motivo REAL do Google (campo `message`/`error` do
    // corpo da resposta). O SDK do PocketBase só preenche `error.message`
    // com o campo `message` — sem isso, o usuário só vê um toast genérico
    // e ninguém descobre por que o Google recusou (ex.: 403).
    const resposta = error?.response;
    const motivo = resposta?.message || resposta?.error || error?.message;
    const dica = resposta?.hint;

    showErrorToast(
      [motivo || 'Erro ao criar planilha. Tente novamente.', dica]
        .filter(Boolean)
        .join(' ')
    );
  }
}

/**
 * Lista e exibe as planilhas disponíveis do usuário
 */
async function handleListSheets(): Promise<void> {
  try {
    console.log('📋 Listando planilhas do Google Drive...');
    
    // Desabilitar botão durante o carregamento
    if (elements.loadSheetsButton) {
      elements.loadSheetsButton.disabled = true;
      elements.loadSheetsButton.textContent = '⏳ Carregando...';
    }
    
    const sheets = await SheetsService.listGoogleSheets();
    
    console.log('✅ Planilhas encontradas:', sheets);
    
    if (sheets.length === 0) {
      showErrorToast('Nenhuma planilha encontrada no seu Google Drive.');
      if (elements.sheetsList) {
        elements.sheetsList.innerHTML = '<p style="color: #6b7280; text-align: center; padding: 1rem;">Nenhuma planilha encontrada. Crie uma nova ou verifique suas permissões no Google Drive.</p>';
        elements.sheetsList.style.display = 'block';
      }
    } else {
      // Renderizar lista de planilhas
      if (elements.sheetsList) {
        elements.sheetsList.innerHTML = '<h4 style="margin-bottom: 1rem;">Selecione uma planilha:</h4>';
        
        const listContainer = document.createElement('div');
        listContainer.style.cssText = 'display: flex; flex-direction: column; gap: 0.5rem; max-height: 300px; overflow-y: auto;';
        
        sheets.forEach(sheet => {
          const sheetItem = document.createElement('button');
          sheetItem.className = 'button';
          sheetItem.style.cssText = 'width: 100%; text-align: left; padding: 0.75rem 1rem; display: flex; justify-content: space-between; align-items: center; background-color: #f9fafb; border: 1px solid #d1d5db; border-radius: 6px;';
          
          // Formatar data de modificação
          let modifiedDateText = '';
          if (sheet.modifiedTime) {
            const modifiedDate = new Date(sheet.modifiedTime);
            modifiedDateText = modifiedDate.toLocaleDateString('pt-BR', { 
              day: '2-digit', 
              month: '2-digit', 
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit'
            });
          }
          
          sheetItem.innerHTML = `
            <div style="flex: 1; overflow: hidden;">
              <strong style="display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #1f2937;">${sheet.name}</strong>
              <small style="color: #6b7280; display: block;">Modificado: ${modifiedDateText || 'N/A'}</small>
            </div>
            <span style="color: #2563eb; font-size: 1.2rem;">→</span>
          `;
          
          sheetItem.addEventListener('click', () => handleSelectSheet(sheet.id, sheet.name));
          
          listContainer.appendChild(sheetItem);
        });
        
        elements.sheetsList.appendChild(listContainer);
        elements.sheetsList.style.display = 'block';
      }
    }
    
    // Reabilitar botão
    if (elements.loadSheetsButton) {
      elements.loadSheetsButton.disabled = false;
      elements.loadSheetsButton.textContent = '🔄 Recarregar Lista';
    }
    
  } catch (error: any) {
    console.error('❌ Erro ao listar planilhas:', error);
    
    let errorMessage = 'Erro ao listar planilhas. ';
    
    // Tentar extrair mensagem de erro mais específica
    if (error?.data?.error) {
      errorMessage += error.data.error;
    } else if (error?.message) {
      errorMessage += error.message;
    } else if (error?.status === 401) {
      errorMessage += 'Token de acesso expirado. Tente revogar e autorizar novamente.';
    } else if (error?.status === 404) {
      errorMessage += 'Autorização com Google Drive não encontrada. Autorize primeiro.';
    } else if (error?.status === 400) {
      errorMessage += 'Falha ao acessar Google Drive. Verifique se você autorizou corretamente e tente revogar e autorizar novamente se necessário.';
    } else {
      errorMessage += 'Tente novamente.';
    }
    
    showErrorToast(errorMessage);
    
    // Reabilitar botão em caso de erro
    if (elements.loadSheetsButton) {
      elements.loadSheetsButton.disabled = false;
      elements.loadSheetsButton.textContent = '📋 Carregar Minhas Planilhas';
    }
  }
}

/**
 * Seleciona uma planilha existente
 */
async function handleSelectSheet(sheetId: string, sheetName: string): Promise<void> {
  try {
    console.log(`📋 Selecionando planilha: ${sheetName} (${sheetId})`);
    
    await SheetsService.saveSheetId(sheetId, sheetName);
    
    console.log('✅ Planilha selecionada com sucesso');
    
    // Atualizar estado local
    pageState.hasSheetId = true;
    pageState.sheetId = sheetId;
    pageState.sheetName = sheetName;
    
    updateSheetInfo();
    
    showSuccessToast(`Planilha "${sheetName}" selecionada com sucesso!`);
    
  } catch (error: any) {
    console.error('❌ Erro ao selecionar planilha:', error);
    showErrorToast(
      error?.message || 'Erro ao selecionar planilha. Tente novamente.'
    );
  }
}

/**
 * Inicia o fluxo de autorização OAuth
 */
async function handleGoogleAuth(): Promise<void> {
  try {
    const user = pb.authStore.record;
    if (!user?.id) {
      showErrorToast('Usuário não autenticado.');
      return;
    }
    
    console.log('🔑 Iniciando fluxo OAuth...');
    await GoogleOAuthService.startAuthFlow(user.id);
  } catch (error) {
    console.error('❌ Erro ao iniciar OAuth:', error);
    showErrorToast('Erro ao iniciar autorização com Google.');
  }
}

/**
 * Abre o modal de confirmação de revogação
 */
function openRevokeModal(): void {
  if (elements.revokeModal) {
    elements.revokeModal.style.display = 'flex';
  }
}

/**
 * Fecha o modal de confirmação de revogação
 */
function closeRevokeModal(): void {
  if (elements.revokeModal) {
    elements.revokeModal.style.display = 'none';
  }
}

/**
 * Confirma e executa a revogação da autorização OAuth do Google
 */
async function confirmRevoke(): Promise<void> {
  // Fechar o modal
  closeRevokeModal();
  
  try {
    console.log('🚫 Revogando autorização Google...');
    
    // Desabilitar botão durante o processo
    if (elements.revokeAuthButton) {
      elements.revokeAuthButton.disabled = true;
      elements.revokeAuthButton.textContent = '⏳ Revogando...';
    }
    
    // Chamar endpoint de revogação
    await SheetsService.revokeGoogleAccess();
    
    console.log('✅ Autorização revogada com sucesso');
    
    // Atualizar estado local
    pageState.hasRefreshToken = false;
    pageState.hasSheetId = false;
    pageState.sheetId = undefined;
    pageState.sheetName = undefined;
    
    // Atualizar UI
    updateGoogleAuthButton();
    updateSheetInfo();
    
    showSuccessToast(
      'Autorização revogada com sucesso!\n\n' +
      'Para usar o sistema novamente, clique em "🔑 Autorizar com Google" e faça login com sua conta Google.'
    );
    
    // Recarregar a página após 3 segundos para limpar tudo
    setTimeout(() => {
      window.location.reload();
    }, 3000);
    
  } catch (error: any) {
    console.error('❌ Erro ao revogar autorização:', error);
    showErrorToast(
      error?.message || 'Erro ao revogar autorização. Tente novamente.'
    );
    
    // Reabilitar botão em caso de erro
    if (elements.revokeAuthButton) {
      elements.revokeAuthButton.disabled = false;
      elements.revokeAuthButton.textContent = '🚫 Revogar Autorização';
    }
  }
}

/**
 * Handler para abrir o modal de revogação
 */
function handleRevokeAuth(): void {
  openRevokeModal();
}

// ============================================================================
// Event Listeners
// ============================================================================

function setupEventListeners(): void {
  // Cartão 1: Autorização Google
  elements.googleAuthButton?.addEventListener('click', handleGoogleAuth);
  elements.revokeAuthButton?.addEventListener('click', handleRevokeAuth);
  
  // Cartão 2: Planilha
  elements.createSheetButton?.addEventListener('click', handleCreateNewSheet);
  elements.loadSheetsButton?.addEventListener('click', handleListSheets);
  
  // Modal de revogação
  elements.closeRevokeModal?.addEventListener('click', closeRevokeModal);
  elements.cancelRevokeBtn?.addEventListener('click', closeRevokeModal);
  elements.confirmRevokeBtn?.addEventListener('click', confirmRevoke);
  
  // Fechar modal ao clicar fora
  elements.revokeModal?.addEventListener('click', (e: MouseEvent) => {
    if (e.target === elements.revokeModal) {
      closeRevokeModal();
    }
  });
  
  // Fechar modal com tecla ESC
  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape' && elements.revokeModal?.style.display === 'flex') {
      closeRevokeModal();
    }
  });
}

// ============================================================================
// Inicialização
// ============================================================================

async function init(): Promise<void> {
  // Verifica se o token é válido no início
  const isTokenValid = await verifyTokenValidity();
  if (!isTokenValid) {
    console.warn('⚠️ Token inválido ou usuário não autenticado');
    return;
  }

  // Renderiza menu do usuário
  renderUserMenu();
  
  // Configura event listeners
  setupEventListeners();
  
  // Carrega status inicial
  await loadConfigStatus();
  
  console.log('✅ Página de configuração inicializada');
}

// Inicializa quando o DOM estiver pronto
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
