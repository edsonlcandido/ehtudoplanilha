/**
 * Camada de dados da tela de Categorias no PWA.
 *
 * Fala com os hooks do PocketBase:
 *   - GET  /get-sheet-categories-complete → lista as categorias (A:C)
 *   - POST /post-categories                → SOBRESCREVE a aba inteira
 *
 * ⚠️ O `POST /post-categories` substitui TODAS as categorias da planilha —
 * por isso a tela envia sempre a lista completa (é assim que o app web
 * funciona também).
 */
import pb from '../pocketbase'
import type { Categoria, CategoriesCompleteResponse, PostCategoriesResponse } from '../types/categorias'

const ENDPOINTS = {
  categoriasComplete: '/get-sheet-categories-complete',
  postCategorias: '/post-categories',
} as const

/** Lê as categorias da planilha (com o tipo de cada uma). */
export async function fetchCategorias(): Promise<Categoria[]> {
  const data = (await pb.send(ENDPOINTS.categoriasComplete, { method: 'GET' })) as CategoriesCompleteResponse

  return (data.categoriesComplete || []).map((cat) => ({
    categoria: cat.categoria,
    tipo: cat.tipo || '',
  }))
}

/** Headers com o token da sessão (o SDK do PB não é usado nos writes). */
function authHeaders(): HeadersInit {
  const headers: HeadersInit = { 'Content-Type': 'application/json' }
  const token = pb.authStore.token
  if (token) headers['Authorization'] = `${token}`
  return headers
}

/**
 * Sobrescreve a aba de categorias com a lista enviada.
 *
 * A ordem do array É a ordem das linhas na planilha — é ela que define a
 * ordem de exibição das categorias.
 */
export async function saveCategorias(categorias: Categoria[]): Promise<PostCategoriesResponse> {
  const response = await fetch(ENDPOINTS.postCategorias, {
    method: 'POST',
    mode: 'cors',
    credentials: 'omit',
    headers: authHeaders(),
    body: JSON.stringify({
      categories: categorias.map((cat) => ({
        categoria: cat.categoria,
        tipo: (cat.tipo || '').toUpperCase(),
      })),
    }),
  })

  if (!response.ok) {
    const errorText = await response.text()
    throw new Error(`${response.status} ${response.statusText}\n${errorText}`)
  }

  return (await response.json()) as PostCategoriesResponse
}
