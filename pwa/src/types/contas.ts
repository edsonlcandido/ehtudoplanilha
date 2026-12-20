/**
 * DTOs da tela de Contas (rodada 4 da migração para o PWA).
 *
 * Mesmo contrato dos hooks (`pb_hooks/contas.pb.js`) e do app web
 * (`src/types/index.ts`).
 *
 * Regras que moram NO BACKEND (`pb_hooks/_contas-domain.js`):
 * - cartão de crédito NÃO compõe o saldo total (o saldo dele é dívida);
 * - a fatura é DERIVADA dos lançamentos + do registro (dia de fechamento);
 * - o status da fatura (aberta/aguardando/vencida/paga) é decidido pelo
 *   backend, com o `hoje` que o CLIENTE manda.
 */

/**
 * Tipo da conta no registro:
 * - `CONTA`  — conta normal (compõe o saldo total)
 * - `CARTAO` — cartão de crédito (saldo = dívida)
 */
export type TipoConta = 'CONTA' | 'CARTAO'

/** Conta do registro de contas (aba "Contas" da planilha). */
export interface Conta {
  conta: string
  tipo: TipoConta
  isCartao: boolean
  /** dia do mês em que a fatura fecha (1–31) */
  diaFechamento: number | null
  /** dia do mês em que a fatura vence (1–31) */
  diaVencimento: number | null
  /** limite do cartão (R$) */
  limite: number
}

/** Resposta de `GET /get-contas`. */
export interface ContasResponse {
  success?: boolean
  contas: Conta[]
  /** false = a planilha ainda não tem a aba "Contas" (não é erro) */
  tabExists: boolean
}

/** Resposta de `POST /post-contas`. */
export interface PostContasResponse {
  success?: boolean
  message?: string
  count?: number
}

/** Estado da fatura (decidido pelo backend). */
export type FaturaStatus = 'aberta' | 'aguardando' | 'vencida' | 'paga'

/** Compra que compõe uma fatura. */
export interface FaturaItem {
  rowIndex: number
  data: string | null
  descricao: string
  categoria: string
  valor: number
}

/** Fatura (DERIVADA — não existe na planilha). */
export interface Fatura {
  /** data de fechamento (identidade da fatura) — "YYYY-MM-DD" */
  fechamento: string
  fechamentoLabel: string
  /** data de vencimento — "YYYY-MM-DD" (null se não há dia de vencimento) */
  vencimento: string | null
  vencimentoLabel: string | null
  total: number
  pago: number
  /** pago ANTES do fechamento (adiantamento) */
  adiantamento?: number
  restante: number
  status: FaturaStatus
  /** true = pagamento parcial */
  parcial: boolean
  /** quantidade de compras na fatura */
  count: number
  /** crédito em favor (estorno maior que as compras) */
  credito?: number
  /** compras da fatura */
  itens?: FaturaItem[]
}

/** Faturas de UM cartão de crédito. */
export interface CardInvoice {
  conta: string
  tipo: TipoConta
  isCartao: boolean
  limite: number
  /** limite − faturas em aberto + crédito. null se não há limite cadastrado */
  limiteDisponivel: number | null
  diaFechamento: number | null
  diaVencimento: number | null
  /** true = cartão sem dia de fechamento (não dá pra fechar fatura) */
  semFechamento: boolean
  totalEmAberto: number
  qtdEmAberto: number
  /** pagamento que não quitou nenhuma fatura (rotativo/crédito) */
  pagamentoExtra: number
  faturas: Fatura[]
}

/** Resposta de `GET /get-card-invoices`. */
export interface CardInvoicesResponse {
  success?: boolean
  /** dia de referência (YYYY-MM-DD) */
  hoje: string
  faturas: CardInvoice[]
  resumo: {
    totalEmAberto: number
    qtdCartoes: number
    qtdFaturasAbertas: number
  }
  /** contas que existem nos lançamentos mas NÃO estão no registro */
  contasSemRegistro: string[]
}
