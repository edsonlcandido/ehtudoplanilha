<script setup lang="ts">
/**
 * Confirmação de exclusão de conta.
 *
 * A exclusão tira a conta do REGISTRO — os lançamentos que usam esse nome
 * continuam na planilha (a coluna `conta` dos lançamentos é texto livre).
 */
import type { Conta } from '../../types/contas'

defineProps<{
  show: boolean
  conta: Conta | null
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'confirmed'): void
}>()
</script>

<template>
  <Teleport to="body">
    <div v-if="show && conta" class="modal" @click.self="emit('close')">
      <div class="modal__content">
        <button class="modal__close" aria-label="Fechar" @click="emit('close')">×</button>
        <h3 class="modal__title">Excluir Conta</h3>

        <div class="modal__warning">
          <span aria-hidden="true">⚠️</span>
          <span>
            Esta ação não pode ser desfeita. A conta sai do registro — os lançamentos que
            usam esse nome continuam na planilha.
          </span>
        </div>

        <div class="modal__card">{{ conta.conta }}</div>

        <div class="modal__actions">
          <button type="button" class="modal__button" @click="emit('close')">Cancelar</button>
          <button type="button" class="modal__button modal__button--danger" @click="emit('confirmed')">
            🗑️ Excluir
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.modal {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10000;
  padding: 1rem 1rem 90px 1rem;
}

.modal__content {
  position: relative;
  background: var(--color-card-background);
  padding: 1.5rem;
  border-radius: 8px;
  max-width: 420px;
  width: 100%;
}

.modal__close {
  position: absolute;
  top: 1rem;
  right: 1rem;
  background: none;
  border: none;
  font-size: 1.5rem;
  line-height: 1;
  color: var(--color-text-light);
}

.modal__title {
  margin: 0 0 1rem 0;
  font-size: 1.1rem;
}

.modal__warning {
  display: flex;
  gap: 0.5rem;
  font-size: 0.8rem;
  color: var(--color-text-light);
  margin: 0 0 0.85rem 0;
  padding: 0.7rem;
  background: rgba(245, 158, 11, 0.1);
  border-left: 3px solid rgba(245, 158, 11, 0.7);
  border-radius: 4px;
}

.modal__card {
  background: var(--color-background-light);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  padding: 0.85rem 1rem;
  font-size: 1rem;
  font-weight: 600;
  color: var(--color-text-dark);
  overflow-wrap: anywhere;
}

.modal__actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  margin-top: 1rem;
}

.modal__button {
  padding: 0.6rem 1rem;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: var(--color-card-background);
  color: var(--color-text-dark);
  font-size: 0.95rem;
}

.modal__button--danger {
  background: var(--color-accent);
  border-color: var(--color-accent);
  color: #fff;
}
</style>
