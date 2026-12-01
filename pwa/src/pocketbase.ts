import PocketBase from 'pocketbase'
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
 * Erro de rede (status 0) NÃO entra aqui: uma queda de internet não pode
 * deslogar o usuário.
 */
pb.afterSend = ((response: Response, data: any) => {
  // ⚠️ O SDK SUBSTITUI o corpo da resposta pelo valor devolvido aqui
  // (`s = await this.afterSend(...)`). Devolver `undefined` faz TODAS as
  // chamadas do SDK devolverem `undefined` — por isso o `return data`.
  if (response.status !== 401 || !pb.authStore.token) {
    return data;
  }

  console.warn('[Auth] 401 do PocketBase: limpando a sessão inválida')
  pb.authStore.clear()
  window.dispatchEvent(new CustomEvent(SESSAO_INVALIDA_EVENT))

  return data
}) as typeof pb.afterSend

export default pb
