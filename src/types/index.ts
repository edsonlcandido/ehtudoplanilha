import PocketBase, { type RecordModel } from 'pocketbase';

/**
 * Modelo de usuário do PocketBase
 * Estende RecordModel com propriedades específicas de usuário
 */
export interface User extends RecordModel {
  email: string;
  username?: string;
  verified?: boolean;
  name?: string;
  emailVisibility?: boolean;
  avatar?: string;
}

// ============================================================================
// DTO de lançamento (normalizado pelo backend)
// ============================================================================

/**
 * Lançamento devolvido pelo backend já normalizado.
 *
 * IMPORTANTE: os campos `data` e `orcamento` mantêm o valor CRU da planilha
 * (serial Excel ou string) por compatibilidade. Os campos derivados são o que
 * o frontend deve usar — não é preciso converter nada aqui.
 */
export interface SheetEntry {
  /** número da linha na planilha (2 = primeira linha de dados) */
  rowIndex: number;

  /** valor cru da coluna A (serial Excel ou string) */
  data: string | number;
  /** serial Excel da data (null quando não há data) */
  dataSerial: number | null;
  /** "31/10/2025 14:41" — pronto pra exibição */
  dataLabel: string | null;
  /** "2025-10-31T14:41" — pronto pra <input type="datetime-local"> */
  dataInput: string | null;

  conta: string;
  valor: number;
  descricao: string;
  categoria: string;

  /** valor cru da coluna F (serial Excel ou string) */
  orcamento: string | number;
  /** serial Excel do dia da data-chave (null quando não há orçamento) */
  orcamentoSerial: number | null;
  /** "31/10/2025" — pronto pra exibição */
  orcamentoLabel: string | null;
  /** "2025-10-31" — pronto pra <input type="date"> */
  orcamentoInput: string | null;

  obs: string;

  /** lançamento sem data (futuro) */
  isFuturo: boolean;
  /** categoria "Transferência" */
  isTransferencia: boolean;
  isReceita: boolean;
  isDespesa: boolean;
}

/**
 * Modelo de categoria completa da planilha
 */
export interface CategoryComplete {
  categoria: string;
  tipo: string;
  orcamento: number;
}

// ============================================================================
// Registro de contas (aba "Contas") — PRD-014
// ============================================================================

/**
 * Tipo da conta no registro.
 *
 * - `CONTA`  — conta normal (o saldo compõe o saldo total)
 * - `CARTAO` — cartão de crédito (o saldo é DÍVIDA: não compõe o saldo total)
 */
export type TipoConta = 'CONTA' | 'CARTAO';

/**
 * Conta do registro de contas (aba "Contas" da planilha do usuário).
 *
 * A coluna `conta` da aba `Lançamentos` continua texto livre: o registro é
 * vinculado por NOME (case-insensitive, sem acentos).
 */
export interface Conta {
  conta: string;
  tipo: TipoConta;
  isCartao: boolean;
  /** dia do mês em que a fatura fecha (1–31) — Fase 2 */
  diaFechamento: number | null;
  /** dia do mês em que a fatura vence (1–31) — Fase 2 */
  diaVencimento: number | null;
  /** limite do cartão (R$) — Fase 2 */
  limite: number;
}

/**
 * Resposta do endpoint /get-contas
 */
export interface ContasResponse {
  success?: boolean;
  contas: Conta[];
  /** false = a planilha ainda não tem a aba "Contas" (não é erro) */
  tabExists: boolean;
}

/**
 * Resposta do endpoint /post-contas
 */
export interface PostContasResponse {
  success: boolean;
  message: string;
  count: number;
}

// ============================================================================
// Faturas de cartão de crédito (PRD-014, Fase 2)
// ============================================================================

/**
 * Estado da fatura:
 *
 * - `aberta`     — ainda está acumulando compras (fecha depois de hoje)
 * - `aguardando` — já fechou, mas ainda não venceu
 * - `vencida`    — venceu e não foi quitada
 * - `paga`       — quitada
 */
export type FaturaStatus = 'aberta' | 'aguardando' | 'vencida' | 'paga';

