<script setup lang="ts">
/**
 * Modal de adicionar/editar conta.
 *
 * Campos (mesmos do app web):
 * - nome (obrigatório);
 * - tipo: Conta ou Cartão de crédito;
 * - só no CARTÃO: dia de fechamento, dia de vencimento e limite;
 * - "Saldo inicial": só na CRIAÇÃO (é um LANÇAMENTO na planilha, não um
 *   campo do registro — reenviar na edição criaria lançamentos repetidos).
 *
 * A validação fica na PÁGINA (que conhece a lista inteira); o modal só
 * exibe o erro recebido.
 */
import { ref, computed, watch } from 'vue'
import type { Conta } from '../../types/contas'

const props = defineProps<{
  show: boolean
  /** null = nova conta. */
  conta: Conta | null
  erro: string | null
  salvando?: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'save', payload: {
    conta: string
    tipo: 'CONTA' | 'CARTAO'
    diaFechamento: number | null
    diaVencimento: number | null
    limite: number
    saldoInicial: number | null
  }): void
}>()

const nome = ref('')
const tipo = ref<'CONTA' | 'CARTAO'>('CONTA')
const diaFechamento = ref<string | number>('')
const diaVencimento = ref<string | number>('')
const limite = ref<string | number>('')
const saldoInicial = ref<string | number>('')

const titulo = computed(() => (props.conta ? 'Editar Conta' : 'Nova Conta'))
const ehCartao = computed(() => tipo.value === 'CARTAO')
/** O saldo inicial só aparece na criação (ver comentário do topo). */
const mostraSaldoInicial = computed(() => props.conta === null)

watch(
  () => props.show,
  (visivel) => {
    if (!visivel) return

    nome.value = props.conta?.conta || ''
    tipo.value = props.conta?.tipo === 'CARTAO' ? 'CARTAO' : 'CONTA'
    diaFechamento.value = props.conta?.diaFechamento ? String(props.conta.diaFechamento) : ''
    diaVencimento.value = props.conta?.diaVencimento ? String(props.conta.diaVencimento) : ''
    limite.value = props.conta && props.conta.limite > 0 ? String(props.conta.limite) : ''
    saldoInicial.value = ''
  },
  { immediate: true }
)

/**
 * Converte o valor do campo pra texto.
 *
 * ⚠️ `v-model` em `<input type="number">` entrega **number** pro estado (o
 * Vue aplica o modificador `.number` implícito) — por isso os campos
 * numéricos não podem ser tratados como string direto.
 */
const paraTexto = (raw: string | number): string =>
  raw === null || raw === undefined ? '' : String(raw)

/** Converte um dia digitado (1–31) — null quando vazio/inválido. */
const parseDia = (raw: string | number): number | null => {
  const texto = paraTexto(raw).trim()
  if (!texto) return null

  const n = Number(texto)
  if (!Number.isFinite(n)) return null

  const dia = Math.round(n)
  if (dia < 1 || dia > 31) return null

  return dia
}

/** Converte um número aceitando vírgula decimal ("1500,50"). */
const parseNumero = (raw: string | number): number | null => {
  const texto = paraTexto(raw).trim()
  if (!texto) return null

  const n = Number(texto.replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

const salvar = () => {
  emit('save', {
    conta: nome.value,
    tipo: tipo.value,
    diaFechamento: parseDia(diaFechamento.value),
    diaVencimento: parseDia(diaVencimento.value),
    limite: parseNumero(limite.value) ?? 0,
    saldoInicial: mostraSaldoInicial.value ? parseNumero(saldoInicial.value) : null,
  })
}
</script>

<template>
  <Teleport to="body">
    <div v-if="show" class="modal" @click.self="emit('close')">
      <div class="modal__content">
        <button class="modal__close" aria-label="Fechar" @click="emit('close')">×</button>
        <h3 class="modal__title">{{ titulo }}</h3>

        <form class="modal__form" @submit.prevent="salvar">
          <div class="field">
            <label for="contaNome">Nome da Conta *</label>
            <input
              id="contaNome"
              v-model="nome"
              type="text"
              class="control"
              placeholder="Ex: Nubank, Cartão Principal..."
              autocomplete="off"
            />
          </div>

          <div class="field">
            <label for="contaTipo">Tipo</label>
            <select id="contaTipo" v-model="tipo" class="control">
              <option value="CONTA">Conta</option>
              <option value="CARTAO">💳 Cartão de crédito</option>
            </select>
          </div>

          <template v-if="ehCartao">
            <div class="field">
              <label for="contaFechamento">Dia de fechamento</label>
              <input
                id="contaFechamento"
                v-model="diaFechamento"
                type="number"
                class="control"
                min="1"
                max="31"
                step="1"
                placeholder="25"
              />
              <span class="field__hint">Dia do mês em que a fatura fecha (1–31).</span>
            </div>

            <div class="field">
              <label for="contaVencimento">Dia de vencimento</label>
              <input
                id="contaVencimento"
                v-model="diaVencimento"
                type="number"
                class="control"
                min="1"
                max="31"
                step="1"
                placeholder="5"
              />
              <span class="field__hint">Dia do mês em que a fatura vence (1–31).</span>
            </div>

            <div class="field">
              <label for="contaLimite">Limite do cartão</label>
              <input
                id="contaLimite"
                v-model="limite"
                type="number"
                class="control"
                min="0"
                step="0.01"
                placeholder="5000"
              />
            </div>
          </template>

          <div v-if="mostraSaldoInicial" class="field">
            <label for="contaSaldoInicial">Saldo inicial</label>
            <input
              id="contaSaldoInicial"
              v-model="saldoInicial"
              type="number"
              class="control"
              step="0.01"
              placeholder="1500"
            />
            <span class="field__hint">
              Opcional. Vira um lançamento “Saldo inicial” na planilha.
            </span>
          </div>

          <p v-if="props.erro" class="modal__feedback">{{ props.erro }}</p>

          <div class="modal__actions">
            <button type="button" class="modal__button" :disabled="props.salvando" @click="emit('close')">
              Cancelar
            </button>
            <button type="submit" class="modal__button modal__button--primary" :disabled="props.salvando">
              {{ props.salvando ? 'Salvando...' : 'Salvar' }}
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
