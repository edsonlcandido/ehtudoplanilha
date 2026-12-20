<script setup lang="ts">
/**
 * Tela de Contas dentro do PWA.
 *
 * Porta da tela `src/dashboard/contas.html` (app web) para Vue.
 *
 * O que mora NO BACKEND (`pb_hooks/_contas-domain.js`):
 * - cartão de crédito NÃO compõe o saldo total;
 * - a fatura é DERIVADA dos lançamentos + do registro (dia de fechamento);
 * - o status da fatura (aberta/aguardando/vencida/paga) é do backend, com o
 *   `hoje` que o cliente manda.
 *
 * O que mora AQUI:
 * - validação do formulário (nome obrigatório, sem duplicata — comparação
 *   case-insensitive e SEM acentos, igual à do backend);
 * - a transformação em transferência (2 lançamentos) do "Pagar fatura";
 * - o lançamento de "Saldo inicial" (só na criação).
 */
import { ref, computed, onMounted } from 'vue'
import type { CardInvoice, Conta, Fatura } from '../types/contas'
import { fetchContas, saveContas, ensureContasTab, fetchCardInvoices } from '../services/contas'
import { appendEntry, fetchEntries } from '../services/lancamentos'
import { agoraDataHora, primeiroDiaDoMes, formatarMoeda } from '../utils/format'
import { normalizeContaKey } from '../utils/contas'
import AccountList from '../components/contas/AccountList.vue'
import AccountModal from '../components/contas/AccountModal.vue'
import DeleteAccountModal from '../components/contas/DeleteAccountModal.vue'
import InvoicesSection from '../components/contas/InvoicesSection.vue'
import PayInvoiceModal from '../components/contas/PayInvoiceModal.vue'

/** Categoria do lançamento de saldo inicial (mesma do app web). */
const CATEGORIA_SALDO_INICIAL = 'Saldo'
const DESCRICAO_SALDO_INICIAL = 'Saldo inicial'

// ============================================================================
// Estado
// ============================================================================

const contas = ref<Conta[]>([])
const tabExiste = ref(true)
const carregando = ref(false)
const salvando = ref(false)
const feedback = ref<{ texto: string; tipo: 'success' | 'error' } | null>(null)

/** Faturas dos cartões (derivadas no backend). */
const faturas = ref<CardInvoice[]>([])
const contasSemRegistro = ref<string[]>([])
const faturasErro = ref<string | null>(null)
const carregandoFaturas = ref(false)

/** Modal de adicionar/editar. */
const modalAberto = ref(false)
const indiceEdicao = ref<number | null>(null)
const erroModal = ref<string | null>(null)

/** Modal de exclusão. */
const modalExclusao = ref(false)
const indiceExclusao = ref<number | null>(null)

/** Modal de pagar fatura. */
const modalPagamento = ref(false)
const faturaEmPagamento = ref<Fatura | null>(null)
const cartaoEmPagamento = ref<string | null>(null)
const erroPagamento = ref<string | null>(null)

// ============================================================================
// Derivados
// ============================================================================

const contaEmEdicao = computed<Conta | null>(() => {
  if (indiceEdicao.value === null) return null
  return contas.value[indiceEdicao.value] || null
})

const contaEmExclusao = computed<Conta | null>(() => {
  if (indiceExclusao.value === null) return null
  return contas.value[indiceExclusao.value] || null
})

// ============================================================================
// Dados
// ============================================================================

const mostrarFeedback = (texto: string, tipo: 'success' | 'error') => {
  feedback.value = { texto, tipo }
  window.setTimeout(() => {
    if (feedback.value?.texto === texto) feedback.value = null
  }, 4000)
}

const carregarContas = async () => {
  try {
    const data = await fetchContas()
    contas.value = data.contas || []
    tabExiste.value = data.tabExists !== false
  } catch (error) {
    console.error('[Contas] Erro ao carregar:', error)
    mostrarFeedback(
      'Erro ao carregar contas: ' + (error instanceof Error ? error.message : 'erro desconhecido'),
      'error'
    )
  }
}

