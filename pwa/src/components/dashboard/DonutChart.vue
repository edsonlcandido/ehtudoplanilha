<script setup lang="ts">
/**
 * Gráfico de rosca (donut) — "Gastos por tipo".
 *
 * As fatias (tipo, valor e percentual) são calculadas no BACKEND
 * (`/get-dashboard-details` → `grafico`); aqui é só o desenho do SVG.
 */
import { computed } from 'vue'
import type { GraficoTipo } from '../../types/dashboard'
import { formatarMoeda } from '../../services/dashboard'

const props = defineProps<{
  data: GraficoTipo[]
}>()

/** Paleta (mesma do app web). */
const CORES = [
  '#FF6384',
  '#36A2EB',
  '#FFCE56',
  '#4BC0C0',
  '#9966FF',
  '#FF9F40',
  '#FF6384',
  '#C9CBCF',
  '#4BC0C0',
  '#FF9F40',
]

const cor = (index: number) => CORES[index % CORES.length]

/**
 * Geometria da rosca (mesma do app web).
 *
 * ⚠️ O raio do círculo central é `radius - strokeWidth` (55): se ele for
 * igual ao `radius` (85), o branco cobre os setores e o gráfico some.
 */
const SIZE = 200
const STROKE_WIDTH = 30
const RADIUS = (SIZE - STROKE_WIDTH) / 2
const INNER_RADIUS = RADIUS - STROKE_WIDTH
const CENTER = SIZE / 2

const totalDespesas = computed(() =>
  props.data.reduce((acc, item) => acc + item.valor, 0)
)

/** Cada fatia é um setor do círculo (começa no topo, -90°). */
const segmentos = computed(() => {
  const total = totalDespesas.value

  if (total === 0) return []

  let currentAngle = -90

  return props.data.map((item, index) => {
    const angle = (item.valor / total) * 360
    const startAngle = currentAngle
    const endAngle = currentAngle + angle
    currentAngle = endAngle

    const startRad = (startAngle * Math.PI) / 180
    const endRad = (endAngle * Math.PI) / 180

    const x1 = CENTER + RADIUS * Math.cos(startRad)
    const y1 = CENTER + RADIUS * Math.sin(startRad)
    const x2 = CENTER + RADIUS * Math.cos(endRad)
    const y2 = CENTER + RADIUS * Math.sin(endRad)

    const largeArcFlag = angle > 180 ? 1 : 0

    return {
      tipo: item.tipo,
      valor: item.valor,
      percentual: item.percentual,
      cor: cor(index),
      path: [
        `M ${CENTER} ${CENTER}`,
        `L ${x1} ${y1}`,
        `A ${RADIUS} ${RADIUS} 0 ${largeArcFlag} 1 ${x2} ${y2}`,
        'Z',
      ].join(' '),
    }
  })
})

const centerX = CENTER
const centerY = CENTER
const innerRadius = INNER_RADIUS
</script>

<template>
  <div class="chart">
    <h3 class="chart__title">Gastos por tipo</h3>

    <div v-if="data.length === 0" class="chart__empty">
      <p>Nenhuma despesa encontrada.</p>
      <p><small>Adicione lançamentos de despesas para visualizar o gráfico.</small></p>
    </div>

    <template v-else>
      <div class="chart__content">
        <div class="chart__donut">
          <svg viewBox="0 0 200 200" class="chart__svg">
            <path
              v-for="segmento in segmentos"
              :key="segmento.tipo"
              :d="segmento.path"
              :fill="segmento.cor"
              stroke="white"
              stroke-width="2"
              class="chart__segment"
            >
              <title>
                {{ segmento.tipo }}: {{ formatarMoeda(segmento.valor) }}
                ({{ segmento.percentual.toFixed(1) }}%)
              </title>
            </path>
            <circle :cx="centerX" :cy="centerY" :r="innerRadius" fill="white" />
          </svg>
        </div>
        <div class="chart__legend">
          <div v-for="segmento in segmentos" :key="`leg-${segmento.tipo}`" class="chart__legend-item">
            <div class="chart__legend-color" :style="{ backgroundColor: segmento.cor }"></div>
            <div class="chart__legend-content">
              <div class="chart__legend-label">{{ segmento.tipo }}</div>
              <div class="chart__legend-value">
                <span>{{ formatarMoeda(segmento.valor) }}</span>
                <span class="chart__legend-percent">{{ segmento.percentual.toFixed(1) }}%</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="chart__summary">
        <div class="chart__summary-item">
          <span>Total de Despesas:</span>
          <span>{{ formatarMoeda(totalDespesas) }}</span>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.chart {
  width: 100%;
}

.chart__title {
  margin: 0 0 0.75rem 0;
  font-size: 1rem;
  font-weight: 600;
}

.chart__empty {
  text-align: center;
  color: var(--color-text-light);
  padding: 1rem 0;
}

.chart__empty p {
  margin: 0.25rem 0;
}

.chart__content {
  display: flex;
  gap: 1rem;
  align-items: center;
  flex-wrap: wrap;
}

.chart__donut {
  flex: 0 0 auto;
}

.chart__svg {
  max-width: 200px;
  max-height: 200px;
  width: 100%;
}

.chart__legend {
  flex: 1 1 180px;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  min-width: 0;
}

.chart__legend-item {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
}

.chart__legend-color {
  width: 0.75rem;
  height: 0.75rem;
  border-radius: 2px;
  margin-top: 0.2rem;
  flex-shrink: 0;
}

.chart__legend-content {
  flex: 1;
  min-width: 0;
}

.chart__legend-label {
  font-size: 0.85rem;
  color: var(--color-text-dark);
}

.chart__legend-value {
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
  font-size: 0.8rem;
  color: var(--color-text-light);
}

.chart__legend-percent {
  font-weight: 600;
  color: var(--color-text-dark);
}

.chart__summary {
  margin-top: 0.75rem;
  padding-top: 0.5rem;
  border-top: 1px solid var(--color-border);
}

.chart__summary-item {
  display: flex;
  justify-content: space-between;
  font-size: 0.9rem;
  font-weight: 600;
}
</style>
