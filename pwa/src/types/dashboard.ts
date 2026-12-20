/**
 * DTOs do dashboard (rodada de migração da tela do Dashboard para o PWA).
 *
 * São os mesmos contratos do app web (`src/types/index.ts`), copiados para
 * cá porque o PWA é um app SEPARADO (build próprio) — não compartilha o
 * código-fonte do dashboard, só o backend (hooks do PocketBase).
 *
 * Regra de ouro: o backend é a FONTE da verdade. O orçamento é a DATA-CHAVE
 * (serial do dia), nunca "MM/YYYY". Os agregados (soma, receitas, despesas,
 * saldo, faturas, top 10, gráfico) chegam prontos — o frontend só renderiza.
 */

// ============================================================================
// Totais
// ============================================================================

export interface ResumoTotais {
  receitas: number
  despesas: number
  saldo: number
  count: number
}

// ============================================================================
// Filtros / meta
// ============================================================================

/** Opção de orçamento para o filtro (montada pelo backend). */
export interface OrcamentoOption {
  /** serial Excel do dia (é o value do <option>) */
  serial: number
  /** "31/10/2025" — DATA COMPLETA, é o texto exibido */
  label: string
}

/** Filtro ativo, já com o texto pronto pra tela. */
export interface FiltroAtivo {
  tipo: 'conta' | 'categoria' | 'orcamento' | 'periodo' | 'busca'
  rotulo: string
  valor: string
}

/** Opções de filtro calculadas pelo backend a partir de TODOS os lançamentos. */
export interface LancamentosMeta {
  contas: string[]
  categorias: string[]
  descricoes: string[]
  orcamentos: OrcamentoOption[]
  descricoesCategorias: Record<string, string>
  /** próxima data-chave sugerida ("YYYY-MM-DD") */
  proximoOrcamento: string
  /** data-chave já existente no mês corrente ("YYYY-MM-DD") */
  orcamentoMesAtual: string
}

// ============================================================================
// Lançamentos
// ============================================================================

/**
 * Lançamento devolvido pelo backend já normalizado.
 *
 * `data`/`orcamento` mantêm o valor CRU (serial Excel) por compatibilidade —
 * o que a tela usa é `dataLabel` (texto pronto).
 */
export interface DashboardSheetEntry {
  rowIndex: number
  data: string | number
  dataSerial: number | null
  /** "31/10/2025 14:41" — pronto pra exibição */
  dataLabel: string | null
  dataInput: string | null
  conta: string
  valor: number
  descricao: string
  categoria: string
  orcamento: string | number
  orcamentoSerial: number | null
  orcamentoLabel: string | null
  orcamentoInput: string | null
  obs: string
  isFuturo: boolean
  isTransferencia: boolean
  isReceita: boolean
  isDespesa: boolean
}

/**
 * Alias: a tela de Lançamentos usa o mesmo DTO de lançamento do dashboard
 * (mesmo contrato do backend).
 */
export type SheetEntry = DashboardSheetEntry

/** Resposta de `/get-sheet-entries`. */
export interface SheetEntriesResponse {
  success?: boolean
  entries: DashboardSheetEntry[]
  total: number
  count: number
  limit: number
  offset: number
  meta: LancamentosMeta
  resumo: ResumoTotais
  filtros: {
    q: string
    conta: string
    categoria: string
    orcamento: string
    dataInicio: string
    dataFim: string
    tipo: string
    sort: string
    ativos: FiltroAtivo[]
  }
}

// ============================================================================
// Dashboard
// ============================================================================

/**
 * Resumo de um orçamento (card do dashboard).
 *
 * O orçamento é a DATA: cada data-chave é um orçamento (duas datas no mesmo
 * mês são DOIS orçamentos — um card cada).
 */
export interface BudgetSummary {
  /** serial Excel da data-chave */
  serial: number
  /** "31/10/2025" */
  label: string
  sum: number
  incomes: number
  expenses: number
  count: number
  /** orçamento dentro do intervalo atual (destacado no card) */
  inInterval: boolean
}

/** Fatura de cartão de crédito mostrada no card da conta. */
export interface AccountFaturaResumo {
  /** "DD-MM-YYYY" — data que aparece no card */
  dataLabel: string
  total: number
  pago: number
  restante: number
  status?: string
  vencimento?: string | null
  fechamento?: string | null
}

/** Saldo agregado por conta. */
export interface AccountSummary {
  conta: string
  total: number
  count: number
  tipo?: 'CONTA' | 'CARTAO'
  isCartao?: boolean
  /**
   * true = a conta NÃO compõe o saldo total.
   * Regra do BACKEND (PRD-014): cartão de crédito tem saldo = DÍVIDA.
   */
  excluidoDoTotal?: boolean
  /** Faturas do intervalo — só existe nas contas do tipo CARTÃO. */
  faturas?: AccountFaturaResumo[]
  /** cartão sem dia de fechamento configurado (não tem fatura) */
  semFechamento?: boolean
}

/** Resposta de `/get-dashboard-data`. */
export interface DashboardData {
  success?: boolean
  /** "YYYY-MM-DD" — dia usado como referência do intervalo */
  hoje: string
  intervalo: {
    inicioSerial: number
    fimSerial: number
  }
  budgets: BudgetSummary[]
  /** seriais dos orçamentos em destaque */
  budgetsInInterval: number[]
  accounts: AccountSummary[]
  meta: LancamentosMeta
  resumo: ResumoTotais
  totalLancamentos: number
}

/** Categoria agregada (top 10 do dashboard). */
export interface CategoriaAggregate {
  categoria: string
  total: number
  count: number
}

/** Fatia do gráfico de rosca (despesas por tipo de categoria). */
export interface GraficoTipo {
  tipo: string
  valor: number
  percentual: number
}

/** Resposta de `/get-dashboard-details`. */
export interface DashboardDetails {
  success?: boolean
  orcamentos: number[]
  topCategorias: CategoriaAggregate[]
  contas: AccountSummary[]
  totalGeral: number
  grafico: GraficoTipo[]
  graficoTotal: number
  entradasPorCategoria: Record<string, DashboardSheetEntry[]>
}

// ============================================================================
// Cards personalizados (personalização do DISPOSITIVO)
// ============================================================================

export type CardTipoCamada = 'todos' | 'consolidado' | 'futuro' | 'nenhum'

/** Filtros de um card personalizado — as mesmas opções do filtro de Lançamentos. */
export interface CustomCardFiltros {
  conta: string
  categoria: string
  /** serial da data-chave (o value do <select> de orçamento) */
  orcamento: string
  /** "YYYY-MM-DD" */
  dataInicio: string
  /** "YYYY-MM-DD" */
  dataFim: string
  /** busca textual (descrição, categoria, conta...) */
  q: string
  tipo: CardTipoCamada
}

/**
 * Card personalizado do dashboard.
 *
 * ⚠️ Vive no DISPOSITIVO (localStorage): não vai para a planilha nem para o
 * servidor. Cada navegador tem a sua própria lista.
 */
export interface CustomCard {
  id: string
  filtros: CustomCardFiltros
  /** rótulo que o usuário deu pro card (opcional) */
  nome?: string
}
