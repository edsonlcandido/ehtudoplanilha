/// <reference path="../pb_data/types.d.ts" />

/**
 * Helper compartilhado para chamadas à Google Sheets API com auto-refresh de token.
 *
 * Carregado via `require()` DENTRO de cada handler que precisar.
 * NÃO usar variáveis top-level globais — cada handler roda em contexto isolado
 * (ver doc: https://pocketbase.io/docs/js-overview/).
 *
 * Padrão de uso em outro hook:
 *   const gsheets = require(`${__hooks}/_google-sheets-helper.pb.js`);
 *   const result = gsheets.callWithRefresh(googleInfo, { method, url, body });
 *
 * API exportada:
 *   - SHEET_NAME_DEFAULT:    nome padrão da aba de lançamentos
 *   - CONTAS_SHEET_NAME:     nome da aba de contas (registro de contas/cartões)
 *   - getGoogleInfo(userId): retorna registro google_infos ou null
 *   - refreshAccessToken(googleInfo): renova access_token via refresh_token; persiste
 *   - callWithRefresh(googleInfo, { method, url, body }): chama Sheets API com auto-refresh
 *   - buildSheetUrl(range, queryString): monta URL com placeholder {SHEET_ID}
 *   - parseRowIndexFromRange(updatedRange): extrai número da linha
 *   - getLancamentosRows(googleInfo, {fresh}): linhas da aba Lançamentos (sem cabeçalho) com cache
 *   - getCategoriasCompletas(googleInfo, {fresh}): categorias com tipo+orçamento, com cache
 *   - getContasRows(googleInfo, {fresh}): linhas da aba Contas (sem cabeçalho) com cache
 *   - ensureContasSheet(googleInfo): cria a aba Contas (idempotente) + header
 *   - listSheetTitles(googleInfo): títulos das abas da planilha configurada
 *   - listSheetTitlesById(googleInfo, sheetId): títulos das abas de uma planilha específica
 *   - addSheetTabs(googleInfo, titles): cria abas (batchUpdate addSheet)
 *   - lerValores(googleInfo, range, opts): lê um range (sem cache)
 *   - escreverValoresRaw(googleInfo, range, values): escreve com valueInputOption=RAW
 *   - primeiraLinhaVazia(values): a 1ª linha do range veio vazia?
 *   - ensureAppTabs(googleInfo): cria SÓ as abas que faltam (nunca sobrescreve aba com dados)
 *   - clearSheetsCache(googleInfo): invalida os caches de leitura da planilha
 */

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SHEET_NAME_DEFAULT = 'Lançamentos';
const CONTAS_SHEET_NAME = 'Contas';

function getGoogleInfo(userId) {
  try {
    return $app.findFirstRecordByFilter(
      'google_infos',
      'user_id = {:userId}',
      { userId }
    );
  } catch (e) {
    return null;
  }
}

function refreshAccessToken(googleInfo) {
  const refreshToken = googleInfo.get('refresh_token');
  if (!refreshToken) return null;

  const clientId = $os.getenv('GOOGLE_CLIENT_ID');
  const clientSecret = $os.getenv('GOOGLE_CLIENT_SECRET');

  const body = [
    'refresh_token=' + encodeURIComponent(refreshToken),
    'client_id=' + encodeURIComponent(clientId),
    'client_secret=' + encodeURIComponent(clientSecret),
    'grant_type=refresh_token'
  ].join('&');

  const response = $http.send({
    url: OAUTH_TOKEN_URL,
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body
  });

  if (response.statusCode !== 200) {
    console.log('[gsheets] Falha ao renovar token:', response.statusCode, response.raw);
    return null;
  }

  const newToken = response.json.access_token;
  if (!newToken) return null;

  googleInfo.set('access_token', newToken);
  $app.save(googleInfo);
  return newToken;
}

