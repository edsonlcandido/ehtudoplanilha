<script setup lang="ts">
/**
 * "Meus cards" — cards personalizados do dashboard.
 *
 * ⚠️ A personalização é DO DISPOSITIVO (`localStorage`): cada navegador tem a
 * sua lista de cards. Nada é gravado na planilha nem no servidor.
 *
 * Cada card é um RECORTE de lançamentos (conta, categoria, orçamento,
 * período, busca e a camada de tipo consolidado/futuro) — as mesmas opções
 * do filtro da página de Lançamentos. O total é calculado pelo BACKEND
 * (`/get-sheet-entries` → `resumo`), o frontend não soma nada.
 */
import { ref, reactive, onMounted } from 'vue'
import type {
  CardTipoCamada,
  CustomCard,
  CustomCardFiltros,
  LancamentosMeta,
} from '../../types/dashboard'
import { fetchEntries, formatarMoeda, hojeLocal } from '../../services/dashboard'

const STORAGE_KEY = 'dashboardCustomCards'

const FILTROS_VAZIOS: CustomCardFiltros = {
  conta: '',
  categoria: '',
  orcamento: '',
  dataInicio: '',
  dataFim: '',
  q: '',
  tipo: 'todos',
}

/** Título do card quando nenhum filtro foi escolhido. */
const TITULO_SEM_FILTRO = 'Todos os lançamentos'

/**
 * A camada de tipo (consolidado/futuro) NÃO aparece nos `filtros.ativos` do
 * backend — ela é marcada no card pra não deixar dois cards diferentes com
 * o mesmo título.
 */
const MARCA_TIPO: Record<CardTipoCamada, string> = {
  todos: '',
  consolidado: 'só consolidados',
  futuro: 'só futuros',
  nenhum: 'sem lançamentos',
}

interface CardEstado {
  id: string
  nome?: string
  filtros: CustomCardFiltros
  titulo: string
  valor: string
  carregando: boolean
}

const cards = ref<CardEstado[]>([])
const mostrarModal = ref(false)
const carregandoOpcoes = ref(false)
const erroOpcoes = ref<string | null>(null)
const meta = ref<LancamentosMeta | null>(null)

/** Formulário do modal de criação. */
const formulario = reactive<CustomCardFiltros>({ ...FILTROS_VAZIOS })
const consolidados = ref(true)
const futuros = ref(true)

