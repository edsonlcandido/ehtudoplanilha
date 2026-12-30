<script setup lang="ts">
/**
 * Sessão de chat com o agente (n8n, canal "API").
 *
 * NÃO é o ChatFAB: aquele continua sendo o "lançamento por texto" (extrai
 * lançamentos pra revisar e salvar). Aqui é conversa com o agente, que
 * guarda a memória pelo `conversationId`.
 *
 * A chamada ao n8n mora no BACKEND (`POST /agent-chat`): o app manda só a
 * mensagem e recebe `{ reply, conversationId }`. O token do PocketBase é
 * anexado pelo backend — o app não faz nada especial pra isso.
 */
import { ref, nextTick, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import pb, { renewSessionIfNeeded } from '../pocketbase'
import { renderMarkdown } from '../utils/markdown'
import { lerConversa, salvarConversa, limparConversa } from '../services/agent-cache'

interface Mensagem {
  id: number
  papel: 'user' | 'agent'
  texto: string
  /** HTML sanitizado da resposta do agente (markdown renderizado). */
  html?: string
}

const router = useRouter()

/**
 * Sugestões da tela vazia: clicou, envia.
 *
 * Todas usam só o que o agente recebe no contexto (`/agent-context`):
 * categorias, contas, datas-chave (orçamentos) e o histórico
 * descrição→categoria. Pra acrescentar uma que dependa de outra tool do
 * agente, é só incluir a frase aqui.
 */
const SUGESTOES = [
  'Quais categorias eu tenho?',
  'Quais contas estão cadastradas?',
  'Qual é o próximo orçamento?',
  'Qual categoria mais aparece nos meus lançamentos?'
]

const mensagens = ref<Mensagem[]>([])
const texto = ref('')
const enviando = ref(false)
const erro = ref<string | null>(null)
const conversationId = ref('')
const lista = ref<HTMLElement | null>(null)

/**
 * 1ª mensagem, enviada automaticamente ao abrir a página — o usuário NÃO
 * vê o que foi enviado, só a resposta do agente.
 *
 * ⚠️ Só é enviada quando NÃO há conversa em cache (ver `onMounted`): com o
 * cache do dia, abrir o chat não chama o backend.
 */
const MENSAGEM_INICIAL = 'Olá se apresente e me mostre o que você pode fazer.'

/** 1ª chamada em andamento: o balão de espera diz "Conectando com o agente". */
const conectando = ref(true)

/** Nas chamadas seguintes a espera volta a ser "Agente respondendo…". */
const textoEspera = computed(() =>
  conectando.value ? 'Conectando com o agente' : 'Agente respondendo…'
)

/** As sugestões ficam na tela até o usuário mandar a 1ª mensagem dele. */
const temMensagemDoUsuario = computed(() =>
  mensagens.value.some((m) => m.papel === 'user')
)

let proximoId = 1

/**
 * Usuário dono da conversa — a chave do cache. Duas contas no mesmo aparelho
 * não compartilham a mesma conversa.
 */
const userIdAtual = (): string => pb.authStore.record?.id || 'anon'

/**
 * Grava a conversa do dia no dispositivo — assim a próxima abertura do chat
 * restaura a tela sem chamar o backend.
 */
const salvarCache = () => {
  salvarConversa(
    userIdAtual(),
    conversationId.value,
    mensagens.value.map((m) => ({ id: m.id, papel: m.papel, texto: m.texto }))
  )
}

const rolarParaFim = async () => {
  await nextTick()
  if (lista.value) {
    lista.value.scrollTop = lista.value.scrollHeight
  }
}

const novaConversa = () => {
  if (enviando.value) return
  mensagens.value = []
  conversationId.value = ''
  erro.value = null
  texto.value = ''
  // "Nova conversa" descarta o cache do dia: a próxima abertura do chat já
  // começa do zero (com o agente se apresentando de novo).
  limparConversa(userIdAtual())
}

/** Mensagem de erro amigável a partir do erro do SDK. */
const mensagemDeErro = (e: any): string => {
  const status = e?.status ?? 0
  if (status === 0) return 'Sem conexão com o servidor. Tente de novo.'
  if (status === 401) return 'Sessão expirada. Faça login de novo.'
  if (status === 503) return 'Agente indisponível no momento.'
  return e?.message || 'Não foi possível falar com o agente.'
}

/**
 * Envia a mensagem do campo (ou a de `opcoes.mensagem`).
 *
 * `opcoes.oculto`: a mensagem vai pro agente SEM aparecer na tela — é o
 * caso da 1ª mensagem automática.
 */
const enviar = async (opcoes?: { oculto?: boolean; mensagem?: string }) => {
  const oculto = opcoes?.oculto === true
  const msg = (opcoes?.mensagem ?? texto.value).trim()
  if (!msg || enviando.value) return

  if (!oculto) {
    mensagens.value.push({ id: proximoId++, papel: 'user', texto: msg })
  }
  texto.value = ''
  erro.value = null
  enviando.value = true
  await rolarParaFim()

  try {
    const corpo = {
      message: msg,
      conversation: conversationId.value || undefined
    }

    let resposta: any
    try {
      resposta = await pb.send('/agent-chat', { method: 'POST', body: corpo })
    } catch (e: any) {
      // 401 = o token da sessão foi recusado. Tenta renovar o token e reenvia
      // UMA vez (o `authRefresh()` do PocketBase só funciona com o token ainda
      // válido — com o token morto o usuário precisa entrar de novo).
      if (e?.status === 401) {
        const renovou = await renewSessionIfNeeded(true)
        if (!renovou) throw e

        resposta = await pb.send('/agent-chat', { method: 'POST', body: corpo })
      } else if (e?.status >= 400 && e?.status < 500 && corpo.conversation) {
        // O agente não reconhece mais a conversa (a memória dele reiniciou no
        // n8n). Começa uma conversa NOVA e tenta de novo, UMA vez — senão o
        // chat ficava travado num erro que não tinha recuperação.
        console.warn('[Agente] Conversa não reconhecida pelo agente — começando outra:', e?.status)
        conversationId.value = ''
        limparConversa(userIdAtual())

        resposta = await pb.send('/agent-chat', { method: 'POST', body: { message: msg } })
      } else {
        throw e
      }
    }

    const reply = typeof resposta?.reply === 'string' ? resposta.reply.trim() : ''
    if (!reply) {
      erro.value = 'O agente não respondeu. Tente de novo.'
      return
    }

    if (typeof resposta?.conversationId === 'string' && resposta.conversationId) {
      conversationId.value = resposta.conversationId
    }

    mensagens.value.push({
      id: proximoId++,
      papel: 'agent',
      texto: reply,
      html: renderMarkdown(reply)
    })

    // Conversa do dia salva no dispositivo: a próxima abertura do chat
    // restaura a tela sem chamar o backend.
    salvarCache()
  } catch (e: any) {
    console.error('[Agente] erro ao enviar mensagem:', e?.status, e?.message)
    erro.value = mensagemDeErro(e)
  } finally {
    enviando.value = false
    conectando.value = false
    await rolarParaFim()
  }
}

const handleKeyDown = (event: KeyboardEvent) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    enviar()
  }
}

