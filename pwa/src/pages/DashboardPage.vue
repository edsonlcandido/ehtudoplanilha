<script setup lang="ts">
/**
 * Tela do Dashboard dentro do PWA (rodada 1 da migração).
 *
 * Porta da tela `src/dashboard/index.html` (app web) para um componente Vue.
 * As REGRAS continuam no backend — aqui é só estado de tela e renderização:
 *   - `/get-dashboard-data`     → cards de orçamento, contas, saldos, meta
 *   - `/get-dashboard-details`  → top 10 categorias, gráfico por tipo,
 *                                 lançamentos por categoria
 *
 * O FAB abre direto o modal "Novo lançamento" com abas de tipo no topo
 * (receita/despesa, futuro, transferência e ajuste) — igual à página de
 * Lançamentos do PWA e ao app web.
 */
import { ref, computed, onMounted } from 'vue'
import type { CartaoData } from '../types'
import type { DashboardData, DashboardDetails } from '../types/dashboard'
import {
  fetchDashboardData,
  fetchDashboardDetails,
  hojeLocal,
  dataParaBr,
} from '../services/dashboard'
import BalanceSection from '../components/dashboard/BalanceSection.vue'
import BudgetCard from '../components/dashboard/BudgetCard.vue'
import DonutChart from '../components/dashboard/DonutChart.vue'
import TopCategories from '../components/dashboard/TopCategories.vue'
import CustomCardsSection from '../components/dashboard/CustomCardsSection.vue'
import BalanceAdjustModal from '../components/dashboard/BalanceAdjustModal.vue'
import FabMenu from '../components/dashboard/FabMenu.vue'
import type { EntryType } from '../components/lancamentos/EntryTypeTabs.vue'
import FutureEntryModal from '../components/dashboard/FutureEntryModal.vue'
import TransferEntryModal from '../components/dashboard/TransferEntryModal.vue'
import EntryModal from '../components/EntryModal.vue'

const isLoading = ref(true)
const carregando = ref(false)
const erro = ref<string | null>(null)

const data = ref<DashboardData | null>(null)
const details = ref<DashboardDetails | null>(null)

/** Orçamentos (data-chaves) que entram no cálculo do gráfico/top 10. */
const selectedBudgets = ref<number[]>([])

/** Ref da seção de cards personalizados (para recarregar junto com o "Atualizar"). */
const customCardsRef = ref<{ atualizar: (fresh: boolean) => void } | null>(null)

const budgets = computed(() => data.value?.budgets || [])
const accounts = computed(() => data.value?.accounts || [])
const semLancamentos = computed(
  () => data.value !== null && (data.value.totalLancamentos || 0) === 0
)

const isSelected = (serial: number) => selectedBudgets.value.includes(serial)

// ============================================================================
// Carga de dados
// ============================================================================

const carregarDetalhes = async () => {
  try {
    details.value = await fetchDashboardDetails(selectedBudgets.value)
  } catch (error) {
    console.error('[Dashboard] Erro ao carregar os detalhes:', error)
  }
}

const carregar = async (fresh = false) => {
  carregando.value = true
  erro.value = null

  try {
    const resposta = await fetchDashboardData(hojeLocal(), fresh)
    data.value = resposta

    // A seleção inicial é o conjunto de orçamentos em destaque (o backend
    // calcula o intervalo). Trocar a seleção refaz o gráfico/top 10.
    selectedBudgets.value = [...(resposta.budgetsInInterval || [])]

    await carregarDetalhes()
  } catch (error) {
    console.error('[Dashboard] Erro ao carregar os dados:', error)
    erro.value = 'Não foi possível carregar os dados. Verifique sua conexão e tente novamente.'
  } finally {
    isLoading.value = false
    carregando.value = false
  }
}

const atualizar = async () => {
  await carregar(true)
  await customCardsRef.value?.atualizar(true)
}

/**
 * Seleciona/desseleciona um orçamento (data-chave).
 *
 * O conjunto selecionado é o que o backend usa pra montar o gráfico e o
 * top 10 — por isso a chamada é refeita a cada mudança.
 */
const alternarOrcamento = async (serial: number) => {
  if (isSelected(serial)) {
    selectedBudgets.value = selectedBudgets.value.filter((item) => item !== serial)
  } else {
    selectedBudgets.value = [...selectedBudgets.value, serial]
  }

  await carregarDetalhes()
}

