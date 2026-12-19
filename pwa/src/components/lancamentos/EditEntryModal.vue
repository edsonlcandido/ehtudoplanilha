<script setup lang="ts">
/**
 * Edição de um lançamento existente.
 *
 * O payload vai no formato do formulário — a normalização pra "DD/MM/YYYY" e
 * pra data-chave é feita no BACKEND (`pb_hooks/_lancamentos-domain.js`).
 */
import { ref, computed, watch } from 'vue'
import type { SheetEntry } from '../../types/dashboard'
import { editEntry } from '../../services/lancamentos'

const props = defineProps<{
  show: boolean
  entry: SheetEntry | null
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'saved'): void
}>()

const data = ref('')
const conta = ref('')
const valor = ref<number | string>(0)
const descricao = ref('')
const categoria = ref('')
const orcamento = ref('')
const observacoes = ref('')
const sinal = ref<'-' | '+'>('-')
const erro = ref<string | null>(null)
const salvando = ref(false)

watch(
  () => props.entry,
  (entry) => {
    if (!entry) return
    data.value = entry.dataInput || ''
    conta.value = entry.conta || ''
    valor.value = Math.abs(entry.valor || 0)
    descricao.value = entry.descricao || ''
    categoria.value = entry.categoria || ''
    orcamento.value = entry.orcamentoInput || ''
    observacoes.value = entry.obs || ''
    sinal.value = entry.valor < 0 ? '-' : entry.valor > 0 ? '+' : '-'
    erro.value = null
  },
  { immediate: true }
)

const valorFinal = computed(() => {
  const absoluto = Math.abs(Number(valor.value) || 0)
  return sinal.value === '-' ? -absoluto : absoluto
})

const alternarSinal = () => {
  sinal.value = sinal.value === '-' ? '+' : '-'
}

const salvar = async () => {
  erro.value = null

  if (!props.entry || !props.entry.rowIndex) {
    erro.value = 'Lançamento não encontrado.'
    return
  }

  if (!descricao.value.trim() || !categoria.value.trim() || !orcamento.value) {
    erro.value = 'Preencha descrição, categoria e orçamento.'
    return
  }

  salvando.value = true

  try {
    await editEntry(props.entry.rowIndex, {
      data: data.value,
      conta: conta.value.trim(),
      valor: valorFinal.value,
      descricao: descricao.value.trim(),
      categoria: categoria.value.trim(),
      orcamento: orcamento.value,
      obs: observacoes.value.trim(),
    })

    emit('saved')
    emit('close')
  } catch (error) {
    console.error('[EditEntry] Erro ao editar:', error)
    erro.value = error instanceof Error ? error.message : 'Erro ao salvar o lançamento.'
  } finally {
    salvando.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div v-if="show && entry" class="modal" @click.self="emit('close')">
      <div class="modal__content">
        <button class="modal__close" aria-label="Fechar" @click="emit('close')">×</button>
        <h3 class="modal__title">Editar lançamento</h3>

        <form class="modal__form" @submit.prevent="salvar">
          <div class="field">
            <label for="editData">Data</label>
            <input id="editData" v-model="data" type="datetime-local" class="control" />
          </div>

          <div class="field">
            <label for="editConta">Conta</label>
            <input
              id="editConta"
              v-model="conta"
              type="text"
              class="control"
              placeholder="Ex: Nubank"
              autocomplete="off"
            />
          </div>

          <div class="field">
            <label for="editValor">Valor</label>
            <div class="valor">
              <button
                type="button"
                class="valor__sinal"
                :class="sinal === '-' ? 'valor__sinal--expense' : 'valor__sinal--income'"
                aria-label="Alternar sinal"
                @click="alternarSinal"
              >
                {{ sinal }}
              </button>
              <input
                id="editValor"
                v-model.number="valor"
                type="number"
                class="control"
                step="0.01"
                min="0"
                placeholder="0,00"
              />
            </div>
          </div>

          <div class="field">
            <label for="editDescricao">Descrição</label>
            <input
              id="editDescricao"
              v-model="descricao"
              type="text"
              class="control"
              placeholder="Descrição do lançamento"
            />
          </div>

          <div class="field">
            <label for="editCategoria">Categoria</label>
            <input
              id="editCategoria"
              v-model="categoria"
              type="text"
              class="control"
              placeholder="Categoria"
              autocomplete="off"
            />
          </div>

          <div class="field">
            <label for="editOrcamento">Orçamento (data-chave)</label>
            <input id="editOrcamento" v-model="orcamento" type="date" class="control" />
          </div>

          <div class="field">
            <label for="editObs">Observação</label>
            <textarea id="editObs" v-model="observacoes" rows="2" class="control"></textarea>
          </div>

          <p v-if="erro" class="modal__feedback">{{ erro }}</p>

          <div class="modal__actions">
            <button type="button" class="modal__button" :disabled="salvando" @click="emit('close')">
              Cancelar
            </button>
            <button type="submit" class="modal__button modal__button--primary" :disabled="salvando">
              {{ salvando ? 'Salvando...' : 'Salvar' }}
            </button>
          </div>
        </form>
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
  overflow-y: auto;
}

.modal__content {
  position: relative;
  background: var(--color-card-background);
  padding: 1.5rem;
  border-radius: 8px;
  max-width: 480px;
  width: 100%;
  max-height: 90vh;
  overflow: auto;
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

.field {
  margin-bottom: 0.85rem;
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}

.field label {
  font-size: 0.85rem;
  color: var(--color-text-light);
}

.control {
  padding: 0.65rem;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  font-size: 1rem;
  width: 100%;
  box-sizing: border-box;
  background: var(--color-card-background);
  color: var(--color-text-dark);
}

.control:focus {
  outline: none;
  border-color: var(--color-primary);
}

.valor {
  display: flex;
  gap: 0.5rem;
}

.valor__sinal {
  width: 2.6rem;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: var(--color-background-light);
  font-size: 1.1rem;
  font-weight: 700;
  flex-shrink: 0;
}

.valor__sinal--expense {
  color: var(--color-accent);
}

.valor__sinal--income {
  color: var(--color-secondary);
}

.modal__feedback {
  font-size: 0.85rem;
  color: var(--color-accent);
  margin: 0.5rem 0 0 0;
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

.modal__button--primary {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: #fff;
}

.modal__button:disabled {
  opacity: 0.6;
}
</style>
