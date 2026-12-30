<script setup lang="ts">
/**
 * Edição de um lançamento existente.
 *
 * O payload vai no formato do formulário — a normalização pra "DD/MM/YYYY" e
 * pra data-chave é feita no BACKEND (`pb_hooks/_lancamentos-domain.js`).
 */
import { ref, computed, watch } from 'vue'
import type { SheetEntry } from '../../types/dashboard'
import { editEntry } from '../../services/lancamentos'
import { fetchCategorias } from '../../services/categorias'
import { fetchContas } from '../../services/contas'

const props = withDefaults(
  defineProps<{
    show: boolean
    entry: SheetEntry | null
    /** Categorias já conhecidas pela página (meta.categorias). */
    categorias?: string[]
    /** Contas já conhecidas pela página (meta.contas). */
    contas?: string[]
  }>(),
  { categorias: () => [], contas: () => [] }
)

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'saved'): void
}>()

const data = ref('')
const conta = ref('')
const valor = ref<number | string>(0)
const descricao = ref('')
const categoria = ref('')
const orcamento = ref('')
const observacoes = ref('')
const sinal = ref<'-' | '+'>('-')
const erro = ref<string | null>(null)
const salvando = ref(false)
const categoriasDaPlanilha = ref<string[]>([])
const contasDaPlanilha = ref<string[]>([])
const mostrarSugestoes = ref(false)
const mostrarSugestoesConta = ref(false)

/**
 * Autocomplete da categoria (mesmo comportamento da criação): sem isto o
 * campo era um input puro e digitar "OUT" não sugeria "Outras".
 * A lista junta as categorias que a página já conhece (meta) com as da aba
 * Categorias — inclusive as que ainda não têm lançamento.
 */
const todasCategorias = computed(() => {
  const vistas = new Set<string>()
  return [...props.categorias, ...categoriasDaPlanilha.value].filter((nome) => {
    const chave = nome.trim().toLowerCase()
    if (!chave || vistas.has(chave)) return false
    vistas.add(chave)
    return true
  })
})

const normalizar = (texto: string) =>
  texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

const sugestoes = computed(() => {
  const busca = normalizar(categoria.value.trim())
  const lista = busca
    ? todasCategorias.value.filter((nome) => normalizar(nome).includes(busca))
    : todasCategorias.value
  return lista.slice(0, 8)
})

const escolherCategoria = (nome: string) => {
  categoria.value = nome
  mostrarSugestoes.value = false
}

const fecharSugestoes = () => {
  // Atraso pra o clique na sugestão registrar antes de fechar.
  setTimeout(() => (mostrarSugestoes.value = false), 150)
}

/**
 * Autocomplete da conta (mesmo comportamento da criação e da categoria
 * acima): sem isto o campo era um input puro e a lista de contas não
 * aparecia ao editar. A lista junta as contas que a página já conhece
 * (meta.contas, vindas dos lançamentos) com as da aba Contas — inclusive
 * as cadastradas que ainda não têm lançamento.
 */
const todasContas = computed(() => {
  const vistas = new Set<string>()
  return [...props.contas, ...contasDaPlanilha.value].filter((nome) => {
    const chave = normalizar(nome.trim())
    if (!chave || vistas.has(chave)) return false
    vistas.add(chave)
    return true
  })
})

const sugestoesConta = computed(() => {
  const busca = normalizar(conta.value.trim())
  const lista = busca
    ? todasContas.value.filter((nome) => normalizar(nome).includes(busca))
    : todasContas.value
  return lista.slice(0, 8)
})

const escolherConta = (nome: string) => {
  conta.value = nome
  mostrarSugestoesConta.value = false
}

const fecharSugestoesConta = () => {
  // Atraso pra o clique na sugestão registrar antes de fechar.
  setTimeout(() => (mostrarSugestoesConta.value = false), 150)
}

watch(
  () => props.show,
  async (aberto) => {
    if (!aberto) return
    if (categoriasDaPlanilha.value.length === 0) {
      try {
        categoriasDaPlanilha.value = (await fetchCategorias()).map((item) => item.categoria)
      } catch (error) {
        console.warn('[EditEntry] Não foi possível carregar as categorias:', error)
      }
    }
    if (contasDaPlanilha.value.length === 0) {
      try {
        contasDaPlanilha.value = (await fetchContas()).contas.map((item) => item.conta)
      } catch (error) {
        console.warn('[EditEntry] Não foi possível carregar as contas:', error)
      }
    }
  }
)

watch(
  () => props.entry,
  (entry) => {
    if (!entry) return
    data.value = entry.dataInput || ''
    conta.value = entry.conta || ''
    valor.value = Math.abs(entry.valor || 0)
    descricao.value = entry.descricao || ''
    categoria.value = entry.categoria || ''
    orcamento.value = entry.orcamentoInput || ''
    observacoes.value = entry.obs || ''
    sinal.value = entry.valor < 0 ? '-' : entry.valor > 0 ? '+' : '-'
    erro.value = null
  },
  { immediate: true }
)

const valorFinal = computed(() => {
  const absoluto = Math.abs(Number(valor.value) || 0)
  return sinal.value === '-' ? -absoluto : absoluto
})

const alternarSinal = () => {
  sinal.value = sinal.value === '-' ? '+' : '-'
}

