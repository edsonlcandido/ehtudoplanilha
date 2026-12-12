/**
 * Wizard de primeiros passos (onboarding.html).
 *
 * Página standalone (sem menu lateral) que decide o passo pelo ESTADO DO
 * SERVIDOR (`/onboarding-status` + `/get-contas`) — não por flag no
 * localStorage:
 *
 *   1. sem refresh token → autorizar o Google Drive (não dá pra pular)
 *   2. sem planilha      → criar uma nova OU escolher uma que já existe
 *                          (lista vazia → cria; lista com planilhas → pergunta)
 *   3. sem contas        → nome/tipo da primeira conta + saldo inicial
 *   4. pronto            → resumo + dashboard
 *
 * Regra de ouro: adotar uma planilha existente NUNCA apaga nada — o
 * `/prepare-sheet` cria só as abas que faltam (aba com dados não é tocada).
 *
 * O login no app e a autorização do Drive são consentimentos separados: o
 * usuário pode ter e-mail/senha diferentes da conta Google.
 */

import './main';
import { pb } from './main';
import { verifyTokenValidity } from './services/auth';
import {
  OnboardingService,
  type OnboardingStatus,
  type InspecaoPlanilha
} from './services/onboarding';
import { GoogleOAuthService } from './services/google-oauth';
import { SheetsService, type GoogleSheet } from './services/sheets';
import { ContasService } from './services/contas';
import { criarLancamentoSaldoInicial } from './services/saldo-inicial';
import type { Conta, TipoConta } from './types';

// ============================================================================
// Estado
// ============================================================================

interface Estado {
  status: OnboardingStatus | null;
  planilhas: GoogleSheet[];
  contas: Conta[];
  /** true enquanto uma ação do wizard está em andamento (evita duplo clique) */
  ocupado: boolean;
}

const estado: Estado = {
  status: null,
  planilhas: [],
  contas: [],
  ocupado: false
};

// ============================================================================
// Helpers de DOM
// ============================================================================

function el<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function texto(id: string, valor: string): void {
  const elemento = el(id);
  if (elemento) elemento.textContent = valor;
}

/**
 * Mensagem do erro: prioriza o texto que o SERVIDOR mandou (`data.error` +
 * `data.hint`) ao genérico do SDK.
 */
function mensagemDeErro(error: any, fallback: string): string {
  const dica = error?.data?.hint ? ` ${error.data.hint}` : '';
  const base = error?.data?.error || error?.data?.message || error?.message || fallback;
  return `${base}${dica}`;
}

function formatarData(iso: string): string {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return '';
  return data.toLocaleDateString('pt-BR');
}

/** Desabilita todos os botões do wizard enquanto uma ação roda. */
function definirOcupado(ocupado: boolean): void {
  estado.ocupado = ocupado;
  document.querySelectorAll<HTMLButtonElement>('.onboarding__container button').forEach((botao) => {
    botao.disabled = ocupado;
  });
}

type TipoAlerta = 'error' | 'success' | 'info';

function mostrarAlerta(mensagem: string, tipo: TipoAlerta = 'info'): void {
  const box = el('onboardingAlert');
  if (!box) return;

  box.className = `onboarding__alert onboarding__alert--${tipo}`;
  box.textContent = mensagem;
  box.hidden = false;
}

function limparAlerta(): void {
  const box = el('onboardingAlert');
  if (box) box.hidden = true;
}

/** Mostra um passo (0 = carregando) e atualiza o indicador. */
function mostrarPasso(passo: number): void {
  for (let n = 0; n <= 4; n++) {
    const secao = el(`step${n}`);
    if (secao) secao.hidden = n !== passo;
  }

  document.querySelectorAll<HTMLElement>('[data-step]').forEach((item) => {
    const n = Number(item.dataset.step);
    item.classList.toggle('onboarding__step--done', n < passo);
    item.classList.toggle('onboarding__step--active', n === passo);

    if (n === passo) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
  });
}

function limparParametrosUrl(): void {
  if (!window.location.search) return;
  window.history.replaceState({}, document.title, window.location.pathname);
}

// ============================================================================
// Estado do servidor → passo
// ============================================================================

