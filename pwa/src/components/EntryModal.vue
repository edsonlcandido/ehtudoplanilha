<script setup lang="ts">
import { ref, watch, computed, onMounted } from 'vue'
import type { CartaoData, GetEntriesResponse, GetCategoriesResponse } from '../types'
import pb from '../pocketbase'
import EntryTypeTabs, { type EntryType } from './lancamentos/EntryTypeTabs.vue'
import { fetchContas as fetchContasDaPlanilha } from '../services/contas'

interface Props {
  show: boolean
  cartao: CartaoData | null
  contas: string[]
  categorias: string[]
  /** abas de tipo no topo (modal aberto pelo FAB de lançamentos) */
  showTabs?: boolean
}

interface Emits {
  (e: 'close'): void
  (e: 'save', cartao: CartaoData): void
  (e: 'select-type', type: EntryType): void
}

const props = defineProps<Props>()
const emit = defineEmits<Emits>()

// Estados para dados das APIs
const apiContas = ref<string[]>([])
/** Contas cadastradas na aba "Contas" (inclusive sem lançamento ainda). */
const contasDaPlanilha = ref<string[]>([])
const apiCategorias = ref<string[]>([])
const isLoadingContas = ref(false)
const isLoadingCategorias = ref(false)

// Buscar contas únicas da API de entries
const fetchContas = async () => {
  const entriesUrl = '/get-sheet-entries'
  if (!entriesUrl) {
    console.warn('endpoint /get-sheet-entries indisponível')
    return
  }

  isLoadingContas.value = true
  try {
    // Obter token de autenticação do PocketBase
    const token = pb.authStore.token
    
    const headers: HeadersInit = {
      'Content-Type': 'application/json'
    }
    
    // Adicionar token se estiver disponível
    if (token) {
      headers['Authorization'] = `${token}`
    }
    
    const response = await fetch(entriesUrl, {
      method: 'GET',
      headers
    })
    
    if (response.ok) {
      const data: GetEntriesResponse = await response.json()
      if (data.success && data.entries) {
        // Extrair contas únicas
        const contasSet = new Set<string>()
        data.entries.forEach(entry => {
          if (entry.conta && entry.conta.trim() !== '') {
            contasSet.add(entry.conta.trim())
          }
        })
        apiContas.value = Array.from(contasSet).sort()
        console.log(`✅ ${apiContas.value.length} contas únicas carregadas`)
      }
    } else {
      console.warn(`⚠️ Erro ao buscar contas: ${response.status} ${response.statusText}`)
    }
  } catch (error) {
    console.warn('⚠️ Erro ao buscar contas:', error)
  } finally {
    isLoadingContas.value = false
  }
}

// Buscar categorias da API
const fetchCategorias = async () => {
  const categoriesUrl = '/get-sheet-categories'
  if (!categoriesUrl) {
    console.warn('endpoint /get-sheet-categories indisponível')
    return
  }

  isLoadingCategorias.value = true
  try {
    // Obter token de autenticação do PocketBase
    const token = pb.authStore.token
    
    const headers: HeadersInit = {
      'Content-Type': 'application/json'
    }
    
    // Adicionar token se estiver disponível
    if (token) {
      headers['Authorization'] = `${token}`
    }
    
    const response = await fetch(categoriesUrl, {
      method: 'GET',
      headers
    })
    
    if (response.ok) {
      const data: GetCategoriesResponse = await response.json()
      if (data.success && data.categories) {
        apiCategorias.value = data.categories
        console.log(`✅ ${apiCategorias.value.length} categorias carregadas`)
      }
    } else {
      console.warn(`⚠️ Erro ao buscar categorias: ${response.status} ${response.statusText}`)
    }
  } catch (error) {
    console.warn('⚠️ Erro ao buscar categorias:', error)
  } finally {
    isLoadingCategorias.value = false
  }
}

// Buscar dados quando o modal for aberto pela primeira vez
const dataLoaded = ref(false)
watch(() => props.show, (isShown) => {
  if (isShown && !dataLoaded.value) {
    dataLoaded.value = true
    fetchContas()
    fetchCategorias()
    // Paridade com a edição: conta cadastrada na aba "Contas" mas ainda
    // sem lançamento também entra nas sugestões.
    fetchContasDaPlanilha()
      .then((resposta) => {
        contasDaPlanilha.value = resposta.contas.map((item) => item.conta)
      })
      .catch((error) => console.warn('⚠️ Erro ao buscar contas da planilha:', error))
  }
})

// Combinar contas das props com contas da API
const allContas = computed(() => {
  const combined = [...props.contas, ...apiContas.value, ...contasDaPlanilha.value]
  return Array.from(new Set(combined)).sort()
})