/** Clique numa sugestão: preenche o campo e envia na hora. */
const enviarSugestao = (sugestao: string) => {
  if (enviando.value) return
  texto.value = sugestao
  enviar()
}

onMounted(async () => {
  // Cache do dia: a conversa volta como estava e o backend NÃO é chamado.
  const cache = lerConversa(userIdAtual())
  if (cache) {
    mensagens.value = cache.mensagens.map((m) => ({
      id: m.id,
      papel: m.papel,
      texto: m.texto,
      // O cache guarda só o texto: o HTML é re-renderizado na hora
      // (mesmo caminho do `marked` + DOMPurify da resposta ao vivo).
      html: m.papel === 'agent' ? renderMarkdown(m.texto) : undefined,
    }))
    conversationId.value = cache.conversationId
    proximoId = cache.mensagens.reduce((maior, m) => Math.max(maior, m.id), 0) + 1
    conectando.value = false
    await rolarParaFim()
    return
  }

  // Sem cache (primeira vez do dia, ou "Nova conversa"): o agente se
  // apresenta — sem mostrar a pergunta.
  await enviar({ oculto: true, mensagem: MENSAGEM_INICIAL })
})
</script>

<template>
  <section class="agent-page">
    <header class="agent-header">
      <button type="button" class="agent-back" @click="router.push('/')">
        ← Voltar
      </button>
      <h2 class="agent-title">Agente</h2>
      <button
        type="button"
        class="agent-new"
        :disabled="enviando || mensagens.length === 0"
        @click="novaConversa"
      >
        Nova conversa
      </button>
    </header>

    <div ref="lista" class="agent-messages">
      <!-- 1ª chamada: o balão de conexão fica no topo da seção -->
      <div v-if="enviando && conectando" class="agent-bubble agent-bubble-agent agent-waiting">
        {{ textoEspera }}
      </div>

      <div
        v-for="m in mensagens"
        :key="m.id"
        class="agent-bubble"
        :class="m.papel === 'user' ? 'agent-bubble-user' : 'agent-bubble-agent agent-bubble-html'"
      >
        <div v-if="m.papel === 'agent'" v-html="m.html"></div>
        <template v-else>{{ m.texto }}</template>
      </div>

      <!-- Nas próximas chamadas, a espera fica no fim da conversa -->
      <div v-if="enviando && !conectando" class="agent-bubble agent-bubble-agent agent-waiting">
        {{ textoEspera }}
      </div>
    </div>

    <!-- Sugestões das próximas perguntas: ficam junto do campo de texto -->
    <div v-if="!temMensagemDoUsuario" class="agent-suggestions">
      <button
        v-for="sugestao in SUGESTOES"
        :key="sugestao"
        type="button"
        class="agent-suggestion"
        :disabled="enviando"
        @click="enviarSugestao(sugestao)"
      >
        {{ sugestao }}
      </button>
    </div>

    <p v-if="erro" class="agent-error">{{ erro }}</p>

    <form class="agent-input" @submit.prevent="enviar()">
      <textarea
        v-model="texto"
        class="agent-textarea"
        rows="2"
        placeholder="Escreva sua mensagem…"
        :disabled="enviando"
        aria-label="Mensagem para o agente"
        @keydown="handleKeyDown"
      ></textarea>
      <button
        type="submit"
        class="agent-send"
        :disabled="!texto.trim() || enviando"
      >
        {{ enviando ? 'Enviando…' : 'Enviar' }}
      </button>
    </form>
  </section>
