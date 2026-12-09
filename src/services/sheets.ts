import { pb } from '../main';
import { API_ENDPOINTS } from '../config/env';
import { CacheService, CACHE_KEYS } from './cache';
import type { CategoryComplete, EntryPayload } from '../types';

/**
 * Interface para resposta de lista de planilhas
 */
export interface GoogleSheet {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

/**
 * Interface para status de configuração
 */
export interface ConfigStatus {
  hasRefreshToken: boolean;
  hasSheetId: boolean;
  sheetId?: string;
  sheetName?: string;
}

/**
 * Serviço para integração com Google Sheets via PocketBase hooks
 */
export class SheetsService {
  /**
   * Lista as planilhas do Google Drive do usuário
   */
  static async listGoogleSheets(): Promise<GoogleSheet[]> {
    try {
      const response = await pb.send<{ sheets: GoogleSheet[] }>(
        API_ENDPOINTS.listGoogleSheets,
        { method: 'GET' }
      );
      return response.sheets || [];
    } catch (error) {
      console.error('[SheetsService] Erro ao listar planilhas:', error);
      throw error;
    }
  }

  /**
   * Salva o ID da planilha selecionada
   */
  static async saveSheetId(sheetId: string, sheetName: string): Promise<void> {
    try {
      await pb.send(API_ENDPOINTS.saveSheetId, {
        method: 'POST',
        body: { 
          sheet_id: sheetId, 
          sheet_name: sheetName 
        },
      });
      
      // Invalida os caches após mudar a planilha (chaves de lançamentos
      // são prefixadas com a query -> limpar por prefixo)
      console.log('[SheetsService] Invalidando caches após mudar planilha');
      CacheService.clearPrefix(CACHE_KEYS.SHEET_ENTRIES);
      CacheService.clearPrefix(CACHE_KEYS.DASHBOARD_DATA);
      CacheService.clearPrefix(CACHE_KEYS.DASHBOARD_DETAILS);
      CacheService.clear(CACHE_KEYS.SHEET_CATEGORIES);
      CacheService.clear(CACHE_KEYS.SHEET_CATEGORIES_COMPLETE);
    } catch (error) {
      console.error('[SheetsService] Erro ao salvar sheet ID:', error);
      throw error;
    }
  }

  /**
   * Provisiona uma nova planilha a partir do template
   */
  static async provisionSheet(): Promise<{ sheetId: string; sheetName: string }> {
    try {
      const response = await pb.send<{ sheetId: string; sheetName: string }>(
        API_ENDPOINTS.provisionSheet,
        { method: 'POST' }
      );
      return response;
    } catch (error) {
      console.error('[SheetsService] Erro ao provisionar planilha:', error);
      throw error;
    }
  }

  /**
   * Obtém o status de configuração do usuário
   */
  static async getConfigStatus(): Promise<ConfigStatus> {
    try {
      const response = await pb.send<ConfigStatus>(
        API_ENDPOINTS.configStatus,
        { method: 'GET' }
      );
      return response;
    } catch (error) {
      console.error('[SheetsService] Erro ao obter status:', error);
      return {
        hasRefreshToken: false,
        hasSheetId: false,
      };
    }
  }

  /**
   * Adiciona um lançamento na planilha
   */
  static async appendEntry(entry: EntryPayload): Promise<void> {
    try {
      await pb.send(API_ENDPOINTS.appendEntry, {
        method: 'POST',
        body: entry,
      });
      
      // Invalida os caches após adicionar lançamento.
      // ATENÇÃO: a chave de lançamentos é prefixada com a query
      // ("...:sheet-entries:conta=Carteira"), então tem que limpar por
      // PREFIXO — clear() exato não apaga nada. O dashboard tem cache
      // próprio (cards/saldos) e precisa ser invalidado junto.
      console.log('[SheetsService] Invalidando caches após adicionar lançamento');
      CacheService.clearPrefix(CACHE_KEYS.SHEET_ENTRIES);
      CacheService.clearPrefix(CACHE_KEYS.DASHBOARD_DATA);
      CacheService.clearPrefix(CACHE_KEYS.DASHBOARD_DETAILS);
      CacheService.clear(CACHE_KEYS.SHEET_CATEGORIES);
      CacheService.clear(CACHE_KEYS.SHEET_CATEGORIES_COMPLETE);
      // As faturas do cartão são DERIVADAS dos lançamentos: pagar a fatura
      // (que é uma Transferência) muda o status dela na hora.
      CacheService.clear(CACHE_KEYS.SHEET_CARD_INVOICES);
    } catch (error) {
      console.error('[SheetsService] Erro ao adicionar lançamento:', error);
      throw error;
    }
  }

  /**
   * Obtém as categorias completas da planilha (categoria, tipo, orcamento)
   * @param forceRefresh - Se true, ignora o cache e busca do servidor
   */
  static async getSheetCategoriesComplete(forceRefresh = false): Promise<CategoryComplete[]> {
    // Se não for forceRefresh, tenta usar o cache
    if (!forceRefresh) {
      const cached = CacheService.get<{ categoriesComplete: CategoryComplete[] }>(CACHE_KEYS.SHEET_CATEGORIES_COMPLETE);
      if (cached) {
        console.log('[SheetsService] Usando categorias completas do cache');
        return cached.categoriesComplete || [];
      }
    }

    try {
      console.log('[SheetsService] Buscando categorias completas do servidor');
      const response = await pb.send<{ categoriesComplete: CategoryComplete[] }>(
        API_ENDPOINTS.getSheetCategoriesComplete,
        { method: 'GET' }
      );
      
      // Salva no cache
      CacheService.set(CACHE_KEYS.SHEET_CATEGORIES_COMPLETE, response);
      
      return response.categoriesComplete || [];
    } catch (error) {
      console.error('[SheetsService] Erro ao obter categorias completas:', error);
      return [];
    }
  }

  /**
   * Revoga o acesso ao Google
   */
  static async revokeGoogleAccess(): Promise<void> {
    try {
      await pb.send(API_ENDPOINTS.revokeGoogleAccess, {
        method: 'POST',
      });
    } catch (error) {
      console.error('[SheetsService] Erro ao revogar acesso:', error);
      throw error;
    }
  }
}

export default SheetsService;
