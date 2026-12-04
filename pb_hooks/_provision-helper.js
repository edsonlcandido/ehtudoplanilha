/// <reference path="../pb_data/types.d.ts" />

/**
 * Helper do POST /provision-sheet — cria a planilha do usuário no Drive.
 *
 * Carregado via `require()` DENTRO do handler (AGENTS.md §6 regra 1/3: o
 * top-level de um `.pb.js` NÃO é visível dentro do handler; helper precisa
 * ser `.js` puro e CommonJS).
 *
 * POR QUE ESTE HELPER EXISTE (bug de 2026-12-04):
 *
 *   Um usuário novo autorizou o Google e o `POST /provision-sheet` respondeu
 *   **403**. O hook antigo logava `Resposta completa: [object Object]` —
 *   ou seja, a MENSAGEM REAL DO GOOGLE ERA DESCARTADA — e só sabia
 *   reagir a 401 (token expirado). Resultado: ninguém (nem dev, nem
 *   usuário) conseguia saber por que o Google recusou.
 *
 *   Aqui ficam:
 *     - `criarViaSheets()`  → POST sheets.googleapis.com/v4/spreadsheets
 *     - `criarViaDrive()`    → FALLBACK POST drive.googleapis.com/drive/v3/files
 *                              (o escopo `drive.file` permite criar arquivo;
 *                               o `spreadsheets.create` é mais restrito)
 *     - `prepararAbas()`     → cria/renomeia as abas Lançamentos/Categorias/Contas
 *     - `tokenInfo()`        → escopo REALMENTE concedido ao access token
 *     - `resumirErroGoogle()`→ traduz a resposta do Google (status/reason/hint)
 *
 * Todos os escopos usados pelo app (`drive.file`) são **não sensíveis**:
 * não exigem verificação do Google Cloud — por isso o fallback do Drive
 * (mesmo escopo) e NÃO a troca para `spreadsheets` (escopo sensível).
 */

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3/files';
const TOKEN_INFO_URL = 'https://oauth2.googleapis.com/tokeninfo';
const SPREADSHEET_MIME = 'application/vnd.google-apps.spreadsheet';

const TITULO_PADRAO = 'Planilha Eh Tudo';

// Abas que o app espera (a ordem importa: a 1ª é a principal)
const TABS = ['Lançamentos', 'Categorias', 'Contas'];

// Categorias padrão criadas junto com a planilha
const CATEGORIAS_PADRAO = [
    ['Categoria', 'Tipo'], // Header
    ['Salário', 'RENDA'],
    ['13º salário', 'RENDA'],
    ['Férias', 'RENDA'],
    ['Horas extras', 'RENDA'],
    ['Pensão', 'RENDA'],
    ['Aluguel recebido', 'RENDA'],
    ['Outros rendimentos', 'RENDA'],
    ['Aluguel', 'PRECISO'],
    ['Prestação da casa', 'PRECISO'],
    ['Condomínio', 'PRECISO'],
    ['Seguro da casa', 'PRECISO'],
    ['IPTU', 'PRECISO'],
    ['Luz', 'PRECISO'],
    ['Água', 'PRECISO'],
    ['Gás', 'PRECISO'],
    ['Internet', 'PRECISO'],
    ['Telefone celular', 'PRECISO'],
    ['Supermercado', 'PRECISO'],
    ['Plano de saúde', 'PRECISO'],
    ['Medicamentos', 'PRECISO'],
    ['Médico / Dentista / Hospital', 'PRECISO'],
    ['Transporte', 'PRECISO'],
    ['Prestação do carro', 'PRECISO'],
    ['Seguro do carro', 'PRECISO'],
    ['Seguro de vida', 'PRECISO'],
    ['Empréstimos', 'PRECISO'],
    ['Diarista', 'PRECISO'],
    ['Colégio / Faculdade / Curso', 'PRECISO'],
    ['Material escolar', 'PRECISO'],
    ['Roupas / Calçados / Acessórios', 'QUERO'],
    ['Cabeleireiro / Manicure / Esteticista', 'QUERO'],
    ['Delivery', 'QUERO'],
    ['Restaurantes / Bares', 'QUERO'],
    ['Lazer (Cinema, Teatro, Shows, Clube)', 'QUERO'],
    ['Academia', 'QUERO'],
    ['Presentes', 'QUERO'],
    ['TV e Streaming', 'QUERO'],
    ['Doações', 'QUERO'],
    ['Serviços diversos', 'QUERO'],
    ['Viagens', 'QUERO'],
    ['Imprevistos', 'QUERO'],
    ['Outras', 'QUERO'],
    ['Aposentadoria', 'INVESTIMENTOS'],
    ['Fundo de emergência', 'INVESTIMENTOS'],
    ['Investimentos', 'INVESTIMENTOS'],
    ['Patrimônio', 'INVESTIMENTOS'],
    ['Transferência', 'TRANSFERÊNCIA'],
    ['Saldo', 'SALDO']
];

