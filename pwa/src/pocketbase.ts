import PocketBase, { isTokenExpired } from 'pocketbase'
import { POCKETBASE_URL } from './config'

// IMPORTANTE: POCKETBASE_URL precisa ser ABSOLUTO (vide config.ts).
// URL vazia faz o SDK montar paths errados tipo
// http://host/pwa/login/api/... por causa do buildURL() do pocketbase@0.26.x.
// Em dev: POCKETBASE_URL = http://localhost:5174/ → Vite proxy → PB :8090
// Em prod: POCKETBASE_URL = https://planilha.ehtudo.app/ → PB mesmo domínio
const pb = new PocketBase(POCKETBASE_URL)

/**
 * Evento disparado quando o servidor recusa a sessão (401).
 *
 * O app (App.vue) escuta e volta pra tela de login.
 */
export const SESSAO_INVALIDA_EVENT = 'pwa:sessao-invalida'

/**
 * Margem (em segundos) pra renovar o token do PocketBase ANTES de expirar.
 *
 * O token da coleção `users` dura 7 dias (604800s — default do PocketBase).
 * Renovando quando falta menos de 1 dia, a sessão não cai no meio do uso
 * (era o que quebrava o chat do agente: `/agent-chat` exige o token).
 */
const JANELA_RENOVACAO_S = 24 * 60 * 60

/**
 * Trava de reentrância: enquanto uma renovação está em andamento, outra
 * chamada não dispara uma segunda renovação (o `authRefresh()` também passa
 * pelo interceptor de 401 — sem isso, um 401 geraria outro `authRefresh()`
 * e o ciclo se repetiria).
 */
let renovando = false

/**
 * Renova a sessão do PocketBase se o token estiver perto de expirar.
 *
 * ⚠️ O `authRefresh()` do PocketBase só funciona com o token **ainda válido**:
 * com o token expirado ele devolve 401 (PB >= 0.42) e o SDK não limpa o
 * `pocketbase_auth` do storage. Por isso a renovação é PROATIVA (antes de
 * expirar) — ela não "resucita" uma sessão morta: nesse caso o usuário
 * precisa entrar de novo.
 *
 * @param forcar renova mesmo que ainda falte bastante prazo
 * @returns true se o token foi renovado
 */
export async function renewSessionIfNeeded(forcar = false): Promise<boolean> {
  const token = pb.authStore.token
  if (!token) return false
  if (renovando) return false

  // Ainda tem vida útil: não gasta uma ida ao servidor.
  if (!forcar && !isTokenExpired(token, JANELA_RENOVACAO_S)) {
    return false
  }

  renovando = true
  try {
    await pb.collection('users').authRefresh()
    console.log('[Auth] Sessão do PocketBase renovada')
    return true
  } catch (error: any) {
    // Token expirado de verdade (ou revogado): o refresh é recusado.
    console.warn('[Auth] Não foi possível renovar a sessão:', error?.status, error?.message)
    return false
  } finally {
    renovando = false
  }
}

/**
 * Interceptor global de 401.
 *
 * O SDK chama `afterSend` ANTES de lançar o `ClientResponseError`, então dá
 * pra interceptar o 401 de QUALQUER chamada num lugar só.
 *
 * Um 401 do PocketBase significa que o token da sessão não é mais válido
 * (expirado, ou de outra instalação). Aí limpamos o `pocketbase_auth` do
 * localStorage — senão o app fica preso num token lixo e não consegue
 * entrar de novo.
 *
 * Antes de limpar, tentamos RENOVAR o token: se ele ainda estiver válido
 * (401 por outro motivo), a sessão continua viva em vez de ser destruída.
 *
 * Erro de rede (status 0) NÃO entra aqui: uma queda de internet não pode
 * deslogar o usuário.
 */
pb.afterSend = (async (response: Response, data: any) => {
  // ⚠️ O SDK SUBSTITUI o corpo da resposta pelo valor devolvido aqui
  // (`s = await this.afterSend(...)`). Devolver `undefined` faz TODAS as
  // chamadas do SDK devolverem `undefined` — por isso o `return data`.
  if (response.status !== 401 || !pb.authStore.token) {
    return data
  }

  // Se esta 401 é da PRÓPRIA tentativa de renovação, não renova de novo
  // (evita recursão): o token está morto mesmo.
  if (!renovando) {
    const renovou = await renewSessionIfNeeded(true)
    if (renovou) {
      console.warn('[Auth] 401 do PocketBase: token renovado, sessão mantida')
      return data
    }
  }

  console.warn('[Auth] 401 do PocketBase: limpando a sessão inválida')
  pb.authStore.clear()
  window.dispatchEvent(new CustomEvent(SESSAO_INVALIDA_EVENT))

  return data
}) as typeof pb.afterSend

export default pb