function callWithRefresh(googleInfo, request) {
  if (!googleInfo) {
    return { ok: false, status: 404, data: null, error: 'Registro do Google não encontrado', refreshed: false };
  }

  const accessToken = googleInfo.get('access_token');
  if (!accessToken) {
    return { ok: false, status: 400, data: null, error: 'Token de acesso não encontrado', refreshed: false };
  }

  // `request.sheetId` permite ler/escrever numa planilha que AINDA NÃO é a
  // configurada (ex.: inspecionar uma candidata no onboarding). Sem ele, usa
  // a planilha do registro — comportamento de sempre.
  const sheetId = request.sheetId || googleInfo.get('sheet_id');
  if (!sheetId) {
    return { ok: false, status: 400, data: null, error: 'Nenhuma planilha configurada', refreshed: false };
  }

  const url = request.url.replace('{SHEET_ID}', sheetId);
  const method = request.method || 'GET';
  const bodyJson = request.body !== undefined ? JSON.stringify(request.body) : undefined;

  function doRequest(token) {
    return $http.send({
      url: url,
      method: method,
      headers: {
        'Authorization': 'Bearer ' + token,
        'Content-Type': 'application/json'
      },
      body: bodyJson
    });
  }

  let response = doRequest(accessToken);
  let refreshed = false;

  if (response.statusCode === 401) {
    const newToken = refreshAccessToken(googleInfo);
    if (!newToken) {
      return {
        ok: false,
        status: 401,
        data: null,
        error: 'Token expirado e refresh não disponível ou falhou',
        refreshed: false
      };
    }
    response = doRequest(newToken);
    refreshed = true;
  }

  const ok = response.statusCode >= 200 && response.statusCode < 300;
  return {
    ok: ok,
    status: response.statusCode,
    data: ok ? response.json : null,
    error: ok ? null : (response.raw || ('HTTP ' + response.statusCode)),
    refreshed: refreshed
  };
}

function buildSheetUrl(range, queryString) {
  const q = queryString ? '?' + queryString : '';
  return SHEETS_API_BASE + '/{SHEET_ID}/values/' + encodeURI(range) + q;
}

/**
 * Constrói URL do endpoint values:append (POST). O ":append" é parte LITERAL
 * do path, não query string. Sem ele o Google retorna 404 genérico.
 * Ex: buildAppendUrl('Lançamentos!A:G', 'valueInputOption=USER_ENTERED')
 *   -> .../values/Lan%C3%A7amentos!A:G:append?valueInputOption=USER_ENTERED
 */
function buildAppendUrl(range, queryString) {
  const q = queryString ? '?' + queryString : '';
  return SHEETS_API_BASE + '/{SHEET_ID}/values/' + encodeURI(range) + ':append' + q;
}

/**
 * Constrói URL do endpoint values:clear (POST). O ":clear" é parte LITERAL
 * do path, semelhante ao ":append". Sem query string.
 * Ex: buildClearUrl('Lançamentos!A2:Z2000')
 *   -> .../values/Lan%C3%A7amentos!A2:Z2000:clear
 */
function buildClearUrl(range) {
  return SHEETS_API_BASE + '/{SHEET_ID}/values/' + encodeURI(range) + ':clear';
}

function parseRowIndexFromRange(updatedRange) {
  if (!updatedRange || typeof updatedRange !== 'string') return null;
  const m = updatedRange.match(/!A(\d+):/);
  return m ? parseInt(m[1], 10) : null;
}

// ============================================================================
// Leituras com cache (in-memory via $app.store())
// ============================================================================

/**
 * O cache vive em `$app.store()` — store em memória do processo do PocketBase.
 * Importante: NÃO dá pra guardar estado em variável top-level dos hooks!
 * Cada handler roda em contexto isolado (PB 0.31), então `let cache = {}` no
 * topo do arquivo é resetado a cada requisição. `$app.store()` persiste entre
 * requisições (e morre com o processo, o que é o comportamento desejado).
 *
 * TTLs:
 *  - lançamentos: 30s (evita bater na API do Google a cada troca de filtro)
 *  - categorias:  5min (categoria/tipo mudam raramente)
 */
const CACHE_TTL_ROWS = 30 * 1000;
const CACHE_TTL_CATEGORIES = 5 * 60 * 1000;
const CACHE_TTL_CONTAS = 5 * 60 * 1000;

function storeGet(key) {
  try {
    return $app.store().get(key);
  } catch (e) {
    return null;
  }
}

function storeSet(key, value) {
  try {
    $app.store().set(key, value);
  } catch (e) {
    // cache é otimização: falha silenciosa não pode derrubar a request
  }
}

/**
 * Lê do cache se ainda estiver válido.
 */
function readCache(key, ttl) {
  const cached = storeGet(key);
  if (!cached || typeof cached !== 'object') return null;
  if (!cached.t || !cached.data) return null;
  if (Date.now() - cached.t > ttl) return null;
  return cached.data;
}