</template>

<style scoped>
.agent-page {
  display: flex;
  flex-direction: column;
  /*
   * Altura CHEIA, sem "chutar" a altura do cabeçalho do app: a coluna cresce
   * até o fim do espaço que o shell deixa (`.app-content` já desconta o menu
   * inferior — ver `App.vue`). Assim a lista de mensagens rola por dentro e o
   * campo de texto fica pinado no rodapé, ACIMA do menu de navegação.
   */
  flex: 1;
  min-height: 0;
  /*
   * `width: 100%` + `max-width`: como `.app-content` agora é flex column, o
   * `margin: 0 auto` desligaria o `stretch` e a caixa viraria fit-content
   * (a largura passaria a depender do conteúdo).
   */
  width: 100%;
  box-sizing: border-box;
  max-width: 720px;
  margin: 0 auto;
}

.agent-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding-bottom: 0.75rem;
  border-bottom: 1px solid var(--color-border);
}

.agent-title {
  margin: 0;
  font-size: 1.125rem;
}

.agent-back,
.agent-new {
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--color-primary);
  padding: 0.25rem 0;
}

.agent-back:hover,
.agent-new:hover:not(:disabled) {
  color: var(--color-hover-blue);
  text-decoration: underline;
}

.agent-new:disabled {
  color: var(--color-text-light);
  cursor: not-allowed;
}

.agent-messages {
  flex: 1;
  /*
   * `min-height: 0`: sem isso o tamanho mínimo automático do flex item (a
   * altura do conteúdo) estica a página inteira e o campo de texto acaba
   * embaixo do menu de navegação.
   */
  min-height: 0;
  overflow-y: auto;
  padding: 1rem 0;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

/* Sugestões das próximas perguntas: logo acima do campo de texto, do lado
   do usuário (direita). */
.agent-suggestions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0.5rem;
  padding: 0.5rem 0;
}