const gerarId = () => `card-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

// ============================================================================
// Persistência (dispositivo)
// ============================================================================

const carregarCards = (): CustomCard[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []

    return parsed
      .filter((item) => item && typeof item === 'object' && item.filtros)
      .map((item) => ({
        id: String(item.id || gerarId()),
        nome: item.nome ? String(item.nome) : undefined,
        filtros: { ...FILTROS_VAZIOS, ...(item.filtros || {}) },
      }))
  } catch (error) {
    console.error('[CustomCards] Erro ao ler os cards do dispositivo:', error)
    return []
  }
}

const salvarCards = (lista: CustomCard[]) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(lista))
  } catch (error) {
    console.error('[CustomCards] Erro ao salvar os cards no dispositivo:', error)
  }
}

// ============================================================================
// Renderização
// ============================================================================

const renderizar = async (fresh = false) => {
  const salvos = carregarCards()

  // Mantém o que já está na tela (título/valor) enquanto recarrega.
  cards.value = salvos.map((card) => {
    const anterior = cards.value.find((c) => c.id === card.id)
    return {
      id: card.id,
      nome: card.nome,
      filtros: card.filtros,
      titulo: anterior?.titulo ?? (card.nome || '…'),
      valor: anterior?.valor ?? '…',
      carregando: true,
    }
  })

  await Promise.all(cards.value.map((card) => carregarValorCard(card, fresh)))
}

/**
 * Busca o total do recorte do card.
 *
 * `limit: 1` porque o que interessa é o `resumo` (soma do conjunto filtrado
 * inteiro, não da página) — o backend devolve o resumo do conjunto todo.
 */
const carregarValorCard = async (card: CardEstado, fresh = false) => {
  try {
    const response = await fetchEntries({
      limit: 1,
      conta: card.filtros.conta,
      categoria: card.filtros.categoria,
      orcamento: card.filtros.orcamento,
      dataInicio: card.filtros.dataInicio,
      dataFim: card.filtros.dataFim,
      q: card.filtros.q,
      tipo: card.filtros.tipo,
      hoje: hojeLocal(),
      fresh,
    })

    // O título é montado com o texto que o BACKEND devolveu nos filtros
    // ativos (o orçamento vira "30/10/2026", o período vira
    // "01/01/2026 — 31/01/2026") + a marca da camada de tipo.
    if (!card.nome) {
      const partes = (response.filtros.ativos || []).map((a) => a.valor)
      const marca = MARCA_TIPO[card.filtros.tipo] || ''
      if (marca) partes.push(marca)
      card.titulo = partes.length > 0 ? partes.join(' - ') : TITULO_SEM_FILTRO
    }

    card.valor = formatarMoeda(response.resumo?.saldo ?? 0)
  } catch (error) {
    console.error('[CustomCards] Erro ao carregar o valor do card:', error)
    if (!card.nome) card.titulo = '—'
    card.valor = '—'
  } finally {
    card.carregando = false
  }
}

const removerCard = (id: string) => {
  const salvos = carregarCards().filter((card) => card.id !== id)
  salvarCards(salvos)
  renderizar()
}

// ============================================================================
// Modal de criação
// ============================================================================

const abrirModal = async () => {
  Object.assign(formulario, FILTROS_VAZIOS)
  consolidados.value = true
  futuros.value = true
  erroOpcoes.value = null
  mostrarModal.value = true

  carregandoOpcoes.value = true
  try {
    const response = await fetchEntries({ limit: 1, hoje: hojeLocal() })
    meta.value = response.meta
  } catch (error) {
    console.error('[CustomCards] Erro ao carregar as opções do filtro:', error)
    erroOpcoes.value = 'Não foi possível carregar as opções. Tente novamente.'
  } finally {
    carregandoOpcoes.value = false
  }
}

const fecharModal = () => {
  mostrarModal.value = false
}

const criarCard = () => {
  const tipo: CardTipoCamada = consolidados.value && futuros.value
    ? 'todos'
    : consolidados.value
      ? 'consolidado'
      : futuros.value
        ? 'futuro'
        : 'nenhum'

  const novo: CustomCard = {
    id: gerarId(),
    filtros: {
      conta: formulario.conta,
      categoria: formulario.categoria,
      orcamento: formulario.orcamento,
      dataInicio: formulario.dataInicio,
      dataFim: formulario.dataFim,
      q: formulario.q.trim(),
      tipo,
    },
  }

  salvarCards([...carregarCards(), novo])
  fecharModal()
  renderizar()
}

onMounted(() => {
  renderizar()
})

defineExpose({ atualizar: (fresh: boolean) => renderizar(fresh) })
</script>

<template>
  <section class="custom">
    <div class="custom__header">
      <h3 class="custom__section-title">Meus cards</h3>
      <button
        id="addCustomCardBtn"
        type="button"
        class="custom__add"
        title="Adicionar card"
        aria-label="Adicionar card"
        @click="abrirModal"
      >
        +
      </button>
    </div>

    <div id="customCardsContainer" class="custom__cards">
      <p v-if="cards.length === 0" class="custom__empty">
        Nenhum card ainda. Use o botão + para criar um com os filtros que você quiser.
      </p>

      <div v-for="card in cards" :key="card.id" class="custom__card">
        <div class="custom__card-info">
          <span class="custom__card-title">{{ card.titulo }}</span>
          <span class="custom__card-value" :class="{ loading: card.carregando }">
            {{ card.valor }}
          </span>
        </div>
        <button
          type="button"
          class="custom__remove"
          title="Remover card"
          aria-label="Remover card"
          @click="removerCard(card.id)"
        >
          ✕
        </button>
      </div>
    </div>

    <!-- Modal de criação do card -->
    <Teleport to="body">
      <div v-if="mostrarModal" class="modal" @click.self="fecharModal">
        <div class="modal__content">
          <button class="modal__close" aria-label="Fechar" @click="fecharModal">×</button>
          <h3 class="modal__title">Novo card</h3>

          <form class="modal__form" @submit.prevent="criarCard">
            <div class="form-group">
              <label for="customCardConta">Conta</label>
              <select id="customCardConta" v-model="formulario.conta" class="form-control">
                <option value="">Todas as contas</option>
                <option v-for="conta in meta?.contas || []" :key="conta" :value="conta">
                  {{ conta }}
                </option>
              </select>
            </div>

            <div class="form-group">
              <label for="customCardCategoria">Categoria</label>
              <select id="customCardCategoria" v-model="formulario.categoria" class="form-control">
                <option value="">Todas as categorias</option>
                <option v-for="categoria in meta?.categorias || []" :key="categoria" :value="categoria">
                  {{ categoria }}
                </option>
              </select>
            </div>

            <div class="form-group">
              <label for="customCardOrcamento">Orçamento</label>
              <select id="customCardOrcamento" v-model="formulario.orcamento" class="form-control">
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

            <div class="form-group">
              <label for="customCardBusca">Busca</label>
              <input
                id="customCardBusca"
                v-model="formulario.q"
                type="text"
                class="form-control"
                placeholder="Descrição, categoria, conta..."
                autocomplete="off"
              />
            </div>

            <div class="form-group">
              <label for="customCardDataInicio">Data início</label>
              <input id="customCardDataInicio" v-model="formulario.dataInicio" type="date" class="form-control" />
            </div>

            <div class="form-group">
              <label for="customCardDataFim">Data fim</label>
              <input id="customCardDataFim" v-model="formulario.dataFim" type="date" class="form-control" />
            </div>

            <div class="form-group custom__checks">
              <label class="custom__check">
                <input id="customCardConsolidados" v-model="consolidados" type="checkbox" />
                <span>Somar lançamentos consolidados</span>
              </label>
              <label class="custom__check">
                <input id="customCardFuturos" v-model="futuros" type="checkbox" />
                <span>Somar lançamentos futuros</span>
              </label>
            </div>

            <p v-if="carregandoOpcoes" class="custom__feedback">Carregando opções...</p>
            <p v-else-if="erroOpcoes" class="custom__feedback custom__feedback--error">{{ erroOpcoes }}</p>

            <div class="modal__actions">
              <button type="button" class="modal__button" @click="fecharModal">Cancelar</button>
              <button type="submit" class="modal__button modal__button--primary">Criar card</button>
            </div>
          </form>
        </div>
      </div>
    </Teleport>
  </section>
</template>

<style scoped>
.custom {
  width: 100%;
  margin-bottom: 1.5rem;
}

.custom__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.custom__section-title {
  margin: 0 0 1rem 0;
  font-size: 1.25rem;
  font-weight: 600;
  color: var(--color-text-dark);
}

.custom__add {
  width: 2rem;
  height: 2rem;
  border-radius: 6px;
  background: var(--color-primary);
  color: #fff;
  font-size: 1.25rem;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 1rem;
}

.custom__cards {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.custom__empty {
  font-size: 0.875rem;
  color: var(--color-text-light);
  margin: 0;
}

.custom__card {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.6rem 0.8rem;
  border-radius: 6px;
  background: var(--color-background-light);
  border: 1px solid var(--color-border);
  box-sizing: border-box;
}

.custom__card-info {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  width: 100%;
}

.custom__card-title {
  font-size: 0.9rem;
  color: var(--color-text-light);
  text-align: left;
  min-width: 0;
  overflow-wrap: anywhere;
}

.custom__card-value {
  font-weight: 700;
  color: var(--color-text-dark);
  text-align: right;
  margin-left: auto;
  white-space: nowrap;
}

.custom__remove {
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

.custom__remove:hover {
  border-color: var(--color-accent);
  color: var(--color-accent);
}

/* Modal */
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
  background: var(--color-card-background);
  padding: 1.5rem;
  border-radius: 8px;
  max-width: 480px;
  width: 100%;
  position: relative;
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

.custom__checks {
  gap: 0.4rem;
}

.custom__check {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.9rem;
  color: var(--color-text-dark);
}

.custom__feedback {
  font-size: 0.85rem;
  color: var(--color-text-light);
}

.custom__feedback--error {
  color: var(--color-accent);
}

.modal__actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  margin-top: 1rem;
}

.modal__button {
  padding: 0.6rem 1rem;
  border-radius: 4px;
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
</style>
