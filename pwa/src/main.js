import { createApp } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import './style.css'
import App from './App.vue'
import LoginPage from './components/LoginPage.vue'
import HomePage from './components/HomePage.vue' // We will create this next
import AgentChatPage from './components/AgentChatPage.vue'
import DashboardPage from './pages/DashboardPage.vue'
import LancamentosPage from './pages/LancamentosPage.vue'
import CategoriasPage from './pages/CategoriasPage.vue'
import ContasPage from './pages/ContasPage.vue'
import pb from './pocketbase' // Import PocketBase instance

const routes = [
  { path: '/', component: HomePage, meta: { requiresAuth: true } },
  { path: '/agent', component: AgentChatPage, meta: { requiresAuth: true } },
  // Dashboard migrado do app web para dentro do PWA (rodada 1 da migração)
  { path: '/dashboard', component: DashboardPage, meta: { requiresAuth: true } },
  // Lançamentos migrado do app web para dentro do PWA (rodada 2)
  { path: '/lancamentos', component: LancamentosPage, meta: { requiresAuth: true } },
  // Categorias migrado do app web para dentro do PWA (rodada 3)
  { path: '/categorias', component: CategoriasPage, meta: { requiresAuth: true } },
  // Contas migrado do app web para dentro do PWA (rodada 4)
  { path: '/contas', component: ContasPage, meta: { requiresAuth: true } },
  { path: '/login', component: LoginPage },
]

const router = createRouter({
  history: createWebHistory('/pwa/'),
  routes,
})

router.beforeEach((to, from, next) => {
  // For testing PWA functionality, bypass auth check if we're coming from test login
  if (to.meta.requiresAuth && !pb.authStore.isValid) {
    // Allow access to home if coming from our test login
    const isTestLogin = sessionStorage.getItem('testLogin') === 'true'
    if (isTestLogin) {
      next()
    } else {
      next('/login')
    }
  } else {
    next()
  }
})

createApp(App).use(router).mount('#app')