async function carregarEstado(): Promise<void> {
  mostrarPasso(0);
  texto('loadingTexto', 'Carregando…');

  let status: OnboardingStatus;
  try {
    status = await OnboardingService.getStatus();
  } catch (error) {
    texto('loadingTexto', mensagemDeErro(error, 'Não foi possível verificar sua conta. Recarregue a página.'));
    return;
  }

  estado.status = status;

  // Passo 1: ainda não autorizou o Drive
  if (!status.hasRefreshToken) {
    mostrarPasso(1);
    return;
  }

  // Passo 2: ainda não tem planilha vinculada
  if (!status.hasSheetId) {
    mostrarPasso(2);
    await carregarPlanilhas();
    return;
  }

  // Passo 3: planilha existe, mas não tem nenhuma conta cadastrada
  const contas = await ContasService.getContas(true);
  estado.contas = contas.contas || [];

  if (estado.contas.length === 0) {
    mostrarPasso(3);
    return;
  }

  // Passo 4: tudo pronto
  renderizarResumo();
  mostrarPasso(4);
}

// ============================================================================
// Passo 1 — autorizar o Google Drive
// ============================================================================

async function autorizarDrive(): Promise<void> {
  if (estado.ocupado) return;

  const user = pb.authStore.record;
  if (!user?.id) {
    mostrarAlerta('Sessão expirada. Faça login novamente.', 'error');
    return;
  }

  const botao = el<HTMLButtonElement>('btnAuthorize');
  const rotuloOriginal = botao?.textContent || 'Autorizar o Google Drive';

  definirOcupado(true);
  if (botao) botao.textContent = 'Redirecionando para o Google…';

  try {
    // O `state` leva o destino: o callback do Google devolve o usuário pra
    // cá (o backend valida o caminho — nada de open redirect).
    await GoogleOAuthService.startAuthFlow(user.id, '/onboarding.html');
  } catch (error) {
    if (botao) botao.textContent = rotuloOriginal;
    definirOcupado(false);
    mostrarAlerta(mensagemDeErro(error, 'Não foi possível iniciar a autorização do Google.'), 'error');
  }
}

// ============================================================================
// Passo 2 — escolher (ou criar) a planilha
// ============================================================================

type EstadoLista = 'loading' | 'empty' | 'list' | 'error';

const BLOCOS_LISTA: Record<EstadoLista, string> = {
  loading: 'sheetsLoading',
  empty: 'sheetsEmpty',
  list: 'sheetsList',
  error: 'sheetsError'
};

function definirLista(atual: EstadoLista, mensagem?: string): void {
  (Object.keys(BLOCOS_LISTA) as EstadoLista[]).forEach((chave) => {
    const bloco = el(BLOCOS_LISTA[chave]);
    if (bloco) bloco.hidden = chave !== atual;
  });

  if (mensagem) texto('sheetsErrorTexto', mensagem);
}

function esconderInspecao(): void {
  const box = el('sheetInspect');
  if (!box) return;
  box.hidden = true;
  box.innerHTML = '';
}

/** Limpa a área de inspeção, mostra o título e devolve o elemento. */
function abrirInspecao(titulo: string): HTMLElement | null {
  const box = el('sheetInspect');
  if (!box) return null;

  box.innerHTML = '';
  box.hidden = false;

  const h3 = document.createElement('h3');
  h3.textContent = titulo;
  box.appendChild(h3);

  return box;
}

async function carregarPlanilhas(): Promise<void> {
  esconderInspecao();
  definirLista('loading');

  try {
    const planilhas = await SheetsService.listGoogleSheets();
    estado.planilhas = planilhas;

    if (planilhas.length === 0) {
      definirLista('empty');
      return;
    }

    renderizarPlanilhas(planilhas);
    definirLista('list');
  } catch (error) {
    definirLista('error', mensagemDeErro(error, 'Não foi possível listar as planilhas do seu Drive.'));
  }
}

function renderizarPlanilhas(planilhas: GoogleSheet[]): void {
  const lista = el('sheetsListItems');
  if (!lista) return;

  lista.innerHTML = '';

  planilhas.forEach((sheet) => {
    const item = document.createElement('li');
    item.className = 'onboarding__sheet';

    const info = document.createElement('div');

    const nome = document.createElement('div');
    nome.className = 'onboarding__sheet-name';
    nome.textContent = sheet.name || '(sem nome)';
    info.appendChild(nome);

    if (sheet.modifiedTime) {
      const meta = document.createElement('div');
      meta.className = 'onboarding__sheet-meta';
      const data = formatarData(sheet.modifiedTime);
      meta.textContent = data ? `Editada em ${data}` : '';
      info.appendChild(meta);
    }

    const botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'button';
    botao.textContent = 'Ver abas';
    botao.addEventListener('click', () => {
      void inspecionar(sheet);
    });

    item.appendChild(info);
    item.appendChild(botao);
    lista.appendChild(item);
  });
}