const salvar = async () => {
  erro.value = null

  if (!props.entry || !props.entry.rowIndex) {
    erro.value = 'Lançamento não encontrado.'
    return
  }

  if (!descricao.value.trim() || !categoria.value.trim() || !orcamento.value) {
    erro.value = 'Preencha descrição, categoria e orçamento.'
    return
  }

  salvando.value = true

  try {
    await editEntry(props.entry.rowIndex, {
      data: data.value,
      conta: conta.value.trim(),
      valor: valorFinal.value,
      descricao: descricao.value.trim(),
      categoria: categoria.value.trim(),
      orcamento: orcamento.value,
      obs: observacoes.value.trim(),
    })

    emit('saved')
    emit('close')
  } catch (error) {
    console.error('[EditEntry] Erro ao editar:', error)
    erro.value = error instanceof Error ? error.message : 'Erro ao salvar o lançamento.'
  } finally {
    salvando.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div v-if="show && entry" class="modal" @click.self="emit('close')">
      <div class="modal__content">
        <button class="modal__close" aria-label="Fechar" @click="emit('close')">×</button>
        <h3 class="modal__title">Editar lançamento</h3>

        <form class="modal__form" @submit.prevent="salvar">
          <div class="field">
            <label for="editData">Data</label>
            <input id="editData" v-model="data" type="datetime-local" class="control" />
          </div>

          <div class="field">
            <label for="editConta">Conta</label>
            <div class="autocomplete">
              <input
                id="editConta"
                v-model="conta"
                type="text"
                class="control"
                placeholder="Ex: Nubank"
                autocomplete="off"
                @focus="mostrarSugestoesConta = true"
                @input="mostrarSugestoesConta = true"
                @blur="fecharSugestoesConta"
              />
              <div v-if="mostrarSugestoesConta && sugestoesConta.length > 0" class="autocomplete__lista">
                <button
                  v-for="nome in sugestoesConta"
                  :key="nome"
                  type="button"
                  class="autocomplete__item"
                  @click="escolherConta(nome)"
                >
                  {{ nome }}
                </button>
              </div>
            </div>
          </div>

          <div class="field">
            <label for="editValor">Valor</label>
            <div class="valor">
              <button
                type="button"
                class="valor__sinal"
                :class="sinal === '-' ? 'valor__sinal--expense' : 'valor__sinal--income'"
                aria-label="Alternar sinal"
                @click="alternarSinal"
              >
                {{ sinal }}
              </button>
              <input
                id="editValor"
                v-model.number="valor"
                type="number"
                class="control"
                step="0.01"
                min="0"
                placeholder="0,00"
              />
            </div>
          </div>

          <div class="field">
            <label for="editDescricao">Descrição</label>
            <input
              id="editDescricao"
              v-model="descricao"
              type="text"
              class="control"
              placeholder="Descrição do lançamento"
            />
          </div>

          <div class="field">
            <label for="editCategoria">Categoria</label>
            <div class="autocomplete">
              <input
                id="editCategoria"
                v-model="categoria"
                type="text"
                class="control"
                placeholder="Digite uma categoria"
                autocomplete="off"
                @focus="mostrarSugestoes = true"
                @input="mostrarSugestoes = true"
                @blur="fecharSugestoes"
              />
              <div v-if="mostrarSugestoes && sugestoes.length > 0" class="autocomplete__lista">
                <button
                  v-for="nome in sugestoes"
                  :key="nome"
                  type="button"
                  class="autocomplete__item"
                  @click="escolherCategoria(nome)"
                >
                  {{ nome }}
                </button>
              </div>
            </div>
          </div>

          <div class="field">
            <label for="editOrcamento">Orçamento (data-chave)</label>
            <input id="editOrcamento" v-model="orcamento" type="date" class="control" />
          </div>

          <div class="field">
            <label for="editObs">Observação</label>
            <textarea id="editObs" v-model="observacoes" rows="2" class="control"></textarea>
          </div>

          <p v-if="erro" class="modal__feedback">{{ erro }}</p>

          <div class="modal__actions">
            <button type="button" class="modal__button" :disabled="salvando" @click="emit('close')">
              Cancelar
            </button>
            <button type="submit" class="modal__button modal__button--primary" :disabled="salvando">
              {{ salvando ? 'Salvando...' : 'Salvar' }}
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

.autocomplete {
  position: relative;
}

.autocomplete__lista {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  background: var(--color-card-background);
  border: 1px solid var(--color-border);
  border-radius: 6px;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.15);
  max-height: 220px;
  overflow-y: auto;
  z-index: 20;
}

.autocomplete__item {
  display: block;
  width: 100%;
  text-align: left;
  padding: 0.6rem 0.75rem;
  background: none;
  border: none;
  font-size: 0.95rem;
  color: var(--color-text-dark);
}

.autocomplete__item:hover {
  background: var(--color-background-light);
}

.autocomplete__item:not(:last-child) {
  border-bottom: 1px solid var(--color-border);
}

.valor {
  display: flex;
  gap: 0.5rem;
}

.valor__sinal {
  width: 2.6rem;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: var(--color-background-light);
  font-size: 1.1rem;
  font-weight: 700;
  flex-shrink: 0;
}

.valor__sinal--expense {
  color: var(--color-accent);
}

.valor__sinal--income {
  color: var(--color-secondary);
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
