/**
 * Cache da conversa do Agente (dispositivo).
 *
 * A tela do chat (`/agent`) guardava a conversa só na MEMÓRIA do app: toda
 * vez que ela abria, o app mandava a mensagem de apresentação pro backend
 * (`POST /agent-chat`) e gastava uma ida ao n8n sem necessidade — o agente
 * se apresentava de novo toda vez que o app era aberto.
 *
 * Aqui a conversa é guardada no `localStorage` DO DISPOSITIVO, por DIA:
 *
 * - abrir o chat no mesmo dia → restaura a conversa do cache e **não** chama
 *   o backend;
 * - virou o dia → a conversa antiga é descartada e o agente se apresenta de
 *   novo (conversa nova, como antes);
 * - "Nova conversa" → limpa o cache na hora e o chat começa do zero.
 *
 * ⚠️ A chave é por usuário (`pb.authStore.record.id`): duas contas no mesmo
 * aparelho não compartilham a mesma conversa.
 *
 * ⚠️ O `conversationId` é o id da conversa no agente (n8n) — é ele que mantém
 * a MEMÓRIA do lado do agente. O cache é só uma cópia local da tela: sem ele
 * a conversa continuaria no n8n, mas o app não conseguiria mostrar o que já
 * foi dito.
 */
import { hojeLocal } from '../utils/format'

export interface MensagemCache {
  id: number
  papel: 'user' | 'agent'
  texto: string
}

export interface ConversaCache {
  /** Dia local ("YYYY-MM-DD") em que a conversa foi gravada. */
  dia: string
  /** Id da conversa no agente (n8n). */
  conversationId: string
  mensagens: MensagemCache[]
}

const PREFIXO = 'agentChat'

/**
 * Quantas mensagens ficam no cache. A conversa continua inteira no agente —
 * aqui é só a cópia da tela, então guardar o resto é desperdício de cota do
 * `localStorage`.
 */
const MAX_MENSAGENS = 80

const chaveDe = (userId: string) => `${PREFIXO}:${userId || 'anon'}`

/**
 * Lê a conversa do cache do dia.
 *
 * @returns a conversa, ou `null` quando não há cache, quando o JSON está
 * corrompido ou quando a conversa é de OUTRO dia (nesse caso o cache é
 * apagado, porque a memória do agente é por dia).
 */
export function lerConversa(userId: string): ConversaCache | null {
  try {
    const raw = localStorage.getItem(chaveDe(userId))
    if (!raw) return null

    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('formato inesperado')
    }

    // Conversa de outro dia: descarta (o agente começa uma conversa nova).
    if (String(parsed.dia || '') !== hojeLocal()) {
      limparConversa(userId)
      return null
    }

    const mensagens = Array.isArray(parsed.mensagens) ? parsed.mensagens : []
    const validas = mensagens
      .filter((m) => m && (m.papel === 'user' || m.papel === 'agent'))
      .map((m, i) => ({
        id: Number(m.id) || i + 1,
        papel: m.papel as 'user' | 'agent',
        texto: String(m.texto || ''),
      }))

    if (!validas.length) return null

    return {
      dia: String(parsed.dia),
      conversationId: String(parsed.conversationId || ''),
      mensagens: validas,
    }
  } catch (error) {
    console.error('[Agente] Cache da conversa corrompido — descartando:', error)
    limparConversa(userId)
    return null
  }
}

/**
 * Grava a conversa do dia no dispositivo.
 *
 * @param userId usuário dono da conversa (chave do cache)
 * @param conversationId id da conversa no agente (n8n)
 * @param mensagens mensagens da tela (só o texto — o HTML é re-renderizado)
 */
export function salvarConversa(
  userId: string,
  conversationId: string,
  mensagens: MensagemCache[]
): void {
  try {
    const conversa: ConversaCache = {
      dia: hojeLocal(),
      conversationId,
      mensagens: mensagens.slice(-MAX_MENSAGENS),
    }
    localStorage.setItem(chaveDe(userId), JSON.stringify(conversa))
  } catch (error) {
    console.error('[Agente] Erro ao salvar o cache da conversa:', error)
  }
}

/** Apaga a conversa do cache ("Nova conversa" ou troca de dia). */
export function limparConversa(userId: string): void {
  try {
    localStorage.removeItem(chaveDe(userId))
  } catch (error) {
    console.error('[Agente] Erro ao limpar o cache da conversa:', error)
  }
}