const carregarFaturas = async (fresh = false) => {
  if (carregandoFaturas.value) return
  carregandoFaturas.value = true

  try {
    const data = await fetchCardInvoices(fresh)
    faturas.value = data.faturas || []
    contasSemRegistro.value = data.contasSemRegistro || []
    faturasErro.value =
      data.success === false ? 'Não foi possível carregar as faturas agora. Tente atualizar.' : null
  } catch (error) {
    console.error('[Contas] Erro ao carregar faturas:', error)
    faturas.value = []
    contasSemRegistro.value = []
    faturasErro.value = 'Não foi possível carregar as faturas agora. Tente atualizar.'
  } finally {
    carregandoFaturas.value = false
  }
}

const carregar = async (fresh = false) => {
  if (carregando.value) return
  carregando.value = true

  try {
    await carregarContas()
    await carregarFaturas(fresh)
  } finally {
    carregando.value = false
  }
}

/** Grava o registro inteiro na planilha. */
const persistir = async (novas: Conta[], mensagem: string): Promise<boolean> => {
  salvando.value = true

  try {
    await saveContas(novas)
    contas.value = novas
    mostrarFeedback(mensagem, 'success')
    // O registro muda o tipo/dia de fechamento → as faturas mudam junto.
    await carregarFaturas(true)
    return true
  } catch (error) {
    console.error('[Contas] Erro ao salvar:', error)
    const mensagemErro =
      'Erro ao salvar contas: ' + (error instanceof Error ? error.message : 'erro desconhecido')
    erroModal.value = mensagemErro
    mostrarFeedback(mensagemErro, 'error')
    return false
  } finally {
    salvando.value = false
  }
}

// ============================================================================
// Ações
// ============================================================================

const abrirNova = () => {
  indiceEdicao.value = null
  erroModal.value = null
  modalAberto.value = true
}

const abrirEdicao = (index: number) => {
  indiceEdicao.value = index
  erroModal.value = null
  modalAberto.value = true
}

/**
 * Data-chave (orçamento) do lançamento de saldo inicial.
 *
 * A REGRA é do backend (`meta.orcamentoMesAtual`): a data-chave que já existe
 * no mês corrente; se não houver, o primeiro dia do mês.
 */
const resolverDataChave = async (): Promise<string> => {
  try {
    const data = await fetchEntries({ limit: 1 })
    return data.meta?.orcamentoMesAtual || primeiroDiaDoMes()
  } catch (error) {
    console.warn('[Contas] Não foi possível resolver a data-chave; usando o dia 1.', error)
    return primeiroDiaDoMes()
  }
}