async function inspecionar(sheet: GoogleSheet): Promise<void> {
  if (estado.ocupado) return;
  definirOcupado(true);

  const box = abrirInspecao(sheet.name || '(sem nome)');
  const aviso = document.createElement('p');
  aviso.textContent = 'Verificando as abas desta planilha…';
  box?.appendChild(aviso);

  try {
    const resultado = await OnboardingService.inspectSheet(sheet.id);
    renderizarInspecao(box, sheet, resultado);
  } catch (error) {
    renderizarInspecaoErro(box, mensagemDeErro(error, 'Não foi possível ler esta planilha.'));
  } finally {
    definirOcupado(false);
  }
}

function renderizarInspecao(
  box: HTMLElement | null,
  sheet: GoogleSheet,
  resultado: InspecaoPlanilha
): void {
  if (!box) return;
  box.innerHTML = '';

  const titulo = document.createElement('h3');
  titulo.textContent = sheet.name || '(sem nome)';
  box.appendChild(titulo);

  const rotuloAbas = document.createElement('p');
  rotuloAbas.textContent =
    resultado.abas.length > 0 ? 'Abas encontradas:' : 'Esta planilha não tem nenhuma aba.';
  box.appendChild(rotuloAbas);

  if (resultado.abas.length > 0) {
    const tags = document.createElement('ul');
    tags.className = 'onboarding__tags';

    resultado.abas.forEach((aba) => {
      const tag = document.createElement('li');
      tag.className = 'onboarding__tag';
      tag.textContent = aba;
      tags.appendChild(tag);
    });

    box.appendChild(tags);
  }

  const aviso = document.createElement('p');
  aviso.textContent = resultado.compativel
    ? 'Ela já tem as abas que o app usa (Lançamentos, Categorias e Contas).'
    : `Faltam: ${resultado.faltando.join(', ')}. O app vai CRIAR só o que falta — o que já existe não é apagado nem sobrescrito.`;
  box.appendChild(aviso);

  const acoes = document.createElement('div');
  acoes.className = 'onboarding__actions';

  const confirmar = document.createElement('button');
  confirmar.type = 'button';
  confirmar.className = 'button primary';
  confirmar.textContent = resultado.compativel
    ? 'Usar esta planilha'
    : 'Usar e criar as abas que faltam';
  confirmar.addEventListener('click', () => {
    void adotarPlanilha(sheet, resultado);
  });

  acoes.appendChild(confirmar);
  box.appendChild(acoes);
}

function renderizarInspecaoErro(box: HTMLElement | null, mensagem: string): void {
  if (!box) return;
  box.innerHTML = '';

  const titulo = document.createElement('h3');
  titulo.textContent = 'Não foi possível usar esta planilha';
  box.appendChild(titulo);

  const erro = document.createElement('p');
  erro.textContent = mensagem;
  box.appendChild(erro);

  const nota = document.createElement('p');
  nota.className = 'onboarding__note';
  nota.textContent =
    'O app só consegue ler planilhas que ele criou ou que você abriu com ele. ' +
    'Se esta não for o caso, crie uma planilha nova.';
  box.appendChild(nota);
}

async function adotarPlanilha(sheet: GoogleSheet, resultado: InspecaoPlanilha): Promise<void> {
  if (estado.ocupado) return;
  definirOcupado(true);
  mostrarAlerta('Vinculando a planilha…', 'info');

  try {
    await SheetsService.saveSheetId(sheet.id, sheet.name);

    if (!resultado.compativel) {
      const preparo = await OnboardingService.prepareSheet();
      mostrarAlerta(
        preparo.criadas.length > 0
          ? `Planilha vinculada. Abas criadas: ${preparo.criadas.join(', ')}.`
          : 'Planilha vinculada.',
        'success'
      );
    } else {
      mostrarAlerta('Planilha vinculada.', 'success');
    }

    await carregarEstado();
  } catch (error) {
    mostrarAlerta(mensagemDeErro(error, 'Não foi possível usar esta planilha.'), 'error');
  } finally {
    definirOcupado(false);
  }
}

async function criarPlanilha(): Promise<void> {
  if (estado.ocupado) return;
  definirOcupado(true);
  mostrarAlerta('Criando sua planilha no Google Drive…', 'info');

  try {
    await SheetsService.provisionSheet();
    mostrarAlerta('Planilha criada no seu Google Drive.', 'success');
    await carregarEstado();
  } catch (error) {
    mostrarAlerta(mensagemDeErro(error, 'Não foi possível criar a planilha no seu Drive.'), 'error');
  } finally {
    definirOcupado(false);
  }
}

// ============================================================================
// Passo 3 — primeira conta + saldo inicial
// ============================================================================

