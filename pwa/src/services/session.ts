/**
 * Keep-alive da sessão do PocketBase (PWA).
 *
 * O token da coleção `users` dura 7 dias. Sem renovate-lo, o app aberto por
 * alguns dias começa a falhar em tudo — inclusive no chat do agente, que
 * exige o token (`POST /agent-chat` → 401).
 *
 * A renovação é PROATIVA (renova antes de expirar) porque o `authRefresh()`
 * do PocketBase só funciona com o token AINDA válido.
 *
 * Quando dispara:
 *   - ao abrir o app;
 *   - quando a aba volta pra frente (o caso mais comum: o app ficou em
 *     segundo plano por horas);
 *   - a cada 30 min com o app aberto.
 */

import { renewSessionIfNeeded } from '../pocketbase'

/** Intervalo da verificação periódica (30 min). */
const INTERVALO_RENOVACAO_MS = 30 * 60 * 1000

let timer: number | null = null

/**
 * Liga o keep-alive da sessão. Idempotente: chamar de novo não cria um
 * segundo timer.
 */
export function startSessionKeepAlive(): void {
  // Ao abrir o app: renova se o token estiver perto de expirar.
  void renewSessionIfNeeded()

  if (timer !== null) return
  timer = window.setInterval(() => {
    void renewSessionIfNeeded()
  }, INTERVALO_RENOVACAO_MS)

  // App voltou pra frente: renova na hora (é quando mais falta token).
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void renewSessionIfNeeded()
    }
  })
}

/**
 * Para o keep-alive (usado nos testes / ao desmontar o app).
 */
export function stopSessionKeepAlive(): void {
  if (timer === null) return
  window.clearInterval(timer)
  timer = null
}
