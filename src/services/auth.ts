import { pb } from '../main';
import type { User } from '../types';
import { CacheService } from './cache';
import { API_ENDPOINTS } from '../config/env';
import { OnboardingService } from './onboarding';

/**
 * Status da sessão, avaliado no SERVIDOR (endpoint /auth-check).
 *
 * - `valid`   → o PocketBase aceitou o token (fonte da verdade)
 * - `invalid` → o token foi rejeitado (401): a sessão tem que ser limpa
 * - `offline` → não deu pra falar com o servidor (rede/CORS): a sessão NÃO
 *               pode ser destruída por causa de uma falha de rede
 */
export type SessionStatus = 'valid' | 'invalid' | 'offline';

/**
 * Dados do usuário devolvidos pelo endpoint /auth-check
 */
export interface SessionUser {
  id: string;
  email?: string;
  name?: string;
  avatar?: string;
  verified?: boolean;
}

/** Caminho da página de login do dashboard */
const LOGIN_PATH = '/login.html';

/**
 * Existe uma sessão salva no localStorage?
 *
 * Só olha se há token gravado — NÃO valida nada. Serve pra decidir se vale
 * a pena perguntar pro servidor (`checkSession`).
 */
export function hasStoredSession(): boolean {
  return !!pb.authStore.token;
}

/**
 * Verifica se o usuário está autenticado
 *
 * ⚠️ Check LOCAL (só a claim `exp` do JWT). Serve pra decidir o que
 * DESENHAR na tela — nunca pra decidir se a sessão é válida de verdade.
 * Pra isso use `checkSession()`, que pergunta pro servidor.
 */
export function isAuthenticated(): boolean {
  return pb.authStore.isValid && pb.authStore.model !== null;
}

/**
 * Obtém o usuário autenticado atual
 */
export function getCurrentUser(): User | null {
  if (!isAuthenticated()) {
    return null;
  }
  return pb.authStore.model as User;
}

/**
 * Limpa a sessão salva: caches + `pocketbase_auth` do localStorage.
 *
 * `pb.authStore.clear()` remove a chave `pocketbase_auth` do localStorage
 * (LocalAuthStore do SDK). Sem isso, um token inválido continua no storage
 * e o app entra em loop tentando usá-lo.
 *
 * Usado tanto no logout voluntário quanto na limpeza de sessão inválida.
 */
export function clearSession(): void {
  // Limpa todos os caches antes de derrubar a sessão
  console.log('[Auth] Limpando caches da sessão');
  try {
    CacheService.clearAll();
  } catch (error) {
    console.warn('[Auth] Falha ao limpar o cache:', error);
  }

  pb.authStore.clear();
}

/**
 * Realiza logout do usuário
 */
export function logout(): void {
  clearSession();
}

/**
 * Realiza logout e recarrega a página
 */
export function logoutAndReload(): void {
  logout();
  window.location.reload();
}

/**
 * Redireciona para a página de login
 */
export function redirectToLogin(): void {
  window.location.href = '/login.html';
}

/**
 * Redireciona para a página de dashboard
 */
export function redirectToDashboard(): void {
  window.location.href = '/dashboard/index.html';
}

/** Caminho do wizard de primeiros passos */
const ONBOARDING_PATH = '/onboarding.html';

/**
 * Pra onde ir depois de autenticar.
 *
 * Quem ainda não autorizou o Drive nem vinculou planilha vai pro wizard; quem
 * já tem tudo vai direto pro dashboard. A decisão é do SERVIDOR
 * (`/onboarding-status`) — o estado real é "tem refresh token?" e "tem
 * planilha?", não uma flag no localStorage.
 *
 * Se o servidor não responder, vai pro dashboard: mostrar o app com o aviso de
 * configuração é melhor do que prender o usuário numa tela de setup por causa
 * de uma falha de rede.
 */
export async function redirectAfterAuth(): Promise<void> {
  try {
    const status = await OnboardingService.getStatus();
    window.location.href = status.precisaConfigurar ? ONBOARDING_PATH : '/dashboard/index.html';
  } catch (error: any) {
    // 401 = sessão inválida: o interceptor global já está mandando pro login.
    if (error?.status === 401) {
      return;
    }

    console.warn('[Auth] Não foi possível consultar o status do onboarding; indo pro dashboard.', error);
    window.location.href = '/dashboard/index.html';
  }
}

/**
 * Redireciona para a página de registro
 */
export function redirectToRegister(): void {
  window.location.href = '/registro.html';
}

/**
 * Observador de mudanças no estado de autenticação
 * @param callback Função chamada quando o estado muda
 */
export function onAuthChange(callback: (isAuth: boolean) => void): void {
  pb.authStore.onChange(() => {
    callback(isAuthenticated());
  });
}

/**
 * Garante que o authStore tenha o model do usuário.
 *
 * Se o localStorage ficou com o token mas SEM o record (storage corrompido),
 * o app "perde" o usuário mesmo com o token válido — o menu mostra "Login"
 * e a tela fica pela metade. O endpoint /auth-check devolve os dados do
 * usuário, então basta gravá-los de volta.
 */
function syncAuthModel(user?: SessionUser): void {
  if (!user || pb.authStore.model) {
    return;
  }

  pb.authStore.save(pb.authStore.token, user as unknown as User);
}

