<script setup lang="ts">
/**
 * Bottom nav do PWA.
 *
 * A navegação é o esqueleto do app: fica em TODAS as telas (não só na home).
 *
 * - **Dashboard** → rota interna do PWA (`/dashboard`): a tela do dashboard
 *   já foi migrada pra Vue e vive dentro do app.
 * - **Lançamentos / Categorias** → rotas internas do PWA (`/lancamentos`,
 *   `/categorias`): migrados nas rodadas 2 e 3.
 * - **Contas** → continua no app web (próxima etapa da migração).
 * - **Celular** → a home do PWA (compartilhamento de comprovante).
 */
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { DASHBOARD_CONTAS_URL } from '../config'

const route = useRoute()

const contasUrl = DASHBOARD_CONTAS_URL

/** Item ativo = a tela que está aberta agora. */
const isAtivo = (caminho: string) => route.path === caminho
</script>

<template>
  <nav class="bottom-nav">
    <router-link to="/dashboard" class="nav-link" :class="{ active: isAtivo('/dashboard') }" title="Dashboard">
      <span class="nav-icon">🏠</span>
      <span class="nav-text">Dashboard</span>
    </router-link>

    <router-link to="/lancamentos" class="nav-link" :class="{ active: isAtivo('/lancamentos') }" title="Lançamentos">
      <span class="nav-icon">📋</span>
      <span class="nav-text">Lançamentos</span>
    </router-link>

    <router-link to="/categorias" class="nav-link" :class="{ active: isAtivo('/categorias') }" title="Categorias">
      <span class="nav-icon">🏷️</span>
      <span class="nav-text">Categorias</span>
    </router-link>

    <a :href="contasUrl" class="nav-link" title="Contas">
      <span class="nav-icon">🏦</span>
      <span class="nav-text">Contas</span>
    </a>

    <router-link to="/" class="nav-link" :class="{ active: isAtivo('/') }" title="Celular">
      <span class="nav-icon">📱</span>
      <span class="nav-text">Celular</span>
    </router-link>
  </nav>
</template>

<style>
/* Global (não scoped): o menu é fixo e precisa do mesmo estilo em todas as telas */
.bottom-nav {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  width: 100%;
  height: 70px;
  background-color: var(--color-card-background);
  border-top: 1px solid var(--color-border);
  display: flex;
  justify-content: space-around;
  align-items: center;
  /* 5 itens (Dashboard | Lançamentos | Categorias | Contas | Celular):
     o gap é apertado pra caber em tela de 375px sem estourar */
  gap: 0.25rem;
  z-index: 9999;
  box-shadow: 0 -2px 8px rgba(0, 0, 0, 0.1);
  padding: 0.5rem 0;
  box-sizing: border-box;
}

.bottom-nav .nav-link {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  padding: 0.4rem 0.25rem;
  text-decoration: none;
  color: var(--color-text-light);
  transition: color 0.2s ease, background-color 0.2s ease;
  border-radius: 8px;
  width: 64px;
  height: 56px;
  flex-shrink: 0;
}

.bottom-nav .nav-icon {
  font-size: 1.5rem;
  display: block;
}

.bottom-nav .nav-text {
  font-size: 0.7rem;
  font-weight: 500;
  white-space: nowrap;
  line-height: 1;
}

.bottom-nav .nav-link:hover {
  color: var(--color-primary);
  background-color: rgba(59, 130, 246, 0.1);
}

.bottom-nav .nav-link.active {
  color: var(--color-primary);
  background-color: rgba(59, 130, 246, 0.15);
}
</style>