function writeCache(key, data) {
  storeSet(key, { t: Date.now(), data: data });
}

/**
 * Busca as linhas da aba "Lançamentos" (A:G), com cache curto.
 *
 * @param {*} googleInfo registro google_infos
 * @param {{fresh?:boolean, ttl?:number}} opts
 * @returns {{ok:boolean, status:number, rows:Array<Array<any>>, error:?string}}
 *          `rows` já vem SEM a linha de cabeçalho.
 */
function getLancamentosRows(googleInfo, opts) {
  const options = opts || {};
  const sheetId = googleInfo.get('sheet_id');
  if (!sheetId) {
    return { ok: false, status: 400, rows: [], error: 'Nenhuma planilha configurada' };
  }

  const cacheKey = 'sheet:' + sheetId + ':rows';

  if (!options.fresh) {
    const cached = readCache(cacheKey, options.ttl || CACHE_TTL_ROWS);
    if (cached) {
      return { ok: true, status: 200, rows: cached, fromCache: true };
    }
  }

  const url = buildSheetUrl(
    SHEET_NAME_DEFAULT + '!A1:G',
    'majorDimension=ROWS&valueRenderOption=UNFORMATTED_VALUE'
  );

  const result = callWithRefresh(googleInfo, { method: 'GET', url: url });
  if (!result.ok) {
    return { ok: false, status: result.status, rows: [], error: result.error };
  }

  const values = (result.data && result.data.values) || [];
  // linha 1 é o cabeçalho
  const rows = values.slice(1);

  writeCache(cacheKey, rows);

  return { ok: true, status: 200, rows: rows, fromCache: false };
}

/**
 * Busca as categorias completas da aba "Categorias" (A:C), com cache longo.
 *
 * @param {*} googleInfo registro google_infos
 * @param {{fresh?:boolean}} opts
 * @returns {{ok:boolean, status:number, categorias:Array<object>, error:?string}}
 */
function getCategoriasCompletas(googleInfo, opts) {
  const options = opts || {};
  const sheetId = googleInfo.get('sheet_id');
  if (!sheetId) {
    return { ok: false, status: 400, categorias: [], error: 'Nenhuma planilha configurada' };
  }

  const cacheKey = 'sheet:' + sheetId + ':categorias';

  if (!options.fresh) {
    const cached = readCache(cacheKey, CACHE_TTL_CATEGORIES);
    if (cached) {
      return { ok: true, status: 200, categorias: cached, fromCache: true };
    }
  }

  // Aba de categorias: nome do produto é "Categorias" (a API do Sheets
  // resolve o nome da aba case-insensitive).
  const url = buildSheetUrl(
    'Categorias!A2:C',
    'majorDimension=ROWS'
  );

  const result = callWithRefresh(googleInfo, { method: 'GET', url: url });
  if (!result.ok) {
    return { ok: false, status: result.status, categorias: [], error: result.error };
  }

  const values = (result.data && result.data.values) || [];
  const categorias = [];

  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    if (!row || !row[0] || String(row[0]).trim() === '') continue;

    const orcamentoStr = row[2] ? String(row[2]).trim() : '0';
    let orcamento = 0;
    if (orcamentoStr) {
      const normalized = orcamentoStr.replace(/\s/g, '').replace(',', '.');
      orcamento = parseFloat(normalized) || 0;
    }

    categorias.push({
      categoria: String(row[0]).trim(),
      tipo: row[1] ? String(row[1]).trim().toUpperCase() : '',
      orcamento: orcamento
    });
  }

  writeCache(cacheKey, categorias);

  return { ok: true, status: 200, categorias: categorias, fromCache: false };
}

// ============================================================================
// Aba "Contas" (registro de contas / cartões de crédito)
// ============================================================================

/**
 * Invalida o cache da aba "Contas".
 *
 * Chamado depois de criar a aba ou de sobrescrevê-la — senão o app continuaria
 * vendo "aba não existe" (ou os dados velhos) por até 5 minutos.
 *
 * @param {*} googleInfo registro google_infos
 */
function clearContasCache(googleInfo) {
  const sheetId = googleInfo && googleInfo.get ? googleInfo.get('sheet_id') : null;
  if (!sheetId) return;
  storeSet('sheet:' + sheetId + ':contas', null);
}

