<script setup lang="ts">
/**
 * Top 10 Gastos por Categoria + os lançamentos da categoria escolhida.
 *
 * A lista de categorias já vem filtrada/ordenada do backend
 * (`/get-dashboard-details` → `topCategorias`); os lançamentos de cada
 * categoria também (`entradasPorCategoria`).
 */
import { ref, nextTick } from 'vue'
import type { CategoriaAggregate, DashboardSheetEntry } from '../../types/dashboard'
import { formatarMoeda } from '../../services/dashboard'

const props = defineProps<{
  categorias: CategoriaAggregate[]
  entradasPorCategoria: Record<string, DashboardSheetEntry[]>
}>()

const selecionada = ref<string | null>(null)
const listaRef = ref<HTMLElement | null>(null)

const lancamentos = () => {
  if (!selecionada.value) return []
  return props.entradasPorCategoria[selecionada.value] || []
}

const selecionar = async (categoria: string) => {
  selecionada.value = categoria
  await nextTick()
  listaRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
</script>

<template>
  <div class="top">
    <h3 class="top__title">Top 10 Gastos por Categoria</h3>

    <div v-if="categorias.length === 0" class="top__empty">
      Nenhuma categoria encontrada no período selecionado.
    </div>

    <div class="top__cards">
      <button
        v-for="(item, idx) in categorias"
        :key="item.categoria"
        type="button"
        class="top__card"
        :class="{ 'top__card--selected': selecionada === item.categoria }"
        @click="selecionar(item.categoria)"
      >
        <span class="top__rank">#{{ idx + 1 }}</span>
        <span class="top__content">
          <span class="top__name">{{ item.categoria }}</span>
          <span class="top__value">{{ formatarMoeda(item.total) }}</span>
        </span>
      </button>
    </div>

    <div v-if="selecionada" ref="listaRef" class="top__entries">
      <h3 class="top__title">Lançamentos da Categoria: {{ selecionada }}</h3>

      <p v-if="lancamentos().length === 0" class="top__entries-empty">
        Nenhum lançamento encontrado nesta categoria.
      </p>

      <div v-else class="top__entries-list">
        <div v-for="lancamento in lancamentos()" :key="lancamento.rowIndex" class="top__entry">
          <span class="top__entry-date">{{ lancamento.dataLabel || '--' }}</span>
          <span class="top__entry-description">{{ lancamento.descricao || 'Sem descrição' }}</span>
          <span class="top__entry-value">{{ formatarMoeda(lancamento.valor || 0) }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.top {
  margin-top: 0.75rem;
}

.top__title {
  margin: 0 0 0.6rem 0;
  font-size: 1rem;
  font-weight: 600;
}

.top__empty {
  font-size: 0.875rem;
  color: var(--color-text-light);
}

.top__cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 0.75rem;
  margin-top: 0.5rem;
}

.top__card {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.75rem;
  border-radius: 8px;
  background: var(--color-background-light);
  border: 2px solid rgba(0, 0, 0, 0.06);
  cursor: pointer;
  transition: all 0.2s ease;
  box-sizing: border-box;
  text-align: left;
}

.top__card:hover {
  border-color: var(--color-primary);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
}

.top__card--selected {
  border-color: var(--color-primary);
  background: rgba(59, 130, 246, 0.05);
}

.top__rank {
  font-size: 1.25rem;
  font-weight: 700;
  color: var(--color-primary);
  min-width: 40px;
  text-align: center;
}

.top__content {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  min-width: 0;
}

.top__name {
  font-size: 0.95rem;
  font-weight: 600;
  color: var(--color-text-dark);
}

.top__value {
  font-size: 0.9rem;
  font-weight: 700;
  color: var(--color-accent);
}

.top__entries {
  margin-top: 1rem;
}

.top__entries-empty {
  text-align: center;
  padding: 1rem;
  color: var(--color-text-light);
  font-style: italic;
}

.top__entries-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  margin-top: 0.5rem;
}

.top__entry {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.75rem;
  border-radius: 6px;
  background: var(--color-background-light);
  border: 1px solid var(--color-border);
  box-sizing: border-box;
}

.top__entry-date {
  font-size: 0.85rem;
  color: var(--color-text-light);
  min-width: 90px;
}

.top__entry-description {
  flex: 1;
  font-size: 0.9rem;
  color: var(--color-text-dark);
  padding: 0 0.75rem;
  min-width: 0;
  overflow-wrap: anywhere;
}

.top__entry-value {
  font-size: 0.9rem;
  font-weight: 700;
  color: var(--color-accent);
  min-width: 100px;
  text-align: right;
}

@media (max-width: 768px) {
  .top__cards {
    grid-template-columns: 1fr;
  }

  .top__entry {
    flex-direction: column;
    align-items: flex-start;
    gap: 0.5rem;
  }

  .top__entry-date {
    min-width: auto;
    font-weight: 600;
  }

  .top__entry-description {
    padding: 0;
  }

  .top__entry-value {
    min-width: auto;
    text-align: left;
    align-self: flex-end;
  }
}
</style>
