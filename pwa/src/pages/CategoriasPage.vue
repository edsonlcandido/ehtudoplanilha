<script setup lang="ts">
/**
 * Tela de Categorias dentro do PWA.
 *
 * Porta da tela `src/dashboard/categorias.html` (app web) para Vue.
 *
 * Regras (iguais às do app web):
 * - o nome da categoria é obrigatório;
 * - não pode existir outra categoria com o mesmo nome (case-insensitive),
 *   exceto a que está sendo editada;
 * - o tipo é gravado em MAIÚSCULO;
 * - QUALQUER alteração (incluindo reordenar) SOBRESCREVE a aba da planilha
 *   — por isso a tela sempre envia a lista inteira.
 */
import { ref, computed, onMounted } from 'vue'
import type { Categoria } from '../types/categorias'
import { fetchCategorias, saveCategorias } from '../services/categorias'
import CategoryList from '../components/categorias/CategoryList.vue'
import CategoryModal from '../components/categorias/CategoryModal.vue'
import DeleteCategoryModal from '../components/categorias/DeleteCategoryModal.vue'

// ============================================================================
// Estado
// ============================================================================

const categorias = ref<Categoria[]>([])
const carregando = ref(false)
const salvando = ref(false)
const feedback = ref<{ texto: string; tipo: 'success' | 'error' } | null>(null)

/** Modal de adicionar/editar. */
const modalAberto = ref(false)
const indiceEdicao = ref<number | null>(null)
const erroModal = ref<string | null>(null)

/** Modal de exclusão. */
const modalExclusao = ref(false)
const indiceExclusao = ref<number | null>(null)

// ============================================================================
// Derivados
// ============================================================================

/** Categoria em edição (null = nova). */
const categoriaEmEdicao = computed<Categoria | null>(() => {
  if (indiceEdicao.value === null) return null
  return categorias.value[indiceEdicao.value] || null
})

/** Categoria em exclusão (null = nenhuma). */
const categoriaEmExclusao = computed<Categoria | null>(() => {
  if (indiceExclusao.value === null) return null
  return categorias.value[indiceExclusao.value] || null
})

/**
 * Tipos já usados — vira a lista de sugestões do campo "Tipo".
 * Mesma regra do app web (uppercase, sem repetição, ordenado); sem nenhum
 * tipo cadastrado, cai para os dois padrão.
 */
const tiposSugeridos = computed<string[]>(() => {
  const tipos = new Set<string>()

  categorias.value.forEach((cat) => {
    if (cat.tipo && cat.tipo.trim() !== '') tipos.add(cat.tipo.trim().toUpperCase())
  })

  if (tipos.size === 0) {
    tipos.add('RECEITA')
    tipos.add('DESPESA')
  }

  return Array.from(tipos).sort()
})

// ============================================================================
// Dados
// ============================================================================

const mostrarFeedback = (texto: string, tipo: 'success' | 'error') => {
  feedback.value = { texto, tipo }
  window.setTimeout(() => {
    if (feedback.value?.texto === texto) feedback.value = null
  }, 4000)
}

const carregar = async () => {
  if (carregando.value) return

  carregando.value = true

  try {
    categorias.value = await fetchCategorias()
  } catch (error) {
    console.error('[Categorias] Erro ao carregar:', error)
    categorias.value = []
    mostrarFeedback(
      'Erro ao carregar categorias: ' +
        (error instanceof Error ? error.message : 'erro desconhecido'),
      'error'
    )
  } finally {
    carregando.value = false
  }
}

/**
 * Grava a lista inteira na planilha.
 *
 * Devolve `true` quando deu certo — só então a tela troca a lista exibida
 * (o backend é a fonte da verdade).
 */
const persistir = async (novas: Categoria[], mensagem: string): Promise<boolean> => {
  salvando.value = true

  try {
    await saveCategorias(novas)
    categorias.value = novas
    mostrarFeedback(mensagem, 'success')
    return true
  } catch (error) {
    console.error('[Categorias] Erro ao salvar:', error)
    const mensagemErro =
      'Erro ao salvar categorias: ' +
      (error instanceof Error ? error.message : 'erro desconhecido')
    erroModal.value = mensagemErro
    mostrarFeedback(mensagemErro, 'error')
    return false
  } finally {
    salvando.value = false
  }
}

// ============================================================================
// Ações
// ============================================================================

const abrirNova = () => {
  indiceEdicao.value = null
  erroModal.value = null
  modalAberto.value = true
}

const abrirEdicao = (index: number) => {
  indiceEdicao.value = index
  erroModal.value = null
  modalAberto.value = true
}

const salvarCategoria = async (payload: { categoria: string; tipo: string }) => {
  erroModal.value = null

  const nome = payload.categoria.trim()
  const tipo = payload.tipo.trim().toUpperCase()

  if (!nome) {
    erroModal.value = 'O nome da categoria é obrigatório'
    return
  }

  const duplicada = categorias.value.findIndex(
    (cat, i) => cat.categoria.toLowerCase() === nome.toLowerCase() && i !== indiceEdicao.value
  )

  if (duplicada !== -1) {
    erroModal.value = 'Já existe uma categoria com este nome'
    return
  }

  const novas = categorias.value.map((cat) => ({ ...cat }))

  if (indiceEdicao.value === null) {
    novas.push({ categoria: nome, tipo })
  } else {
    novas[indiceEdicao.value] = { categoria: nome, tipo }
  }

  const ok = await persistir(
    novas,
    indiceEdicao.value === null ? 'Categoria adicionada com sucesso' : 'Categoria atualizada com sucesso'
  )

  if (ok) modalAberto.value = false
}

