/**
 * Regras do ONBOARDING (JS puro, sem `$app`/`$http` — roda e testa fora do PB).
 *
 * Carregado via `require()` DENTRO do handler (AGENTS.md §6): o top-level de
 * um `.pb.js` não é visível dentro do callback.
 *
 * O que mora aqui:
 *   - o formato do `state` do OAuth (userId + pra onde voltar);
 *   - a validação do caminho de retorno (nada de open redirect);
 *   - a análise das abas de uma planilha candidata (quais faltam);
 *   - a regra "falta configurar?" (token do Google e/ou planilha).
 *
 * ⚠️ goja (JSVM do PB) não tem `String.prototype.normalize` — a comparação
 * de nomes de aba é por `trim()` + `toLowerCase()`, que ele tem.
 */

/** Abas que o app espera encontrar na planilha (a 1ª é a essencial). */
const ABAS_ESPERADAS = ['Lançamentos', 'Categorias', 'Contas'];

/** Pra onde voltar quando o `state` não traz um destino válido. */
const NEXT_PADRAO = '/dashboard/configuracao.html';

/** Separador do `state`: `<userId>|<caminho>`. */
const STATE_SEPARADOR = '|';

/**
 * Título de aba normalizado pra comparação (sem espaços das pontas, minúsculo).
 *
 * @param {*} titulo
 * @returns {string}
 */
function normalizarTitulo(titulo) {
  return String(titulo === null || titulo === undefined ? '' : titulo).trim().toLowerCase();
}

/**
 * Analisa as abas de uma planilha: quais das esperadas pelo app faltam.
 *
 * @param {Array<string>} titles títulos das abas da planilha
 * @returns {{abas: Array<string>, faltando: Array<string>, compativel: boolean}}
 */
function analisarAbas(titles) {
  const abas = [];
  (Array.isArray(titles) ? titles : []).forEach(function (t) {
    const titulo = String(t === null || t === undefined ? '' : t).trim();
    if (titulo) abas.push(titulo);
  });

  const existentes = abas.map(normalizarTitulo);
  const faltando = ABAS_ESPERADAS.filter(function (esperada) {
    return existentes.indexOf(normalizarTitulo(esperada)) === -1;
  });

  return {
    abas: abas,
    faltando: faltando,
    compativel: faltando.length === 0
  };
}

/**
 * O `sheet_id` tem cara de id de arquivo do Google Drive?
 *
 * Os ids do Google são base64-ish (letras, números, `-` e `_`). Validar ANTES
 * de montar a URL da API evita que o valor (que vem da query da requisição)
 * vire path ou query string dentro da chamada ao Google.
 *
 * @param {*} sheetId
 * @returns {boolean}
 */
function ehSheetIdValido(sheetId) {
  if (typeof sheetId !== 'string') return false;
  return /^[A-Za-z0-9_-]{10,100}$/.test(sheetId);
}

/**
 * O caminho é interno ao site?
 *
 * Bloqueia open redirect: `//evil.com`, `/\evil.com`, `https://...`, caminho
 * com `..`, query, fragmento ou escape. Só aceita `/` + letras/números/`._-/`.
 *
 * @param {*} caminho
 * @returns {boolean}
 */
function ehCaminhoInterno(caminho) {
  if (typeof caminho !== 'string') return false;
  if (caminho.charAt(0) !== '/') return false;
  if (caminho.indexOf('//') === 0) return false;
  if (caminho.indexOf('..') !== -1) return false;
  if (caminho.indexOf('\\') !== -1) return false;

  return /^\/[A-Za-z0-9._\-\/]*$/.test(caminho);
}

/**
 * Lê o `state` do OAuth: `<userId>` (formato antigo) ou `<userId>|<caminho>`.
 *
 * O `userId` volta como veio (o hook confere se existe); o `next` só volta se
 * for um caminho interno — senão cai no padrão.
 *
 * @param {*} state
 * @returns {{userId: string, next: string}}
 */
function parseOAuthState(state) {
  const bruto = String(state === null || state === undefined ? '' : state);
  const pos = bruto.indexOf(STATE_SEPARADOR);

  const userId = (pos === -1 ? bruto : bruto.slice(0, pos)).trim();
  const nextBruto = pos === -1 ? '' : bruto.slice(pos + 1).trim();

  return {
    userId: userId,
    next: ehCaminhoInterno(nextBruto) ? nextBruto : NEXT_PADRAO
  };
}

/**
 * Monta o `state` que o FRONTEND envia ao Google.
 *
 * O frontend monta a mesma string (`${userId}|${next}`) — este é o contrato,
 * testado aqui.
 *
 * @param {*} userId
 * @param {*} next
 * @returns {string}
 */
function buildOAuthState(userId, next) {
  const id = String(userId === null || userId === undefined ? '' : userId).trim();
  const caminho = ehCaminhoInterno(next) ? next : NEXT_PADRAO;

  return id + STATE_SEPARADOR + caminho;
}

/**
 * Monta a URL de retorno do callback: caminho interno + query.
 *
 * @param {*} next
 * @param {Object<string, *>} params
 * @returns {string}
 */
function montarRedirect(next, params) {
  const base = ehCaminhoInterno(next) ? next : NEXT_PADRAO;
  const pares = [];
  const obj = params || {};

  Object.keys(obj).forEach(function (chave) {
    pares.push(encodeURIComponent(chave) + '=' + encodeURIComponent(String(obj[chave])));
  });

  return pares.length > 0 ? base + '?' + pares.join('&') : base;
}

/**
 * Falta configurar o app? (token do Google e planilha vinculada)
 *
 * É a regra que decide se o usuário vai pro wizard ou pro dashboard.
 *
 * @param {{hasRefreshToken?: *, hasSheetId?: *}} status
 * @returns {boolean}
 */
function precisaConfigurar(status) {
  const s = status || {};
  return !(s.hasRefreshToken === true && s.hasSheetId === true);
}

module.exports = {
  ABAS_ESPERADAS: ABAS_ESPERADAS,
  NEXT_PADRAO: NEXT_PADRAO,
  STATE_SEPARADOR: STATE_SEPARADOR,
  analisarAbas: analisarAbas,
  ehSheetIdValido: ehSheetIdValido,
  ehCaminhoInterno: ehCaminhoInterno,
  parseOAuthState: parseOAuthState,
  buildOAuthState: buildOAuthState,
  montarRedirect: montarRedirect,
  precisaConfigurar: precisaConfigurar
};