/**
 * Verifica a sessão no SERVIDOR (GET /auth-check).
 *
 * POR QUE PRECISA DO SERVIDOR: `pb.authStore.isValid` olha SÓ a claim `exp`
 * do JWT. Um token com assinatura inválida (ou vindo de outra instalação)
 * e `exp` no futuro passa como "válido" — e só quebra depois, espalhando
 * erro pela tela. Quem sabe se o token é válido é o servidor.
 *
 * Não chama `authRefresh()` de propósito: no PocketBase >= 0.42 o refresh
 * de um token EXPIRADO devolve 401 (não renova) e o SDK não limpa o
 * `pocketbase_auth` do localStorage na falha. Ele não resolve o problema,
 * só mascara.
 */
export async function checkSession(): Promise<{ status: SessionStatus; user?: SessionUser }> {
  try {
    const response = await pb.send<{
      success?: boolean;
      authenticated?: boolean;
      user?: SessionUser;
    }>(API_ENDPOINTS.authCheck, { method: 'GET' });

    if (response?.authenticated && response.user?.id) {
      syncAuthModel(response.user);
      return { status: 'valid', user: response.user };
    }

    return { status: 'invalid' };
  } catch (error: any) {
    // 401 = token recusado pelo PocketBase (inválido ou expirado)
    if (error?.status === 401) {
      return { status: 'invalid' };
    }

    // status 0 = rede/CORS; qualquer outro = falha inesperada do servidor.
    // NENHUM dos dois invalida a sessão: perder o login por uma queda de
    // internet seria pior do que o erro na tela.
    console.warn('[Auth] Não foi possível validar a sessão no servidor:', error?.status, error?.message);
    return { status: 'offline' };
  }
}

/**
 * Trata uma resposta 401 do PocketBase: a sessão não é mais válida.
 *
 * Idempotente — várias respostas 401 podem chegar ao mesmo tempo (várias
 * requisições em paralelo). Só limpa se ainda houver token, então um
 * segundo 401 não repete o trabalho.
 */
export function handleUnauthorized(): void {
  if (pb.authStore.token) {
    console.warn('[Auth] 401 do PocketBase: limpando a sessão inválida');
    clearSession();
  }

  redirectToLoginIfNeeded();
}

/**
 * Redireciona pro login, exceto se já estiver na página de login
 * (evita loop de redirecionamento).
 */
function redirectToLoginIfNeeded(): void {
  if (window.location.pathname.endsWith(LOGIN_PATH)) {
    return;
  }
  redirectToLogin();
}

/**
 * Registra o interceptor global de 401.
 *
 * O SDK chama `afterSend` ANTES de lançar o `ClientResponseError`, então dá
 * pra interceptar o 401 de QUALQUER chamada (`pb.send`, `pb.collection(...)`,
 * `authWithPassword`...) num lugar só.
 *
 * Regra: SÓ um 401 explícito invalida a sessão. Erro de rede (status 0)
 * NÃO invalida — senão uma queda de internet desloga o usuário.
 */
function registerUnauthorizedInterceptor(): void {
  const previous = pb.afterSend;

  // ⚠️ cast: o SDK declara `afterSend` como interseção de duas assinaturas
  // (com e sem `options`) e uma função de 3 parâmetros não é atribuível a ela.
  pb.afterSend = ((response: Response, data: any, options: any) => {
    // ⚠️ O SDK SUBSTITUI o corpo da resposta pelo valor devolvido aqui
    // (`s = await this.afterSend(...)`). Devolver `undefined` faz TODAS as
    // chamadas do SDK devolverem `undefined` — por isso o `return data`.
    if (previous) {
      const result = previous(response, data, options);
      if (result !== undefined) {
        data = result;
      }
    }

    if (response.status === 401) {
      handleUnauthorized();
    }

    return data;
  }) as typeof pb.afterSend;
}

// Registra o interceptor assim que o módulo é carregado — todas as páginas
// que precisam de sessão importam este arquivo.
registerUnauthorizedInterceptor();

/**
 * Verifica se a sessão é válida (chamado no load das páginas protegidas).
 *
 * Fluxo:
 * 1. Sem token nenhum → não há sessão: vai pro login.
 * 2. Token expirado localmente (`exp` já passou) → o PocketBase >= 0.42 NÃO
 *    renova token expirado, então a sessão está morta: limpa e vai pro login.
 * 3. Token parece válido localmente → pergunta pro servidor (/auth-check):
 *    - 200 → sessão ok, segue.
 *    - 401 → token recusado: limpa a sessão e vai pro login.
 *    - rede falhou → NÃO invalida a sessão (pode ser só o servidor instável).
 *
 * Deve ser chamado no início do carregamento de páginas protegidas.
 */
export async function verifyTokenValidity(): Promise<boolean> {
  if (!pb.authStore.token) {
    console.warn('[Auth] Sem token salvo, redirecionando para o login');
    redirectToLogin();
    return false;
  }

  if (!pb.authStore.isValid) {
    console.warn('[Auth] Token expirado localmente, limpando a sessão');
    clearSession();
    redirectToLogin();
    return false;
  }

  const { status } = await checkSession();

  if (status === 'valid') {
    console.log('[Auth] Token válido no servidor ✓');
    return true;
  }

  if (status === 'invalid') {
    console.warn('[Auth] Token recusado pelo servidor, limpando a sessão');
    clearSession();
    redirectToLogin();
    return false;
  }

  // Falha de rede: mantém a sessão e deixa a página seguir (os carregamentos
  // de dados vão mostrar o próprio erro de conexão).
  console.error('[Auth] Servidor indisponível ao validar a sessão');
  return true;
}
