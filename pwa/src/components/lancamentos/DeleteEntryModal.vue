<script setup lang="ts">
/**
 * Confirmação de exclusão de um lançamento.
 *
 * A operação limpa a linha correspondente na planilha — não há como desfazer.
 */
import { ref, watch } from 'vue'
import type { SheetEntry } from '../../types/dashboard'
import { formatarMoeda } from '../../utils/format'

const props = defineProps<{
  show: boolean
  entry: SheetEntry | null
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'confirmed'): void
}>()

const excluindo = ref(false)
const erro = ref<string | null>(null)

watch(
  () => props.show,
  (visivel) => {
    if (visivel) {
      excluindo.value = false
      erro.value = null
    }
  }
)

const confirmar = async () => {
  erro.value = null
  emit('confirmed')
}
</script>

<template>
  <Teleport to="body">
    <div v-if="show && entry" class="modal" @click.self="emit('close')">
      <div class="modal__content">
        <button class="modal__close" aria-label="Fechar" @click="emit('close')">×</button>
        <h3 class="modal__title">Confirmar exclusão</h3>

        <p class="modal__text">Tem certeza que deseja excluir o lançamento abaixo?</p>

        <div class="modal__card">
          <div class="modal__row">
            <span class="modal__label">#:</span>
            <span>{{ entry.rowIndex || '-' }}</span>
          </div>
          <div class="modal__row">
            <span class="modal__label">Data:</span>
            <span>{{ entry.dataLabel || '-' }}</span>
          </div>
          <div class="modal__row">
            <span class="modal__label">Valor:</span>
            <strong>{{ formatarMoeda(entry.valor || 0) }}</strong>
          </div>
          <div class="modal__row">
            <span class="modal__label">Descrição:</span>
            <span>{{ entry.descricao || '-' }}</span>
          </div>
        </div>

        <p class="modal__warning">
          ⚠️ A operação limpa a linha correspondente na planilha Google Sheets. Não há como
          desfazer.
        </p>

        <p v-if="erro" class="modal__feedback">{{ erro }}</p>

        <div class="modal__actions">
          <button type="button" class="modal__button" :disabled="excluindo" @click="emit('close')">
            Cancelar
          </button>
          <button
            type="button"
            class="modal__button modal__button--danger"
            :disabled="excluindo"
            @click="confirmar"
          >
            {{ excluindo ? 'Excluindo...' : '🗑️ Excluir' }}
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
  margin: 0 0 0.75rem 0;
  font-size: 1.1rem;
}

.modal__text {
  margin: 0 0 1rem 0;
  font-size: 0.95rem;
  color: var(--color-text-dark);
}

.modal__card {
  background: var(--color-background-light);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  padding: 0.85rem 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  margin-bottom: 1rem;
}

.modal__row {
  display: flex;
  gap: 0.5rem;
  font-size: 0.9rem;
  color: var(--color-text-dark);
}

.modal__label {
  color: var(--color-text-light);
  min-width: 5rem;
}

.modal__warning {
  font-size: 0.8rem;
  color: var(--color-text-light);
  margin: 0;
  padding: 0.7rem;
  background: rgba(245, 158, 11, 0.1);
  border-left: 3px solid rgba(245, 158, 11, 0.7);
  border-radius: 4px;
}

.modal__feedback {
  font-size: 0.85rem;
  color: var(--color-accent);
  margin: 0.6rem 0 0 0;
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

.modal__button:disabled {
  opacity: 0.6;
}
</style>
