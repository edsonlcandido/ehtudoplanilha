<script setup lang="ts">
/**
 * Modal de adicionar/editar categoria.
 *
 * Porta do modal do app web: nome (obrigatório) + tipo. O campo de tipo tem
 * as SUGESTÕES (tipos já usados nas categorias existentes) em chips — no
 * app web isso é um autocomplete; no celular os chips são mais naturais.
 *
 * A validação (nome obrigatório / nome duplicado) fica na PÁGINA, que é quem
 * conhece a lista inteira — o modal só exibe o erro recebido.
 */
import { ref, computed, watch } from 'vue'
import type { Categoria } from '../../types/categorias'

const props = defineProps<{
  show: boolean
  /** null = nova categoria. */
  categoria: Categoria | null
  /** tipos já usados (sugestões). */
  tiposSugeridos: string[]
  /** erro vindo da validação/salvamento. */
  erro: string | null
  salvando?: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'save', payload: { categoria: string; tipo: string }): void
}>()

const nome = ref('')
const tipo = ref('')

const titulo = computed(() => (props.categoria ? 'Editar Categoria' : 'Nova Categoria'))

watch(
  () => props.show,
  (visivel) => {
    if (!visivel) return
    nome.value = props.categoria?.categoria || ''
    tipo.value = props.categoria?.tipo || ''
  },
  { immediate: true }
)

const usarTipo = (valor: string) => {
  tipo.value = valor
}

const salvar = () => {
  emit('save', { categoria: nome.value, tipo: tipo.value })
}
</script>

<template>
  <Teleport to="body">
    <div v-if="show" class="modal" @click.self="emit('close')">
      <div class="modal__content">
        <button class="modal__close" aria-label="Fechar" @click="emit('close')">×</button>
        <h3 class="modal__title">{{ titulo }}</h3>

        <form class="modal__form" @submit.prevent="salvar">
          <div class="field">
            <label for="categoriaNome">Nome da Categoria *</label>
            <input
              id="categoriaNome"
              v-model="nome"
              type="text"
              class="control"
              placeholder="Ex: Alimentação, Transporte..."
              autocomplete="off"
            />
          </div>

          <div class="field">
            <label for="categoriaTipo">Tipo</label>
            <input
              id="categoriaTipo"
              v-model="tipo"
              type="text"
              class="control"
              placeholder="Digite ou selecione o tipo"
              autocomplete="off"
            />

            <div v-if="props.tiposSugeridos.length" class="sugestoes">
              <span class="sugestoes__label">Sugestões:</span>
              <button
                v-for="sugestao in props.tiposSugeridos"
                :key="sugestao"
                type="button"
                class="sugestoes__chip"
                :class="{ 'sugestoes__chip--ativo': tipo.toUpperCase() === sugestao }"
                @click="usarTipo(sugestao)"
              >
                {{ sugestao.charAt(0) + sugestao.slice(1).toLowerCase() }}
              </button>
            </div>
          </div>

          <p v-if="props.erro" class="modal__feedback">{{ props.erro }}</p>

          <div class="modal__actions">
            <button type="button" class="modal__button" :disabled="props.salvando" @click="emit('close')">
              Cancelar
            </button>
            <button type="submit" class="modal__button modal__button--primary" :disabled="props.salvando">
              {{ props.salvando ? 'Salvando...' : 'Salvar' }}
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

/* Sugestões de tipo (chips) */
.sugestoes {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
  margin-top: 0.2rem;
}

.sugestoes__label {
  font-size: 0.78rem;
  color: var(--color-text-light);
}

.sugestoes__chip {
  font-size: 0.78rem;
  font-weight: 600;
  padding: 0.25rem 0.6rem;
  border-radius: 999px;
  border: 1px solid var(--color-border);
  background: var(--color-background-light);
  color: var(--color-text-dark);
}

.sugestoes__chip--ativo {
  border-color: var(--color-primary);
  color: var(--color-primary);
  background: rgba(59, 130, 246, 0.1);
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
