<script setup lang="ts">
/**
 * Transferência entre contas (rodada 5 do PWA).
 *
 * Porta de `src/components/transfer-entry-modal.ts` (app web).
 *
 * A transferência são DOIS lançamentos (categoria "Transferência"):
 *   - saída  : valor NEGATIVO na conta de origem;
 *   - entrada: valor POSITIVO na conta de destino.
 *
 * A NOTA entra na descrição das duas pernas — é ela que amarra um pagamento
 * à fatura certa (e não à mais antiga em aberto) no backend.
 *
 * ⚠️ Transferência da conta PARA ELA MESMA não faz sentido: o dinheiro não
 * sai da conta e, no cartão, NÃO quita a fatura (as pernas se anulam).
 */
import { ref, computed, watch } from 'vue'
import type { LancamentosMeta } from '../../types/dashboard'
import { appendEntry } from '../../services/lancamentos'
import { fetchContas } from '../../services/contas'
import { agoraDataHora } from '../../utils/format'
import { normalizeContaKey } from '../../utils/contas'
import EntryTypeTabs, { type EntryType } from '../lancamentos/EntryTypeTabs.vue'

const props = defineProps<{
  show: boolean
  /** opções/datas-chave calculadas pelo backend */
  meta: LancamentosMeta | null
  erro?: string | null
  salvando?: boolean
  showTabs?: boolean
  preserveOnReopen?: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'saved'): void
  (e: 'select-type', type: EntryType): void
}>()

const data = ref('')
const valor = ref<number | string>('')
const contaSaida = ref('')
const contaEntrada = ref('')
const orcamento = ref('')
const nota = ref('')
const erroLocal = ref<string | null>(null)
const salvandoLocal = ref(false)

/** Contas cadastradas na aba "Contas" (inclusive sem lançamento ainda). */
const contasDaPlanilha = ref<string[]>([])

/**
 * Sugestões de conta: as que aparecem nos lançamentos (meta.contas) mais
 * as cadastradas na aba "Contas" — mesma fonte do criar/editar.
 */
const contas = computed(() => {
  const vistas = new Set<string>()
  return [...(props.meta?.contas || []), ...contasDaPlanilha.value].filter((nome) => {
    const chave = normalizeContaKey(nome)
    if (!chave || vistas.has(chave)) return false
    vistas.add(chave)
    return true
  })
})

let jaInicializado = false
watch(
  () => props.show,
  (visivel) => {
    if (!visivel) return
    if (props.preserveOnReopen && jaInicializado) return
    jaInicializado = true

    data.value = agoraDataHora()
    valor.value = ''
    contaSaida.value = ''
    contaEntrada.value = ''
    nota.value = ''
    erroLocal.value = null
    salvandoLocal.value = false

    // A data-chave do mês corrente é a regra do backend
    // (`meta.orcamentoMesAtual`).
    orcamento.value = props.meta?.orcamentoMesAtual || ''

    if (contasDaPlanilha.value.length === 0) {
      fetchContas()
        .then((resposta) => {
          contasDaPlanilha.value = resposta.contas.map((item) => item.conta)
        })
        .catch((error) => console.warn('[TransferEntry] Não foi possível carregar as contas:', error))
    }
  },
  { immediate: true }
)

const erro = computed(() => props.erro || erroLocal.value)