const salvarConta = async (payload: {
  conta: string
  tipo: 'CONTA' | 'CARTAO'
  diaFechamento: number | null
  diaVencimento: number | null
  limite: number
  saldoInicial: number | null
}) => {
  erroModal.value = null

  const nome = payload.conta.trim()

  if (!nome) {
    erroModal.value = 'O nome da conta é obrigatório'
    return
  }

  // Duplicidade: case-insensitive e sem acentos (mesma regra do backend).
  const existente = contas.value.findIndex(
    (conta, i) =>
      normalizeContaKey(conta.conta) === normalizeContaKey(nome) && i !== indiceEdicao.value
  )
  if (existente !== -1) {
    erroModal.value = 'Já existe uma conta com este nome'
    return
  }

  // Dias: só 1–31.
  if (payload.diaFechamento !== null && (payload.diaFechamento < 1 || payload.diaFechamento > 31)) {
    erroModal.value = 'O dia de fechamento deve estar entre 1 e 31'
    return
  }
  if (payload.diaVencimento !== null && (payload.diaVencimento < 1 || payload.diaVencimento > 31)) {
    erroModal.value = 'O dia de vencimento deve estar entre 1 e 31'
    return
  }

  // Limite: >= 0.
  if (!Number.isFinite(payload.limite) || payload.limite < 0) {
    erroModal.value = 'O limite deve ser um número maior ou igual a zero'
    return
  }

  const completa: Conta = {
    conta: nome,
    tipo: payload.tipo,
    isCartao: payload.tipo === 'CARTAO',
    diaFechamento: payload.tipo === 'CARTAO' ? payload.diaFechamento : null,
    diaVencimento: payload.tipo === 'CARTAO' ? payload.diaVencimento : null,
    limite: payload.tipo === 'CARTAO' ? payload.limite : 0,
  }

  const novas = contas.value.map((conta) => ({ ...conta }))
  const ehCriacao = indiceEdicao.value === null

  if (ehCriacao) {
    novas.push(completa)
  } else {
    novas[indiceEdicao.value] = completa
  }

  const ok = await persistir(
    novas,
    ehCriacao ? 'Conta adicionada com sucesso' : 'Conta atualizada com sucesso'
  )
  if (!ok) return

  // Saldo inicial: é um LANÇAMENTO, não um campo do registro — só na criação
  // e só se o valor for diferente de zero.
  const temSaldo = ehCriacao && payload.saldoInicial !== null && payload.saldoInicial !== 0

  if (temSaldo) {
    try {
      await appendEntry({
        data: agoraDataHora(),
        conta: completa.conta,
        valor: payload.saldoInicial as number,
        descricao: DESCRICAO_SALDO_INICIAL,
        categoria: CATEGORIA_SALDO_INICIAL,
        orcamento: await resolverDataChave(),
      })
      mostrarFeedback(`Conta adicionada com saldo inicial de ${formatarMoeda(payload.saldoInicial as number)}`, 'success')
    } catch (error) {
      console.error('[Contas] Erro ao lançar o saldo inicial:', error)
      mostrarFeedback(
        'Conta adicionada, mas o saldo inicial não foi lançado: ' +
          (error instanceof Error ? error.message : 'erro desconhecido'),
        'error'
      )
    }
  }

  modalAberto.value = false
}

const abrirExclusao = (index: number) => {
  indiceExclusao.value = index
  modalExclusao.value = true
}

const confirmarExclusao = async () => {
  if (indiceExclusao.value === null) return

  const novas = contas.value.filter((_, i) => i !== indiceExclusao.value)

  const ok = await persistir(novas, 'Conta excluída com sucesso')
  if (ok) modalExclusao.value = false
}

const criarAbaContas = async () => {
  salvando.value = true

  try {
    const data = await ensureContasTab()
    contas.value = data.contas || []
    tabExiste.value = true
    mostrarFeedback('Aba de contas criada na sua planilha', 'success')
    await carregarFaturas(true)
  } catch (error) {
    console.error('[Contas] Erro ao criar a aba de contas:', error)
    mostrarFeedback(
      'Erro ao criar a aba de contas: ' + (error instanceof Error ? error.message : 'erro desconhecido'),
      'error'
    )
  } finally {
    salvando.value = false
  }
}

/** Abre o modal de pagamento de uma fatura. */
const abrirPagamento = (payload: { conta: string; fatura: Fatura }) => {
  cartaoEmPagamento.value = payload.conta
  faturaEmPagamento.value = payload.fatura
  erroPagamento.value = null
  modalPagamento.value = true
}

/** Edita o cartão a partir do aviso de "falta o dia de fechamento". */
const editarCartao = (nome: string) => {
  const chave = normalizeContaKey(nome)
  const index = contas.value.findIndex((conta) => normalizeContaKey(conta.conta) === chave)
  if (index === -1) return
  abrirEdicao(index)
}

/**
 * Pagar a fatura = TRANSFERÊNCIA do dinheiro da conta escolhida para o
 * cartão. São DOIS lançamentos: a perna positiva no cartão é a que quita a
 * fatura, e a NOTA é o que amarra o pagamento àquela fatura (e não à mais
 * antiga em aberto).
 */
