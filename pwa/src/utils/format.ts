/**
 * Helpers de formatação compartilhados pelas telas do PWA.
 *
 * (Moeda, data local, data-chave) — o PWA é um app separado do dashboard
 * web, então os helpers vivem aqui e não são importados de lá.
 */

/**
 * Dia local no formato "YYYY-MM-DD".
 *
 * O backend usa esse dia como referência (datas-chave sugeridas, intervalo
 * dos orçamentos em destaque). TEM que ser o dia local do cliente: o fuso do
 * servidor não pode decidir isso.
 */
export function hojeLocal(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** Primeiro dia do mês corrente ("YYYY-MM-01") — fallback da data-chave. */
export function primeiroDiaDoMes(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
}

/** "YYYY-MM-DD" → "DD/MM/YYYY" (formato que o EntryModal do PWA usa). */
export function dataParaBr(iso: string): string {
  if (!iso || iso.length < 10) return ''
  const [ano, mes, dia] = iso.split('-')
  if (!ano || !mes || !dia) return ''
  return `${dia}/${mes}/${ano}`
}

/** Data/hora de agora no formato do formulário ("YYYY-MM-DDTHH:MM"). */
export function agoraDataHora(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` +
    `T${pad(now.getHours())}:${pad(now.getMinutes())}`
  )
}

/** Formata valores para moeda brasileira (R$ 1.234,56). */
export function formatarMoeda(valor: number): string {
  return Number(valor || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  })
}
