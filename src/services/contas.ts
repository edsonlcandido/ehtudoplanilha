import { pb } from '../main';
import { API_ENDPOINTS } from '../config/env';
import { CacheService, CACHE_KEYS } from './cache';
import { hojeLocal } from './lancamentos';
import type {
  Conta,
  ContasResponse,
  PostContasResponse,
  CardInvoicesResponse
} from '../types';

/**
 * Serviço do REGISTRO DE CONTAS (aba "Contas" da planilha do usuário).
 *
 * O registro guarda, por conta: nome, tipo (`CONTA` | `CARTAO`) e — a partir
 * da Fase 2 do PRD-014 — dia de fechamento, dia de vencimento e limite do
 * cartão de crédito.
 *
 * A coluna `conta` da aba `Lançamentos` continua TEXTO LIVRE: o registro é
 * vinculado por NOME (case-insensitive, sem acentos), não por id. Isso
 * mantém a retrocompatibilidade com as planilhas que já existem.
 */
export class ContasService {
  /**
   * Lê o registro de contas.
   *
   * @param forceRefresh - Se true, ignora o cache e busca do servidor
   * @returns As contas + `tabExists` (false = a planilha ainda não tem a aba)
   */
  static async getContas(forceRefresh = false): Promise<ContasResponse> {
    if (!forceRefresh) {
      const cached = CacheService.get<ContasResponse>(CACHE_KEYS.SHEET_CONTAS);
      if (cached) {
        console.log('[ContasService] Usando contas do cache');
        return cached;
      }
    }

    try {
      console.log('[ContasService] Buscando contas do servidor');
      const response = await pb.send<ContasResponse>(API_ENDPOINTS.getContas, {
        method: 'GET'
      });

      const payload: ContasResponse = {
        success: response.success,
        contas: response.contas || [],
        tabExists: response.tabExists === true
      };

      CacheService.set(CACHE_KEYS.SHEET_CONTAS, payload);

      return payload;
    } catch (error) {
      console.error('[ContasService] Erro ao obter as contas:', error);
      // Sem registro = nenhuma conta é cartão. Não quebra o app.
      return { success: false, contas: [], tabExists: false };
    }
  }

  /**
   * Sobrescreve o registro de contas na planilha.
   *
   * O endpoint NÃO é append: ele substitui a aba inteira. Por isso o
   * chamador manda a lista completa.
   */
  static async saveContas(contas: Conta[]): Promise<PostContasResponse> {
    try {
      const response = await pb.send<PostContasResponse>(API_ENDPOINTS.postContas, {
        method: 'POST',
        body: { contas }
      });

      // O registro muda o saldo total do dashboard (cartão fora da soma),
      // então o cache do dashboard tem que cair junto.
      CacheService.clear(CACHE_KEYS.SHEET_CONTAS);
      CacheService.clearPrefix(CACHE_KEYS.DASHBOARD_DATA);
      CacheService.clearPrefix(CACHE_KEYS.DASHBOARD_DETAILS);
      // As faturas derivam do registro (tipo/dia de fechamento): mudar o
      // registro muda as faturas.
      CacheService.clear(CACHE_KEYS.SHEET_CARD_INVOICES);

      return response;
    } catch (error) {
      console.error('[ContasService] Erro ao salvar as contas:', error);
      throw error;
    }
  }

  /**
   * Cria a aba "Contas" na planilha (idempotente) e a popula com as contas
   * já detectadas nos lançamentos.
   *
   * Usado por quem tem planilha criada antes da feature — o app cria a aba
   * sozinho, sem o usuário precisar mexer no Sheets.
   */
  static async ensureContasTab(): Promise<ContasResponse> {
    try {
      const response = await pb.send<ContasResponse>(API_ENDPOINTS.ensureContasTab, {
        method: 'POST'
      });

      CacheService.clear(CACHE_KEYS.SHEET_CONTAS);
      CacheService.clearPrefix(CACHE_KEYS.DASHBOARD_DATA);
      CacheService.clearPrefix(CACHE_KEYS.DASHBOARD_DETAILS);
      CacheService.clear(CACHE_KEYS.SHEET_CARD_INVOICES);

      return {
        success: response.success,
        contas: response.contas || [],
        tabExists: true
      };
    } catch (error) {
      console.error('[ContasService] Erro ao criar a aba de contas:', error);
      throw error;
    }
  }

  /**
   * Faturas dos cartões de crédito (PRD-014, Fase 2).
   *
   * A fatura NÃO é armazenada: o backend deriva ela dos lançamentos + do
   * registro de contas (dia de fechamento/vencimento do cartão).
   *
   * O `hoje` enviado é o dia LOCAL do cliente — o fuso do servidor não pode
   * decidir o status (aberta / aguardando / vencida / paga) da fatura.
   */
  static async getCardInvoices(forceRefresh = false): Promise<CardInvoicesResponse> {
    if (!forceRefresh) {
      const cached = CacheService.get<CardInvoicesResponse>(CACHE_KEYS.SHEET_CARD_INVOICES);
      if (cached) {
        console.log('[ContasService] Usando faturas do cache');
        return cached;
      }
    }

    try {
      console.log('[ContasService] Buscando faturas do servidor');
      const params = new URLSearchParams({ hoje: hojeLocal() });
      if (forceRefresh) params.set('fresh', '1');

      const response = await pb.send<CardInvoicesResponse>(
        `${API_ENDPOINTS.getCardInvoices}?${params.toString()}`,
        { method: 'GET' }
      );

      const payload: CardInvoicesResponse = {
        success: response.success,
        hoje: response.hoje || hojeLocal(),
        faturas: response.faturas || [],
        resumo: response.resumo || {
          totalEmAberto: 0,
          qtdCartoes: 0,
          qtdFaturasAbertas: 0
        },
        contasSemRegistro: response.contasSemRegistro || []
      };

      CacheService.set(CACHE_KEYS.SHEET_CARD_INVOICES, payload);

      return payload;
    } catch (error) {
      console.error('[ContasService] Erro ao obter as faturas:', error);
      // Sem faturas = tela vazia. Não quebra a página de contas.
      return {
        success: false,
        hoje: hojeLocal(),
        faturas: [],
        resumo: { totalEmAberto: 0, qtdCartoes: 0, qtdFaturasAbertas: 0 },
        contasSemRegistro: []
      };
    }
  }
}

export default ContasService;
