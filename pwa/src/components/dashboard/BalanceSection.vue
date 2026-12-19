<script setup lang="ts">
/**
 * Seção "Saldo e contas" do dashboard.
 *
 * O SALDO TOTAL é a soma das contas que o backend marcou como
 * `excluidoDoTotal: false` — a única conta fora do total é o CARTÃO DE
 * CRÉDITO (o saldo de um cartão é DÍVIDA, não dinheiro na conta). A regra é
 * do servidor; aqui só obedece.
 *
 * O card do cartão de crédito mostra as FATURAS do período no lugar do saldo
 * (as faturas chegam prontas em `account.faturas`).
 */
import { ref, computed } from 'vue'
import type { AccountSummary } from '../../types/dashboard'
import { formatarMoeda } from '../../services/dashboard'

const props = defineProps<{
  accounts: AccountSummary[]
  loading?: boolean
}>()

const emit = defineEmits<{
  (e: 'adjust', conta: string): void
}>()

/** Os cards de conta começam escondidos (como no app web). */
const mostrarContas = ref(false)

const saldoTotal = computed(() =>
  props.accounts
    .filter((item) => !item.excluidoDoTotal)
    .reduce((acc, item) => acc + item.total, 0)
)

const toggleContas = () => {
  mostrarContas.value = !mostrarContas.value
}
</script>

<template>
  <section class="balance">
    <div class="balance__aggregates" :class="{ loading }">
      <h3 class="balance__saldo-title">
        <span class="balance__saldo">{{ formatarMoeda(saldoTotal) }}</span>
      </h3>

      <button class="balance__toggle" type="button" @click="toggleContas">
        {{ mostrarContas ? '🙈 Ocultar contas' : '👁️ Mostrar contas' }}
      </button>

      <div v-if="mostrarContas" class="balance__cards">
        <p v-if="accounts.length === 0" class="balance__empty">
          Nenhuma conta encontrada nos lançamentos.
        </p>

        <div
          v-for="conta in accounts"
          :key="conta.conta"
          class="balance__card"
          :class="{ 'balance__card--cartao': conta.isCartao }"
        >
          <template v-if="conta.isCartao">
            <div class="balance__card-info">
              <span class="balance__card-icon">💳</span>
              <span class="balance__card-title">{{ conta.conta }}</span>
            </div>

            <div class="balance__faturas">
              <span v-if="(conta.faturas || []).length === 0" class="balance__faturas__vazio">
                {{ conta.semFechamento ? 'Sem dia de fechamento configurado' : 'Nenhuma fatura no período' }}
              </span>
              <div
                v-for="fatura in conta.faturas || []"
                :key="fatura.dataLabel"
                class="balance__fatura"
              >
                <span class="balance__fatura__data">fatura {{ fatura.dataLabel }}</span>
                <span class="balance__fatura__valor">{{ formatarMoeda(fatura.total) }}</span>
              </div>
            </div>
          </template>

          <template v-else>
            <div class="balance__card-info">
              <span class="balance__card-icon"></span>
              <span class="balance__card-title">{{ conta.conta }}</span>
              <span class="balance__card-value">{{ formatarMoeda(conta.total) }}</span>
            </div>

            <button
              type="button"
              class="balance__card-adjust"
              :title="`Ajustar saldo de ${conta.conta}`"
              :aria-label="`Ajustar saldo de ${conta.conta}`"
              @click="emit('adjust', conta.conta)"
            >
              ⚖️
            </button>
          </template>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.balance {
  width: 100%;
  margin-bottom: 1.5rem;
}

.balance__aggregates {
  padding: 1rem;
  border-radius: 8px;
  background: var(--color-card-background);
  border: 1px solid var(--color-border);
  box-sizing: border-box;
}

.balance__saldo-title {
  margin: 0;
}

.balance__saldo {
  font-size: 1.75rem;
  font-weight: 700;
  color: var(--color-text-dark);
}

.balance__toggle {
  background: transparent;
  border: none;
  color: inherit;
  cursor: pointer;
  font-size: 0.875rem;
  padding: 0.25rem 0;
  margin: 0.5rem 0;
}

.balance__toggle:hover {
  opacity: 0.7;
}

.balance__cards {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  margin-top: 0.5rem;
}

.balance__empty {
  font-size: 0.875rem;
  color: var(--color-text-light);
  margin: 0;
}

.balance__card {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.6rem 0.8rem;
  border-radius: 6px;
  background: var(--color-background-light);
  border: 1px solid var(--color-border);
  box-sizing: border-box;
  position: relative;
}

.balance__card--cartao {
  flex-direction: column;
  align-items: stretch;
  gap: 0.4rem;
  border: 2px solid rgba(59, 130, 246, 0.35);
  background: rgba(59, 130, 246, 0.04);
}

.balance__card-info {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  width: 100%;
}

.balance__card--cartao .balance__card-info {
  justify-content: flex-start;
}

.balance__card-icon {
  width: 1.3rem;
  height: 1.3rem;
  font-size: 1.3rem;
  flex-shrink: 0;
  line-height: 1.3rem;
}

.balance__card-title {
  font-size: 0.9rem;
  color: var(--color-text-light);
  text-align: left;
}

.balance__card-value {
  font-weight: 700;
  color: var(--color-text-dark);
  text-align: right;
  margin-left: auto;
}

.balance__faturas {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
}

.balance__fatura {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
  font-size: 0.85rem;
}

.balance__fatura__data {
  color: var(--color-text-light);
}

.balance__fatura__valor {
  font-weight: 600;
  color: var(--color-text-dark);
  white-space: nowrap;
}

.balance__faturas__vazio {
  font-size: 0.8rem;
  color: var(--color-text-light);
}

.balance__card-adjust {
  flex-shrink: 0;
  margin-left: 0.5rem;
  width: 1.9rem;
  height: 1.9rem;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: var(--color-card-background);
  color: var(--color-text-dark);
  cursor: pointer;
  font-size: 0.95rem;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.balance__card-adjust:hover {
  background: var(--color-background-light);
  border-color: var(--color-primary);
}
</style>