/**
 * Compra que compõe uma fatura.
 */
export interface FaturaItem {
  rowIndex: number;
  data: string | null;
  descricao: string;
  categoria: string;
  valor: number;
}

/**
 * Fatura (DERIVADA — não existe na planilha).
 *
 * A identidade da fatura é a **data de fechamento**: ela agrupa as compras
 * cujo `data ≤ fechamento(M)` (e > fechamento do mês anterior).
 */
export interface Fatura {
  /** data de fechamento (identidade da fatura) — "YYYY-MM-DD" */
  fechamento: string;
  fechamentoLabel: string;
  /** data de vencimento — "YYYY-MM-DD" (null se o cartão não tem dia de vencimento) */
  vencimento: string | null;
  vencimentoLabel: string | null;
  /** total da fatura (o que foi comprado) */
  total: number;
  /** quanto já foi pago */
  pago: number;
  /**
   * Quanto foi pago ANTES do fechamento desta fatura (adiantamento).
   * Reduz o `restante`, mas não é pagamento da fatura em si.
   */
  adiantamento?: number;
  /** quanto falta pagar */
  restante: number;
  status: FaturaStatus;
  /** true = pagamento parcial (já pagou algo, mas ainda falta) */
  parcial: boolean;
  /** quantidade de compras na fatura */
  count: number;
  /** crédito em favor (estorno maior que as compras) */
  credito?: number;
  /** compras da fatura (só nas faturas em aberto) */
  itens?: FaturaItem[];
}

/**
 * Faturas de UM cartão de crédito.
 */
export interface CardInvoice {
  conta: string;
  tipo: TipoConta;
  isCartao: boolean;
  limite: number;
  /**
   * Limite disponível: `limite − faturas em aberto + pagamento em excesso +
   * crédito em favor`. `null` se o cartão não tem limite cadastrado.
   */
  limiteDisponivel: number | null;
  diaFechamento: number | null;
  diaVencimento: number | null;
  /** true = cartão sem dia de fechamento (não dá pra fechar fatura) */
  semFechamento: boolean;
  /** soma do que está em aberto */
  totalEmAberto: number;
  /** quantidade de faturas em aberto */
  qtdEmAberto: number;
  /** pagamento que não quitou nenhuma fatura (rotativo/crédito) */
  pagamentoExtra: number;
  faturas: Fatura[];
}

/**
 * Resposta do endpoint /get-card-invoices
 */
export interface CardInvoicesResponse {
  success?: boolean;
  /** dia de referência (YYYY-MM-DD) */
  hoje: string;
  faturas: CardInvoice[];
  resumo: {
    totalEmAberto: number;
    qtdCartoes: number;
    qtdFaturasAbertas: number;
  };
  /** contas que existem nos lançamentos mas NÃO estão no registro de contas */
  contasSemRegistro: string[];
}

/**
 * Totais calculados no backend
 */
export interface ResumoTotais {
  receitas: number;
  despesas: number;
  saldo: number;
  count: number;
}

/**
 * Opção de orçamento para o filtro (montada pelo backend)
 *
 * O orçamento é a DATA: uma opção por data-chave.
 */
export interface OrcamentoOption {
  /** serial Excel do dia (é o value do <option>) */
  serial: number;
  /** "31/10/2025" — DATA COMPLETA, é o texto exibido */
  label: string;
}

/**
 * Opções de filtro calculadas pelo backend a partir de TODOS os lançamentos
 */
export interface LancamentosMeta {
  contas: string[];
  categorias: string[];
  descricoes: string[];
  orcamentos: OrcamentoOption[];
  /**
   * Par descrição -> categoria, pro autocomplete preencher a categoria
   * automaticamente quando o usuário escolhe uma descrição já usada.
   *
   * A chave é a descrição normalizada (trim + minúsculas) — o frontend
   * busca com `descricao.trim().toLowerCase()`.
   */
  descricoesCategorias: Record<string, string>;
  /** próxima data-chave sugerida ("YYYY-MM-DD") — já pronta pro <input type="date"> */
  proximoOrcamento: string;
  /** data-chave já existente no mês corrente ("YYYY-MM-DD") */
  orcamentoMesAtual: string;
}