const salvar = async () => {
  erroLocal.value = null

  const numero = Number(valor.value)
  if (!valor.value || !Number.isFinite(numero) || numero <= 0) {
    erroLocal.value = 'Informe um valor maior que zero.'
    return
  }
  if (!contaSaida.value.trim()) {
    erroLocal.value = 'Informe a conta de saída.'
    return
  }
  if (!contaEntrada.value.trim()) {
    erroLocal.value = 'Informe a conta de entrada.'
    return
  }
  if (!orcamento.value) {
    erroLocal.value = 'Informe o orçamento (data-chave).'
    return
  }

  const origem = contaSaida.value.trim()
  const destino = contaEntrada.value.trim()

  if (normalizeContaKey(origem) === normalizeContaKey(destino)) {
    erroLocal.value = 'A conta de origem e a de destino não podem ser a mesma — isso não move dinheiro.'
    return
  }

  salvandoLocal.value = true

  try {
    const sufixo = nota.value.trim() ? ` — ${nota.value.trim()}` : ''

    // Primeira perna: saída (negativa).
    await appendEntry({
      data: data.value,
      conta: origem,
      valor: -Math.abs(numero),
      descricao: `Transferência para ${destino}${sufixo}`,
      categoria: 'Transferência',
      orcamento: orcamento.value,
    })

    // Segunda perna: entrada (positiva).
    await appendEntry({
      data: data.value,
      conta: destino,
      valor: Math.abs(numero),
      descricao: `Transferência de ${origem}${sufixo}`,
      categoria: 'Transferência',
      orcamento: orcamento.value,
    })

    emit('saved')
    emit('close')
  } catch (err) {
    console.error('[TransferEntry] Erro ao transferir:', err)
    erroLocal.value = err instanceof Error ? err.message : 'Erro ao fazer a transferência.'
  } finally {
    salvandoLocal.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div v-if="show" class="modal" @click.self="emit('close')">
      <div class="modal__content">
        <button class="modal__close" aria-label="Fechar" @click="emit('close')">×</button>
        <h3 class="modal__title">{{ showTabs ? 'Novo lançamento' : 'Transferência entre contas' }}</h3>
        <EntryTypeTabs v-if="showTabs" active="transfer" @select="(t) => emit('select-type', t)" />

        <form class="modal__form" @submit.prevent="salvar">
          <div class="form-group">
            <label for="transferDate">Data</label>
            <input id="transferDate" v-model="data" type="datetime-local" class="form-control" />
          </div>

          <div class="form-group">
            <label for="transferValue">Valor</label>
            <input
              id="transferValue"
              v-model="valor"
              type="number"
              class="form-control"
              step="0.01"
              min="0.01"
              placeholder="0,00"
            />
          </div>

          <div class="form-group">
            <label for="transferAccountOut">Conta de saída</label>
            <input
              id="transferAccountOut"
              v-model="contaSaida"
              type="text"
              class="form-control"
              list="transferContas"
              placeholder="Ex: Conta Corrente"
              autocomplete="off"
            />
            <datalist id="transferContas">
              <option v-for="conta in contas" :key="`out-${conta}`" :value="conta"></option>
            </datalist>
          </div>

          <div class="form-group">
            <label for="transferAccountIn">Conta de entrada</label>
            <input
              id="transferAccountIn"
              v-model="contaEntrada"
              type="text"
              class="form-control"
              list="transferContas"
              placeholder="Ex: Poupança"
              autocomplete="off"
            />
          </div>

          <div class="form-group">
            <label for="transferBudget">Orçamento (data-chave)</label>
            <input id="transferBudget" v-model="orcamento" type="date" class="form-control" />
          </div>

          <div class="form-group">
            <label for="transferNote">Nota</label>
            <input
              id="transferNote"
              v-model="nota"
              type="text"
              class="form-control"
              placeholder="Ex: fatura 25/11/2026"
              autocomplete="off"
            />
            <span class="form-group__hint">A nota entra na descrição do lançamento.</span>
          </div>

          <p v-if="erro" class="modal__feedback">{{ erro }}</p>

          <div class="modal__actions">
            <button type="button" class="modal__button" :disabled="salvandoLocal" @click="emit('close')">
              Cancelar
            </button>
            <button type="submit" class="modal__button modal__button--primary" :disabled="salvandoLocal">
              {{ salvandoLocal ? 'Transferindo...' : 'Transferir' }}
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

.form-group__hint {
  font-size: 0.75rem;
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

.form-control:focus {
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
