<script setup lang="ts">
/**
 * Tela de Lançamentos dentro do PWA.
 *
 * Porta da tela `src/dashboard/lancamentos.html` (app web) para Vue.
 *
 * A página NÃO faz regra de negócio: ela monta o estado dos filtros, envia
 * pro backend e renderiza a resposta (já filtrada, ordenada e normalizada)
 * — vide `pb_hooks/_lancamentos-domain.js`.
 *
 * ⚠️ O corte da lista é do BACKEND (`limit=100`).
 */
import { ref, computed, onMounted, onUnmounted } from 'vue'
import type { CartaoData } from '../types'
import type { LancamentosMeta, SheetEntry } from '../types/dashboard'
import { fetchEntries, deleteEntry } from '../services/lancamentos'
import { hojeLocal, dataParaBr } from '../utils/format'
import EntryList from '../components/lancamentos/EntryList.vue'
import FilterPanel, { type FiltrosLancamentos } from '../components/lancamentos/FilterPanel.vue'
import GroupedSummary from '../components/lancamentos/GroupedSummary.vue'
import EditEntryModal from '../components/lancamentos/EditEntryModal.vue'
import DeleteEntryModal from '../components/lancamentos/DeleteEntryModal.vue'
import EntryModal from '../components/EntryModal.vue'
import FutureEntryModal from '../components/dashboard/FutureEntryModal.vue'
import TransferEntryModal from '../components/dashboard/TransferEntryModal.vue'
import BalanceAdjustModal from '../components/dashboard/BalanceAdjustModal.vue'
import type { EntryType } from '../components/lancamentos/EntryTypeTabs.vue'
import { fetchDashboardData } from '../services/dashboard'

// ============================================================================
// Estado
// ============================================================================

const entries = ref<SheetEntry[]>([])
const total = ref(0)
const meta = ref<LancamentosMeta | null>(null)
const resumo = ref({ receitas: 0, despesas: 0, saldo: 0, count: 0 })
const filtrosAtivos = ref<{ tipo: string; rotulo: string; valor: string }[]>([])

const busca = ref('')
const ordenarPor = ref<'original' | 'budget_date' | 'date'>('original')
const mostrarConsolidados = ref(true)
const mostrarFuturos = ref(false)

const filtros = ref<FiltrosLancamentos>({
  conta: '',
  categoria: '',
  orcamento: '',
  dataInicio: '',
  dataFim: '',
})

const carregando = ref(false)
const painelFiltrosAberto = ref(false)
const feedback = ref<{ texto: string; tipo: 'success' | 'error' } | null>(null)

/** Timer do debounce da busca. */
let buscaTimer: number | null = null

/** Marca que precisa recarregar quando a requisição em andamento terminar. */
let recarregarPendente = false

// ============================================================================
// Consulta
// ============================================================================

/**
 * Camada de tipo (consolidado/futuro) — 4 estados:
 * os dois marcados = "todos", só um = aquele, nenhum marcado = "nenhum".
 */
const tipoAtual = computed(() => {
  if (mostrarConsolidados.value && mostrarFuturos.value) return 'todos'
  if (mostrarConsolidados.value) return 'consolidado'
  if (mostrarFuturos.value) return 'futuro'
  return 'nenhum'
})

const carregar = async (fresh = false) => {
  if (carregando.value) {
    recarregarPendente = true
    return
  }

  carregando.value = true

  try {
    const resposta = await fetchEntries({
      limit: 100,
      q: busca.value.trim(),
      conta: filtros.value.conta,
      categoria: filtros.value.categoria,
      orcamento: filtros.value.orcamento,
      dataInicio: filtros.value.dataInicio,
      dataFim: filtros.value.dataFim,
      tipo: tipoAtual.value,
      sort: ordenarPor.value,
      hoje: hojeLocal(),
      fresh,
    })

    entries.value = resposta.entries || []
    total.value = resposta.total ?? entries.value.length
    meta.value = resposta.meta || meta.value
    resumo.value = resposta.resumo || resumo.value
    filtrosAtivos.value = resposta.filtros?.ativos || []
  } catch (error) {
    console.error('[Lancamentos] Erro ao carregar:', error)
    entries.value = []
    resumo.value = { receitas: 0, despesas: 0, saldo: 0, count: 0 }
    mostrarFeedback(
      'Erro ao carregar lançamentos: ' +
        (error instanceof Error ? error.message : 'erro desconhecido'),
      'error'
    )
  } finally {
    carregando.value = false

    if (recarregarPendente) {
      recarregarPendente = false
      carregar()
    }
  }
}

// ============================================================================
// Filtros e busca
// ============================================================================

