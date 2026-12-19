<script setup lang="ts">
/**
 * Painel de filtros (bottom sheet no mobile).
 *
 * As opções (contas, categorias, orçamentos) vêm do backend, em `meta`.
 * O value do orçamento é o SERIAL da data-chave (é assim que o backend
 * identifica o orçamento); o texto é a data completa ("30/11/2026").
 */
import { ref, watch } from 'vue'
import type { LancamentosMeta } from '../../types/dashboard'

export interface FiltrosLancamentos {
  conta: string
  categoria: string
  orcamento: string
  dataInicio: string
  dataFim: string
}

const props = defineProps<{
  show: boolean
  meta: LancamentosMeta | null
  filtros: FiltrosLancamentos
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'apply', filtros: FiltrosLancamentos): void
  (e: 'clear'): void
}>()

/** Cópia local — só vira filtro de verdade no "Aplicar filtros". */
const local = ref<FiltrosLancamentos>({ ...props.filtros })

watch(
  () => props.show,
  (visivel) => {
    if (visivel) local.value = { ...props.filtros }
  }
)

const aplicar = () => {
  emit('apply', { ...local.value })
  emit('close')
}
</script>

<template>
  <Teleport to="body">
    <div v-if="show" class="panel" role="dialog" aria-label="Filtros">
      <div class="panel__overlay" @click="emit('close')"></div>

      <div class="panel__content">
        <div class="panel__header">
          <h3 class="panel__title">Filtros</h3>
          <button class="panel__close" aria-label="Fechar filtros" @click="emit('close')">✕</button>
        </div>

        <div class="panel__body">
          <div class="field">
            <label class="field__label" for="filtroConta">Conta</label>
            <select id="filtroConta" v-model="local.conta" class="field__control">
              <option value="">Todas as contas</option>
              <option v-for="conta in meta?.contas || []" :key="conta" :value="conta">
                {{ conta }}
              </option>
            </select>
          </div>

          <div class="field">
            <label class="field__label" for="filtroCategoria">Categoria</label>
            <select id="filtroCategoria" v-model="local.categoria" class="field__control">
              <option value="">Todas as categorias</option>
              <option v-for="categoria in meta?.categorias || []" :key="categoria" :value="categoria">
                {{ categoria }}
              </option>
            </select>
          </div>

          <div class="field">
            <label class="field__label" for="filtroOrcamento">Orçamento</label>
            <select id="filtroOrcamento" v-model="local.orcamento" class="field__control">
              <option value="">Todos os orçamentos</option>
              <option
                v-for="orc in meta?.orcamentos || []"
                :key="orc.serial"
                :value="String(orc.serial)"
              >
                {{ orc.label }}
              </option>
            </select>
          </div>

          <div class="field">
            <label class="field__label" for="filtroDataInicio">Data início</label>
            <input id="filtroDataInicio" v-model="local.dataInicio" type="date" class="field__control" />
            <small class="field__help">Deixe vazio para incluir todas</small>
          </div>

          <div class="field">
            <label class="field__label" for="filtroDataFim">Data fim</label>
            <input id="filtroDataFim" v-model="local.dataFim" type="date" class="field__control" />
            <small class="field__help">Deixe vazio para incluir todas</small>
          </div>
        </div>

        <div class="panel__footer">
          <button type="button" class="panel__button" @click="emit('clear')">
            Limpar filtros
          </button>
          <button type="button" class="panel__button panel__button--primary" @click="aplicar">
            Aplicar filtros
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.panel {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 10000;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

.panel__overlay {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.45);
}

.panel__content {
  position: relative;
  width: 100%;
  max-width: 520px;
  max-height: 88vh;
  background: var(--color-card-background);
  border-radius: 14px 14px 0 0;
  display: flex;
  flex-direction: column;
  box-shadow: 0 -4px 16px rgba(0, 0, 0, 0.18);
}

.panel__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1rem 1.25rem 0.75rem 1.25rem;
  border-bottom: 1px solid var(--color-border);
}

.panel__title {
  margin: 0;
  font-size: 1.1rem;
}

.panel__close {
  background: none;
  border: none;
  font-size: 1.4rem;
  line-height: 1;
  color: var(--color-text-light);
  width: 2rem;
  height: 2rem;
}

.panel__body {
  padding: 1rem 1.25rem;
  overflow-y: auto;
}

.field {
  margin-bottom: 0.9rem;
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}

.field__label {
  font-size: 0.85rem;
  color: var(--color-text-light);
}

.field__control {
  padding: 0.65rem;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  font-size: 1rem;
  width: 100%;
  box-sizing: border-box;
  background: var(--color-card-background);
  color: var(--color-text-dark);
}

.field__control:focus {
  outline: none;
  border-color: var(--color-primary);
}

.field__help {
  font-size: 0.75rem;
  color: var(--color-text-light);
}

.panel__footer {
  display: flex;
  gap: 0.5rem;
  padding: 0.85rem 1.25rem 1.25rem 1.25rem;
  border-top: 1px solid var(--color-border);
}

.panel__button {
  flex: 1;
  padding: 0.7rem 1rem;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: var(--color-card-background);
  color: var(--color-text-dark);
  font-size: 0.95rem;
}

.panel__button--primary {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: #fff;
}
</style>