// ============================================================================
// Ações
// ============================================================================

const novoLancamento = ref<CartaoData | null>(null)

/**
 * FAB: um clique abre o modal com abas de tipo no topo
 * (Receita/Despesa | Futuro | Transferência | Ajuste), igual à página de
 * Lançamentos. Trocar de aba troca o formulário sem limpar o digitado;
 * fechar e reabrir pelo FAB começa uma sessão nova (fabSession remonta
 * os forms).
 */
const tipoAtivo = ref<EntryType>('entry')
const fabAberto = ref(false)
const fabSession = ref(0)

const trocarTipo = (tipo: EntryType) => {
  tipoAtivo.value = tipo
}

const fecharFab = () => {
  fabAberto.value = false
}

const onFabSalvo = async () => {
  fecharFab()
  await atualizar()
}

const abrirLancamento = () => {
  const agora = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const dataBr = `${pad(agora.getDate())}/${pad(agora.getMonth() + 1)}/${agora.getFullYear()} ${pad(agora.getHours())}:${pad(agora.getMinutes())}`

  novoLancamento.value = {
    data: dataBr,
    conta: '',
    valor: 0,
    descricao: '',
    categoria: '',
    orcamento: dataParaBr(data.value?.meta?.orcamentoMesAtual || hojeLocal()),
    observacao: '',
  }

  fabSession.value += 1
  tipoAtivo.value = 'entry'
  fabAberto.value = true
}

const showAdjustModal = ref(false)
const contaAjustada = ref('')
const saldoAjustado = ref(0)

const abrirAjuste = (conta: string) => {
  contaAjustada.value = conta
  saldoAjustado.value = accounts.value.find((item) => item.conta === conta)?.total || 0
  showAdjustModal.value = true
}

const onAjusteSalvo = async () => {
  await atualizar()
}

/**
 * O "ajuste de saldo" pela aba do FAB NÃO vem com conta pré-definida — o
 * modal deixa o usuário escolher (a conta também pode ser escolhida pelo
 * card da conta, na seção "Saldo e contas", que abre o ajuste direto,
 * sem abas).
 */

onMounted(() => {
  carregar()
})
</script>

<template>
  <div class="dashboard">
    <div v-if="isLoading" class="dashboard__loading">
      <div class="dashboard__spinner"></div>
      <p>Carregando o dashboard...</p>
    </div>

    <template v-else>
      <header class="dashboard__header">
        <h2 class="dashboard__title">Bem-vindo ao seu Dashboard!</h2>
        <p class="dashboard__subtitle">
          Aqui você pode visualizar resumos e inserir lançamentos de forma simples e rápida.
        </p>

        <div class="dashboard__actions">
          <button
            id="refreshDashboardBtn"
            class="dashboard__button"
            type="button"
            :disabled="carregando"
            @click="atualizar"
          >
            {{ carregando ? '⏳ Atualizando...' : '🔄 Atualizar' }}
          </button>
        </div>
      </header>

      <p v-if="erro" class="dashboard__error">{{ erro }}</p>

      <template v-if="semLancamentos">
        <div class="dashboard__notice">
          Você ainda não tem lançamentos. Insira o primeiro lançamento — ex. "Saldo inicial Banco
          Laranjinha" ou "Fatura cartão roxinho atual".
        </div>
      </template>

      <template v-else>
        <h3 class="dashboard__section-title">Saldo e contas</h3>

        <BalanceSection
          :accounts="accounts"
          :loading="carregando"
          @adjust="abrirAjuste"
        />

        <CustomCardsSection ref="customCardsRef" />

        <h3 class="dashboard__section-title">Detalhes orçamentos</h3>

        <div class="dashboard__row">
          <div class="dashboard__col dashboard__col--left">
            <BudgetCard
              v-for="budget in budgets"
              :key="budget.serial"
              :budget="budget"
              :selected="isSelected(budget.serial)"
              @toggle="alternarOrcamento"
            />

          </div>
          <div class="dashboard__col dashboard__col--right">
            <DonutChart :data="details?.grafico || []" />

            <TopCategories
              :categorias="details?.topCategorias || []"
              :entradasPorCategoria="details?.entradasPorCategoria || {}"
            />
          </div>
        </div>
      </template>
    </template>

    <!-- FAB: um clique abre o modal com abas de tipo (também sem
         lançamentos ainda, pra inserir o primeiro) -->
    <FabMenu v-if="!isLoading" @open="abrirLancamento" />

    <!-- Ajuste de saldo pelo card da conta (direto, sem abas) -->
    <BalanceAdjustModal
      :show="showAdjustModal"
      :conta="contaAjustada"
      :saldo-atual="saldoAjustado"
      :orcamento-mes-atual="data?.meta?.orcamentoMesAtual || ''"
      :contas="accounts"
      @close="showAdjustModal = false"
      @saved="onAjusteSalvo"
    />

    <!-- Modal do FAB com abas de tipo (sessão nova a cada clique no +) -->
    <div :key="fabSession">
      <EntryModal
        :show="fabAberto && tipoAtivo === 'entry'"
        :cartao="novoLancamento"
        :contas="data?.meta?.contas || []"
        :categorias="data?.meta?.categorias || []"
        show-tabs
        @close="fecharFab"
        @save="onFabSalvo"
        @select-type="trocarTipo"
      />
      <FutureEntryModal
        :show="fabAberto && tipoAtivo === 'future'"
        :meta="data?.meta || null"
        show-tabs
        preserve-on-reopen
        @close="fecharFab"
        @saved="onFabSalvo"
        @select-type="trocarTipo"
      />
      <TransferEntryModal
        :show="fabAberto && tipoAtivo === 'transfer'"
        :meta="data?.meta || null"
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
        :orcamento-mes-atual="data?.meta?.orcamentoMesAtual || ''"
        :contas="accounts"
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
.dashboard {
  padding: 1rem 1rem 90px 1rem;
  max-width: 1100px;
  margin: 0 auto;
  box-sizing: border-box;
}