/**
 * Lista os títulos das abas de UMA planilha específica.
 *
 * O `sheetId` pode ser uma planilha que AINDA NÃO é a configurada — é o caso
 * do onboarding, que inspeciona uma candidata antes de adotá-la.
 *
 * @param {*} googleInfo registro google_infos
 * @param {string} sheetId id da planilha no Drive
 * @returns {{ok:boolean, status:number, titles:Array<string>, error:?string}}
 */
function listSheetTitlesById(googleInfo, sheetId) {
  if (!googleInfo) {
    return { ok: false, status: 404, titles: [], error: 'Registro do Google não encontrado' };
  }

  if (!sheetId) {
    return { ok: false, status: 400, titles: [], error: 'Nenhuma planilha configurada' };
  }

  const url = SHEETS_API_BASE + '/{SHEET_ID}?fields=sheets.properties.title';
  const result = callWithRefresh(googleInfo, { method: 'GET', url: url, sheetId: sheetId });

  if (!result.ok) {
    return { ok: false, status: result.status, titles: [], error: result.error };
  }

  const sheets = (result.data && result.data.sheets) || [];
  const titles = [];
  sheets.forEach(function (s) {
    if (s && s.properties && s.properties.title) {
      titles.push(String(s.properties.title));
    }
  });

  return { ok: true, status: 200, titles: titles, error: null };
}

/**
 * Lista os títulos das abas da planilha CONFIGURADA do usuário.
 *
 * @param {*} googleInfo registro google_infos
 * @returns {{ok:boolean, status:number, titles:Array<string>, error:?string}}
 */
function listSheetTitles(googleInfo) {
  if (!googleInfo) {
    return { ok: false, status: 404, titles: [], error: 'Registro do Google não encontrado' };
  }

  return listSheetTitlesById(googleInfo, googleInfo.get('sheet_id'));
}

/**
 * Busca as linhas da aba "Contas" (A:E, sem cabeçalho), com cache longo.
 *
 * DIFERENÇA PRA `getLancamentosRows`: aqui a aba pode NÃO EXISTIR (planilha
 * criada antes da feature de contas). Nesse caso o retorno é
 * `{ ok: true, tabExists: false }` — não é erro, é só "o user ainda não
 * criou a aba".
 *
 * @param {*} googleInfo registro google_infos
 * @param {{fresh?:boolean}} opts
 * @returns {{ok:boolean, status:number, rows:Array<Array<any>>,
 *            tabExists:boolean, error:?string}}
 */
function getContasRows(googleInfo, opts) {
  const options = opts || {};
  const sheetId = googleInfo.get('sheet_id');
  if (!sheetId) {
    return { ok: false, status: 400, rows: [], tabExists: false, error: 'Nenhuma planilha configurada' };
  }

  const cacheKey = 'sheet:' + sheetId + ':contas';

  if (!options.fresh) {
    const cached = readCache(cacheKey, CACHE_TTL_CONTAS);
    if (cached) {
      return {
        ok: true,
        status: 200,
        rows: cached.rows || [],
        tabExists: cached.tabExists !== false,
        fromCache: true,
        error: null
      };
    }
  }

  const url = buildSheetUrl(
    CONTAS_SHEET_NAME + '!A2:E',
    'majorDimension=ROWS'
  );

  const result = callWithRefresh(googleInfo, { method: 'GET', url: url });

  if (!result.ok) {
    // A aba pode simplesmente não existir (planilha antiga). Só é erro de
    // verdade se a aba ESTIVER lá e a leitura falhar por outro motivo.
    const tabs = listSheetTitles(googleInfo);
    if (tabs.ok) {
      const existe = tabs.titles.some(function (t) {
        return String(t).toLowerCase() === CONTAS_SHEET_NAME.toLowerCase();
      });

      if (!existe) {
        const vazio = { rows: [], tabExists: false };
        writeCache(cacheKey, vazio);
        return {
          ok: true,
          status: 200,
          rows: [],
          tabExists: false,
          fromCache: false,
          error: null
        };
      }
    }

    return {
      ok: false,
      status: result.status,
      rows: [],
      tabExists: true,
      fromCache: false,
      error: result.error
    };
  }

  const values = (result.data && result.data.values) || [];
  // linha 1 é o cabeçalho (a range já começa em A2, então aqui é tudo dado)
  const payload = { rows: values, tabExists: true };
  writeCache(cacheKey, payload);

  return {
    ok: true,
    status: 200,
    rows: values,
    tabExists: true,
    fromCache: false,
    error: null
  };
}

