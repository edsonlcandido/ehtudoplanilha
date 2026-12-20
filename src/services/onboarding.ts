/**
 * Serviço do ONBOARDING (wizard de primeiros passos).
 *
 * Fala com os endpoints de `pb_hooks/onboarding.pb.js`. A decisão de qual
 * passo mostrar é do SERVIDOR (`/onboarding-status`) — não de flag no
 * localStorage: o estado real é "tem refresh token?" e "tem planilha?".
 */

import { pb } from '../main';
import { API_ENDPOINTS } from '../config/env';
import { ApiError } from './api-error';

/** O que falta pro usuário estar pronto pra usar o app. */
export interface OnboardingStatus {
  hasRefreshToken: boolean;
  hasSheetId: boolean;
  sheetId: string | null;
  sheetName: string | null;
  precisaConfigurar: boolean;
}

/** Abas de uma planilha candidata (antes de adotá-la). */
export interface InspecaoPlanilha {
  sheetId: string;
  /** títulos das abas que existem */
  abas: string[];
  /** abas que o app espera e não encontrou */
  faltando: string[];
  /** true = já tem as três abas */
  compativel: boolean;
}

/** Resultado da preparação das abas da planilha adotada. */
export interface PreparacaoPlanilha {
  /** abas criadas agora */
  criadas: string[];
  /** abas que ganharam cabeçalho/categorias padrão (1ª linha vazia) */
  escritas: string[];
  /** títulos das abas depois da preparação */
  abas: string[];
  message: string;
}

/**
 * Erro da API com a mensagem que o SERVIDOR mandou.
 *
 * O `toApiError` genérico só olha `data.message`; os endpoints do onboarding
 * devolvem o texto em `data.error` (e às vezes uma dica em `data.hint`).
 */
function erroDaApi(error: any, fallback: string): ApiError {
  const status = typeof error?.status === 'number' ? error.status : 0;
  const dica = error?.data?.hint ? ` ${error.data.hint}` : '';
  const mensagem = error?.data?.error || error?.data?.message || error?.message || fallback;
  return new ApiError(mensagem + dica, status);
}

export class OnboardingService {
  /** Lê o estado do onboarding no servidor. */
  static async getStatus(): Promise<OnboardingStatus> {
    try {
      const response = await pb.send<any>(API_ENDPOINTS.onboardingStatus, { method: 'GET' });

      return {
        hasRefreshToken: response.hasRefreshToken === true,
        hasSheetId: response.hasSheetId === true,
        sheetId: response.sheet_id || null,
        sheetName: response.sheet_name || null,
        precisaConfigurar: response.precisaConfigurar === true
      };
    } catch (error) {
      throw erroDaApi(error, 'Não foi possível verificar o que falta configurar');
    }
  }

  /**
   * Inspeciona as abas de uma planilha CANDIDATA (não precisa ser a
   * configurada). Serve pra avisar o que falta antes de adotar.
   */
  static async inspectSheet(sheetId: string): Promise<InspecaoPlanilha> {
    try {
      const params = new URLSearchParams({ sheet_id: sheetId });
      const response = await pb.send<any>(
        `${API_ENDPOINTS.inspectSheet}?${params.toString()}`,
        { method: 'GET' }
      );

      return {
        sheetId: response.sheet_id || sheetId,
        abas: response.abas || [],
        faltando: response.faltando || [],
        compativel: response.compativel === true
      };
    } catch (error) {
      throw erroDaApi(error, 'Não foi possível inspecionar a planilha');
    }
  }

  /**
   * Prepara a planilha CONFIGURADA: cria só as abas que faltam e escreve
   * cabeçalho/categorias padrão apenas em aba cuja 1ª linha está vazia.
   * Aba com dados NUNCA é tocada.
   */
  static async prepareSheet(): Promise<PreparacaoPlanilha> {
    try {
      const response = await pb.send<any>(API_ENDPOINTS.prepareSheet, { method: 'POST' });

      return {
        criadas: response.criadas || [],
        escritas: response.escritas || [],
        abas: response.abas || [],
        message: response.message || ''
      };
    } catch (error) {
      throw erroDaApi(error, 'Não foi possível preparar as abas da planilha');
    }
  }
}

export default OnboardingService;