const buscar = () => {
  if (buscaTimer !== null) window.clearTimeout(buscaTimer)

  buscaTimer = window.setTimeout(() => {
    carregar()
  }, 400)
}

const limparBusca = () => {
  busca.value = ''
  carregar()
}

const aplicarFiltros = (novos: FiltrosLancamentos) => {
  filtros.value = { ...novos }
  carregar()
}

const limparFiltros = () => {
  filtros.value = {
    conta: '',
    categoria: '',
    orcamento: '',
    dataInicio: '',
    dataFim: '',
  }
  painelFiltrosAberto.value = false
  carregar()
}

const mostrarFeedback = (texto: string, tipo: 'success' | 'error') => {
  feedback.value = { texto, tipo }
  window.setTimeout(() => {
    if (feedback.value?.texto === texto) feedback.value = null
  }, 4000)
}

// ============================================================================
// Ações
// ============================================================================

/** Modal de lançamento (reaproveitado do PWA) — novo ou cópia. */
const showEntryModal = ref(false)
const cartaoModal = ref<CartaoData | null>(null)
/** true quando o EntryModal foi aberto pelo FAB (com abas de tipo) */
const entryComAbas = ref(false)

/**
 * FAB: um clique abre o modal com abas de tipo no topo
 * (Receita/Despesa | Futuro | Transferência | Ajuste), igual ao app web.
 * Trocar de aba troca o formulário sem limpar o digitado; fechar e
 * reabrir pelo FAB começa uma sessão nova (fabSession remonta os forms).
 */
const tipoAtivo = ref<EntryType>('entry')
const fabAberto = ref(false)
const fabSession = ref(0)
const contasComSaldo = ref<{ conta: string; total: number }[]>([])

const trocarTipo = (tipo: EntryType) => {
  tipoAtivo.value = tipo
}

const fecharFab = () => {
  fabAberto.value = false
  showEntryModal.value = false
}

const onFabSalvo = async () => {
  fecharFab()
  await onLancamentoSalvo()
}