/**
 * Garante que a aba "Contas" exista na planilha (IDEMPOTENTE).
 *
 * - Se já existe: não faz nada (devolve `created: false`)
 * - Se não existe: cria via `batchUpdate addSheet` e escreve o header
 *
 * Usado pelo `POST /post-contas` (antes de sobrescrever) e pelo
 * `POST /ensure-contas-tab` (criação explícita, pré-populada).
 *
 * @param {*} googleInfo registro google_infos
 * @returns {{ok:boolean, status:number, created:boolean, error:?string}}
 */
function ensureContasSheet(googleInfo) {
  if (!googleInfo) {
    return { ok: false, status: 404, created: false, error: 'Registro do Google não encontrado' };
  }

  const sheetId = googleInfo.get('sheet_id');
  if (!sheetId) {
    return { ok: false, status: 400, created: false, error: 'Nenhuma planilha configurada' };
  }

  // 1) A aba já existe?
  const tabs = listSheetTitles(googleInfo);
  if (tabs.ok) {
    const existe = tabs.titles.some(function (t) {
      return String(t).toLowerCase() === CONTAS_SHEET_NAME.toLowerCase();
    });

    if (existe) {
      clearContasCache(googleInfo);
      return { ok: true, status: 200, created: false, alreadyExists: true, error: null };
    }
  }

  // 2) Criar a aba (batchUpdate addSheet)
  const createUrl = SHEETS_API_BASE + '/{SHEET_ID}:batchUpdate';
  const createResult = callWithRefresh(googleInfo, {
    method: 'POST',
    url: createUrl,
    body: {
      requests: [
        {
          addSheet: {
            properties: {
              title: CONTAS_SHEET_NAME
            }
          }
        }
      ]
    }
  });

  if (!createResult.ok) {
    // Pode ser que a aba JÁ existisse e só a listagem de abas tenha falhado
    // (erro de rede). Confere de novo antes de devolver erro — senão o
    // usuário veria "falha ao criar" numa aba que existe.
    const retry = listSheetTitles(googleInfo);
    if (retry.ok) {
      const existe = retry.titles.some(function (t) {
        return String(t).toLowerCase() === CONTAS_SHEET_NAME.toLowerCase();
      });
      if (existe) {
        clearContasCache(googleInfo);
        return { ok: true, status: 200, created: false, alreadyExists: true, error: null };
      }
    }

    return {
      ok: false,
      status: createResult.status,
      created: false,
      error: createResult.error
    };
  }

  // 3) Header da aba (A1:E1)
  const contasDomain = require(`${__hooks}/_contas-domain.js`);
  const header = contasDomain.buildContasHeader();

  const headerUrl = buildSheetUrl(
    CONTAS_SHEET_NAME + '!A1:E1',
    'valueInputOption=RAW'
  );
  const headerResult = callWithRefresh(googleInfo, {
    method: 'PUT',
    url: headerUrl,
    body: { values: header }
  });

  if (!headerResult.ok) {
    return {
      ok: false,
      status: headerResult.status,
      created: true,
      error: headerResult.error
    };
  }

  clearContasCache(googleInfo);

  return { ok: true, status: 200, created: true, alreadyExists: false, error: null };
}

// ============================================================================
// Preparação de planilha ADOTADA (onboarding)
// ============================================================================

/** Cabeçalho da aba "Lançamentos" (A1:G1). */
const HEADER_LANCAMENTOS = ['data', 'conta', 'valor', 'descrição', 'categoria', 'orçamento', 'observação'];

/** Abas do app além da "Contas" (essa tem o `ensureContasSheet` próprio). */
const ABAS_APP = ['Lançamentos', 'Categorias'];

/**
 * Cria abas na planilha configurada (`batchUpdate addSheet`).
 *
 * @param {*} googleInfo registro google_infos
 * @param {Array<string>} titles títulos das abas a criar
 * @returns {{ok:boolean, status:number, criadas:Array<string>, error:?string}}
 */
