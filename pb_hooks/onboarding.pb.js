/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook do ONBOARDING (wizard de primeiros passos).
 *
 * Endpoints:
 *   - GET  /onboarding-status → o que falta pro usuário (token do Google e planilha)
 *   - GET  /inspect-sheet     → abas de uma planilha CANDIDATA (antes de adotar)
 *   - POST /prepare-sheet     → cria SÓ as abas que faltam na planilha configurada
 *
 * ⚠️ REGRA DO JSVM (AGENTS.md §6): cada handler roda em contexto isolado.
 * Por isso NADA é declarado no top-level deste arquivo — tudo vive dentro do
 * callback do `routerAdd`, e os helpers (`.js` puro) são carregados com
 * `require()` DENTRO do handler.
 *
 * Premissa do produto: os dados ficam na planilha do próprio usuário. Adotar
 * uma planilha existente NUNCA pode apagar nada — por isso o `/prepare-sheet`
 * cria só o que falta (`ensureAppTabs` no helper), em vez de usar o
 * `prepararAbas` do provision (que renomeia/apaga abas).
 */

routerAdd("GET", "/onboarding-status", (c) => {
  try {
    const onboarding = require(`${__hooks}/_onboarding-domain.js`);

    const auth = c.auth;
    const userId = auth && auth.id;
    if (!userId) {
      return c.json(401, { "error": "Usuário não autenticado" });
    }

    let googleInfo = null;
    try {
      googleInfo = $app.findFirstRecordByFilter(
        "google_infos",
        "user_id = {:userId}",
        { userId: userId }
      );
    } catch (e) {
      // Sem registro = o usuário ainda não autorizou o Google. Não é erro.
      googleInfo = null;
    }

    const refreshToken = googleInfo ? String(googleInfo.get("refresh_token") || "").trim() : "";
    const sheetId = googleInfo ? String(googleInfo.get("sheet_id") || "").trim() : "";
    const sheetName = googleInfo ? String(googleInfo.get("sheet_name") || "").trim() : "";

    const status = {
      hasRefreshToken: refreshToken !== "",
      hasSheetId: sheetId !== ""
    };

    // ⚠️ NUNCA devolver token aqui — só o booleano.
    return c.json(200, {
      "success": true,
      "hasRefreshToken": status.hasRefreshToken,
      "hasSheetId": status.hasSheetId,
      "sheet_id": sheetId || null,
      "sheet_name": sheetName || null,
      "precisaConfigurar": onboarding.precisaConfigurar(status)
    });
  } catch (e) {
    console.log('[onboarding-status] EXCEÇÃO não tratada:', e && e.message, e && e.stack);
    return c.json(500, { "error": "Erro interno do servidor", "detail": e && e.message });
  }
}, $apis.requireAuth());

routerAdd("GET", "/inspect-sheet", (c) => {
  try {
    const onboarding = require(`${__hooks}/_onboarding-domain.js`);
    const gsheets = require(`${__hooks}/_google-sheets-helper.js`);

    const auth = c.auth;
    const userId = auth && auth.id;
    if (!userId) {
      return c.json(401, { "error": "Usuário não autenticado" });
    }

    const query = c.requestInfo().query || {};
    const sheetId = String(query["sheet_id"] || "").trim();

    // O id vem da query e entra na URL da API do Google: só passa se tiver o
    // formato de id do Drive (nada de path/query injetado na chamada).
    if (!onboarding.ehSheetIdValido(sheetId)) {
      return c.json(400, { "error": "sheet_id inválido" });
    }

    const googleInfo = gsheets.getGoogleInfo(userId);
    if (!googleInfo) {
      return c.json(404, { "error": "Informações do Google não encontradas. Execute a autorização OAuth." });
    }

    const tabs = gsheets.listSheetTitlesById(googleInfo, sheetId);
    if (!tabs.ok) {
      console.log('[inspect-sheet] Falha ao ler as abas:', tabs.status, tabs.error);
      const status = tabs.status >= 400 && tabs.status < 600 ? tabs.status : 500;
      return c.json(status, {
        "error": "Não foi possível ler esta planilha. Ela precisa ter sido criada pelo app ou aberta com ele.",
        "detail": tabs.error
      });
    }

    const analise = onboarding.analisarAbas(tabs.titles);

    return c.json(200, {
      "success": true,
      "sheet_id": sheetId,
      "abas": analise.abas,
      "faltando": analise.faltando,
      "compativel": analise.compativel
    });
  } catch (e) {
    console.log('[inspect-sheet] EXCEÇÃO não tratada:', e && e.message, e && e.stack);
    return c.json(500, { "error": "Erro interno do servidor", "detail": e && e.message });
  }
}, $apis.requireAuth());

routerAdd("POST", "/prepare-sheet", (c) => {
  try {
    const gsheets = require(`${__hooks}/_google-sheets-helper.js`);

    const auth = c.auth;
    const userId = auth && auth.id;
    if (!userId) {
      return c.json(401, { "error": "Usuário não autenticado" });
    }

    const googleInfo = gsheets.getGoogleInfo(userId);
    if (!googleInfo) {
      return c.json(404, { "error": "Informações do Google não encontradas. Execute a autorização OAuth." });
    }

    const sheetId = String(googleInfo.get("sheet_id") || "").trim();
    if (!sheetId) {
      return c.json(400, { "error": "Nenhuma planilha configurada. Escolha a planilha antes de preparar as abas." });
    }

    const resultado = gsheets.ensureAppTabs(googleInfo);
    if (!resultado.ok) {
      console.log('[prepare-sheet] Falha ao preparar a planilha:', resultado.status, resultado.error);
      const status = resultado.status >= 400 && resultado.status < 600 ? resultado.status : 500;
      return c.json(status, {
        "error": "Não foi possível preparar as abas da planilha",
        "detail": resultado.error
      });
    }

    return c.json(200, {
      "success": true,
      "sheet_id": sheetId,
      "criadas": resultado.criadas,
      "escritas": resultado.escritas,
      "abas": resultado.abas,
      "message": resultado.criadas.length > 0
        ? "Abas criadas na planilha"
        : "A planilha já estava completa"
    });
  } catch (e) {
    console.log('[prepare-sheet] EXCEÇÃO não tratada:', e && e.message, e && e.stack);
    return c.json(500, { "error": "Erro interno do servidor", "detail": e && e.message });
  }
}, $apis.requireAuth());
