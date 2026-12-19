/**
 * Camada de dados do Dashboard no PWA.
 *
 * Fala com os hooks do PocketBase e devolve os dados JÁ NORMALIZADOS
 * (agregações, saldo, faturas, top 10 e gráfico vêm calculados no
 * backend — vide `pb_hooks/_lancamentos-domain.js` e `_contas-domain.js`).
 *
 * ⚠️ Regras que moram no BACKEND (não replique aqui):
 * - o orçamento é a DATA-CHAVE (serial do dia), nunca "MM/YYYY";
 * - o saldo total ignora o cartão de crédito (`excluidoDoTotal`);
 * - os resumos do dashboard ignoram a categoria "Transferência";
 * - o intervalo (hoje-5 .. hoje+35) usa o `hoje` que o CLIENTE manda.
 *
 * A leitura/escrita de LANÇAMENTOS (usada também pelos cards personalizados)
 * mora em `./lancamentos.ts` — é compartilhada com a tela de Lançamentos.
 */

import pb from '../pocketbase'
import type { DashboardData, DashboardDetails, LancamentosMeta } from '../types/dashboard'

/** Endpoints do dashboard (hooks do PocketBase). */
const ENDPOINTS = {
  dashboardData: '/get-dashboard-data',
  dashboardDetails: '/get-dashboard-details',
} as const

// ============================================================================
// Helpers
// ============================================================================
//
// Os helpers de formatação são compartilhados com a tela de Lançamentos:
// ficam em `utils/format.ts` e são reexportados aqui (é de onde o resto do
// app do dashboard importa).
export {
  hojeLocal,
  primeiroDiaDoMes,
  dataParaBr,
  agoraDataHora,
  formatarMoeda,
} from '../utils/format'

// ============================================================================
// Consultas
// ============================================================================

const META_VAZIA: LancamentosMeta = {
  contas: [],
  categorias: [],
  descricoes: [],
  orcamentos: [],
  descricoesCategorias: {},
  proximoOrcamento: '',
  orcamentoMesAtual: '',
}

/**
 * Agregados do dashboard (cards de orçamento, contas, saldos).
 *
 * @param hoje dia local do cliente ("YYYY-MM-DD")
 * @param fresh ignora o cache do servidor (botão "Atualizar")
 */
export async function fetchDashboardData(
  hoje: string,
  fresh = false
): Promise<DashboardData> {
  const params = new URLSearchParams({ hoje })
  if (fresh) params.set('fresh', '1')

  const data = await pb.send(`${ENDPOINTS.dashboardData}?${params.toString()}`, {
    method: 'GET',
  })

  return {
    success: data.success,
    hoje: data.hoje || hoje,
    intervalo: data.intervalo || { inicioSerial: 0, fimSerial: 0 },
    budgets: data.budgets || [],
    budgetsInInterval: data.budgetsInInterval || [],
    accounts: data.accounts || [],
    meta: data.meta || META_VAZIA,
    resumo: data.resumo || { receitas: 0, despesas: 0, saldo: 0, count: 0 },
    totalLancamentos: data.totalLancamentos || 0,
  }
}

/**
 * Bloco "Detalhes" do dashboard para os orçamentos selecionados
 * (top 10 categorias, gráfico por tipo e lançamentos por categoria).
 *
 * @param orcamentos seriais dos orçamentos selecionados
 */
export async function fetchDashboardDetails(
  orcamentos: number[],
  fresh = false
): Promise<DashboardDetails> {
  const params = new URLSearchParams({ orcamentos: (orcamentos || []).join(',') })
  if (fresh) params.set('fresh', '1')

  const data = await pb.send(`${ENDPOINTS.dashboardDetails}?${params.toString()}`, {
    method: 'GET',
  })

  return {
    success: data.success,
    orcamentos: data.orcamentos || [],
    topCategorias: data.topCategorias || [],
    contas: data.contas || [],
    totalGeral: data.totalGeral || 0,
    grafico: data.grafico || [],
    graficoTotal: data.graficoTotal || 0,
    entradasPorCategoria: data.entradasPorCategoria || {},
  }
}

// ============================================================================
// Lançamentos (compartilhado com a tela de Lançamentos)
// ============================================================================

export { fetchEntries, appendEntry } from './lancamentos'
export type { LancamentosQuery } from './lancamentos'