/**
 * Filtro ativo, já com o texto pronto pra tela.
 *
 * O backend decide o que está ativo e como cada um é escrito — o frontend
 * só desenha o pill. Ex.: { tipo: 'orcamento', rotulo: 'Orçamento',
 * valor: '30/11/2026' }
 */
export interface FiltroAtivo {
  tipo: 'conta' | 'categoria' | 'orcamento' | 'periodo' | 'busca';
  rotulo: string;
  valor: string;
}

/**
 * Filtros aplicados (eco do que o backend interpretou)
 */
export interface LancamentosFiltrosBackend {
  q: string;
  conta: string;
  categoria: string;
  orcamento: string;
  dataInicio: string;
  dataFim: string;
  tipo: string;
  sort: string;
  /** filtros realmente aplicados, com o texto pronto pra tela */
  ativos: FiltroAtivo[];
}

/**
 * Resposta da API de lançamentos
 */
export interface SheetEntriesResponse {
  success?: boolean;
  entries: SheetEntry[];
  total: number;
  count: number;
  limit: number;
  offset: number;
  meta: LancamentosMeta;
  resumo: ResumoTotais;
  filtros: LancamentosFiltrosBackend;
}

// ============================================================================
// Cards personalizados do dashboard (personalização do DISPOSITIVO)
// ============================================================================

/**
 * Filtros de um card personalizado — as mesmas opções do filtro da página de
 * Lançamentos (conta, categoria, orçamento, período, busca e a camada de tipo).
 */
export interface CustomCardFiltros {
  conta: string;
  categoria: string;
  /** serial da data-chave (o value do <select> de orçamento) */
  orcamento: string;
  /** "YYYY-MM-DD" */
  dataInicio: string;
  /** "YYYY-MM-DD" */
  dataFim: string;
  /** busca textual (descrição, categoria, conta...) */
  q: string;
  tipo: 'todos' | 'consolidado' | 'futuro' | 'nenhum';
}

/**
 * Card personalizado do dashboard.
 *
 * ⚠️ Vive no DISPOSITIVO (localStorage): não vai para a planilha nem para o
 * servidor. Cada navegador tem a sua própria lista.
 */
export interface CustomCard {
  id: string;
  filtros: CustomCardFiltros;
  /** rótulo que o usuário deu pro card (opcional) */
  nome?: string;
}

// ============================================================================
// Dashboard
// ============================================================================

/**
 * Resumo de um orçamento (card do dashboard)
 *
 * O orçamento é a DATA: cada data-chave é um orçamento.
 */
export interface BudgetSummary {
  /** serial Excel da data-chave */
  serial: number;
  /** "31/10/2025" */
  label: string;
  sum: number;
  incomes: number;
  expenses: number;
  count: number;
  /** orçamento dentro do intervalo atual (destacado no card) */
  inInterval: boolean;
}

/**
 * Fatura de cartão de crédito mostrada no card da conta (dashboard).
 *
 * Vem do backend (`/get-dashboard-data`): a fatura é DERIVADA dos
 * lançamentos + do registro de contas, e só entra no card se cair no
 * intervalo do dashboard (hoje-5 .. hoje+35).
 */
export interface AccountFaturaResumo {
  /** "DD-MM-YYYY" — data que aparece no card (vencimento; fallback: fechamento) */
  dataLabel: string;
  /** valor total da fatura */
  total: number;
  /** quanto já foi pago */
  pago: number;
  /** quanto falta pagar */
  restante: number;
  /** 'aberta' | 'aguardando' | 'vencida' | 'paga' */
  status?: string;
  /** "YYYY-MM-DD" */
  vencimento?: string | null;
  /** "YYYY-MM-DD" */
  fechamento?: string | null;
}

/**
 * Saldo agregado por conta
 */
