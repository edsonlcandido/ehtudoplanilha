/**
 * DTOs da tela de Categorias (rodada 3 da migração para o PWA).
 *
 * Mesmo contrato dos hooks:
 *   - GET  /get-sheet-categories-complete → { categoriasComplete[] }
 *   - POST /post-categories                → { categories: [{categoria, tipo}] }
 *
 * A aba "Categorias" da planilha tem DUAS colunas no contrato do app:
 * `Categoria` (A) e `Tipo` (B). A coluna C (orçamento) só existe em planilhas
 * antigas (template) — o app web também não a usa na tela de categorias.
 */

/** Categoria como a tela trabalha: nome + tipo. */
export interface Categoria {
  categoria: string
  tipo: string
}

/** Categoria como vem do backend (inclui o orçamento da coluna C, quando existe). */
export interface CategoriaCompleta extends Categoria {
  orcamento?: number
}

/** Resposta de `/get-sheet-categories-complete`. */
export interface CategoriesCompleteResponse {
  success?: boolean
  categoriesComplete: CategoriaCompleta[]
  message?: string
}

/** Resposta de `/post-categories`. */
export interface PostCategoriesResponse {
  success?: boolean
  message?: string
  count?: number
}