// Combinar categorias das props com categorias da API
const allCategorias = computed(() => {
  const combined = [...props.categorias, ...apiCategorias.value]
  return Array.from(new Set(combined)).sort()
})

// Form data
const formData = ref<CartaoData>({
  data: '',
  conta: '',
  valor: 0,
  descricao: '',
  categoria: '',
  orcamento: '',
  observacao: ''
})

// Valor sign state (for toggle button)
const valorSign = ref<'-' | '+'>('-')

// Computed property for valor input (always absolute value)
const valorAbsoluto = computed({
  get: () => Math.abs(formData.value.valor),
  set: (value: number) => {
    formData.value.valor = Math.abs(value)
  }
})

// Autocomplete states
const showContaAutocomplete = ref(false)
const showCategoriaAutocomplete = ref(false)
const contaInput = ref<HTMLInputElement | null>(null)
const categoriaInput = ref<HTMLInputElement | null>(null)

// Filtered options for autocomplete
const normalizarBusca = (texto: string) =>
  texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

const filteredContas = computed(() => {
  if (!formData.value.conta) return allContas.value
  const busca = normalizarBusca(formData.value.conta)
  return allContas.value.filter(conta => normalizarBusca(conta).includes(busca))
})

const filteredCategorias = computed(() => {
  if (!formData.value.categoria) return allCategorias.value
  const busca = normalizarBusca(formData.value.categoria)
  return allCategorias.value.filter(categoria => normalizarBusca(categoria).includes(busca))
})

// Toggle valor sign
const toggleValorSign = () => {
  valorSign.value = valorSign.value === '-' ? '+' : '-'
}

// Watch for prop changes to update form data
watch(() => props.cartao, (newCartao) => {
  if (newCartao) {
    formData.value = { ...newCartao, valor: Math.abs(newCartao.valor) }
    // Set the sign based on the original valor.
    // Valor 0 = lançamento novo (nenhum sinal definido): começa como despesa
    // ('-'), que é o padrão do app web.
    valorSign.value = newCartao.valor < 0 ? '-' : newCartao.valor > 0 ? '+' : '-'
  }
}, { immediate: true })

// Handle autocomplete selection
const selectConta = (conta: string) => {
  formData.value.conta = conta
  showContaAutocomplete.value = false
}

const selectCategoria = (categoria: string) => {
  formData.value.categoria = categoria
  showCategoriaAutocomplete.value = false
}

// Convert date string "DD/MM/YYYY" to Excel epoch number
const convertToExcelEpoch = (dateString: string): number => {
  if (!dateString) return 0
  
  const parts = dateString.split('/')
  if (parts.length !== 3) return 0
  
  const day = parseInt(parts[0], 10)
  const month = parseInt(parts[1], 10)
  const year = parseInt(parts[2], 10)
  
  // Use UTC to avoid timezone issues
  // Create date at noon UTC to avoid any edge cases with timezone conversions
  const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0))
  
  // Excel epoch starts at December 30, 1899 at noon UTC
  const excelEpoch = new Date(Date.UTC(1899, 11, 30, 12, 0, 0))
  
  // Calculate difference in milliseconds and convert to days
  const diffTime = date.getTime() - excelEpoch.getTime()
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24))
  
  return diffDays
}

