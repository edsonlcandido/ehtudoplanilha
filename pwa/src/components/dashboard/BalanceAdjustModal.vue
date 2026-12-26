<script setup lang="ts">
/**
 * Ajuste de saldo de uma conta que JÁ EXISTE.
 *
 * O ajuste vira um LANÇAMENTO na planilha:
 *   - conta     : a conta que está sendo ajustada
 *   - valor     : DELTA (novo saldo - saldo atual), pra soma da conta virar
 *                 exatamente o novo saldo
 *   - categoria : "Outras"
 *   - descrição : "Ajuste de saldo (<novo saldo>)"
 *   - orçamento : data-chave do mês corrente (`meta.orcamentoMesAtual`)
 *
 * ⚠️ NÃO confundir com o "Saldo inicial" (categoria "Saldo", tipo SALDO):
 * aquele é o valor inicial da conta; este é o ajuste de uma conta existente.
 */
import { ref, computed, watch } from 'vue'
import { appendEntry, agoraDataHora, formatarMoeda, primeiroDiaDoMes } from '../../services/dashboard'
import EntryTypeTabs, { type EntryType } from '../lancamentos/EntryTypeTabs.vue'

const CATEGORIA_AJUSTE = 'Outras'

const props = defineProps<{
  show: boolean
  /**
   * Conta a ajustar. Vazio = o modal foi aberto pelo menu do FAB (aí o
   * usuário escolhe a conta dentro do modal).
   */
  conta: string
  saldoAtual: number
  /** data-chave do mês corrente ("YYYY-MM-DD") */
  orcamentoMesAtual: string
  /** contas do dashboard (nome + saldo), pra escolher quando vem do FAB */
  contas?: { conta: string; total: number }[]
  showTabs?: boolean
  preserveOnReopen?: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'saved'): void
  (e: 'select-type', type: EntryType): void
}>()

/** Conta escolhida dentro do modal (usada quando não vem pré-definida). */
const contaSelecionada = ref('')

/** true = o modal foi aberto pelo FAB (sem conta pré-definida). */
const semContaPredefinida = computed(() => !props.conta)

/** Saldo da conta que está sendo ajustada. */
const saldoDaConta = computed(() => {
  if (props.conta) return props.saldoAtual
  const achada = props.contas?.find((item) => item.conta === contaSelecionada.value)
  return achada?.total ?? 0
})

/**
 * Novo saldo informado.
 *
 * ⚠️ `input[type="number"]` + v-model: o Vue converte o valor para NUMBER
 * (não string) — por isso o tratamento abaixo não pode assumir string.
 */
const novoSaldo = ref<number | string>('')
const erro = ref<string | null>(null)
const salvando = ref(false)

let jaInicializado = false
watch(
  () => props.show,
  (visivel) => {
    if (visivel && props.preserveOnReopen && jaInicializado) return
    if (visivel) {
      jaInicializado = true
      contaSelecionada.value = props.conta || props.contas?.[0]?.conta || ''
      novoSaldo.value = ''
      erro.value = null
      salvando.value = false
    }
  }
)

// Contas podem chegar depois da abertura (busca assíncrona na página)
watch(
  () => props.contas,
  (lista) => {
    if (semContaPredefinida.value && !contaSelecionada.value && lista?.length) {
      contaSelecionada.value = lista[0].conta
    }
  },
  { immediate: true }
)

const delta = computed(() => {
  const bruto = novoSaldo.value
  if (bruto === '' || bruto === null || bruto === undefined) return null
  const alvo = Number(bruto)
  if (Number.isNaN(alvo)) return null
  return Number((alvo - saldoDaConta.value).toFixed(2))
})

const descricao = computed(() => {
  if (delta.value === null) return ''
  const alvo = Number(novoSaldo.value)
  return `Ajuste de saldo (${alvo.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`
})

const dataChave = computed(() => props.orcamentoMesAtual || primeiroDiaDoMes())

const fechar = () => {
  if (salvando.value) return
  emit('close')
}

