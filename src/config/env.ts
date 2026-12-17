/**
 * Configuração de ambiente
 * Detecta automaticamente se está em desenvolvimento ou produção
 */

interface EnvConfig {
  isDevelopment: boolean;
  pocketbaseUrl: string;
  googleOAuthScopes: string;
}

/**
 * Verifica se está em ambiente de desenvolvimento
 */
function isDevelopmentEnvironment(): boolean {
  // Vite define import.meta.env.DEV automaticamente
  if (import.meta.env.DEV !== undefined) {
    return import.meta.env.DEV;
  }
  
  // Fallback: verificação manual
  return false;
}

/**
 * Obtém a URL base do PocketBase
 * Com proxy do Vite, sempre usa window.location.origin
 * O proxy redireciona automaticamente para localhost:8090 em dev
 */
function getPocketBaseUrl(): string {
  // Sempre usa a mesma origem
  // Em dev: Vite proxy redireciona para localhost:8090
  // Em prod: PocketBase serve tudo da mesma origem
  return window.location.origin;
}

/**
 * Configuração exportada
 */
export const config: EnvConfig = {
  isDevelopment: isDevelopmentEnvironment(),
  pocketbaseUrl: getPocketBaseUrl(),
  googleOAuthScopes: 'https://www.googleapis.com/auth/drive.file',
};

/**
 * Endpoints da API customizada do PocketBase
 * Baseados nos hooks em pb_hooks/*.pb.js
 */
export const API_ENDPOINTS = {
  // Sessão (auth-check.pb.js)
  authCheck: '/auth-check',                            // GET  - Valida a sessão no servidor

  // Google OAuth (google-oauth-callback.pb.js)
  envVariables: '/env-variables',                     // GET  - CLIENT_ID + REDIRECT_URI (publico)

  // Google Endpoints Auxiliares (google-endpoints.pb.js)
  listGoogleSheets: '/list-google-sheets',            // GET  - Lista planilhas do usuário
  saveSheetId: '/save-sheet-id',                      // POST - Salva planilha selecionada
  configStatus: '/config-status',                     // GET  - Status da configuração
  revokeGoogleAccess: '/revoke-google-access',        // POST - Revoga acesso Google

  // Planilhas (provision-sheet.pb.js)
  provisionSheet: '/provision-sheet',                 // POST - Cria planilha do zero no Drive

  // Onboarding (onboarding.pb.js) — wizard de primeiros passos
  onboardingStatus: '/onboarding-status',             // GET  - O que falta configurar (token + planilha)
  inspectSheet: '/inspect-sheet',                     // GET  - Abas de uma planilha candidata
  prepareSheet: '/prepare-sheet',                     // POST - Cria SÓ as abas que faltam (nunca sobrescreve)

  // Lançamentos (append-entry.pb.js, edit-sheet-entry.pb.js, delete-sheet-entry.pb.js)
  appendEntry: '/append-entry',                       // POST   - Adiciona lançamento
  editSheetEntry: '/edit-sheet-entry',                // PUT    - Edita lançamento
  deleteSheetEntry: '/delete-sheet-entry',            // DELETE - Deleta lançamento

  // Consultas (get-sheet-entries.pb.js, get-dashboard-data.pb.js, get-dashboard-details.pb.js)
  getSheetEntries: '/get-sheet-entries',              // GET - Lançamentos (filtros/orden/paginação no backend)
  getDashboardData: '/get-dashboard-data',            // GET - Agregados do dashboard
  getDashboardDetails: '/get-dashboard-details',      // GET - Detalhes (top categorias/gráfico) por orçamento

  // Categorias (get-sheet-categories-complete.pb.js, post-categories.pb.js)
  getSheetCategoriesComplete: '/get-sheet-categories-complete', // GET - Categorias completas (categoria, tipo, orcamento)
  postCategories: '/post-categories',                 // POST - Atualiza categorias na planilha

  // Contas (contas.pb.js) — registro de contas/cartões de crédito (aba "Contas")
  getContas: '/get-contas',                          // GET  - Contas do registro + se a aba existe
  postContas: '/post-contas',                        // POST - Sobrescreve a aba Contas
  ensureContasTab: '/ensure-contas-tab',              // POST - Cria a aba Contas (planilha antiga)
  getCardInvoices: '/get-card-invoices',              // GET  - Faturas dos cartões de crédito
} as const;

/**
 * Type helper para endpoints
 */
export type ApiEndpoint = typeof API_ENDPOINTS[keyof typeof API_ENDPOINTS];

export default config;
