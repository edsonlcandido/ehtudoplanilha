/**
 * Markdown → HTML SANITIZADO, pra renderizar a resposta do agente.
 *
 * A resposta vem de um LLM (conteúdo não confiável): ela pode conter HTML
 * cru, `<script>`, `onerror=...` etc. Por isso o HTML gerado pelo `marked`
 * passa pelo DOMPurify ANTES de ir pro `v-html` — sem isso seria XSS.
 *
 * `breaks: true` faz uma quebra de linha simples virar `<br>` (padrão de
 * chat). Links abrem em nova aba, com `rel="noopener noreferrer"`.
 */
import { marked } from 'marked'
import DOMPurify from 'dompurify'

marked.setOptions({ gfm: true, breaks: true })

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noopener noreferrer')
  }
})

/**
 * Converte o texto markdown da resposta do agente em HTML seguro.
 *
 * @param texto markdown vindo do agente
 * @returns HTML sanitizado (string vazia quando não há texto)
 */
export function renderMarkdown(texto: string): string {
  if (!texto) return ''
  const html = marked.parse(texto, { async: false }) as string
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true } })
}