async function salvarConta(event: Event): Promise<void> {
  event.preventDefault();
  if (estado.ocupado) return;

  const nomeInput = el<HTMLInputElement>('contaNome');
  const tipoSelect = el<HTMLSelectElement>('contaTipo');
  const saldoInput = el<HTMLInputElement>('contaSaldoInicial');

  const nome = (nomeInput?.value || '').trim();
  if (!nome) {
    mostrarAlerta('Informe o nome da conta.', 'error');
    nomeInput?.focus();
    return;
  }

  const saldoBruto = (saldoInput?.value || '').trim();
  let saldo: number | null = null;
  if (saldoBruto) {
    const valor = Number(saldoBruto.replace(',', '.'));
    if (!Number.isFinite(valor)) {
      mostrarAlerta('O saldo inicial deve ser um número (ex.: 1500 ou -350).', 'error');
      saldoInput?.focus();
      return;
    }
    saldo = valor;
  }

  const tipo: TipoConta = tipoSelect?.value === 'CARTAO' ? 'CARTAO' : 'CONTA';
  const nova: Conta = {
    conta: nome,
    tipo,
    isCartao: tipo === 'CARTAO',
    diaFechamento: null,
    diaVencimento: null,
    limite: 0
  };

  definirOcupado(true);
  limparAlerta();

  try {
    // ⚠️ /post-contas SOBRESCREVE a aba inteira: tem que mandar a lista completa.
    await ContasService.saveContas([...estado.contas, nova]);

    // Valor zero não muda nada, então não cria lançamento.
    if (saldo !== null && saldo !== 0) {
      const resultado = await criarLancamentoSaldoInicial(nome, saldo);
      if (!resultado.ok) {
        mostrarAlerta(
          `Conta criada, mas não foi possível lançar o saldo inicial: ${resultado.erro || 'erro desconhecido'}. ` +
            'Você pode lançar depois pelo dashboard.',
          'error'
        );
      }
    }

    await carregarEstado();
  } catch (error) {
    mostrarAlerta(mensagemDeErro(error, 'Não foi possível salvar a conta.'), 'error');
  } finally {
    definirOcupado(false);
  }
}

// ============================================================================
// Passo 4 — resumo
// ============================================================================

function renderizarResumo(): void {
  const lista = el('summaryList');
  if (!lista) return;

  lista.innerHTML = '';

  const adicionar = (rotulo: string, valor: string, link?: string): void => {
    const item = document.createElement('li');

    const forte = document.createElement('strong');
    forte.textContent = `${rotulo}: `;
    item.appendChild(forte);

    if (link) {
      const ancora = document.createElement('a');
      ancora.href = link;
      ancora.target = '_blank';
      ancora.rel = 'noopener noreferrer';
      ancora.textContent = valor;
      item.appendChild(ancora);
    } else {
      item.appendChild(document.createTextNode(valor));
    }

    lista.appendChild(item);
  };

  const status = estado.status;
  const sheetId = status?.sheetId || '';

  adicionar(
    'Planilha',
    status?.sheetName || 'Planilha vinculada',
    sheetId ? `https://docs.google.com/spreadsheets/d/${sheetId}/edit` : undefined
  );
  adicionar('Contas cadastradas', String(estado.contas.length));
  adicionar('Google Drive', 'Autorizado');
}

// ============================================================================
// Inicialização
// ============================================================================

function configurarEventos(): void {
  el('btnAuthorize')?.addEventListener('click', () => {
    void autorizarDrive();
  });

  el('btnCreateSheet')?.addEventListener('click', () => {
    void criarPlanilha();
  });

  el('btnCreateSheetEmpty')?.addEventListener('click', () => {
    void criarPlanilha();
  });

  el('btnRetrySheets')?.addEventListener('click', () => {
    void carregarPlanilhas();
  });

  el('contaForm')?.addEventListener('submit', (evento) => {
    void salvarConta(evento);
  });
}

async function init(): Promise<void> {
  const sessaoValida = await verifyTokenValidity();
  if (!sessaoValida) return;

  configurarEventos();

  // Retorno da autorização do Google (o callback do backend redireciona pra
  // cá com ?success=true ou ?error=...).
  const params = new URLSearchParams(window.location.search);
  const erro = params.get('error');
  const sucesso = params.get('success');

  if (erro) {
    mostrarAlerta(`Não foi possível autorizar o Google Drive: ${erro}`, 'error');
  } else if (sucesso === 'true') {
    mostrarAlerta('Google Drive autorizado com sucesso.', 'success');
  }

  if (erro || sucesso) limparParametrosUrl();

  await carregarEstado();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    void init();
  });
} else {
  void init();
}
