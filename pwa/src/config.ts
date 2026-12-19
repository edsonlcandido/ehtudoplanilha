/**
 * Configuração de URLs e endpoints do PWA.
 *
 * Estratégia "Opção C" — **zero .env files**, mas com URL **absoluta**
 * pro PocketBase (não vazia) por causa de uma armadilha do SDK
 * (vide `POCKETBASE_URL` abaixo).
 *
 * Em dev: POCKETBASE_URL = `http://localhost:5174/` → Vite proxy do PWA
 *         intercepta `/api/*` e os custom endpoints, repassando pro PB
 *         em `http://localhost:8090`.
 * Em prod: POCKETBASE_URL = `window.location.origin` → o PB do MESMO host
 *          que serviu o PWA. Assim staging (`dev.planilha.ehtudo.app`) fala
 *          com o staging, e produção fala com a produção — o mesmo bundle
 *          funciona nos dois sem URL fixa.
 *
 * - **Dashboard**: derivado do `window.location` + `/dashboard/...` em
 *   prod, ou `http://localhost:5173/dashboard/...` em dev.
 */

const isDev = import.meta.env.DEV

// ─────────────────────────────────────────────────────────────────────
// PocketBase
// ─────────────────────────────────────────────────────────────────────

/**
 * URL do PocketBase.
 *
 * ⚠️ **DEVE ser absoluta.** Não passar `''` (vazio).
 *
 * Armadilha do SDK: `pocketbase@0.26.x` tem um `buildURL()` que, quando
 * recebe URL vazia/relativa, monta a URL final como
 * `window.location.origin + window.location.pathname + baseURL + path`.
 * Como o PWA roda em `/pwa/login` (subpath), isso vira
 * `http://host/pwa/login/api/...` em vez de `http://host/api/...` —
 * quebra todas as chamadas. Source: `pocketbase.es.mjs:1`, função
 * `buildURL`. Esse comportamento **também quebraria em prod** se o PWA
 * tentasse fazer chamadas via SDK a partir de uma rota em `/pwa/...`.
 *
 * - Em dev: `http://localhost:5174/` → Vite proxy intercepta `/api/*`
 *   e os custom endpoints, repassando pro PB em `:8090`.
 * - Em prod: `window.location.origin` → o PB do MESMO host que serviu o
 *   PWA. O PB serve o PWA em `/pwa/` e os endpoints na raiz, então a
 *   origin + `/analyze-chat` acerta o backend certo em QUALQUER ambiente
 *   (staging `dev.planilha.ehtudo.app` → staging, produção → produção).
 *   **Não fixar o host aqui**: URL fixa faz o staging falar com a
 *   produção (bug de 2026-12-01).
 *
 * ⚠️ `window.location.origin` não tem barra no fim. O `buildURL()` do SDK
 * normaliza isso, mas o `pb.files.getURL()` (upload)_prefere a barra —
 * por isso o `+ '/'`.
 */
export const POCKETBASE_URL: string = isDev
  ? 'http://localhost:5174/'
  : `${window.location.origin}/`

// ─────────────────────────────────────────────────────────────────────
// Dashboard
// ─────────────────────────────────────────────────────────────────────

/**
 * URL base do dashboard.
 * - Dev: `http://localhost:5173/dashboard/` (Vite do dashboard)
 * - Prod: relativo (`/dashboard/`, mesmo domínio)
 */
export const DASHBOARD_URL: string = isDev
  ? 'http://localhost:5173/dashboard/'
  : '/dashboard/'

/**
 * URL da página de Lançamentos do dashboard.
 */
export const DASHBOARD_LANCAMENTOS_URL: string = isDev
  ? 'http://localhost:5173/dashboard/lancamentos.html'
  : '/dashboard/lancamentos.html'

/**
 * URL da página de Categorias do dashboard.
 */
export const DASHBOARD_CATEGORIAS_URL: string = isDev
  ? 'http://localhost:5173/dashboard/categorias.html'
  : '/dashboard/categorias.html'

/**
 * URL da página de Contas do dashboard (registro de contas + faturas do
 * cartão de crédito — PRD-014).
 */
export const DASHBOARD_CONTAS_URL: string = isDev
  ? 'http://localhost:5173/dashboard/contas.html'
  : '/dashboard/contas.html'

/**
 * URL do PWA (compartilhar entre apps: "abrir no celular").
 * - Dev: `http://localhost:5174/pwa/`
 * - Prod: relativo (`/pwa/`)
 */
export const DASHBOARD_CELULAR_URL: string = isDev
  ? 'http://localhost:5174/pwa/'
  : '/pwa/'

// ─────────────────────────────────────────────────────────────────────
// Endpoints do PocketBase (paths relativos)
// ─────────────────────────────────────────────────────────────────────
//
// Em dev: Vite proxy redireciona esses paths pro PB em :8090
// Em prod: PB serve esses paths no mesmo domínio
//
// Lista mantida alinhada com pb_hooks/* (vide AGENTS.md §6 e PRD-002)
//
// ⚠️ Os webhooks do n8n (OCR e chat) NÃO aparecem aqui de propósito:
// a chamada mora no BACKEND (hooks `analyze.pb.js`), que monta o contexto
// (lançamentos + categorias da planilha) e repassa para o n8n. O frontend
// só chama `/analyze-upload` e `/analyze-chat`.
const PB_CUSTOM_ENDPOINTS = [
  '/google-oauth-callback',
  '/google-refresh-token',
  '/env-variables',
  '/check-refresh-token',
  '/list-google-sheets',
  '/save-sheet-id',
  '/get-current-sheet',
  '/clear-sheet-content',
  '/config-status',
  '/delete-sheet-config',
  '/revoke-google-access',
  '/provision-sheet',
  '/append-entry',
  '/edit-sheet-entry',
  '/delete-sheet-entry',
  '/get-sheet-entries',
  '/get-dashboard-data',
  '/get-dashboard-details',
  '/get-sheet-categories',
  '/get-sheet-categories-complete',
  '/post-categories',
  '/agent-context',
  '/analyze-upload',
  '/analyze-chat',
  '/agent-chat',
] as const

export type PocketBaseEndpoint = (typeof PB_CUSTOM_ENDPOINTS)[number]

/** Lista de todos os custom endpoints (útil pra iteração). */
export const ALL_POCKETBASE_ENDPOINTS: readonly string[] = PB_CUSTOM_ENDPOINTS

// ─────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────

/**
 * Versão do app (lida do package.json pelo vite.config.js via
 * `define: { 'import.meta.env.APP_VERSION': ... }`).
 */
export const APP_VERSION: string = import.meta.env.APP_VERSION || 'dev'

/**
 * Helper pra debugar a config no console.
 */
export function debugConfig(): void {
  console.log('[PWA Config]', {
    isDev,
    pocketbase: POCKETBASE_URL || '(window.location.origin)',
    dashboard: DASHBOARD_URL,
    // a chamada ao n8n é feita pelo backend (/analyze-upload, /analyze-chat)
    appVersion: APP_VERSION,
  })
}