// Handle form submission
const handleSubmit = async () => {
  if (!formData.value.descricao || !formData.value.categoria || !formData.value.orcamento) {
    alert('Por favor, preencha os campos obrigatórios: Descrição, Categoria e Orçamento')
    return
  }
  
  // Apply the sign to the valor
  const finalValor = valorSign.value === '-' ? -Math.abs(formData.value.valor) : Math.abs(formData.value.valor)
  const dataToSave = { ...formData.value, valor: finalValor }
  
  // Para desenvolvimento: simular envio bem-sucedido (apenas em DEV, não em produção com testLogin)
  const isDevelopment = import.meta.env.DEV
  
  if (isDevelopment) {
    console.log('✅ Modo desenvolvimento: simulando envio bem-sucedido')
    console.log('📦 Dados a serem salvos:', dataToSave)
    
    // Simula tempo de processamento
    await new Promise(resolve => setTimeout(resolve, 500))
    
    // Emit save event to notify parent that the entry was saved successfully
    emit('save', dataToSave)
    emit('close')
    return
  }
  
  // Send data to append-entry endpoint
  const appendEntryUrl = '/append-entry'
  if (!appendEntryUrl) {
    console.warn('endpoint /append-entry indisponível')
    emit('save', dataToSave)
    return
  }
  
  try {
    // Obter token de autenticação do PocketBase
    const token = pb.authStore.token
    
    const headers: HeadersInit = {
      'Content-Type': 'application/json'
    }
    
    // Adicionar token se estiver disponível
    if (token) {
      headers['Authorization'] = `${token}`
    }
    
    // Preparar body no formato esperado pela API
    const requestBody = {
      data: dataToSave.data,
      conta: dataToSave.conta,
      valor: dataToSave.valor,
      descricao: dataToSave.descricao,
      categoria: dataToSave.categoria,
      orcamento: convertToExcelEpoch(dataToSave.orcamento),
      obs: dataToSave.observacao
    }
    
    console.log('📤 Enviando requisição para:', appendEntryUrl)
    console.log('📦 Body da requisição:', requestBody)
    console.log('🔑 Token presente:', !!token)
    
    const response = await fetch(appendEntryUrl, {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      headers,
      body: JSON.stringify(requestBody)
    })
    
    console.log('📥 Status da resposta:', response.status, response.statusText)
    
    if (response.ok) {
      const responseData = await response.json()
      console.log('✅ Resposta da API:', responseData)
      console.log('✅ Lançamento enviado com sucesso')
      // Emit save event to notify parent that the entry was saved successfully
      emit('save', dataToSave)
      emit('close')
    } else {
      console.error(`❌ Erro ao enviar lançamento: ${response.status} ${response.statusText}`)
      const errorText = await response.text()
      console.error('❌ Detalhes do erro:', errorText)
      alert(`Erro ao enviar lançamento: ${response.status} ${response.statusText}\n${errorText}`)
    }
  } catch (error) {
    console.error('❌ Erro ao enviar lançamento:', error)
    console.error('❌ Tipo de erro:', error instanceof TypeError ? 'TypeError (Network/CORS)' : 'Outro erro')
    alert(`Erro ao enviar lançamento: ${error instanceof Error ? error.message : 'Erro desconhecido'}\n\nVerifique sua conexão e tente novamente.`)
  }
}

// Handle modal close
const handleClose = () => {
  emit('close')
}

// Handle clicks outside autocomplete to close it
const handleClickOutside = (event: MouseEvent) => {
  const target = event.target as HTMLElement
  if (showContaAutocomplete.value && !target.closest('.form-group')) {
    showContaAutocomplete.value = false
  }
  if (showCategoriaAutocomplete.value && !target.closest('.form-group')) {
    showCategoriaAutocomplete.value = false
  }
}

// Format date input to match expected format
const formatDateForInput = (dateString: string): string => {
  // Espera "23/09/2025 15:02" e converte para "2025-09-23T15:02"
  if (!dateString) return ''
  
  const parts = dateString.split(' ')
  if (parts.length !== 2) return ''
  
  const dateParts = parts[0].split('/')
  if (dateParts.length !== 3) return ''
  
  return `${dateParts[2]}-${dateParts[1]}-${dateParts[0]}T${parts[1]}`
}