/**
 * Chamada HTTP ao Google (com o token do usuário).
 * Nunca lança: devolve { status, json, raw } para o caller decidir.
 */
function googleRequest(url, method, token, body) {
    const headers = {
        'Authorization': 'Bearer ' + token,
        'Content-Type': 'application/json'
    };

    const resp = $http.send({
        url: url,
        method: method,
        headers: headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
    });

    let json = null;
    try {
        json = resp.json || null;
    } catch (e) {
        json = null;
    }

    return {
        status: resp.statusCode,
        json: json,
        raw: resp.raw || ''
    };
}

/**
 * Escopo REALMENTE concedido ao access token (via tokeninfo).
 * Serve pra descobrir se o Google recusou por falta de escopo.
 * Usa o header Authorization (nunca coloca o token na URL).
 */
function tokenInfo(token) {
    try {
        const resp = $http.send({
            url: TOKEN_INFO_URL,
            method: 'GET',
            headers: { 'Authorization': 'Bearer ' + token }
        });

        if (resp.statusCode !== 200) {
            return { ok: false, status: resp.statusCode, scope: '', raw: resp.raw || '' };
        }

        const data = resp.json || {};
        return {
            ok: true,
            status: 200,
            scope: data.scope || '',
            expiresIn: data.expires_in || 0,
            expiresAt: data.exp || '',
            email: data.email || ''
        };
    } catch (e) {
        return { ok: false, status: 0, scope: '', error: String((e && e.message) || e) };
    }
}

/**
 * Converte a resposta de erro do Google em algo legível
 * (status + reason + mensagem + dica pro usuário).
 */
function resumirErroGoogle(res) {
    const erro = res && res.json && res.json.error ? res.json.error : null;
    const mensagem = (erro && erro.message) || (res && res.raw) || ('HTTP ' + (res ? res.status : 0));
    const reason = (erro && (erro.reason || erro.status)) || '';

    return {
        status: res ? res.status : 0,
        reason: String(reason),
        message: String(mensagem).slice(0, 600),
        hint: sugerirHint(res ? res.status : 0, mensagem, reason)
    };
}

/**
 * Traduz o erro do Google para uma dica acionável em PT-BR.
 */
function sugerirHint(status, mensagem, reason) {
    const m = String(mensagem || '').toLowerCase();
    const r = String(reason || '').toLowerCase();

    if (m.indexOf('insufficient authentication scopes') !== -1 || r.indexOf('access_token_scope_insufficient') !== -1) {
        return 'O Google recusou por falta de permissão. Autorize o Google novamente na tela de Configuração.';
    }
    if (m.indexOf('has not been used in project') !== -1 || r.indexOf('service_disabled') !== -1) {
        return 'O Google recusou por configuração do projeto (API desabilitada). Tente novamente em alguns minutos.';
    }
    if (m.indexOf('storage quota') !== -1 || m.indexOf('storagequotaexceeded') !== -1) {
        return 'O Google Drive desta conta está sem espaço (cota de armazenamento). Libere espaço em drive.google.com/drive/quota — ou esvazie a lixeira — e tente de novo.';
    }
    if (m.indexOf('access blocked') !== -1 || m.indexOf('not verified') !== -1 || m.indexOf("isn't verified") !== -1) {
        return 'O Google bloqueou o acesso do app para esta conta. Tente autorizar o Google novamente.';
    }
    if (m.indexOf('quota exceeded') !== -1 || m.indexOf('ratelimit') !== -1) {
        return 'A cota da API do Google estourou. Aguarde alguns minutos e tente de novo.';
    }
    if (status === 401) {
        return 'Sua autorização do Google expirou. Autorize o Google novamente na tela de Configuração.';
    }
    if (status === 403) {
        return 'O Google recusou criar a planilha nesta conta. Se o Drive estiver cheio, libere espaço e tente de novo.';
    }
    if (status === 404) {
        return 'O Google não encontrou a planilha. Verifique a configuração.';
    }
    return '';
}

