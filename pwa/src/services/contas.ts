/**
 * Camada de dados da tela de Contas no PWA.
 *
 * Fala com os hooks do PocketBase:
 *   - GET  /get-contas          → registro de contas (aba "Contas")
 *   - POST /post-contas         → SOBRESCREVE o registro inteiro
 *   - POST /ensure-contas-tab   → cria a aba "Contas" (planilha antiga)
 *   - GET  /get-card-invoices   → faturas dos cartões (DERIVADAS no backend)
 *
 * ⚠️ O `POST /post-contas` substitui TODAS as contas — por isso a tela envia
 * sempre a lista completa.
 */
import pb from '../pocketbase'
import { hojeLocal } from '../utils/format'
import type {
  CardInvoicesResponse,
  Conta,
  ContasResponse,
  PostContasResponse,
} from '../types/contas'

const ENDPOINTS = {
  getContas: '/get-contas',
  postContas: '/post-contas',
  ensureContasTab: '/ensure-contas-tab',
  getCardInvoices: '/get-card-invoices',
} as const

/** Headers com o token da sessão (o SDK do PB não é usado nos writes). */
function authHeaders(): HeadersInit {
  const headers: HeadersInit = { 'Content-Type': 'application/json' }
  const token = pb.authStore.token
  if (token) headers['Authorization'] = `${token}`
  return headers
}

/** Lê o registro de contas (`tabExists: false` = planilha antiga, sem aba). */
export async function fetchContas(): Promise<ContasResponse> {
  const data = (await pb.send(ENDPOINTS.getContas, { method: 'GET' })) as ContasResponse

  return {
    success: data.success,
    contas: data.contas || [],
    tabExists: data.tabExists === true,
  }
}

/** Sobrescreve o registro de contas na planilha. */
export async function saveContas(contas: Conta[]): Promise<PostContasResponse> {
  const response = await fetch(ENDPOINTS.postContas, {
    method: 'POST',
    mode: 'cors',
    credentials: 'omit',
    headers: authHeaders(),
    body: JSON.stringify({
      contas: contas.map((conta) => ({
        conta: conta.conta,
        tipo: conta.tipo,
        diaFechamento: conta.diaFechamento ?? null,
        diaVencimento: conta.diaVencimento ?? null,
        limite: conta.limite ?? 0,
      })),
    }),
  })

  if (!response.ok) {
    const errorText = await response.text()
    throw new Error(`${response.status} ${response.statusText}\n${errorText}`)
  }

  return (await response.json()) as PostContasResponse
}

/**
 * Cria a aba "Contas" na planilha (idempotente) e popula com as contas já
 * detectadas nos lançamentos — usado por quem tem planilha antiga.
 */
export async function ensureContasTab(): Promise<ContasResponse> {
  const data = (await pb.send(ENDPOINTS.ensureContasTab, { method: 'POST' })) as ContasResponse

  return {
    success: data.success,
    contas: data.contas || [],
    tabExists: true,
  }
}

/**
 * Faturas dos cartões de crédito.
 *
 * O `hoje` enviado é o dia LOCAL do cliente — o fuso do servidor não pode
 * decidir o status da fatura.
 */
export async function fetchCardInvoices(fresh = false): Promise<CardInvoicesResponse> {
  const params = new URLSearchParams({ hoje: hojeLocal() })
  if (fresh) params.set('fresh', '1')

  const data = (await pb.send(`${ENDPOINTS.getCardInvoices}?${params.toString()}`, {
    method: 'GET',
  })) as CardInvoicesResponse

  return {
    success: data.success,
    hoje: data.hoje || hojeLocal(),
    faturas: data.faturas || [],
    resumo: data.resumo || { totalEmAberto: 0, qtdCartoes: 0, qtdFaturasAbertas: 0 },
    contasSemRegistro: data.contasSemRegistro || [],
  }
}
