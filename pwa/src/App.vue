<script setup lang="ts">
import { useRouter, useRoute } from 'vue-router'
import pb, { SESSAO_INVALIDA_EVENT } from './pocketbase' // Import PocketBase instance
import { computed, onMounted, onUnmounted } from 'vue'
import BottomNav from './components/BottomNav.vue'
import { startSessionKeepAlive } from './services/session'

const router = useRouter()
const route = useRoute()

const logout = () => {
  pb.authStore.clear()
  router.push('/login')
}

// Check auth status on app load or route change
router.isReady().then(() => {
  if (router.currentRoute.value.meta.requiresAuth && !pb.authStore.isValid) {
    // Allow for testing
    const isTestLogin = sessionStorage.getItem('testLogin') === 'true'
    if (!isTestLogin) {
      router.push('/login')
    }
  }
})

// Sessão recusada pelo servidor (401): o interceptor global em
// pocketbase.ts limpa o `pocketbase_auth` do localStorage e dispara este
// evento. Aqui a gente só leva o usuário de volta pra tela de login.
const onSessaoInvalida = () => {
  router.push('/login')
}

onMounted(() => {
  window.addEventListener(SESSAO_INVALIDA_EVENT, onSessaoInvalida)
  // Keep-alive: renova o token do PocketBase antes de expirar (7 dias).
  startSessionKeepAlive()
})

onUnmounted(() => {
  window.removeEventListener(SESSAO_INVALIDA_EVENT, onSessaoInvalida)
})

// Dashboard URL derivado (dev=localhost:5173, prod=relativo)
const showBottomNav = computed(() => route.path !== '/login')

// Check if user is logged in to show menu
// Using route.path to make it reactive to navigation changes
const isLoggedIn = computed(() => {
  // Force reactivity by referencing route.path
  const currentPath = route.path
  return (pb.authStore.isValid || sessionStorage.getItem('testLogin') === 'true') && currentPath !== '/login'
})
</script>

<template>
  <div id="app-container" :class="{ 'app-container--agent': route.path === '/agent' }">
    <nav class="app-header">
      
      <h1 class="app-title">Planilha Eh Tudo</h1>

    </nav>
    <main class="app-content" :class="{ 'app-content--agent': route.path === '/agent' }">
      <router-view></router-view>
    </main>

    <!-- Navegação principal: fica em todas as telas (menos o login) -->
    <BottomNav v-if="showBottomNav" />
  </div>
</template>

<style scoped>
#app-container {
  display: flex;
  flex-direction: column;
  /*
   * `100dvh` (altura dinâmica) em vez de `100vh`: no celular a janela real
   * encolhe quando a barra de endereço some ou o teclado abre. Com `100vh` o
   * app ficaria mais alto que a área visível e o campo de texto (tela do
   * Agente) ficaria escondido embaixo do teclado. O `100vh` fica como
   * fallback para navegadores sem `dvh`.
   */
  min-height: 100vh;
  min-height: 100dvh;
  background-color: var(--color-background-light);
}

.app-header {
  background-color: var(--color-card-background);
  padding: 1rem;
  border-bottom: 1px solid var(--color-border);
  display: flex;
  justify-content: center;
  align-items: center;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.05);
}

.app-title {
  font-size: 1.25rem; /* Mobile first */
  font-weight: bold;
  color: var(--color-text-dark);
}

.app-content {
  flex-grow: 1;
  padding: 1rem;
  /*
   * Largura FIXA (não fit-content): como `.app-content` é um item de um
   * flex-column, o `margin: 0 auto` do desktop desliga o `stretch` e a caixa
   * passa a se dimensionar pelo CONTEÚDO. Aí a largura mudava a cada clique
   * num card de orçamento (o card selecionado cresce e a barra de rolagem
   * aparece) — a tela encolhia e depois voltava a crescer sozinha.
   * Com `width: 100%` + `box-sizing: border-box` a largura fica estável.
   */
  width: 100%;
  box-sizing: border-box;
  /* Adjust max-width for larger screens if needed, but start full-width for mobile */
}

@media (min-width: 768px) {
  .app-title {
    font-size: 1.75rem;
  }
  .app-content {
    max-width: 1200px;
    margin: 0 auto;
    padding: 1.5rem;
  }
}

/*
 * Tela do Agente (chat): a página é uma coluna de altura CHEIA — a lista de
 * mensagens rola por dentro e o campo de texto fica PINADO no rodapé.
 *
 * O menu inferior (`BottomNav`) é `position: fixed`, ou seja, flutua por cima
 * do conteúdo. Sem reservar a altura dele, o campo de texto fica ATRÁS do
 * menu (o bug). Aqui o `.app-content` vira flex column (a página preenche com
 * `flex: 1`) e o `padding-bottom` reserva a altura do menu.
 *
 * Estas regras ficam no FIM do arquivo de propósito: as regras acima usam o
 * atalho `padding`, que zeraria o `padding-bottom` se viesse depois (o
 * `scoped` dá a mesma especificidade pros dois, então o que vale é a ordem).
 */
.app-content--agent {
  display: flex;
  flex-direction: column;
  /*
   * `min-height: 0`: sem isso o tamanho mínimo AUTOMÁTICO do flex item (a
   * altura do conteúdo) segura a página inteira — uma conversa longa
   * esticava o layout e o campo de texto ia para baixo do menu.
   */
  min-height: 0;
  padding-bottom: calc(var(--bottom-nav-height) + 0.5rem + env(safe-area-inset-bottom, 0px));
}

/*
 * O SHELL do Agente ganha ALTURA DEFINIDA (a janela visível) e
 * `overflow: hidden`.
 *
 * Com só `min-height` a altura do container fica indeterminada: o container
 * cresce junto com o conteúdo e a conversa longa empurrava o campo de texto
 * para baixo do menu. Com a altura travada, a lista de mensagens é que rola
 * por dentro (`overflow-y: auto`).
 *
 * `overflow: hidden` não corta o menu inferior: ele é `position: fixed`, e
 * quem contém um `fixed` é a janela, não o container.
 */
.app-container--agent {
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
}
</style>