/**
 * Cria a planilha pela Sheets API (cria o arquivo E as abas de uma vez).
 */
function criarViaSheets(token) {
    const body = {
        properties: {
            title: TITULO_PADRAO,
            locale: 'pt_BR',
            timeZone: 'America/Sao_Paulo'
        },
        sheets: TABS.map(function (titulo) {
            return { properties: { title: titulo } };
        })
    };

    const res = googleRequest(SHEETS_API_BASE, 'POST', token, body);
    if (res.status !== 200) {
        return { ok: false, status: res.status, via: 'sheets', erro: resumirErroGoogle(res) };
    }

    const data = res.json || {};
    return {
        ok: true,
        via: 'sheets',
        spreadsheetId: data.spreadsheetId,
        spreadsheetUrl: data.spreadsheetUrl,
        titulo: (data.properties && data.properties.title) || TITULO_PADRAO
    };
}

/**
 * FALLBACK: cria a planilha pela Drive API (mimeType de spreadsheet).
 *
 * Por que: o escopo `drive.file` ("create files") é aceito pelo
 * `files.create` do Drive, e o `spreadsheets.create` do Sheets é mais
 * restritivo na prática. Se o primeiro caminho for recusado com 403, o
 * segundo costuma passar — e a resposta do Drive costuma ser mais
 * específica sobre o motivo real.
 */
function criarViaDrive(token) {
    const body = {
        name: TITULO_PADRAO,
        mimeType: SPREADSHEET_MIME
    };

    const res = googleRequest(DRIVE_API_BASE, 'POST', token, body);
    if (res.status !== 200) {
        return { ok: false, status: res.status, via: 'drive', erro: resumirErroGoogle(res) };
    }

    const data = res.json || {};
    return {
        ok: true,
        via: 'drive',
        spreadsheetId: data.id,
        spreadsheetUrl: data.webViewLink,
        titulo: data.name || TITULO_PADRAO
    };
}

/**
 * Garante as abas Lançamentos/Categorias/Contas numa planilha criada pelo
 * Drive (que já vem com uma aba padrão, cujo nome depende do idioma da
 * conta: "Sheet1" ou "Planilha1").
 *
 * Estratégia: mantém a 1ª aba (renomeia pra "Lançamentos"), apaga as
 * demais e adiciona Categorias/Contas.
 */
function prepararAbas(token, spreadsheetId) {
    const get = googleRequest(
        SHEETS_API_BASE + '/' + spreadsheetId + '?fields=sheets.properties',
        'GET',
        token
    );

    if (get.status !== 200) {
        return { ok: false, status: get.status, erro: resumirErroGoogle(get) };
    }

    const sheets = (get.json && get.json.sheets) || [];
    const requests = [];
    let primeira = null;

    for (let i = 0; i < sheets.length; i++) {
        const props = sheets[i] && sheets[i].properties ? sheets[i].properties : {};
        if (props.sheetId === undefined) continue;
        if (primeira === null) {
            primeira = props;
        } else {
            requests.push({ deleteSheet: { sheetId: props.sheetId } });
        }
    }

    if (primeira) {
        requests.push({ renameSheet: { sheetId: primeira.sheetId, newTitle: TABS[0] } });
    }

    for (let i = 1; i < TABS.length; i++) {
        requests.push({ addSheet: { properties: { title: TABS[i] } } });
    }

    const upd = googleRequest(
        SHEETS_API_BASE + '/' + spreadsheetId + ':batchUpdate',
        'POST',
        token,
        { requests: requests }
    );

    if (upd.status !== 200) {
        return { ok: false, status: upd.status, erro: resumirErroGoogle(upd) };
    }

    return { ok: true };
}

/**
 * Escreve valores (header) numa aba.
 */
function escreverValores(token, spreadsheetId, range, valores) {
    const url = SHEETS_API_BASE + '/' + spreadsheetId + '/values/' + encodeURI(range) + '?valueInputOption=RAW';
    const res = googleRequest(url, 'PUT', token, { values: valores });
    if (res.status !== 200) {
        return { ok: false, status: res.status, erro: resumirErroGoogle(res) };
    }
    return { ok: true };
}