function addSheetTabs(googleInfo, titles) {
  const lista = [];
  (Array.isArray(titles) ? titles : []).forEach(function (t) {
    const titulo = String(t === null || t === undefined ? '' : t).trim();
    if (titulo) lista.push(titulo);
  });

  if (lista.length === 0) {
    return { ok: true, status: 200, criadas: [], error: null };
  }

  const url = SHEETS_API_BASE + '/{SHEET_ID}:batchUpdate';
  const result = callWithRefresh(googleInfo, {
    method: 'POST',
    url: url,
    body: {
      requests: lista.map(function (titulo) {
        return { addSheet: { properties: { title: titulo } } };
      })
    }
  });

  if (!result.ok) {
    return { ok: false, status: result.status, criadas: [], error: result.error };
  }

  return { ok: true, status: 200, criadas: lista, error: null };
}

/**
 * Lê valores de um range (sem cache — é leitura pontual de preparação).
 *
 * Range vazio não é erro: o Google responde 200 sem a chave `values`.
 *
 * @param {*} googleInfo registro google_infos
 * @param {string} range ex.: 'Lançamentos!A1:G1'
 * @param {{sheetId?:string, query?:string}} opts
 * @returns {{ok:boolean, status:number, values:Array<Array<*>>, error:?string}}
 */
function lerValores(googleInfo, range, opts) {
  const options = opts || {};
  const url = buildSheetUrl(range, options.query || 'majorDimension=ROWS');
  const result = callWithRefresh(googleInfo, {
    method: 'GET',
    url: url,
    sheetId: options.sheetId
  });

  if (!result.ok) {
    return { ok: false, status: result.status, values: [], error: result.error };
  }

  const values = (result.data && result.data.values) || [];
  return { ok: true, status: 200, values: values, error: null };
}

/**
 * Escreve valores num range com `valueInputOption=RAW` (texto literal, sem
 * interpretar fórmula nem formato de data).
 *
 * @param {*} googleInfo registro google_infos
 * @param {string} range
 * @param {Array<Array<*>>} values
 * @returns {{ok:boolean, status:number, error:?string}}
 */
function escreverValoresRaw(googleInfo, range, values) {
  const url = buildSheetUrl(range, 'valueInputOption=RAW');
  const result = callWithRefresh(googleInfo, {
    method: 'PUT',
    url: url,
    body: { values: values }
  });

  if (!result.ok) {
    return { ok: false, status: result.status, error: result.error };
  }

  return { ok: true, status: 200, error: null };
}

/**
 * A 1ª linha do range veio vazia? (é a condição pra escrever o cabeçalho)
 *
 * @param {*} values retorno de `lerValores`
 * @returns {boolean}
 */
function primeiraLinhaVazia(values) {
  if (!Array.isArray(values) || values.length === 0) return true;

  const linha = values[0];
  if (!Array.isArray(linha) || linha.length === 0) return true;

  for (let i = 0; i < linha.length; i++) {
    const celula = linha[i];
    const texto = String(celula === null || celula === undefined ? '' : celula).trim();
    if (texto !== '') return false;
  }

  return true;
}

/**
 * Invalida os caches de leitura da planilha configurada.
 *
 * @param {*} googleInfo registro google_infos
 */
function clearSheetsCache(googleInfo) {
  const sheetId = googleInfo && googleInfo.get ? googleInfo.get('sheet_id') : null;
  if (!sheetId) return;
  storeSet('sheet:' + sheetId + ':rows', null);
  storeSet('sheet:' + sheetId + ':categorias', null);
  storeSet('sheet:' + sheetId + ':contas', null);
}

/**
 * Garante que a planilha CONFIGURADA tenha as abas do app — criando SÓ o que
 * falta e NUNCA sobrescrevendo aba com dados.
 *
 * Regras:
 *   - aba que falta                     → cria
 *   - aba existente com a 1ª linha vazia → escreve só o cabeçalho
 *                                          (e as categorias padrão em "Categorias")
 *   - aba com dados                     → NÃO TOCA
 *   - "Contas"                          → `ensureContasSheet` (idempotente)
 *
 * É o que permite ADOTAR uma planilha que o usuário já tem sem destruir nada.
 * O `prepararAbas` do provision NÃO serve pra isso: ele renomeia a 1ª aba,
 * apaga as demais e sobrescreve cabeçalho/categorias (é feito pra planilha
 * recém-criada).
 *
 * @param {*} googleInfo registro google_infos
 * @returns {{ok:boolean, status:number, criadas:Array<string>,
 *            escritas:Array<string>, abas:Array<string>, error:?string}}
 */