const reordenar = async (from: number, to: number) => {
  const novas = categorias.value.map((cat) => ({ ...cat }))
  const [movida] = novas.splice(from, 1)
  novas.splice(to, 0, movida)

  await persistir(novas, 'Categorias reordenadas com sucesso')
}

const abrirExclusao = (index: number) => {
  indiceExclusao.value = index
  modalExclusao.value = true
}

const confirmarExclusao = async () => {
  if (indiceExclusao.value === null) return

  const novas = categorias.value.filter((_, i) => i !== indiceExclusao.value)

  const ok = await persistir(novas, 'Categoria excluída com sucesso')
  if (ok) modalExclusao.value = false
}

onMounted(() => {
  carregar()
})
</script>

<template>
  <div class="categorias-page">
    <header class="categorias-page__header">
      <h2 class="categorias-page__title">Categorias</h2>
      <p class="categorias-page__description">
        Gerencie as categorias dos seus lançamentos. Arraste para reordenar.
      </p>

      <div class="categorias-page__actions">
        <button
          class="categorias-page__refresh"
          type="button"
          :disabled="carregando"
          @click="carregar"
        >
          {{ carregando ? '⏳ Carregando...' : '🔄 Atualizar' }}
        </button>
        <button class="categorias-page__add" type="button" @click="abrirNova">
          ➕ Nova Categoria
        </button>
      </div>
    </header>

    <p v-if="feedback" class="categorias-page__feedback" :class="`categorias-page__feedback--${feedback.tipo}`">
      {{ feedback.texto }}
    </p>

    <div v-if="carregando && categorias.length === 0" class="loading">
      <div class="loading__spinner"></div>
      <p>Carregando categorias...</p>
    </div>

    <div v-else-if="categorias.length === 0" class="empty">
      <div class="empty__icon" aria-hidden="true">🏷️</div>
      <p class="empty__text">Nenhuma categoria encontrada</p>
      <p>Toque em "Nova Categoria" para adicionar a primeira.</p>
    </div>

    <CategoryList
      v-else
      :categorias="categorias"
      @add="abrirNova"
      @edit="abrirEdicao"
      @delete="abrirExclusao"
      @reorder="reordenar"
    />

    <!-- FAB (acima da bottom nav do PWA) -->
    <button class="fab" type="button" aria-label="Nova categoria" title="Nova categoria" @click="abrirNova">
      +
    </button>

    <CategoryModal
      :show="modalAberto"
      :categoria="categoriaEmEdicao"
      :tipos-sugeridos="tiposSugeridos"
      :erro="erroModal"
      :salvando="salvando"
      @close="modalAberto = false"
      @save="salvarCategoria"
    />

    <DeleteCategoryModal
      :show="modalExclusao"
      :categoria="categoriaEmExclusao"
      @close="modalExclusao = false"
      @confirmed="confirmarExclusao"
    />
  </div>
</template>

<style scoped>
.categorias-page {
  padding: 1rem 1rem 160px 1rem;
  max-width: 900px;
  margin: 0 auto;
  box-sizing: border-box;
}

.categorias-page__header {
  margin-bottom: 1rem;
}

.categorias-page__title {
  font-size: 1.5rem;
  margin: 0 0 0.25rem 0;
}

.categorias-page__description {
  margin: 0 0 0.75rem 0;
  color: var(--color-text-light);
  font-size: 0.95rem;
}

.categorias-page__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.categorias-page__refresh,
.categorias-page__add {
  padding: 0.5rem 1rem;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: var(--color-card-background);
  color: var(--color-text-dark);
  font-size: 0.9rem;
}

.categorias-page__add {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: #fff;
}

.categorias-page__refresh:disabled {
  opacity: 0.6;
}

.categorias-page__feedback {
  border-radius: 6px;
  padding: 0.65rem 0.9rem;
  font-size: 0.85rem;
  margin: 0 0 0.75rem 0;
}

.categorias-page__feedback--success {
  background: rgba(16, 185, 129, 0.1);
  border: 1px solid rgba(16, 185, 129, 0.3);
  color: #047857;
}

.categorias-page__feedback--error {
  background: rgba(239, 68, 68, 0.1);
  border: 1px solid rgba(239, 68, 68, 0.3);
  color: #b91c1c;
}

/* Loading */
.loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 2rem 0;
  color: var(--color-text-light);
}

.loading__spinner {
  width: 34px;
  height: 34px;
  border: 4px solid rgba(0, 0, 0, 0.1);
  border-radius: 50%;
  border-top-color: var(--color-primary);
  animation: categorias-spin 1s linear infinite;
  margin-bottom: 0.6rem;
}

@keyframes categorias-spin {
  to {
    transform: rotate(360deg);
  }
}

/* Estado vazio */
.empty {
  text-align: center;
  color: var(--color-text-light);
  padding: 2rem 1rem;
  background: var(--color-card-background);
  border: 1px solid var(--color-border);
  border-radius: 8px;
}

.empty__icon {
  font-size: 2rem;
  margin-bottom: 0.5rem;
}

.empty__text {
  font-weight: 600;
  color: var(--color-text-dark);
  margin-bottom: 0.25rem;
}

/* FAB */
.fab {
  position: fixed;
  right: 1.25rem;
  bottom: 90px;
  width: 3.5rem;
  height: 3.5rem;
  border-radius: 50%;
  background: var(--color-primary);
  color: #fff;
  font-size: 1.75rem;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 4px 10px rgba(59, 130, 246, 0.35);
  z-index: 900;
}
</style>
