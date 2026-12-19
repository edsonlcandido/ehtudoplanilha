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
 */

import pb from '../pocketbase'
import type {
  DashboardData,
  DashboardDetails,
  DashboardSheetEntry,
  LancamentosMeta,
  SheetEntriesResponse,
} from '../types/dashboard'

/** Endpoints do dashboard (hooks do PocketBase). */
const ENDPOINTS = {
  dashboardData: '/get-dashboard-data',
  dashboardDetails: '/get-dashboard-details',
  sheetEntries: '/get-sheet-entries',
} as const

// ============================================================================
// Helpers
// ============================================================================

/**
 * Dia local no formato "YYYY-MM-DD".
 *
 * O backend usa esse dia como referência (intervalo dos orçamentos em
 * destaque, data-chave sugerida). TEM que ser o dia local do cliente: o fuso
 * do servidor não pode decidir isso.
 */
export function hojeLocal(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** Primeiro dia do mês corrente ("YYYY-MM-01") — fallback da data-chave. */
export function primeiroDiaDoMes(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
}

/** "YYYY-MM-DD" → "DD/MM/YYYY" (formato que o EntryModal do PWA usa). */
export function dataParaBr(iso: string): string {
  if (!iso || iso.length < 10) return ''
  const [ano, mes, dia] = iso.split('-')
  if (!ano || !mes || !dia) return ''
  return `${dia}/${mes}/${ano}`
}

/** Data/hora de agora no formato do formulário ("YYYY-MM-DDTHH:MM"). */
export function agoraDataHora(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` +
    `T${pad(now.getHours())}:${pad(now.getMinutes())}`
  )
}

/** Formata valores para moeda brasileira (R$ 1.234,56). */
export function formatarMoeda(valor: number): string {
  return Number(valor || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  })
}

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

/** Filtros aceitos por `/get-sheet-entries`. */
export interface LancamentosQuery {
  limit?: number
  offset?: number
  q?: string
  conta?: string
  categoria?: string
  /** serial da data-chave ("45991") */
  orcamento?: string
  dataInicio?: string
  dataFim?: string
  tipo?: 'todos' | 'consolidado' | 'futuro' | 'nenhum'
  sort?: 'original' | 'date' | 'budget_date'
  hoje?: string
  fresh?: boolean
}

/** Monta a query string (só envia o que está preenchido). */
function buildQueryString(query: LancamentosQuery): string {
  const params = new URLSearchParams()

  if (query.limit !== undefined) params.set('limit', String(query.limit))
  if (query.offset) params.set('offset', String(query.offset))
  if (query.q) params.set('q', query.q)
  if (query.conta) params.set('conta', query.conta)
  if (query.categoria) params.set('categoria', query.categoria)
  if (query.orcamento) params.set('orcamento', query.orcamento)
  if (query.dataInicio) params.set('dataInicio', query.dataInicio)
  if (query.dataFim) params.set('dataFim', query.dataFim)
  if (query.tipo && query.tipo !== 'todos') params.set('tipo', query.tipo)
  if (query.sort && query.sort !== 'original') params.set('sort', query.sort)
  params.set('hoje', query.hoje || hojeLocal())
  if (query.fresh) params.set('fresh', '1')

  return params.toString()
}

/**
 * Lançamentos já filtrados/ordenados pelo backend.
 *
 * Nos cards personalizados o que interessa é o `resumo` (a soma do conjunto
 * filtrado inteiro) — por isso `limit: 1` basta.
 */
export async function fetchEntries(
  query: LancamentosQuery = {}
): Promise<SheetEntriesResponse> {
  const queryString = buildQueryString(query)

  const data = await pb.send(
    `${ENDPOINTS.sheetEntries}${queryString ? `?${queryString}` : ''}`,
    { method: 'GET' }
  )

  return {
    success: data.success,
    entries: (data.entries || []) as DashboardSheetEntry[],
    total: data.total ?? 0,
    count: data.count ?? data.entries?.length ?? 0,
    limit: data.limit ?? 0,
    offset: data.offset ?? 0,
    meta: data.meta || META_VAZIA,
    resumo: data.resumo || { receitas: 0, despesas: 0, saldo: 0, count: 0 },
    filtros: {
      q: data.filtros?.q || '',
      conta: data.filtros?.conta || '',
      categoria: data.filtros?.categoria || '',
      orcamento: data.filtros?.orcamento || '',
      dataInicio: data.filtros?.dataInicio || '',
      dataFim: data.filtros?.dataFim || '',
      tipo: data.filtros?.tipo || 'todos',
      sort: data.filtros?.sort || 'original',
      ativos: data.filtros?.ativos || [],
    },
  }
}

/**
 * Lança um lançamento novo (usado pelo ajuste de saldo e pelo modal de
 * entrada). O backend normaliza data/orçamento.
 */
export async function appendEntry(payload: {
  data: string
  conta: string
  valor: number
  descricao: string
  categoria: string
  orcamento: string
  obs?: string
}): Promise<void> {
  const token = pb.authStore.token
  const headers: HeadersInit = { 'Content-Type': 'application/json' }
  if (token) headers['Authorization'] = `${token}`

  const response = await fetch('/append-entry', {
    method: 'POST',
    mode: 'cors',
    credentials: 'omit',
    headers,
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    const errorText = await response.text()
    throw new Error(`${response.status} ${response.statusText}\n${errorText}`)
  }
}