const formatDateForOutput = (dateString: string): string => {
  // Converte "2025-09-23T15:02" para "23/09/2025 15:02"
  if (!dateString) return ''
  
  const date = new Date(dateString)
  const day = String(date.getDate()).padStart(2, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const year = date.getFullYear()
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  
  return `${day}/${month}/${year} ${hours}:${minutes}`
}

const formatOrcamentoForInput = (dateString: string): string => {
  // Espera "23/09/2025" e converte para "2025-09-23"
  if (!dateString) return ''
  
  const parts = dateString.split('/')
  if (parts.length !== 3) return ''
  
  return `${parts[2]}-${parts[1]}-${parts[0]}`
}

const formatOrcamentoForOutput = (dateString: string): string => {
  // Converte "2025-09-23" para "23/09/2025"
  if (!dateString) return ''
  
  const parts = dateString.split('-')
  if (parts.length !== 3) return ''
  
  return `${parts[2]}/${parts[1]}/${parts[0]}`
}

// Computed properties for date inputs
const dataInput = computed({
  get: () => formatDateForInput(formData.value.data),
  set: (value: string) => {
    formData.value.data = formatDateForOutput(value)
  }
})

const orcamentoInput = computed({
  get: () => formatOrcamentoForInput(formData.value.orcamento),
  set: (value: string) => {
    formData.value.orcamento = formatOrcamentoForOutput(value)
  }
})
</script>

<template>
  <Teleport to="body">
    <div v-if="show" class="entry-modal" @click="handleClose" @mousedown="handleClickOutside">
      <div class="entry-modal__content" @click.stop>
        <button class="entry-modal__close" @click="handleClose" aria-label="Fechar">
          ×
        </button>
        
        <h3 class="entry-modal__title">{{ showTabs ? 'Novo lançamento' : 'Lançamento de Despesa/Receita' }}</h3>
        <EntryTypeTabs v-if="showTabs" active="entry" @select="(t) => emit('select-type', t)" />
        
        <form @submit.prevent="handleSubmit" class="entry-modal__form">
          <fieldset>
            <!-- Data -->
            <div class="form-group">
              <label for="expenseDate">Data:</label>
              <input
                type="datetime-local"
                id="expenseDate"
                v-model="dataInput"
                class="form-control"
              />
            </div>

            <!-- Conta com Autocomplete -->
            <div class="form-group">
              <label for="expenseAccount">Conta:</label>
              <input
                type="text"
                id="expenseAccount"
                ref="contaInput"
                v-model="formData.conta"
                @focus="showContaAutocomplete = true"
                @input="showContaAutocomplete = true"
                class="form-control"
                placeholder="Ex: Conta Corrente"
                autocomplete="off"
              />
              <div v-if="showContaAutocomplete && filteredContas.length > 0" class="autocomplete-dropdown">
                <div
                  v-for="conta in filteredContas"
                  :key="conta"
                  class="autocomplete-item"
                  @click="selectConta(conta)"
                >
                  {{ conta }}
                </div>
              </div>
            </div>

            <!-- Valor com toggle -->
            <div class="form-group valor-toggle-group">
              <label for="expenseValue">Valor:</label>
              <div class="valor-toggle-container">
                <button
                  type="button"
                  @click="toggleValorSign"
                  class="button outline entry-toggle"
                  :class="valorSign === '-' ? 'entry-toggle--expense' : 'entry-toggle--income'"
                  aria-label="Alternar sinal"
                >
                  {{ valorSign }}
                </button>
                <input
                  type="number"
                  id="expenseValue"
                  v-model.number="valorAbsoluto"
                  class="form-control"
                  step="0.01"
                  min="0"
                  placeholder="0,00"
                  required
                />
              </div>
            </div>

            <!-- Descrição -->
            <div class="form-group">
              <label for="expenseDescription">Descrição:</label>
              <input
                type="text"
                id="expenseDescription"
                v-model="formData.descricao"
                class="form-control"
                placeholder="Descrição da despesa"
                required
              />
            </div>

            <!-- Categoria com Autocomplete -->
            <div class="form-group">
              <label for="expenseCategory">Categoria:</label>
              <input
                type="text"
                id="expenseCategory"
                ref="categoriaInput"
                v-model="formData.categoria"
                @focus="showCategoriaAutocomplete = true"
                @input="showCategoriaAutocomplete = true"
                class="form-control"
                placeholder="Digite uma categoria"
                required
                autocomplete="off"
              />
              <div v-if="showCategoriaAutocomplete && filteredCategorias.length > 0" class="autocomplete-dropdown">
                <div
                  v-for="categoria in filteredCategorias"
                  :key="categoria"
                  class="autocomplete-item"
                  @click="selectCategoria(categoria)"
                >
                  {{ categoria }}
                </div>
              </div>
            </div>

            <!-- Orçamento -->
            <div class="form-group">
              <label for="expenseBudget">Orçamento (data-chave):</label>
              <input
                type="date"
                id="expenseBudget"
                v-model="orcamentoInput"
                class="form-control"
                required
              />
            </div>

            <!-- Observação -->
            <div class="form-group">
              <label for="expenseObservation">Observação:</label>
              <textarea
                id="expenseObservation"
                v-model="formData.observacao"
                rows="3"
                class="form-control"
                placeholder="Observações adicionais (opcional)"
              ></textarea>
            </div>

            <!-- Botões -->
            <div class="form-actions">
              <button type="button" class="button outline" @click="handleClose">
                Cancelar
              </button>
              <button type="submit" class="button primary">
                Salvar
              </button>
            </div>
          </fieldset>
        </form>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
/* Modal overlay */
.entry-modal {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10000;
  padding: 1rem 1rem 90px 1rem;
  overflow-y: auto;
}

/* Modal content */
.entry-modal__content {
  background: var(--color-card-background);
  padding: 1.5rem;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  max-width: 480px;
  width: 90%;
  position: relative;
  max-height: 90vh;
  overflow: auto;
}

/* Close button */
.entry-modal__close {
  position: absolute;
  top: 1rem;
  right: 1rem;
  background: none;
  border: none;
  font-size: 1.5rem;
  line-height: 1;
  color: var(--color-text-light);
  cursor: pointer;
  padding: 0;
  width: 1.5rem;
  height: 1.5rem;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: color 0.2s ease;
}

.entry-modal__close:hover {
  color: var(--color-text-dark);
}

/* Title */
.entry-modal__title {
  margin: 0 0 1.5rem 0;
  font-size: 1.1rem;
  font-weight: 600;
  color: var(--color-text-dark);
}

/* Form */
.entry-modal__form {
  width: 100%;
}

fieldset {
  border: none;
  padding: 0;
  margin: 0;
}

/* Form groups */
.form-group {
  margin-bottom: 1.25rem;
  position: relative;
}

.form-group label {
  display: block;
  margin-bottom: 0.5rem;
  font-weight: 600;
  color: var(--color-text-dark);
  font-size: 0.9rem;
}

/* Form controls */
.form-control {
  width: 100%;
  padding: 0.625rem;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  font-size: 0.95rem;
  color: var(--color-text-dark);
  background-color: white;
  box-sizing: border-box;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
  font-family: inherit;
}

.form-control:focus {
  outline: none;
  border-color: var(--color-primary);
  box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.2);
}

