<script setup lang="ts">
/**
 * Menu do FAB do Dashboard.
 *
 * Porta de `src/components/fab-menu.ts` (app web): o botão flutuante abre um
 * menu com as opções de lançamento:
 *
 *   - 💲 Receita/despesa   (o EntryModal que o PWA já tinha)
 *   - 📅 Lançamento futuro
 *   - ⇄ Transferência
 *   - ⚖️ Ajuste de saldo
 *
 * No app web as opções ficam num menu que abre ao lado do FAB; no celular
 * elas sobem empilhadas acima do FAB (que vira um "×" pra fechar).
 */
import { ref, onMounted, onUnmounted } from 'vue'

export type FabAction = 'entry' | 'future' | 'transfer' | 'balance'

const emit = defineEmits<{
  (e: 'select', action: FabAction): void
}>()

const aberto = ref(false)

const OPCOES: { id: FabAction; icon: string; label: string }[] = [
  { id: 'balance', icon: '⚖️', label: 'Ajuste de saldo' },
  { id: 'transfer', icon: '⇄', label: 'Transferência' },
  { id: 'future', icon: '📅', label: 'Lançamento futuro' },
  { id: 'entry', icon: '💲', label: 'Receita/despesa' },
]

const alternar = () => {
  aberto.value = !aberto.value
}

const escolher = (action: FabAction) => {
  aberto.value = false
  emit('select', action)
}

/** Fecha o menu ao clicar fora dele. */
const cliqueFora = (event: MouseEvent) => {
  if (!aberto.value) return
  const alvo = event.target as HTMLElement
  if (!alvo.closest('.fab-menu')) aberto.value = false
}

/** Fecha o menu com ESC. */
const teclaEsc = (event: KeyboardEvent) => {
  if (event.key === 'Escape') aberto.value = false
}

onMounted(() => {
  document.addEventListener('click', cliqueFora)
  document.addEventListener('keydown', teclaEsc)
})

onUnmounted(() => {
  document.removeEventListener('click', cliqueFora)
  document.removeEventListener('keydown', teclaEsc)
})
</script>

<template>
  <div class="fab-menu" :class="{ 'fab-menu--aberto': aberto }">
    <div class="fab-menu__opcoes">
      <button
        v-for="opcao in OPCOES"
        :key="opcao.id"
        type="button"
        class="fab-menu__opcao"
        @click.stop="escolher(opcao.id)"
      >
        <span class="fab-menu__icone" aria-hidden="true">{{ opcao.icon }}</span>
        <span class="fab-menu__label">{{ opcao.label }}</span>
      </button>
    </div>

    <button
      class="fab-menu__botao"
      type="button"
      :aria-expanded="aberto"
      :aria-label="aberto ? 'Fechar menu' : 'Adicionar lançamento'"
      title="Adicionar"
      @click.stop="alternar"
    >
      {{ aberto ? '×' : '+' }}
    </button>
  </div>
</template>

<style scoped>
.fab-menu {
  position: fixed;
  right: 1.25rem;
  bottom: 90px;
  z-index: 900;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.6rem;
}

.fab-menu__opcoes {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.5rem;
  opacity: 0;
  transform: translateY(8px);
  pointer-events: none;
  transition: opacity 0.18s ease, transform 0.18s ease;
}

.fab-menu--aberto .fab-menu__opcoes {
  opacity: 1;
  transform: translateY(0);
  pointer-events: auto;
}

.fab-menu__opcao {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem;
  border-radius: 999px;
  border: 1px solid var(--color-border);
  background: var(--color-card-background);
  color: var(--color-text-dark);
  font-size: 0.85rem;
  font-weight: 500;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12);
}

.fab-menu__opcao:active {
  background: var(--color-background-light);
}

.fab-menu__icone {
  font-size: 1rem;
  line-height: 1;
}

.fab-menu__botao {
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
}
</style>