.agent-suggestion {
  padding: 0.5rem 0.875rem;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background-color: var(--color-card-background);
  color: var(--color-primary);
  font-size: 0.875rem;
  line-height: 1.3;
  text-align: left;
}

.agent-suggestion:hover:not(:disabled) {
  border-color: var(--color-primary);
}

.agent-suggestion:disabled {
  color: var(--color-text-light);
  cursor: not-allowed;
}

.agent-bubble {
  max-width: 85%;
  padding: 0.625rem 0.875rem;
  border-radius: 12px;
  font-size: 0.9375rem;
  line-height: 1.4;
  white-space: pre-wrap;
  word-break: break-word;
}

.agent-bubble-user {
  align-self: flex-end;
  background-color: var(--color-primary);
  color: #FFFFFF;
  border-bottom-right-radius: 4px;
}

.agent-bubble-agent {
  align-self: flex-start;
  background-color: var(--color-card-background);
  color: var(--color-text-dark);
  border: 1px solid var(--color-border);
  border-bottom-left-radius: 4px;
}

/* Resposta do agente é HTML (markdown renderizado): o pre-wrap do texto
   puro sobraria espaço entre os blocos. */
.agent-bubble-html {
  white-space: normal;
}

.agent-bubble-html :deep(p) {
  margin: 0 0 0.5rem;
}

.agent-bubble-html :deep(p:last-child) {
  margin-bottom: 0;
}

.agent-bubble-html :deep(ul),
.agent-bubble-html :deep(ol) {
  margin: 0 0 0.5rem;
  padding-left: 1.25rem;
}

.agent-bubble-html :deep(li) {
  margin-bottom: 0.25rem;
}

.agent-bubble-html :deep(h1),
.agent-bubble-html :deep(h2),
.agent-bubble-html :deep(h3),
.agent-bubble-html :deep(h4) {
  font-size: 1rem;
  font-weight: 700;
  margin: 0 0 0.5rem;
}

.agent-bubble-html :deep(a) {
  color: var(--color-primary);
  text-decoration: underline;
}

.agent-bubble-html :deep(code) {
  background-color: #F3F4F6;
  padding: 0.1rem 0.25rem;
  border-radius: 4px;
  font-family: monospace;
  font-size: 0.875em;
}

.agent-bubble-html :deep(pre) {
  background-color: #F3F4F6;
  padding: 0.75rem;
  border-radius: 8px;
  overflow-x: auto;
  margin: 0 0 0.5rem;
}

.agent-bubble-html :deep(pre code) {
  background-color: transparent;
  padding: 0;
}

.agent-bubble-html :deep(blockquote) {
  margin: 0 0 0.5rem;
  padding-left: 0.75rem;
  border-left: 3px solid var(--color-border);
  color: var(--color-text-light);
}

.agent-bubble-html :deep(table) {
  border-collapse: collapse;
  width: 100%;
  margin: 0 0 0.5rem;
  font-size: 0.875rem;
}

.agent-bubble-html :deep(th),
.agent-bubble-html :deep(td) {
  border: 1px solid var(--color-border);
  padding: 0.25rem 0.5rem;
  text-align: left;
}

.agent-waiting {
  color: var(--color-text-light);
}

.agent-error {
  margin: 0 0 0.5rem;
  padding: 0.5rem 0.75rem;
  border: 1px solid rgba(239, 68, 68, 0.3);
  border-radius: 6px;
  background-color: rgba(239, 68, 68, 0.1);
  color: #b91c1c;
  font-size: 0.875rem;
}

.agent-input {
  display: flex;
  gap: 0.5rem;
  align-items: flex-end;
  padding-top: 0.5rem;
  border-top: 1px solid var(--color-border);
}

.agent-textarea {
  flex: 1;
  resize: none;
  min-height: 2.75rem;
}

.agent-send {
  background-color: var(--color-primary);
  color: #FFFFFF;
  padding: 0.75rem 1rem;
  border-radius: 4px;
  font-size: 0.9375rem;
  font-weight: 600;
  white-space: nowrap;
}

.agent-send:hover:not(:disabled) {
  background-color: var(--color-hover-blue);
}

.agent-send:disabled {
  background-color: var(--color-border);
  color: var(--color-text-light);
  cursor: not-allowed;
}
</style>
