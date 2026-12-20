/**
 * Camada de dados da tela de Lançamentos no PWA.
 *
 * Fala com os hooks do PocketBase:
 *   - GET    /get-sheet-entries   → lançamentos já filtrados/ordenados
 *   - POST   /append-entry        → novo lançamento
 *   - PUT    /edit-sheet-entry     → edita lançamento (rowIndex + campos)
 *   - DELETE /delete-sheet-entry  → apaga lançamento (rowIndex)
 *
 * ⚠️ Regras que moram no BACKEND (vide `pb_hooks/_lancamentos-domain.js`):
 * - o orçamento é a DATA-CHAVE (serial do dia), nunca "MM/YYYY";
 * - a página mostra no máximo 100 lançamentos (corte no servidor);
 * - `resumo` e `filtros.ativos` já vêm prontos (soma do conjunto filtrado
 *   e os pills com o texto escrito).
 */
import pb from '../pocketbase'
import { hojeLocal, formatarMoeda } from '../utils/format'
import type {
  DashboardSheetEntry,
  LancamentosMeta,
  SheetEntriesResponse,
} from '../types/dashboard'

const ENDPOINTS = {
  sheetEntries: '/get-sheet-entries',
  appendEntry: '/append-entry',
  editEntry: '/edit-sheet-entry',
  deleteEntry: '/delete-sheet-entry',
} as const

export { hojeLocal, formatarMoeda }

const META_VAZIA: LancamentosMeta = {
  contas: [],
  categorias: [],
  descricoes: [],
  orcamentos: [],
  descricoesCategorias: {},
  proximoOrcamento: '',
  orcamentoMesAtual: '',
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
 * Nos cards personalizados do dashboard o que interessa é o `resumo` (a soma
 * do conjunto filtrado inteiro) — por isso `limit: 1` basta.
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

/** Headers com o token da sessão (o SDK do PB não é usado nos writes). */
function authHeaders(): HeadersInit {
  const headers: HeadersInit = { 'Content-Type': 'application/json' }
  const token = pb.authStore.token
  if (token) headers['Authorization'] = `${token}`
  return headers
}

/** Lança um lançamento novo (o backend normaliza data/orçamento). */
export async function appendEntry(payload: {
  data: string
  conta: string
  valor: number
  descricao: string
  categoria: string
  orcamento: string
  obs?: string
}): Promise<void> {
  const response = await fetch(ENDPOINTS.appendEntry, {
    method: 'POST',
    mode: 'cors',
    credentials: 'omit',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    const errorText = await response.text()
    throw new Error(`${response.status} ${response.statusText}\n${errorText}`)
  }
}

/**
 * Edita um lançamento existente.
 *
 * O payload vai no formato do formulário — a normalização pra "DD/MM/YYYY" e
 * pra data-chave é feita no BACKEND.
 */
export async function editEntry(
  rowIndex: number,
  payload: {
    data: string
    conta: string
    valor: number
    descricao: string
    categoria: string
    orcamento: string
    obs?: string
  }
): Promise<void> {
  const response = await fetch(ENDPOINTS.editEntry, {
    method: 'PUT',
    mode: 'cors',
    credentials: 'omit',
    headers: authHeaders(),
    body: JSON.stringify({ rowIndex, ...payload }),
  })

  if (!response.ok) {
    const errorText = await response.text()
    throw new Error(`${response.status} ${response.statusText}\n${errorText}`)
  }
}

/** Apaga um lançamento (limpa a linha correspondente na planilha). */
export async function deleteEntry(rowIndex: number): Promise<void> {
  const response = await fetch(ENDPOINTS.deleteEntry, {
    method: 'DELETE',
    mode: 'cors',
    credentials: 'omit',
    headers: authHeaders(),
    body: JSON.stringify({ rowIndex }),
  })

  if (!response.ok) {
    const errorText = await response.text()
    throw new Error(`${response.status} ${response.statusText}\n${errorText}`)
  }
}
