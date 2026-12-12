/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook para lidar com o callback do Google OAuth
 * Recebe o código de autorização e troca por tokens de acesso
 *
 * `state` (enviado pelo frontend no início do fluxo):
 *   - `<userId>`                 → formato antigo; volta pra página de configuração
 *   - `<userId>|<caminho>`       → volta pro caminho informado (ex.: `/onboarding.html`)
 *
 * O caminho é VALIDADO em `_onboarding-domain.js`: só passa se for interno ao
 * site (nada de open redirect); qualquer outra coisa cai em `/dashboard/configuracao.html`.
 *
 * ⚠️ NADA sensível é logado aqui (code, client_secret, access/refresh token):
 * o log do container é lido por quem tem acesso ao painel.
 */

routerAdd("GET", "/google-oauth-callback", (c) => {
  // Regras do `state` (userId + destino) e do redirect: helper .js puro,
  // carregado DENTRO do handler (AGENTS.md §6).
  const onboarding = require(`${__hooks}/_onboarding-domain.js`);

  const query = c.requestInfo().query || {};
  const code = query["code"];
  const error = query["error"];

  // `state` = `<userId>` (formato antigo) ou `<userId>|<caminho interno>`.
  // O destino é VALIDADO: qualquer coisa que não seja caminho do site cai no
  // padrão (evita open redirect).
  const state = onboarding.parseOAuthState(query["state"]);
  const userId = state.userId;

  const falhar = (motivo) => c.redirect(302, onboarding.montarRedirect(state.next, { error: motivo }));

  // Verificar se houve erro na autorização
  if (error) {
    console.log("[oauth] Erro na autorização Google:", error)
    return falhar(String(error))
  }

  // Verificar se o código foi fornecido
  if (!code) {
    console.log("[oauth] Código de autorização não fornecido")
    return falhar("Código de autorização não fornecido")
  }

  if (!userId) {
    console.log("[oauth] State sem user_id")
    return falhar("Autorização inválida. Tente novamente.")
  }

  try {
    // Configurações OAuth (variáveis de ambiente — NUNCA logar o secret)
    const clientId = $os.getenv("GOOGLE_CLIENT_ID")
    const clientSecret = $os.getenv("GOOGLE_CLIENT_SECRET")
    const redirectUri = $os.getenv("GOOGLE_REDIRECT_URI")

    if (!clientId || !clientSecret || !redirectUri) {
      console.log("[oauth] GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REDIRECT_URI não configurados")
      return falhar("Integração com o Google não configurada no servidor")
    }

    // Preparar dados para trocar código por tokens
    const tokenRequestBody = [
      `code=${encodeURIComponent(code)}`,
      `client_id=${encodeURIComponent(clientId)}`,
      `client_secret=${encodeURIComponent(clientSecret)}`,
      `redirect_uri=${encodeURIComponent(redirectUri)}`,
      `grant_type=authorization_code`
    ].join('&')
    
    // Fazer requisição para o endpoint de token do Google
    const tokenResponse = $http.send({
      url: "https://oauth2.googleapis.com/token",
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: tokenRequestBody
    })

    if (tokenResponse.statusCode !== 200) {
      const motivoGoogle = tokenResponse.json && (tokenResponse.json.error_description || tokenResponse.json.error)
      console.log("[oauth] Erro ao trocar código por tokens:", tokenResponse.statusCode, motivoGoogle || "")
      return falhar("Falha ao obter tokens do Google")
    }

    const tokenData = tokenResponse.json

    // Extrair tokens da resposta
    const accessToken = tokenData.access_token
    const refreshToken = tokenData.refresh_token
    const scope = tokenData.scope

    // ⚠️ NUNCA logar access_token / refresh_token / client_secret (o log do
    // container é lido por qualquer um com acesso ao painel).
    console.log("[oauth] Tokens obtidos. Escopo concedido:", scope || "(vazio)")

    // O `state` vem do navegador: só aceita se o usuário EXISTIR (evita criar
    // google_infos órfão com um user_id inventado).
    try {
      $app.findRecordById("users", userId)
    } catch (e) {
      console.log("[oauth] user_id do state não existe:", userId)
      return falhar("Usuário não encontrado. Faça login e tente novamente.")
    }

    // Buscar ou criar registro na coleção google_infos
    const googleInfosCollection = $app.findCollectionByNameOrId("google_infos")

    // Tentar encontrar registro existente para este usuário
    let googleInfo
    try {
      googleInfo = $app.findFirstRecordByFilter(
        "google_infos",
        "user_id = {:userId}",
        { userId: userId }
      )
    } catch (e) {
      // Registro não encontrado, será criado novo
      googleInfo = null
    }

    if (!accessToken) {
      console.log("[oauth] Resposta do Google sem access_token")
      return falhar("Falha ao obter tokens do Google")
    }

    if (googleInfo) {
      // Atualizar registro existente
      googleInfo.set("access_token", accessToken)
      if (refreshToken) {
        googleInfo.set("refresh_token", refreshToken)
      }
      $app.save(googleInfo)

      console.log("[oauth] Tokens atualizados para o usuário", userId)
    } else {
      // Criar novo registro
      const newGoogleInfo = new Record(googleInfosCollection)
      newGoogleInfo.set("user_id", userId)
      newGoogleInfo.set("access_token", accessToken)
      if (refreshToken) {
        newGoogleInfo.set("refresh_token", refreshToken)
      }
      $app.save(newGoogleInfo)

      console.log("[oauth] Novos tokens salvos para o usuário", userId)
    }

    // Volta pra página que iniciou o fluxo (wizard de onboarding ou
    // configuração) — o destino veio do `state` e já foi validado.
    return c.redirect(302, onboarding.montarRedirect(state.next, { success: "true" }));

  } catch (error) {
    console.log("[oauth] Erro interno no processamento:", error && error.message)
    return falhar("Erro interno do servidor")
  }
})