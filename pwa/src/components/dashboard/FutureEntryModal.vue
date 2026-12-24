<script setup lang="ts">
/**
 * Lançamento FUTURO (rodada 5 do PWA).
 *
 * Porta de `src/components/future-entry-modal.ts` (app web).
 *
 * A diferença do lançamento normal: ele é gravado com **data e conta
 * VAZIAS** — é isso que o backend marca como "futuro" (sem data = `isFuturo`).
 * O usuário preenche a data e a conta depois, na tela de Lançamentos.
 *
 * Campos: valor (com sinal), descrição, categoria e orçamento (data-chave).
 */
import { ref, computed, watch } from 'vue'
import type { LancamentosMeta } from '../../types/dashboard'
import { appendEntry } from '../../services/lancamentos'
import { fetchCategorias } from '../../services/categorias'
import EntryTypeTabs, { type EntryType } from '../lancamentos/EntryTypeTabs.vue'

const props = defineProps<{
  show: boolean
  /** opções/datas-chave calculadas pelo backend */
  meta: LancamentosMeta | null
  erro?: string | null
  salvando?: boolean
  showTabs?: boolean
  /** trocar de aba não limpa o digitado (mesma sessão do FAB) */
  preserveOnReopen?: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'saved'): void
  (e: 'select-type', type: EntryType): void
}>()

const valor = ref<number | string>('')
const sinal = ref<'-' | '+'>('-')
const descricao = ref('')
const categoria = ref('')
const orcamento = ref('')
const erroLocal = ref<string | null>(null)
const salvandoLocal = ref(false)

/** Categorias da planilha (aba "Categorias") — é a lista de sugestões. */
const categorias = ref<string[]>([])
/** Descrições já usadas (sugestões do campo de descrição). */
const descricoes = computed(() => props.meta?.descricoes || [])

const carregandoSugestoes = ref(false)

let jaInicializado = false
watch(
  () => props.show,
  async (visivel) => {
    if (!visivel) return
    if (props.preserveOnReopen && jaInicializado) return
    jaInicializado = true

    valor.value = ''
    sinal.value = '-'
    descricao.value = ''
    categoria.value = ''
    erroLocal.value = null
    salvandoLocal.value = false

    // A data-chave já existente (próxima) — a REGRA é do backend
    // (`meta.proximoOrcamento`).
    orcamento.value = props.meta?.proximoOrcamento || props.meta?.orcamentoMesAtual || ''

    // Sugestões de categoria: a lista da planilha (não só as que já têm
    // lançamento) — mesma fonte do app web.
    if (categorias.value.length === 0) {
      carregandoSugestoes.value = true
      try {
        categorias.value = (await fetchCategorias()).map((item) => item.categoria)
      } catch (error) {
        console.warn('[FutureEntry] Não foi possível carregar as categorias:', error)
      } finally {
        carregandoSugestoes.value = false
      }
    }
  },
  { immediate: true }
)

/**
 * Autocomplete de categoria a partir da descrição.
 *
 * O par descrição→categoria vem pronto do backend
 * (`meta.descricoesCategorias`), com a chave normalizada em minúsculas.
 */
const preencherCategoria = (texto: string) => {
  const achada = props.meta?.descricoesCategorias?.[texto.trim().toLowerCase()]
  if (achada) categoria.value = achada
}

const erro = computed(() => props.erro || erroLocal.value)