const confirmarPagamento = async (payload: { contaSaida: string }) => {
  if (!faturaEmPagamento.value || !cartaoEmPagamento.value) return

  const destino = cartaoEmPagamento.value
  const origem = payload.contaSaida.trim()
  const fatura = faturaEmPagamento.value
  const valor = Math.abs(fatura.restante)

  erroPagamento.value = null

  if (!origem) {
    erroPagamento.value = 'Escolha a conta de origem do dinheiro'
    return
  }

  // Transferência da conta PARA ELA MESMA não move dinheiro — e, no cartão,
  // NÃO quita a fatura (as duas pernas se anulam).
  if (normalizeContaKey(origem) === normalizeContaKey(destino)) {
    erroPagamento.value = 'A conta de origem e a de destino não podem ser a mesma'
    return
  }

  salvando.value = true

  try {
    const data = agoraDataHora()
    const orcamento = await resolverDataChave()
    const nota = `fatura ${fatura.vencimentoLabel || fatura.fechamentoLabel}`
    const sufixo = ` — ${nota}`

    await appendEntry({
      data,
      conta: origem,
      valor: -valor,
      descricao: `Transferência para ${destino}${sufixo}`,
      categoria: 'Transferência',
      orcamento,
    })

    await appendEntry({
      data,
      conta: destino,
      valor,
      descricao: `Transferência de ${origem}${sufixo}`,
      categoria: 'Transferência',
      orcamento,
    })

    modalPagamento.value = false
    mostrarFeedback('Fatura paga com sucesso', 'success')
    await carregarFaturas(true)
  } catch (error) {
    console.error('[Contas] Erro ao pagar a fatura:', error)
    erroPagamento.value =
      'Não foi possível pagar a fatura: ' +
      (error instanceof Error ? error.message : 'erro desconhecido')
  } finally {
    salvando.value = false
  }
}

onMounted(() => {
  carregar()
})
</script>

<template>
  <div class="contas-page">
    <header class="contas-page__header">
      <h2 class="contas-page__title">Contas</h2>
      <p class="contas-page__description">
        Gerencie suas contas e cartões de crédito, e acompanhe as faturas.
      </p>

      <button
        class="contas-page__refresh"
        type="button"
        :disabled="carregando"
        @click="carregar(true)"
      >
        {{ carregando ? '⏳ Carregando...' : '🔄 Atualizar' }}
      </button>
    </header>

    <p v-if="feedback" class="contas-page__feedback" :class="`contas-page__feedback--${feedback.tipo}`">
      {{ feedback.texto }}
    </p>

    <!-- Planilha antiga: a aba "Contas" ainda não existe -->
    <div v-if="!tabExiste" class="contas-page__prompt">
      <p>
        A sua planilha ainda não tem a aba <strong>Contas</strong>. O app pode criar ela
        automaticamente, populando com as contas que já aparecem nos seus lançamentos.
      </p>
      <button type="button" class="contas-page__prompt-btn" :disabled="salvando" @click="criarAbaContas">
        {{ salvando ? '⏳ Criando...' : '🆕 Criar aba Contas' }}
      </button>
    </div>

    <div v-if="carregando && contas.length === 0" class="loading">
      <div class="loading__spinner"></div>
      <p>Carregando contas...</p>
    </div>

    <div v-else-if="contas.length === 0 && tabExiste" class="empty">
      <div class="empty__icon" aria-hidden="true">🏦</div>
      <p class="empty__text">Nenhuma conta cadastrada</p>
      <p>Toque no botão + para adicionar a primeira.</p>
    </div>

    <AccountList
      v-else
      :contas="contas"
      @edit="abrirEdicao"
      @delete="abrirExclusao"
    />

    <!-- Faturas dos cartões -->
    <div v-if="carregandoFaturas && faturas.length === 0" class="loading loading--faturas">
      <div class="loading__spinner"></div>
      <p>Carregando faturas...</p>
    </div>

    <InvoicesSection
      v-else
      :faturas="faturas"
      :erro="faturasErro"
      :contas-sem-registro="contasSemRegistro"
      @pay="abrirPagamento"
      @edit-cartao="editarCartao"
    />

    <!-- FAB (acima da bottom nav do PWA) -->
    <button class="fab" type="button" aria-label="Nova conta" title="Nova conta" @click="abrirNova">
      +
    </button>

    <AccountModal
      :show="modalAberto"
      :conta="contaEmEdicao"
      :erro="erroModal"
      :salvando="salvando"
      @close="modalAberto = false"
      @save="salvarConta"
    />

    <DeleteAccountModal
      :show="modalExclusao"
      :conta="contaEmExclusao"
      @close="modalExclusao = false"
      @confirmed="confirmarExclusao"
    />

    <PayInvoiceModal
      :show="modalPagamento"
      :conta-destino="cartaoEmPagamento"
      :fatura="faturaEmPagamento"
      :contas="contas"
      :erro="erroPagamento"
      :salvando="salvando"
      @close="modalPagamento = false"
      @confirm="confirmarPagamento"
    />
  </div>
