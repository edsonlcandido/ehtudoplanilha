<script setup lang="ts">
/**
 * Resumo dos filtros aplicados (pills + total).
 *
 * Aparece só quando há filtro ativo. Os pills (rótulo + valor) e os totais
 * vêm PRONTOS do backend (`filtros.ativos` e `resumo`) — aqui não existe
 * nenhuma regra de cálculo.
 */
import { computed } from 'vue'
import type { FiltroAtivo, ResumoTotais } from '../../types/dashboard'
import { formatarMoeda } from '../../utils/format'

const props = defineProps<{
  resumo: ResumoTotais
  ativos: FiltroAtivo[]
}>()

const saldoClass = computed(() => {
  if (props.resumo.saldo > 0) return 'summary__total-value--positive'
  if (props.resumo.saldo < 0) return 'summary__total-value--negative'
  return 'summary__total-value--neutral'
})

const countLabel = computed(() =>
  props.resumo.count === 1 ? 'lançamento' : 'lançamentos'
)
</script>

<template>
  <!-- Aparece só quando há filtro ativo (como no app web) -->
  <section
    v-if="ativos.length > 0 && resumo && resumo.count > 0"
    class="summary"
    aria-label="Resumo dos filtros aplicados"
  >
    <h2 class="summary__title">📊 Filtros aplicados</h2>

    <div v-if="ativos.length > 0" class="summary__filters">
      <span v-for="filtro in ativos" :key="`${filtro.tipo}-${filtro.valor}`" class="summary__pill">
        {{ filtro.rotulo }}: <strong>{{ filtro.valor }}</strong>
      </span>
    </div>

    <div class="summary__totals">
      <div class="summary__total">
        <span class="summary__total-label">Total</span>
        <span class="summary__total-value" :class="saldoClass">{{ formatarMoeda(resumo.saldo) }}</span>
        <span class="summary__total-count">{{ resumo.count }} {{ countLabel }}</span>
      </div>
    </div>
  </section>
</template>

<style scoped>
.summary {
  background: var(--color-card-background);
  border: 1px solid var(--color-border);
  border-left: 4px solid var(--color-primary);
  border-radius: 8px;
  padding: 1rem;
  margin-bottom: 1rem;
}

.summary__title {
  margin: 0 0 0.6rem 0;
  font-size: 1rem;
  font-weight: 600;
}

.summary__filters {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  margin-bottom: 0.75rem;
}

.summary__pill {
  display: inline-block;
  padding: 0.2rem 0.5rem;
  border-radius: 999px;
  background: rgba(59, 130, 246, 0.1);
  border: 1px solid rgba(59, 130, 246, 0.25);
  color: var(--color-text-dark);
  font-size: 0.75rem;
}

.summary__totals {
  display: flex;
}

.summary__total {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}

.summary__total-label {
  font-size: 0.75rem;
  color: var(--color-text-light);
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

.summary__total-value {
  font-size: 1.25rem;
  font-weight: 700;
}

.summary__total-value--positive {
  color: var(--color-secondary);
}

.summary__total-value--negative {
  color: var(--color-accent);
}

.summary__total-value--neutral {
  color: var(--color-text-dark);
}

.summary__total-count {
  font-size: 0.8rem;
  color: var(--color-text-light);
}
</style>
