/**
 * Chave de comparação de nomes de conta.
 *
 * Mesma regra do backend (`pb_hooks/_contas-domain.js`): case-insensitive e
 * SEM acentos (o registro é vinculado por NOME, não por id — por isso
 * "Nubank" e "NU BANK" precisam casar).
 *
 * ⚠️ `String.prototype.normalize` NÃO existe no goja (JSVM do PocketBase),
 * então a remoção de acento é feita por tabela — aqui (no navegador) daria
 * pra usar `normalize('NFD')`, mas a tabela mantém o comportamento igual ao
 * backend dos dois lados.
 */
const MAPA_ACENTOS: Record<string, string> = {
  á: 'a', à: 'a', â: 'a', ã: 'a', ä: 'a',
  é: 'e', è: 'e', ê: 'e', ë: 'e',
  í: 'i', ì: 'i', î: 'i', ï: 'i',
  ó: 'o', ò: 'o', ô: 'o', õ: 'o', ö: 'o',
  ú: 'u', ù: 'u', û: 'u', ü: 'u',
  ç: 'c', ñ: 'n',
}

/** Chave comparável de um nome de conta. */
export function normalizeContaKey(conta: string): string {
  return String(conta || '')
    .toLowerCase()
    .replace(/[áàâãäéèêëíìîïóòôõöúùûüçñ]/g, (c) => MAPA_ACENTOS[c] || c)
    .replace(/\s+/g, ' ')
    .trim()
}