const salvar = async () => {
  erroLocal.value = null

  const numero = Number(valor.value)
  if (!valor.value || !Number.isFinite(numero) || numero <= 0) {
    erroLocal.value = 'Informe um valor maior que zero.'
    return
  }
  if (!descricao.value.trim()) {
    erroLocal.value = 'Informe a descrição do lançamento.'
    return
  }
  if (!categoria.value.trim()) {
    erroLocal.value = 'Informe a categoria.'
    return
  }
  if (!orcamento.value) {
    erroLocal.value = 'Informe o orçamento (data-chave).'
    return
  }

  salvandoLocal.value = true

  try {
    // ⚠️ Data e conta VAZIAS: é o que marca o lançamento como futuro.
    await appendEntry({
      data: '',
      conta: '',
      valor: sinal.value === '-' ? -Math.abs(numero) : Math.abs(numero),
      descricao: descricao.value.trim(),
      categoria: categoria.value.trim(),
      orcamento: orcamento.value,
    })

    emit('saved')
    emit('close')
  } catch (err) {
    console.error('[FutureEntry] Erro ao salvar:', err)
    erroLocal.value = err instanceof Error ? err.message : 'Erro ao salvar o lançamento.'
  } finally {
    salvandoLocal.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div v-if="show" class="modal" @click.self="emit('close')">
      <div class="modal__content">
        <button class="modal__close" aria-label="Fechar" @click="emit('close')">×</button>
        <h3 class="modal__title">{{ showTabs ? 'Novo lançamento' : 'Lançamento futuro' }}</h3>
        <EntryTypeTabs v-if="showTabs" active="future" @select="(t) => emit('select-type', t)" />

        <p class="modal__hint">
          Fica sem data e sem conta — você preenche depois, na tela de Lançamentos.
        </p>

        <form class="modal__form" @submit.prevent="salvar">
          <div class="form-group">
            <label for="futuroValor">Valor</label>
            <div class="valor">
              <button
                type="button"
                class="valor__sinal"
                :class="sinal === '-' ? 'valor__sinal--expense' : 'valor__sinal--income'"
                aria-label="Alternar sinal"
                @click="sinal = sinal === '-' ? '+' : '-'"
              >
                {{ sinal }}
              </button>
              <input
                id="futuroValor"
                v-model="valor"
                type="number"
                class="form-control"
                step="0.01"
                min="0"
                placeholder="0,00"
              />
            </div>
          </div>

          <div class="form-group">
            <label for="futuroDescricao">Descrição</label>
            <input
              id="futuroDescricao"
              v-model="descricao"
              type="text"
              class="form-control"
              list="futuroDescricoes"
              placeholder="Descrição do lançamento"
              autocomplete="off"
              @change="preencherCategoria(descricao)"
            />
            <datalist id="futuroDescricoes">
              <option v-for="item in descricoes.slice(0, 30)" :key="item" :value="item"></option>
            </datalist>
          </div>

          <div class="form-group">
            <label for="futuroCategoria">Categoria</label>
            <input
              id="futuroCategoria"
              v-model="categoria"
              type="text"
              class="form-control"
              list="futuroCategorias"
              placeholder="Digite uma categoria"
              autocomplete="off"
            />
            <datalist id="futuroCategorias">
              <option v-for="item in categorias" :key="item" :value="item"></option>
            </datalist>
            <span v-if="carregandoSugestoes" class="form-group__hint">Carregando categorias...</span>
          </div>

          <div class="form-group">
            <label for="futuroOrcamento">Orçamento (data-chave)</label>
            <input id="futuroOrcamento" v-model="orcamento" type="date" class="form-control" />
          </div>

          <p v-if="erro" class="modal__feedback">{{ erro }}</p>

          <div class="modal__actions">
            <button type="button" class="modal__button" :disabled="salvandoLocal" @click="emit('close')">
              Cancelar
            </button>
            <button type="submit" class="modal__button modal__button--primary" :disabled="salvandoLocal">
              {{ salvandoLocal ? 'Salvando...' : 'Salvar' }}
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
  margin: 0 0 0.25rem 0;
  font-size: 1.1rem;
}

.modal__hint {
  font-size: 0.78rem;
  color: var(--color-text-light);
  margin: 0 0 1rem 0;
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

.form-group__hint {
  font-size: 0.75rem;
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

.valor {
  display: flex;
  gap: 0.5rem;
}

.valor__sinal {
  width: 2.6rem;
  border-radius: 4px;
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

.modal__button:disabled {
  opacity: 0.6;
}
</style>