const dataDeAgora = () => {
  const agora = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(agora.getDate())}/${pad(agora.getMonth() + 1)}/${agora.getFullYear()} ${pad(agora.getHours())}:${pad(agora.getMinutes())}`
}

const novoLancamento = async () => {
  fabSession.value += 1
  tipoAtivo.value = 'entry'
  entryComAbas.value = true
  fabAberto.value = true
  cartaoModal.value = {
    data: dataDeAgora(),
    conta: '',
    valor: 0,
    descricao: '',
    categoria: '',
    orcamento: dataParaBr(meta.value?.orcamentoMesAtual || hojeLocal()),
    observacao: '',
  }
  showEntryModal.value = true
  // Saldos das contas pro modal de Ajuste (mesma fonte do dashboard)
  try {
    const dash = await fetchDashboardData(hojeLocal())
    contasComSaldo.value = dash.accounts || []
  } catch (error) {
    console.warn('[Lancamentos] Não foi possível carregar saldos p/ ajuste:', error)
  }
}

const copiarLancamento = (entry: SheetEntry) => {
  entryComAbas.value = false
  fabAberto.value = false
  cartaoModal.value = {
    data: dataDeAgora(),
    conta: entry.conta || '',
    valor: entry.valor || 0,
    descricao: entry.descricao || '',
    categoria: entry.categoria || '',
    orcamento: entry.orcamentoInput ? dataParaBr(entry.orcamentoInput) : dataParaBr(meta.value?.orcamentoMesAtual || hojeLocal()),
    observacao: entry.obs || '',
  }
  showEntryModal.value = true
}

const onLancamentoSalvo = async () => {
  await carregar(true)
  mostrarFeedback('Lançamento salvo com sucesso', 'success')
}

/** Edição. */
const showEditModal = ref(false)
const entryEmEdicao = ref<SheetEntry | null>(null)

const editarLancamento = (entry: SheetEntry) => {
  entryEmEdicao.value = entry
  showEditModal.value = true
}

const onEdicaoSalva = async () => {
  await carregar(true)
  mostrarFeedback('Lançamento editado com sucesso', 'success')
}

/** Exclusão. */
const showDeleteModal = ref(false)
const entryEmExclusao = ref<SheetEntry | null>(null)

const excluirLancamento = (entry: SheetEntry) => {
  entryEmExclusao.value = entry
  showDeleteModal.value = true
}

const confirmarExclusao = async () => {
  if (!entryEmExclusao.value) return

  try {
    await deleteEntry(entryEmExclusao.value.rowIndex)
    showDeleteModal.value = false
    await carregar(true)
    mostrarFeedback('Lançamento excluído com sucesso', 'success')
  } catch (error) {
    console.error('[Lancamentos] Erro ao excluir:', error)
    mostrarFeedback(
      'Erro ao excluir: ' + (error instanceof Error ? error.message : 'erro desconhecido'),
      'error'
    )
  }
}

onMounted(() => {
  carregar()
  // Saldos p/ aba Ajuste do FAB (não bloqueia a lista)
  fetchDashboardData(hojeLocal())
    .then((dash) => { contasComSaldo.value = dash.accounts || [] })
    .catch(() => {})
})

onUnmounted(() => {
  if (buscaTimer !== null) window.clearTimeout(buscaTimer)
})
</script>

<template>
  <div class="lancamentos">
    <header class="lancamentos__header">
      <h2 class="lancamentos__title">Lançamentos</h2>
      <p class="lancamentos__description">
        Visualize e gerencie todos os seus lançamentos financeiros.
      </p>

      <button class="lancamentos__refresh" type="button" :disabled="carregando" @click="carregar(true)">
        {{ carregando ? '⏳ Carregando...' : '🔄 Atualizar' }}
      </button>
    </header>

    <p v-if="feedback" class="lancamentos__feedback" :class="`lancamentos__feedback--${feedback.tipo}`">
      {{ feedback.texto }}
    </p>

    <!-- Busca -->
    <div class="search">
      <div class="search__wrapper">
        <input
          v-model="busca"
          type="text"
          class="search__input"
          placeholder="Pesquisar por data, valor, descrição, categoria ou conta..."
          autocomplete="off"
          @input="buscar"
        />
        <button
          v-if="busca"
          class="search__clear"
          title="Limpar pesquisa"
          aria-label="Limpar pesquisa"
          @click="limparBusca"
        >
          ✕
        </button>
      </div>
      <p v-if="busca" class="search__count">{{ total }} resultado(s) encontrado(s)</p>
    </div>

    <!-- Ordenação e camada de tipo -->
    <div class="controls">
      <div class="controls__row">
        <label class="controls__label" for="ordenarPor">Ordenar por:</label>
        <select id="ordenarPor" v-model="ordenarPor" class="controls__select" @change="carregar()">
          <option value="original">Linhas da Planilha</option>
          <option value="budget_date">Orçamento &gt; Data</option>
          <option value="date">Data</option>
        </select>
      </div>

      <label class="controls__check">
        <input v-model="mostrarConsolidados" type="checkbox" @change="carregar()" />
        <span>Mostrar lançamentos consolidados</span>
      </label>

      <label class="controls__check">
        <input v-model="mostrarFuturos" type="checkbox" @change="carregar()" />
        <span>Mostrar lançamentos futuros</span>
      </label>
    </div>

    <!-- Resumo dos filtros (só aparece com filtro ativo) -->
    <GroupedSummary :resumo="resumo" :ativos="filtrosAtivos" />

    <!-- Lista -->
    <div v-if="carregando && entries.length === 0" class="loading">
      <div class="loading__spinner"></div>
      <p>Carregando lançamentos...</p>
    </div>

    <EntryList
      :entries="entries"
      @edit="editarLancamento"
      @copy="copiarLancamento"
      @delete="excluirLancamento"
    />

    <!-- FABs (acima da bottom nav do PWA) -->
    <button
      class="fab fab--filter"
      type="button"
      aria-label="Filtrar lançamentos"
      title="Filtrar lançamentos"
      @click="painelFiltrosAberto = true"
    >
      🔽
    </button>

    <button
      class="fab"
      type="button"
      aria-label="Adicionar lançamento"
      title="Adicionar lançamento"
      @click="novoLancamento"
    >
      +
    </button>

    <FilterPanel
      :show="painelFiltrosAberto"
      :meta="meta"
      :filtros="filtros"
      @close="painelFiltrosAberto = false"
      @apply="aplicarFiltros"
      @clear="limparFiltros"
    />

    <EditEntryModal
      :show="showEditModal"
      :entry="entryEmEdicao"
      :categorias="meta?.categorias || []"
      :contas="meta?.contas || []"
      @close="showEditModal = false"
      @saved="onEdicaoSalva"
    />

    <DeleteEntryModal
      :show="showDeleteModal"
      :entry="entryEmExclusao"
      @close="showDeleteModal = false"
      @confirmed="confirmarExclusao"
    />

    <!-- Modal do FAB com abas de tipo (sessão nova a cada clique no +) -->
    <div :key="fabSession">
      <EntryModal
        :show="fabAberto && tipoAtivo === 'entry' || (!fabAberto && showEntryModal)"
        :cartao="cartaoModal"
        :contas="meta?.contas || []"
        :categorias="meta?.categorias || []"
        :show-tabs="entryComAbas"
        @close="fecharFab"
        @save="onFabSalvo"
        @select-type="trocarTipo"
      />
      <FutureEntryModal
        :show="fabAberto && tipoAtivo === 'future'"
        :meta="meta"
        show-tabs
        preserve-on-reopen
        @close="fecharFab"
        @saved="onFabSalvo"
        @select-type="trocarTipo"
      />
      <TransferEntryModal
        :show="fabAberto && tipoAtivo === 'transfer'"
        :meta="meta"
        show-tabs
        preserve-on-reopen
        @close="fecharFab"
        @saved="onFabSalvo"
        @select-type="trocarTipo"
      />
      <BalanceAdjustModal
        :show="fabAberto && tipoAtivo === 'balance'"
        conta=""
        :saldo-atual="0"
        :orcamento-mes-atual="meta?.orcamentoMesAtual || ''"
        :contas="contasComSaldo"
        show-tabs
        preserve-on-reopen
        @close="fecharFab"
        @saved="onFabSalvo"
        @select-type="trocarTipo"
      />
    </div>
  </div>
</template>

<style scoped>
.lancamentos {
  padding: 1rem 1rem 160px 1rem;
  max-width: 900px;
  margin: 0 auto;
  box-sizing: border-box;
}

.lancamentos__header {
  margin-bottom: 1rem;
}

.lancamentos__title {
  font-size: 1.5rem;
  margin: 0 0 0.25rem 0;
}

.lancamentos__description {
  margin: 0 0 0.75rem 0;
  color: var(--color-text-light);
  font-size: 0.95rem;
}

.lancamentos__refresh {
  padding: 0.5rem 1rem;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: var(--color-card-background);
  color: var(--color-text-dark);
  font-size: 0.9rem;
}

.lancamentos__refresh:disabled {
  opacity: 0.6;
}

.lancamentos__feedback {
  border-radius: 6px;
  padding: 0.65rem 0.9rem;
  font-size: 0.85rem;
  margin: 0 0 0.75rem 0;
}

.lancamentos__feedback--success {
  background: rgba(16, 185, 129, 0.1);
  border: 1px solid rgba(16, 185, 129, 0.3);
  color: #047857;
}

.lancamentos__feedback--error {
  background: rgba(239, 68, 68, 0.1);
  border: 1px solid rgba(239, 68, 68, 0.3);
  color: #b91c1c;
}

/* Busca */
.search {
  margin-bottom: 0.75rem;
}

.search__wrapper {
  position: relative;
  display: flex;
  align-items: center;
}

.search__input {
  padding: 0.7rem 2.2rem 0.7rem 0.9rem;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  font-size: 1rem;
  width: 100%;
  box-sizing: border-box;
  background: var(--color-card-background);
  color: var(--color-text-dark);
}

.search__input:focus {
  outline: none;
  border-color: var(--color-primary);
}

.search__clear {
  position: absolute;
  right: 0.5rem;
  width: 1.6rem;
  height: 1.6rem;
  border-radius: 50%;
  border: none;
  background: var(--color-background-light);
  color: var(--color-text-light);
  font-size: 0.8rem;
}

.search__count {
  margin: 0.35rem 0 0 0;
  font-size: 0.8rem;
  color: var(--color-text-light);
}

/* Controles */
.controls {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  margin-bottom: 1rem;
}

.controls__row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.controls__label {
  font-size: 0.85rem;
  color: var(--color-text-light);
  white-space: nowrap;
}

.controls__select {
  flex: 1;
  padding: 0.55rem;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  font-size: 0.9rem;
  background: var(--color-card-background);
  color: var(--color-text-dark);
}

.controls__check {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.9rem;
  color: var(--color-text-dark);
}

/* Loading */
.loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 2rem 0;
  color: var(--color-text-light);
}

.loading__spinner {
  width: 34px;
  height: 34px;
  border: 4px solid rgba(0, 0, 0, 0.1);
  border-radius: 50%;
  border-top-color: var(--color-primary);
  animation: lancamentos-spin 1s linear infinite;
  margin-bottom: 0.6rem;
}

@keyframes lancamentos-spin {
  to {
    transform: rotate(360deg);
  }
}

/* FABs */
.fab {
  position: fixed;
  right: 1.25rem;
  bottom: 90px;
  width: 3.5rem;
  height: 3.5rem;
  border-radius: 50%;
  background: var(--color-primary);
  color: #fff;
  font-size: 1.75rem;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 4px 10px rgba(59, 130, 246, 0.35);
  z-index: 900;
}

.fab--filter {
  bottom: 152px;
  background: var(--color-card-background);
  color: var(--color-text-dark);
  border: 1px solid var(--color-border);
  font-size: 1.2rem;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
}
</style>