export interface AccountSummary {
  conta: string;
  total: number;
  count: number;
  /**
   * Tipo da conta no registro de contas (aba "Contas").
   * Vem preenchido pelo backend; `undefined` = sem registro (conta normal).
   */
  tipo?: TipoConta;
  /** conta marcada como cartão de crédito */
  isCartao?: boolean;
  /**
   * true = a conta NÃO compõe o saldo total.
   *
   * Regra do backend (PRD-014): cartão de crédito tem saldo = DÍVIDA
   * (fatura em aberto), não dinheiro na conta.
   */
  excluidoDoTotal?: boolean;
  /**
   * Faturas do intervalo do dashboard — só existe nas contas do tipo
   * CARTÃO (é o que o card do cartão mostra no lugar do saldo).
   */
  faturas?: AccountFaturaResumo[];
  /** cartão sem dia de fechamento configurado (não tem fatura) */
  semFechamento?: boolean;
}

/**
 * Resposta do endpoint /get-dashboard-data
 */
export interface DashboardData {
  success?: boolean;
  /** "YYYY-MM-DD" — dia usado como referência do intervalo */
  hoje: string;
  intervalo: {
    inicioSerial: number;
    fimSerial: number;
  };
  budgets: BudgetSummary[];
  /** seriais dos orçamentos em destaque */
  budgetsInInterval: number[];
  accounts: AccountSummary[];
  meta: LancamentosMeta;
  resumo: ResumoTotais;
  totalLancamentos: number;
}

/**
 * Categoria agregada (top 10 do dashboard)
 */
export interface CategoriaAggregate {
  categoria: string;
  total: number;
  count: number;
}

/**
 * Fatia do gráfico de rosca (despesas por tipo de categoria)
 */
export interface GraficoTipo {
  tipo: string;
  valor: number;
  percentual: number;
}

/**
 * Resposta do endpoint /get-dashboard-details
 */
export interface DashboardDetails {
  success?: boolean;
  orcamentos: number[];
  topCategorias: CategoriaAggregate[];
  contas: AccountSummary[];
  totalGeral: number;
  grafico: GraficoTipo[];
  graficoTotal: number;
  entradasPorCategoria: Record<string, SheetEntry[]>;
  categoriasCompletas: CategoryComplete[];
}

// ============================================================================
// Formulários e estado
// ============================================================================

/**
 * Dados do formulário de lançamento
 */
export interface EntryFormData {
  data: string;
  conta: string;
  valor: number;
  descricao: string;
  categoria: string;
  orcamento: string;
  obs?: string;
}

/**
 * Payload para enviar ao backend
 * (data/orçamento vão no formato do formulário — o backend normaliza)
 */
export interface EntryPayload {
  data: string;
  conta: string;
  valor: number;
  descricao: string;
  categoria: string;
  orcamento: string;
  obs?: string;
}

/**
 * Callback quando lançamento é adicionado
 */
export type OnEntryAddedCallback = (result: any) => void;

/**
 * Callback quando lançamento é editado
 */
export type OnEntryEditedCallback = (result: any) => void;

/**
 * Tipos de ordenação de lançamentos
 */
export type SortType = 'original' | 'budget_date' | 'date';

/**
 * Filtros avançados de lançamentos
 */
export interface LancamentosFilters {
  conta: string;
  dataInicio: string;
  dataFim: string;
  orcamento: string;
  categoria: string;
}

/**
 * Estado de filtros e ordenação
 */
export interface LancamentosState {
  entries: SheetEntry[];
  /** total de lançamentos que passaram pelos filtros (o backend pagina) */
  total: number;
  meta: LancamentosMeta;
  resumo: ResumoTotais;
  /** filtros ativos com o texto pronto pra tela (vem do backend) */
  filtrosAtivos: FiltroAtivo[];
  searchTerm: string;
  sortBy: SortType;
  showConsolidated: boolean;
  showFuture: boolean;
  isLoading: boolean;
  filters: LancamentosFilters;
  filterPanelOpen: boolean;
}

/**
 * Instância global do PocketBase
 */
export type PocketBaseInstance = PocketBase;

/**
 * Declaração global para window.pb
 */
declare global {
  interface Window {
    pb: PocketBaseInstance;
  }
}
