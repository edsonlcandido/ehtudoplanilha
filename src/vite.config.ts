import { defineConfig } from 'vite';
import { resolve } from 'path';

/**
 * Lista de endpoints customizados do PocketBase (hooks)
 * Estes endpoints precisam ser proxied para o PocketBase em desenvolvimento
 */
const POCKETBASE_CUSTOM_ENDPOINTS = [
  // Sessão
  '/auth-check',
  // Google OAuth
  '/google-oauth-callback',
  '/google-refresh-token',
  // Google Auxiliares
  '/env-variables',
  '/check-refresh-token',
  '/list-google-sheets',
  '/save-sheet-id',
  '/get-current-sheet',
  '/clear-sheet-content',
  '/config-status',
  '/delete-sheet-config',
  '/revoke-google-access',
  // Planilhas
  '/provision-sheet',
  // Onboarding (wizard de primeiros passos)
  '/onboarding-status',
  '/inspect-sheet',
  '/prepare-sheet',
  // Lançamentos
  '/append-entry',
  '/edit-sheet-entry',
  '/delete-sheet-entry',
  '/get-sheet-entries',
  '/get-dashboard-data',
  '/get-dashboard-details',
  // Categorias
  '/get-sheet-categories-complete',
  '/post-categories',
  // Contas (registro de contas/cartões de crédito)
  '/get-contas',
  '/post-contas',
  '/ensure-contas-tab',
  '/get-card-invoices',
  // Análise via n8n (chamada feita pelo backend)
  '/agent-context',
  '/analyze-upload',
  '/analyze-chat',
  '/agent-chat',
];

/**
 * Cria configuração de proxy para um endpoint
 */
function createProxyConfig(target = 'http://localhost:8090') {
  return {
    target,
    changeOrigin: true,
    secure: false,
  };
}

/**
 * Gera objeto de proxy para todos os endpoints
 */
function generateProxyConfig() {
  const proxyConfig: Record<string, any> = {
    // Proxy para a API padrão do PocketBase
    '/api': createProxyConfig(),
  };

  // Adicionar proxy para cada endpoint customizado
  POCKETBASE_CUSTOM_ENDPOINTS.forEach((endpoint) => {
    proxyConfig[endpoint] = createProxyConfig();
  });

  return proxyConfig;
}

/**
 * Plugin para adicionar timestamp nos imports de JS/CSS no HTML gerado.
 *
 * IMPORTANTE: o `?v=` tem que ficar DENTRO das aspas do atributo
 * (src="app.js?v=123"). Se ele ficar depois da aspa de fechamento, o parser
 * do HTML trata `?v=123` como um atributo solto e o browser baixa a URL
 * SEM a query string — ou seja, o cache NÃO é quebrado.
 */
function htmlTransformPlugin() {
  const buildTimestamp = Date.now();

  return {
    name: 'html-transform',
    transformIndexHtml(html: string) {
      // troca a query antiga (?v=...) pela nova, sempre dentro das aspas
      return html.replace(
        /(\s(?:src|href)=["'])([^"']+?\.(?:js|css))(\?[^"']*)?(["'])/g,
        (_match, attr, url, _oldQuery, close) =>
          `${attr}${url}?v=${buildTimestamp}${close}`
      );
    },
  };
}

export default defineConfig({
  root: './',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        login: resolve(__dirname, 'login.html'),
        registro: resolve(__dirname, 'registro.html'),
        primeiros_passos: resolve(__dirname, 'primeiros-passos.html'),
        onboarding: resolve(__dirname, 'onboarding.html'),
        prints: resolve(__dirname, 'prints.html'),
        privacidade: resolve(__dirname, 'privacidade.html'),
        termos: resolve(__dirname, 'termos.html'),
        dashboard: resolve(__dirname, 'dashboard/index.html'),
        configuracao: resolve(__dirname, 'dashboard/configuracao.html'),
        lancamentos: resolve(__dirname, 'dashboard/lancamentos.html'),
        categorias: resolve(__dirname, 'dashboard/categorias.html'),
        contas: resolve(__dirname, 'dashboard/contas.html'),
        // Blog (posts estáticos — um HTML por post)
        blog: resolve(__dirname, 'blog/index.html'),
        post_comecar: resolve(__dirname, 'blog/como-comecar.html'),
        post_dados: resolve(__dirname, 'blog/seus-dados-continuam-seus.html'),
        post_planilha: resolve(__dirname, 'blog/ja-tenho-uma-planilha.html'),
        post_categorias: resolve(__dirname, 'blog/as-categorias.html'),
        post_comprovante: resolve(__dirname, 'blog/comprovante-no-celular.html'),
        post_texto: resolve(__dirname, 'blog/escreva-do-jeito-que-falaria.html'),
        post_fatura: resolve(__dirname, 'blog/a-fatura-vence-dia-10.html'),
        post_transferencia: resolve(__dirname, 'blog/transferei-do-nubank-para-o-itau.html'),
        post_cartao: resolve(__dirname, 'blog/cartao-de-credito.html'),
        post_saldo: resolve(__dirname, 'blog/meu-saldo-nao-bate.html'),
        post_gastei: resolve(__dirname, 'blog/onde-gastei.html'),
        post_orcamento: resolve(__dirname, 'blog/orcamento-e-uma-data.html'),
        post_agente: resolve(__dirname, 'blog/agente-conversa.html'),
        post_painel: resolve(__dirname, 'blog/o-painel-que-responde.html'),
        post_resumo: resolve(__dirname, 'blog/o-resumo-em-4-numeros.html'),
      },
      output: {
        // Remove hash dos nomes dos arquivos
        entryFileNames: 'assets/[name].js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name].[ext]',
      },
    },
  },
  plugins: [htmlTransformPlugin()],
  server: {
    // Dashboard sempre em 5173 em dev (PWA em 5174, PB em 8090)
    port: 5173,
    strictPort: true,
    open: true,
    proxy: generateProxyConfig(),
  },
});