function ensureAppTabs(googleInfo) {
  if (!googleInfo) {
    return { ok: false, status: 404, criadas: [], escritas: [], abas: [], error: 'Registro do Google não encontrado' };
  }

  const sheetId = googleInfo.get('sheet_id');
  if (!sheetId) {
    return { ok: false, status: 400, criadas: [], escritas: [], abas: [], error: 'Nenhuma planilha configurada' };
  }

  const antes = listSheetTitlesById(googleInfo, sheetId);
  if (!antes.ok) {
    return { ok: false, status: antes.status, criadas: [], escritas: [], abas: [], error: antes.error };
  }

  const existentes = antes.titles.map(function (t) {
    return String(t).trim().toLowerCase();
  });

  const faltando = ABAS_APP.filter(function (titulo) {
    return existentes.indexOf(titulo.toLowerCase()) === -1;
  });

  const criadas = [];
  const escritas = [];

  const falhar = function (status, error) {
    return { ok: false, status: status, criadas: criadas, escritas: escritas, abas: antes.titles, error: error };
  };

  // 1) Abas que faltam
  if (faltando.length > 0) {
    const add = addSheetTabs(googleInfo, faltando);
    if (!add.ok) return falhar(add.status, add.error);
    faltando.forEach(function (titulo) { criadas.push(titulo); });
  }

  // 2) Lançamentos: cabeçalho só se a 1ª linha estiver vazia
  const rangeLancamentos = SHEET_NAME_DEFAULT + '!A1:G1';
  const lancamentos = lerValores(googleInfo, rangeLancamentos);
  if (!lancamentos.ok) return falhar(lancamentos.status, lancamentos.error);

  if (primeiraLinhaVazia(lancamentos.values)) {
    const w = escreverValoresRaw(googleInfo, rangeLancamentos, [HEADER_LANCAMENTOS]);
    if (!w.ok) return falhar(w.status, w.error);
    escritas.push(SHEET_NAME_DEFAULT);
  }

  // 3) Categorias: padrão só se a 1ª linha estiver vazia
  const cat = lerValores(googleInfo, 'Categorias!A1:B1');
  if (!cat.ok) return falhar(cat.status, cat.error);

  if (primeiraLinhaVazia(cat.values)) {
    const provision = require(`${__hooks}/_provision-helper.js`);
    const padrao = provision.CATEGORIAS_PADRAO;
    const w = escreverValoresRaw(googleInfo, 'Categorias!A1:B' + padrao.length, padrao);
    if (!w.ok) return falhar(w.status, w.error);
    escritas.push('Categorias');
  }

  // 4) Contas (idempotente; cria com o header do domínio)
  const contas = ensureContasSheet(googleInfo);
  if (!contas.ok) return falhar(contas.status, contas.error);
  if (contas.created === true) criadas.push(CONTAS_SHEET_NAME);

  clearSheetsCache(googleInfo);

  const depois = listSheetTitlesById(googleInfo, sheetId);

  return {
    ok: true,
    status: 200,
    criadas: criadas,
    escritas: escritas,
    abas: depois.ok ? depois.titles : antes.titles.concat(criadas),
    error: null
  };
}

module.exports = {
  SHEET_NAME_DEFAULT: SHEET_NAME_DEFAULT,
  CONTAS_SHEET_NAME: CONTAS_SHEET_NAME,
  HEADER_LANCAMENTOS: HEADER_LANCAMENTOS,
  ABAS_APP: ABAS_APP,
  getGoogleInfo: getGoogleInfo,
  refreshAccessToken: refreshAccessToken,
  callWithRefresh: callWithRefresh,
  buildSheetUrl: buildSheetUrl,
  buildAppendUrl: buildAppendUrl,
  buildClearUrl: buildClearUrl,
  parseRowIndexFromRange: parseRowIndexFromRange,
  getLancamentosRows: getLancamentosRows,
  getCategoriasCompletas: getCategoriasCompletas,
  getContasRows: getContasRows,
  ensureContasSheet: ensureContasSheet,
  ensureAppTabs: ensureAppTabs,
  listSheetTitles: listSheetTitles,
  listSheetTitlesById: listSheetTitlesById,
  addSheetTabs: addSheetTabs,
  lerValores: lerValores,
  escreverValoresRaw: escreverValoresRaw,
  primeiraLinhaVazia: primeiraLinhaVazia,
  clearContasCache: clearContasCache,
  clearSheetsCache: clearSheetsCache
};
