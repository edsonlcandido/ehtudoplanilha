<script setup lang="ts">
/**
 * Lista de categorias com arrasto para reordenar.
 *
 * Porta do card da tela do app web (`src/dashboard/categorias.ts`): nome +
 * badge de tipo + botões de editar/excluir, e o card "Nova Categoria" no fim.
 *
 * O arrasto é por POINTER EVENTS (funciona no touch) — vide
 * `composables/useSortable.ts`.
 */
import { ref } from 'vue'
import type { Categoria } from '../../types/categorias'
import { useSortable } from '../../composables/useSortable'

const props = defineProps<{
  categorias: Categoria[]
}>()

const emit = defineEmits<{
  (e: 'add'): void
  (e: 'edit', index: number): void
  (e: 'delete', index: number): void
  (e: 'reorder', from: number, to: number): void
}>()

/** Elementos dos cards, na ordem da lista (pra medir as posições). */
const itemRefs = ref<(HTMLElement | undefined)[]>([])

const setItemRef = (el: unknown, index: number) => {
  if (el instanceof HTMLElement) {
    itemRefs.value[index] = el
  }
}

const { draggingIndex, targetIndex, offsetY, startDrag } = useSortable({
  getItems: () => itemRefs.value,
  onReorder: (from, to) => emit('reorder', from, to),
})

/** Classe do badge conforme o tipo (mesma regra do app web). */
const badgeClass = (tipo: string): string => {
  const normalizado = (tipo || '').toUpperCase()
  if (normalizado === 'RECEITA') return 'categoria__badge--receita'
  if (normalizado === 'DESPESA') return 'categoria__badge--despesa'
  return 'categoria__badge--default'
}

/** Texto do badge (mesma regra do app web). */
const badgeLabel = (tipo: string): string => {
  const normalizado = (tipo || '').toUpperCase()
  if (normalizado === 'RECEITA') return 'Receita'
  if (normalizado === 'DESPESA') return 'Despesa'
  return tipo || 'Não definido'
}
</script>

<template>
  <ul class="categorias">
    <li
      v-for="(cat, index) in props.categorias"
      :key="`${cat.categoria}-${index}`"
      :ref="(el) => setItemRef(el, index)"
      class="categoria"
      :class="{
        'categoria--dragging': draggingIndex === index,
        'categoria--target': targetIndex === index && draggingIndex !== index,
      }"
      :style="draggingIndex === index ? { transform: `translateY(${offsetY}px)` } : undefined"
    >
      <button
        type="button"
        class="categoria__handle"
        aria-label="Arrastar para reordenar"
        title="Arrastar para reordenar"
        @pointerdown="startDrag($event, index)"
      >
        ⋮⋮
      </button>

      <div class="categoria__content">
        <span class="categoria__name">{{ cat.categoria }}</span>
        <span class="categoria__badge" :class="badgeClass(cat.tipo)">
          {{ badgeLabel(cat.tipo) }}
        </span>
      </div>

      <div class="categoria__actions">
        <button
          type="button"
          class="categoria__action"
          aria-label="Editar categoria"
          title="Editar categoria"
          @click="emit('edit', index)"
        >
          ✏️
        </button>
        <button
          type="button"
          class="categoria__action categoria__action--delete"
          aria-label="Excluir categoria"
          title="Excluir categoria"
          @click="emit('delete', index)"
        >
          🗑️
        </button>
      </div>
    </li>

    <li class="categorias__item">
      <button type="button" class="categorias__add" @click="emit('add')">
        <span class="categorias__add-icon" aria-hidden="true">➕</span>
        <span>Nova Categoria</span>
      </button>
    </li>
  </ul>
</template>

<style scoped>
.categorias {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.categoria {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  background: var(--color-card-background);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  padding: 0.7rem 0.75rem;
  touch-action: pan-y;
}

.categoria--dragging {
  position: relative;
  z-index: 20;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.18);
  border-color: var(--color-primary);
  opacity: 0.95;
}

.categoria--target {
  border-color: var(--color-primary);
  box-shadow: inset 0 0 0 1px var(--color-primary);
}

.categoria__handle {
  touch-action: none;
  color: var(--color-text-light);
  font-size: 1rem;
  line-height: 1;
  padding: 0.35rem 0.15rem;
  cursor: grab;
  flex-shrink: 0;
}

.categoria__handle:active {
  cursor: grabbing;
  color: var(--color-primary);
}

.categoria__content {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  flex: 1;
  min-width: 0;
}

.categoria__name {
  font-size: 0.98rem;
  font-weight: 500;
  color: var(--color-text-dark);
  overflow-wrap: anywhere;
}

.categoria__badge {
  align-self: flex-start;
  font-size: 0.7rem;
  font-weight: 600;
  padding: 0.15rem 0.5rem;
  border-radius: 999px;
  border: 1px solid transparent;
}

.categoria__badge--receita {
  background: rgba(16, 185, 129, 0.12);
  border-color: rgba(16, 185, 129, 0.35);
  color: #047857;
}

.categoria__badge--despesa {
  background: rgba(239, 68, 68, 0.1);
  border-color: rgba(239, 68, 68, 0.3);
  color: #b91c1c;
}

.categoria__badge--default {
  background: var(--color-background-light);
  border-color: var(--color-border);
  color: var(--color-text-light);
}

.categoria__actions {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  flex-shrink: 0;
}

.categoria__action {
  font-size: 1rem;
  line-height: 1;
  padding: 0.45rem;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: var(--color-card-background);
}

.categoria__action--delete {
  color: var(--color-accent);
}

.categorias__item {
  list-style: none;
}

.categorias__add {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 0.85rem;
  border-radius: 8px;
  border: 1px dashed var(--color-border);
  background: var(--color-card-background);
  color: var(--color-primary);
  font-size: 0.95rem;
  font-weight: 500;
}

.categorias__add-icon {
  font-size: 1rem;
  line-height: 1;
}
</style>