.form-control::placeholder {
  color: var(--color-text-light);
}

textarea.form-control {
  resize: vertical;
  min-height: 70px;
  font-family: inherit;
}

/* Valor toggle group */
.valor-toggle-group {
  margin-bottom: 1.25rem;
}

.valor-toggle-container {
  display: flex;
  gap: 0.5rem;
  align-items: stretch;
}

.entry-toggle {
  flex-shrink: 0;
  width: 3rem;
  padding: 0.625rem;
  font-size: 1.25rem;
  font-weight: bold;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background-color: var(--color-background-light);
  cursor: pointer;
  transition: all 0.2s ease;
  display: flex;
  align-items: center;
  justify-content: center;
}

.entry-toggle:hover {
  opacity: 0.9;
}

.entry-toggle--expense {
  background-color: var(--color-background-light);
  color: var(--color-accent);
  border-color: var(--color-border);
}

.entry-toggle--expense:hover {
  background-color: rgba(239, 68, 68, 0.1);
  border-color: rgba(239, 68, 68, 0.3);
}

.entry-toggle--income {
  background-color: var(--color-background-light);
  color: var(--color-secondary);
  border-color: var(--color-border);
}

.entry-toggle--income:hover {
  background-color: rgba(16, 185, 129, 0.1);
  border-color: rgba(16, 185, 129, 0.3);
}

.valor-toggle-container .form-control {
  flex: 1;
}

/* Autocomplete dropdown */
.autocomplete-dropdown {
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  background-color: var(--color-card-background);
  border: 1px solid var(--color-border);
  border-top: none;
  border-radius: 0 0 4px 4px;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
  max-height: 200px;
  overflow-y: auto;
  z-index: 10;
  margin-top: -1px;
}

.autocomplete-item {
  padding: 0.625rem;
  cursor: pointer;
  transition: background-color 0.2s ease;
  font-size: 0.95rem;
  color: var(--color-text-dark);
}

.autocomplete-item:hover {
  background-color: var(--color-background-light);
}

.autocomplete-item:not(:last-child) {
  border-bottom: 1px solid var(--color-border);
}

/* Form actions */
.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.75rem;
  margin-top: 1.5rem;
  padding-top: 1.5rem;
  border-top: 1px solid var(--color-border);
}

/* Buttons */
.button {
  padding: 0.625rem 1.5rem;
  border-radius: 6px;
  font-size: 0.95rem;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s ease;
  border: 1px solid transparent;
}

.button.outline {
  background-color: var(--color-card-background);
  color: var(--color-text-dark);
  border-color: var(--color-border);
}

.button.outline:hover {
  background-color: var(--color-background-light);
  border-color: var(--color-primary);
}

.button.primary {
  background-color: var(--color-primary);
  color: white;
  border-color: var(--color-primary);
}

.button.primary:hover {
  background-color: var(--color-hover-blue);
  border-color: var(--color-hover-blue);
}

/* Responsive */
@media (max-width: 640px) {
  .entry-modal {
    padding: 0;
  }

  .entry-modal__content {
    max-height: 90vh;
    border-radius: 0;
    margin: 1rem;
  }

  .entry-modal__title {
    font-size: 1.1rem;
    padding-right: 2rem;
  }

  .form-actions {
    flex-direction: row;
  }

  .button {
    width: 100%;
  }
  .entry-toggle {
    width: 2.5rem;
    font-size: 1rem;
  }
}
</style>