.dashboard__loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 3rem 0;
  color: var(--color-text-light);
}

.dashboard__spinner {
  width: 36px;
  height: 36px;
  border: 4px solid rgba(0, 0, 0, 0.1);
  border-radius: 50%;
  border-top-color: var(--color-primary);
  animation: dashboard-spin 1s linear infinite;
  margin-bottom: 0.75rem;
}

@keyframes dashboard-spin {
  to {
    transform: rotate(360deg);
  }
}

.dashboard__header {
  margin-bottom: 1.25rem;
}

.dashboard__title {
  font-size: 1.5rem;
  margin: 0 0 0.25rem 0;
}

.dashboard__subtitle {
  margin: 0 0 0.75rem 0;
  color: var(--color-text-light);
  font-size: 0.95rem;
}

.dashboard__actions {
  display: flex;
  gap: 0.5rem;
}

.dashboard__button {
  padding: 0.5rem 1rem;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: var(--color-card-background);
  color: var(--color-text-dark);
  font-size: 0.9rem;
}

.dashboard__button:disabled {
  opacity: 0.6;
}

.dashboard__error {
  color: #b91c1c;
  background: rgba(239, 68, 68, 0.1);
  border: 1px solid rgba(239, 68, 68, 0.3);
  border-radius: 6px;
  padding: 0.75rem 1rem;
  font-size: 0.9rem;
}

.dashboard__notice {
  background: var(--color-card-background);
  border: 1px solid var(--color-border);
  border-left: 4px solid var(--color-primary);
  border-radius: 6px;
  padding: 1rem;
  font-size: 0.95rem;
  color: var(--color-text-dark);
}

.dashboard__section-title {
  margin: 1.25rem 0 0.75rem 0;
  font-size: 1.15rem;
  font-weight: 600;
  color: var(--color-text-dark);
}

.dashboard__row {
  display: flex;
  gap: 1.25rem;
  width: 100%;
  align-items: flex-start;
  box-sizing: border-box;
}

.dashboard__col--left {
  flex: 1 1 33.333%;
  min-width: 260px;
  box-sizing: border-box;
}

.dashboard__col--right {
  flex: 2 1 66.667%;
  min-width: 320px;
  box-sizing: border-box;
  background: var(--color-card-background);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  padding: 1rem;
}

@media (max-width: 768px) {
  .dashboard__row {
    flex-direction: column;
  }

  .dashboard__col--left,
  .dashboard__col--right {
    width: 100%;
    min-width: 0;
    flex: 1 1 auto;
  }
}
</style>
