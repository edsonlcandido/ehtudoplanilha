<script setup lang="ts">
/**
 * Abas de tipo de lançamento no topo do modal (opção 2 aprovada,
 * mesmo comportamento do app web TypeScript):
 * Receita/Despesa | Futuro | Transferência | Ajuste.
 */
export type EntryType = 'entry' | 'future' | 'transfer' | 'balance'

defineProps<{ active: EntryType }>()

const emit = defineEmits<{ (e: 'select', type: EntryType): void }>()

const TABS: { id: EntryType; icon: string; label: string }[] = [
  { id: 'entry', icon: '💲', label: 'Receita/Despesa' },
  { id: 'future', icon: '📅', label: 'Futuro' },
  { id: 'transfer', icon: '⇄', label: 'Transferência' },
  { id: 'balance', icon: '⚖️', label: 'Ajuste' },
]
</script>

<template>
  <div class="entry-type-tabs" role="tablist" aria-label="Tipo de lançamento">
    <button
      v-for="tab in TABS"
      :key="tab.id"
      type="button"
      class="entry-type-tabs__tab"
      :class="{ 'entry-type-tabs__tab--active': active === tab.id }"
      role="tab"
      :aria-selected="active === tab.id"
      @click="emit('select', tab.id)"
    >
      <span aria-hidden="true">{{ tab.icon }}</span> {{ tab.label }}
    </button>
  </div>
</template>

<style scoped>
.entry-type-tabs {
  display: flex;
  gap: 0.25rem;
  padding: 0.25rem;
  margin: 0 0 1.25rem 0;
  background: #f3f4f6;
  border: 1px solid #d1d5db;
  border-radius: 10px;
  box-sizing: border-box;
}
.entry-type-tabs__tab {
  flex: 1 1 auto;
  min-width: 0;
  padding: 0.55rem 0.4rem;
  margin: 0;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: #4b5563;
  font: inherit;
  font-size: 0.85rem;
  font-weight: 500;
  line-height: 1.2;
  letter-spacing: normal;
  text-transform: none;
  white-space: nowrap;
  cursor: pointer;
  box-shadow: none;
}
.entry-type-tabs__tab:hover { color: #2563eb; box-shadow: none; }
.entry-type-tabs__tab--active {
  background: #3b82f6;
  border-color: #3b82f6;
  color: #fff;
  font-weight: 600;
}
.entry-type-tabs__tab--active:hover { background: #2563eb; color: #fff; }
.entry-type-tabs__tab:focus-visible { outline: 2px solid #3b82f6; outline-offset: 2px; }
@media (max-width: 640px) {
  .entry-type-tabs { flex-wrap: wrap; }
  .entry-type-tabs__tab { flex: 1 1 45%; font-size: 0.82rem; padding: 0.6rem 0.3rem; }
}
</style>
