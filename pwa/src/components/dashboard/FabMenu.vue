<script setup lang="ts">
/**
 * Botão flutuante (+) do Dashboard do PWA.
 *
 * Um clique abre direto o modal "Novo lançamento" com as abas de tipo no
 * topo (Receita/Despesa | Futuro | Transferência | Ajuste) — mesmo
 * comportamento da página de Lançamentos e do app web. O menu expandido
 * antigo (opções empilhadas acima do FAB) foi aposentado: a escolha do
 * tipo agora é feita dentro do modal, nas abas.
 */
const emit = defineEmits<{
  (e: 'open'): void
}>()
</script>

<template>
  <button
    class="fab-menu__botao"
    type="button"
    aria-label="Adicionar lançamento"
    title="Adicionar lançamento"
    @click="emit('open')"
  >
    +
  </button>
</template>

<style scoped>
.fab-menu__botao {
  position: fixed;
  right: 1.25rem;
  bottom: 90px;
  z-index: 900;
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
