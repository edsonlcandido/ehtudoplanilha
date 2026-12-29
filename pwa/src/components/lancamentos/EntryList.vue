<script setup lang="ts">
/**
 * Lista de lançamentos (versão mobile: cards).
 *
 * Os rótulos de data/orçamento já vêm prontos do backend (`dataLabel`,
 * `orcamentoLabel`) — aqui não existe nenhuma conversão.
 */
import type { SheetEntry } from '../../types/dashboard'
import { formatarMoeda } from '../../utils/format'

defineProps<{
  entries: SheetEntry[]
}>()

const emit = defineEmits<{
  (e: 'edit', entry: SheetEntry): void
  (e: 'copy', entry: SheetEntry): void
  (e: 'delete', entry: SheetEntry): void
}>()
</script>

<template>
  <div v-if="entries.length === 0" class="empty">
    <div class="empty__icon">📋</div>
    <p class="empty__text">Nenhum lançamento encontrado</p>
    <p>Ajuste os filtros ou use o botão "+" para adicionar um lançamento.</p>
  </div>

  <ul v-else class="list">
    <li v-for="entry in entries" :key="entry.rowIndex" class="item">
      <div class="item__top">
        <span class="item__date">{{ entry.dataLabel || 'Sem data' }}</span>
        <span
          class="item__value"
          :class="entry.valor < 0 ? 'item__value--expense' : 'item__value--income'"
        >
          {{ formatarMoeda(entry.valor) }}
        </span>
      </div>

      <p class="item__description">{{ entry.descricao || 'Sem descrição' }}</p>

      <div class="item__chips">
        <span v-if="entry.conta" class="item__chip">🏦 {{ entry.conta }}</span>
        <span v-if="entry.categoria" class="item__chip">🏷️ {{ entry.categoria }}</span>
        <span class="item__chip">📅 {{ entry.orcamentoLabel || 'Sem orçamento' }}</span>
        <span v-if="entry.isFuturo" class="item__chip item__chip--futuro">Futuro</span>
        <span v-if="entry.isTransferencia" class="item__chip item__chip--transferencia">Transferência</span>
      </div>

      <p v-if="entry.obs" class="item__obs">{{ entry.obs }}</p>

      <div class="item__actions">
        <button type="button" class="item__action" title="Editar" @click="emit('edit', entry)">
          ✏️ Editar
        </button>
        <button type="button" class="item__action" title="Copiar" @click="emit('copy', entry)">
          📑 Copiar
        </button>
        <button
          type="button"
          class="item__action item__action--danger"
          title="Excluir"
          @click="emit('delete', entry)"
        >
          🗑️ Excluir
        </button>
      </div>
    </li>
  </ul>
</template>

<style scoped>
.empty {
  text-align: center;
  padding: 2.5rem 1rem;
  color: var(--color-text-light);
  background: var(--color-card-background);
  border: 1px solid var(--color-border);
  border-radius: 8px;
}

.empty__icon {
  font-size: 2.5rem;
  margin-bottom: 0.5rem;
}

.empty__text {
  font-size: 1rem;
  font-weight: 600;
  color: var(--color-text-dark);
  margin: 0 0 0.25rem 0;
}

.list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.item {
  background: var(--color-card-background);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  padding: 0.85rem 1rem;
  box-sizing: border-box;
}

.item__top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.75rem;
}

.item__date {
  font-size: 0.8rem;
  color: var(--color-text-light);
  white-space: nowrap;
}

.item__value {
  font-size: 1.1rem;
  font-weight: 700;
  text-align: right;
}

.item__value--expense {
  color: var(--color-accent);
}

.item__value--income {
  color: var(--color-secondary);
}

.item__description {
  margin: 0.25rem 0 0.5rem 0;
  font-size: 0.95rem;
  color: var(--color-text-dark);
  overflow-wrap: anywhere;
}

.item__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem;
}

.item__chip {
  font-size: 0.72rem;
  padding: 0.15rem 0.45rem;
  border-radius: 999px;
  background: var(--color-background-light);
  border: 1px solid var(--color-border);
  color: var(--color-text-light);
}

.item__chip--futuro {
  background: rgba(59, 130, 246, 0.1);
  border-color: rgba(59, 130, 246, 0.3);
  color: var(--color-primary);
}

.item__chip--transferencia {
  background: rgba(16, 185, 129, 0.1);
  border-color: rgba(16, 185, 129, 0.3);
  color: var(--color-secondary);
}

.item__obs {
  margin: 0.5rem 0 0 0;
  font-size: 0.8rem;
  color: var(--color-text-light);
  font-style: italic;
  overflow-wrap: anywhere;
}

.item__actions {
  display: flex;
  gap: 0.5rem;
  margin-top: 0.75rem;
  padding-top: 0.6rem;
  border-top: 1px solid var(--color-border);
}

.item__action {
  flex: 1;
  padding: 0.45rem 0.25rem;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: var(--color-background-light);
  color: var(--color-text-dark);
  font-size: 0.78rem;
}

.item__action:hover {
  border-color: var(--color-primary);
}

.item__action--danger:hover {
  border-color: var(--color-accent);
  color: var(--color-accent);
}
</style>
