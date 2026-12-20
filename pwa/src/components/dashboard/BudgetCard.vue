<script setup lang="ts">
/**
 * Card de um orçamento (data-chave) no dashboard.
 *
 * O orçamento É a data: cada data-chave é um orçamento (duas datas no mesmo
 * mês são DOIS orçamentos — um card cada).
 *
 * - Card SELECIONADO (o que está no intervalo do dashboard, ou o que o
 *   usuário escolheu): mostra o valor, o botão de detalhes (receitas/
 *   despesas) e o ✕ que tira o orçamento da seleção.
 * - Card NÃO selecionado: mostra só a data e o valor fica oculto; clicar
 *   nele adiciona o orçamento à seleção (e o gráfico/top 10 são recalculados
 *   pelo backend).
 */
import { ref } from 'vue'
import type { BudgetSummary } from '../../types/dashboard'
import { formatarMoeda } from '../../services/dashboard'

const props = defineProps<{
  budget: BudgetSummary
  selected: boolean
}>()

const emit = defineEmits<{
  (e: 'toggle', serial: number): void
}>()

/** Detalhes (receitas/despesas) começam escondidos — como no app web. */
const mostrarDetalhes = ref(false)

const alternarDetalhes = () => {
  mostrarDetalhes.value = !mostrarDetalhes.value
}
</script>

<template>
  <div
    v-if="selected"
    class="card"
    :class="budget.sum >= 0 ? 'card--incomes' : 'card--expenses'"
  >
    <button
      type="button"
      class="card__close"
      :aria-label="`Fechar cartão ${budget.label}`"
      @click="emit('toggle', props.budget.serial)"
    >
      ✕
    </button>

    <div class="card__header">
      <h3 class="card__title">{{ budget.label }}</h3>
    </div>

    <div class="card__value">{{ formatarMoeda(budget.sum) }}</div>

    <div class="card__actions">
      <button
        type="button"
        class="card__toggle"
        :aria-expanded="mostrarDetalhes"
        @click="alternarDetalhes"
      >
        {{ mostrarDetalhes ? 'Ocultar detalhes' : 'Mostrar detalhes' }}
      </button>
    </div>

    <div v-if="mostrarDetalhes" class="card__details">
      <div class="card__detail">Receitas: {{ formatarMoeda(budget.incomes) }}</div>
      <div class="card__detail">Despesas: {{ formatarMoeda(budget.expenses) }}</div>
    </div>
  </div>

  <button
    v-else
    type="button"
    class="card card--inactive"
    :aria-label="`Mostrar detalhes de ${budget.label}`"
    @click="emit('toggle', props.budget.serial)"
  >
    <div class="card__title">{{ budget.label }}</div>
    <div class="card__value card__value--inactive">...</div>
  </button>
</template>

<style scoped>
.card {
  position: relative;
  width: 100%;
  text-align: center;
  background: var(--color-card-background);
  padding: 0.75rem 1.5rem;
  border-radius: 8px;
  border: 1px solid var(--color-border);
  border-left: 4px solid;
  margin: 1rem 0;
  box-sizing: border-box;
}

.card--incomes {
  border-left-color: var(--color-secondary);
}

.card--expenses {
  border-left-color: var(--color-accent);
}

.card--inactive {
  border-left-color: var(--color-border);
  opacity: 0.75;
  cursor: pointer;
}

.card--inactive:hover {
  opacity: 1;
  border-left-color: var(--color-primary);
}

.card__header {
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 0.5rem;
}

.card__title {
  font-size: 1.25rem;
  margin: 0;
}

.card__value {
  margin-bottom: 0.25rem;
  font-size: 1.5rem;
  font-weight: 700;
}

.card__value--inactive {
  color: var(--color-text-light);
}

.card__actions {
  text-align: right;
  margin-top: 0.25rem;
}

.card__toggle {
  font-size: 0.8rem;
  padding: 0.15rem 0.5rem;
  color: var(--color-primary);
}

.card__details {
  margin-top: 0.25rem;
}

.card__detail {
  font-size: 0.85rem;
  margin-bottom: 0.1rem;
}

.card__close {
  position: absolute;
  top: 0.5rem;
  right: 0.5rem;
  cursor: pointer;
  font-size: 1rem;
  line-height: 1;
  width: 1.5rem;
  height: 1.5rem;
  border-radius: 50%;
  background: var(--color-background-light);
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0.7;
}

.card__close:hover {
  opacity: 1;
}
</style>