const salvar = async () => {
  erro.value = null

  if (!contaSelecionada.value) {
    erro.value = 'Selecione a conta que será ajustada.'
    return
  }

  if (delta.value === null) {
    erro.value = 'Informe o novo saldo da conta.'
    return
  }

  if (delta.value === 0) {
    erro.value = `O saldo de ${contaSelecionada.value} já é ${formatarMoeda(saldoDaConta.value)}. Nenhum ajuste é necessário.`
    return
  }

  salvando.value = true

  try {
    await appendEntry({
      data: agoraDataHora(),
      conta: contaSelecionada.value,
      valor: delta.value,
      descricao: descricao.value,
      categoria: CATEGORIA_AJUSTE,
      orcamento: dataChave.value,
    })

    emit('saved')
    emit('close')
  } catch (error) {
    console.error('[BalanceAdjust] Erro ao salvar o ajuste:', error)
    erro.value = error instanceof Error ? error.message : 'Erro desconhecido'
  } finally {
    salvando.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div v-if="show" class="modal" @click.self="fechar">
      <div class="modal__content">
        <button class="modal__close" aria-label="Fechar" @click="fechar">×</button>
        <h3 class="modal__title">{{ showTabs ? 'Novo lançamento' : 'Ajuste de saldo' }}</h3>
        <EntryTypeTabs v-if="showTabs" active="balance" @select="(t) => emit('select-type', t)" />

        <div class="modal__current">
          <span>Saldo atual de {{ contaSelecionada || '—' }}</span>
          <strong>{{ formatarMoeda(saldoDaConta) }}</strong>
        </div>

        <form class="modal__form" @submit.prevent="salvar">
          <div v-if="semContaPredefinida" class="form-group">
            <label for="balanceAdjustConta">Conta</label>
            <select id="balanceAdjustConta" v-model="contaSelecionada" class="form-control">
              <option v-for="item in contas || []" :key="item.conta" :value="item.conta">
                {{ item.conta }}
              </option>
            </select>
          </div>

          <div class="form-group">
            <label for="balanceAdjustTarget">Novo saldo</label>
            <input
              id="balanceAdjustTarget"
              v-model="novoSaldo"
              type="number"
              class="form-control"
              step="0.01"
              placeholder="-4000"
            />
          </div>

          <div v-if="delta !== null" class="modal__preview">
            <div class="modal__preview-line">
              <span>Novo saldo</span>
              <strong>{{ formatarMoeda(Number(novoSaldo)) }}</strong>
            </div>
            <div class="modal__preview-line">
              <span>Valor do lançamento</span>
              <strong :class="delta < 0 ? 'is-negative' : 'is-positive'">
                {{ formatarMoeda(delta) }}
              </strong>
            </div>
            <div class="modal__preview-line">
              <span>Descrição</span>
              <strong>{{ descricao }}</strong>
            </div>
            <div class="modal__preview-line">
              <span>Categoria</span>
              <strong>{{ CATEGORIA_AJUSTE }}</strong>
            </div>
          </div>

          <p v-if="erro" class="modal__feedback modal__feedback--error">{{ erro }}</p>

          <div class="modal__actions">
            <button type="button" class="modal__button" :disabled="salvando" @click="fechar">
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
  background: var(--color-card-background);
  padding: 1.5rem;
  border-radius: 8px;
  max-width: 480px;
  width: 100%;
  position: relative;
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

.modal__current {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 0.5rem;
  padding: 0.6rem 0.8rem;
  border-radius: 6px;
  background: var(--color-background-light);
  border: 1px solid var(--color-border);
  font-size: 0.85rem;
  color: var(--color-text-light);
  margin-bottom: 1rem;
}

.modal__current strong {
  color: var(--color-text-dark);
  font-size: 0.95rem;
}

.form-group {
  margin-bottom: 0.9rem;
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}

.form-group label {
  font-size: 0.85rem;
  color: var(--color-text-light);
}

.form-control {
  padding: 0.65rem;
  border: 1px solid var(--color-border);
  border-radius: 4px;
  font-size: 1rem;
  width: 100%;
  box-sizing: border-box;
  background: var(--color-card-background);
  color: var(--color-text-dark);
}

.modal__preview {
  border: 1px solid var(--color-border);
  border-radius: 6px;
  padding: 0.75rem;
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.modal__preview-line {
  display: flex;
  justify-content: space-between;
  gap: 0.75rem;
  font-size: 0.85rem;
  color: var(--color-text-light);
}

.modal__preview-line strong {
  color: var(--color-text-dark);
  text-align: right;
}

.is-negative {
  color: var(--color-accent);
}

.is-positive {
  color: var(--color-secondary);
}

.modal__feedback {
  font-size: 0.85rem;
  margin-top: 0.75rem;
}

.modal__feedback--error {
  color: var(--color-accent);
}

.modal__actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  margin-top: 1rem;
}

.modal__button {
  padding: 0.6rem 1rem;
  border-radius: 4px;
  border: 1px solid var(--color-border);
  background: var(--color-card-background);
  color: var(--color-text-dark);
  font-size: 0.9rem;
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
