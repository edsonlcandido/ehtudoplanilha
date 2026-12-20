<script setup lang="ts">
/**
 * "Pagar fatura" — cria a TRANSFERÊNCIA que quita a fatura.
 *
 * O valor, o cartão de destino e a nota (que amarra o pagamento àquela fatura
 * no backend) vêm prontos; o usuário só escolhe de qual conta sai o dinheiro.
 *
 * A transferência são DOIS lançamentos (a perna positiva no cartão é a que
 * quita a fatura) — quem manda é a PÁGINA (que depois recarrega as faturas).
 */
import { ref, computed, watch } from 'vue'
import type { Conta, Fatura } from '../../types/contas'
import { formatarMoeda } from '../../utils/format'
import { normalizeContaKey } from '../../utils/contas'

const props = defineProps<{
  show: boolean
  /** cartão de destino (a conta que recebe o pagamento). */
  contaDestino: string | null
  fatura: Fatura | null
  /** contas do registro (a origem vem daqui). */
  contas: Conta[]
  erro: string | null
  salvando?: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'confirm', payload: { contaSaida: string }): void
}>()

const contaSaida = ref('')

/** Título da fatura (vencimento; senão fechamento). */
const tituloFatura = computed(() => {
  if (!props.fatura) return ''
  return props.fatura.vencimentoLabel || props.fatura.fechamentoLabel
})

/** A nota que amarra o pagamento à fatura (o backend aceita vencimento OU fechamento). */
const nota = computed(() => (tituloFatura.value ? `fatura ${tituloFatura.value}` : ''))

/**
 * Contas possíveis como origem: as do registro, MENOS o cartão de destino
 * (transferência pra ela mesma não move dinheiro e não quita a fatura).
 */
const origemPossiveis = computed(() => {
  const destino = normalizeContaKey(props.contaDestino || '')
  return props.contas.filter((conta) => normalizeContaKey(conta.conta) !== destino)
})

watch(
  () => props.show,
  (visivel) => {
    if (!visivel) return
    contaSaida.value = origemPossiveis.value[0]?.conta || ''
  },
  { immediate: true }
)

const confirmar = () => {
  if (!contaSaida.value) return
  emit('confirm', { contaSaida: contaSaida.value })
}
</script>

<template>
  <Teleport to="body">
    <div v-if="show && fatura" class="modal" @click.self="emit('close')">
      <div class="modal__content">
        <button class="modal__close" aria-label="Fechar" @click="emit('close')">×</button>
        <h3 class="modal__title">Pagar fatura</h3>

        <div class="modal__card">
          <div class="modal__row">
            <span class="modal__label">Fatura:</span>
            <span>{{ tituloFatura }}</span>
          </div>
          <div class="modal__row">
            <span class="modal__label">Valor:</span>
            <strong>{{ formatarMoeda(fatura.restante) }}</strong>
          </div>
          <div class="modal__row">
            <span class="modal__label">Destino:</span>
            <span>{{ contaDestino }}</span>
          </div>
        </div>

        <form class="modal__form" @submit.prevent="confirmar">
          <div class="field">
            <label for="pagarOrigem">Sai de qual conta?</label>
            <select id="pagarOrigem" v-model="contaSaida" class="control">
              <option v-for="conta in origemPossiveis" :key="conta.conta" :value="conta.conta">
                {{ conta.conta }}
              </option>
            </select>
            <span v-if="origemPossiveis.length === 0" class="field__hint">
              Cadastre outra conta no registro para poder pagar a fatura.
            </span>
          </div>

          <p v-if="props.erro" class="modal__feedback">{{ props.erro }}</p>

          <div class="modal__actions">
            <button type="button" class="modal__button" :disabled="props.salvando" @click="emit('close')">
              Cancelar
            </button>
            <button
              type="submit"
              class="modal__button modal__button--primary"
              :disabled="props.salvando || !contaSaida"
            >
              {{ props.salvando ? 'Transferindo...' : '💳 Pagar' }}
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
  max-width: 420px;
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
  min-width: 4.5rem;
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

.field__hint {
  font-size: 0.75rem;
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