</template>

<style scoped>
.contas-page {
  padding: 1rem 1rem 160px 1rem;
  max-width: 900px;
  margin: 0 auto;
  box-sizing: border-box;
}

.contas-page__header {
  margin-bottom: 1rem;
}

.contas-page__title {
  font-size: 1.5rem;
  margin: 0 0 0.25rem 0;
}

.contas-page__description {
  margin: 0 0 0.75rem 0;
  color: var(--color-text-light);
  font-size: 0.95rem;
}

.contas-page__refresh {
  padding: 0.5rem 1rem;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: var(--color-card-background);
  color: var(--color-text-dark);
  font-size: 0.9rem;
}

.contas-page__refresh:disabled {
  opacity: 0.6;
}

.contas-page__feedback {
  border-radius: 6px;
  padding: 0.65rem 0.9rem;
  font-size: 0.85rem;
  margin: 0 0 0.75rem 0;
}

.contas-page__feedback--success {
  background: rgba(16, 185, 129, 0.1);
  border: 1px solid rgba(16, 185, 129, 0.3);
  color: #047857;
}

.contas-page__feedback--error {
  background: rgba(239, 68, 68, 0.1);
  border: 1px solid rgba(239, 68, 68, 0.3);
  color: #b91c1c;
}

/* Prompt de criar a aba Contas */
.contas-page__prompt {
  background: rgba(245, 158, 11, 0.1);
  border-left: 3px solid rgba(245, 158, 11, 0.7);
  border-radius: 6px;
  padding: 0.9rem;
  margin-bottom: 1rem;
}

.contas-page__prompt p {
  font-size: 0.85rem;
  color: var(--color-text-dark);
  margin: 0 0 0.7rem 0;
}

.contas-page__prompt-btn {
  padding: 0.5rem 1rem;
  border-radius: 6px;
  border: 1px solid var(--color-primary);
  background: var(--color-primary);
  color: #fff;
  font-size: 0.9rem;
  font-weight: 500;
}

/* Loading */
.loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 2rem 0;
  color: var(--color-text-light);
}

.loading--faturas {
  padding: 1rem 0;
}

.loading__spinner {
  width: 34px;
  height: 34px;
  border: 4px solid rgba(0, 0, 0, 0.1);
  border-radius: 50%;
  border-top-color: var(--color-primary);
  animation: contas-spin 1s linear infinite;
  margin-bottom: 0.6rem;
}

@keyframes contas-spin {
  to {
    transform: rotate(360deg);
  }
}

/* Estado vazio */
.empty {
  text-align: center;
  color: var(--color-text-light);
  padding: 2rem 1rem;
  background: var(--color-card-background);
  border: 1px solid var(--color-border);
  border-radius: 8px;
}

.empty__icon {
  font-size: 2rem;
  margin-bottom: 0.5rem;
}

.empty__text {
  font-weight: 600;
  color: var(--color-text-dark);
  margin-bottom: 0.25rem;
}

/* FAB */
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
</style>