/**
 * Popula as três abas com os dados iniciais.
 */
function popularAbas(token, spreadsheetId) {
    const lancamentos = escreverValores(token, spreadsheetId, 'Lançamentos!A1:G1', [
        ['data', 'conta', 'valor', 'descrição', 'categoria', 'orçamento', 'observação']
    ]);

    const categorias = escreverValores(
        token,
        spreadsheetId,
        'Categorias!A1:B' + CATEGORIAS_PADRAO.length,
        CATEGORIAS_PADRAO
    );

    const contas = escreverValores(token, spreadsheetId, 'Contas!A1:E1', [
        ['conta', 'tipo', 'dia_fechamento', 'dia_vencimento', 'limite']
    ]);

    return {
        lancamentos: lancamentos,
        categorias: categorias,
        contas: contas
    };
}

/**
 * Escolhe o erro MAIS INFORMATIVO entre o da Sheets API e o da Drive API.
 *
 * Na prática (2026-12-04): a Sheets API responde 403 com a mensagem genérica
 * "The caller does not have permission", enquanto a Drive API devolve o
 * motivo real — "The user's Drive storage quota has been exceeded".
 * Reportar a genérica esconde a causa (o usuário lia "tente de novo" em vez
 * de "libere espaço no Drive"), então a gente reporta a específica.
 */
function escolherErroPrincipal(erroSheets, erroDrive) {
    const sheets = erroSheets || { status: 0, reason: '', message: '', hint: '' };
    const drive = erroDrive || { status: 0, reason: '', message: '', hint: '' };

    const mS = String(sheets.message || '').toLowerCase();
    const mD = String(drive.message || '').toLowerCase();

    const falaDeCota = m => m.indexOf('storage quota') !== -1 || m.indexOf('quota has been exceeded') !== -1;
    const eGenerico = m => m.indexOf('does not have permission') !== -1;

    if (falaDeCota(mD) && !falaDeCota(mS)) return drive;
    if (falaDeCota(mS)) return sheets;
    if (eGenerico(mS) && !eGenerico(mD)) return drive;
    return sheets;
}

/**
 * Espaço usado/total do Drive do usuário (best effort).
 * Devolve null se a API não responder (ex.: escopo insuficiente) — a
 * mensagem pro usuário não pode depender disso.
 */
function storageQuota(token) {
    try {
        const res = googleRequest('https://www.googleapis.com/drive/v3/about?fields=storageQuota', 'GET', token);
        if (res.status !== 200) return null;

        const q = res.json && res.json.storageQuota ? res.json.storageQuota : null;
        if (!q) return null;

        return { limite: Number(q.limit || 0), uso: Number(q.usage || 0) };
    } catch (e) {
        return null;
    }
}

/** Formata bytes como "14,9 GB" / "512 MB". */
function formatarBytes(bytes) {
    const n = Number(bytes || 0);
    if (n <= 0) return '0 B';

    const unidades = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    let v = n;
    while (v >= 1024 && i < unidades.length - 1) {
        v = v / 1024;
        i++;
    }

    const casas = i === 0 ? 0 : 1;
    return String(v.toFixed(casas)).replace('.', ',') + ' ' + unidades[i];
}

module.exports = {
    SHEETS_API_BASE: SHEETS_API_BASE,
    DRIVE_API_BASE: DRIVE_API_BASE,
    TOKEN_INFO_URL: TOKEN_INFO_URL,
    SPREADSHEET_MIME: SPREADSHEET_MIME,
    TITULO_PADRAO: TITULO_PADRAO,
    TABS: TABS,
    CATEGORIAS_PADRAO: CATEGORIAS_PADRAO,
    googleRequest: googleRequest,
    tokenInfo: tokenInfo,
    resumirErroGoogle: resumirErroGoogle,
    sugerirHint: sugerirHint,
    criarViaSheets: criarViaSheets,
    criarViaDrive: criarViaDrive,
    prepararAbas: prepararAbas,
    escreverValores: escreverValores,
    popularAbas: popularAbas,
    escolherErroPrincipal: escolherErroPrincipal,
    storageQuota: storageQuota,
    formatarBytes: formatarBytes
};
