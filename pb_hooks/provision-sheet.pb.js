/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook para criar planilha programaticamente no Drive do usuário.
 *
 * Escopo OAuth usado pelo app: `drive.file` (não sensível — dispensa
 * verificação do Google Cloud). Toda a lógica está em
 * `pb_hooks/_provision-helper.js` (helper `.js` puro, carregado com
 * `require()` DENTRO do handler — ver AGENTS.md §6).
 *
 * Histórico (2026-12-04): um usuário novo recebeu **403** ao criar a
 * planilha e o log mostrava só `[object Object]` — a mensagem real do
 * Google era perdida. Hoje o hook:
 *   1. renova o token e tenta de novo quando o Google responde 401/403;
 *   2. cai no FALLBACK da Drive API (mesmo escopo `drive.file`) se a
 *      Sheets API recusar;
 *   3. devolve a mensagem REAL do Google (campo `message` + `hint`)
 *      para o front mostrar ao usuário;
 *   4. loga o escopo realmente concedido (tokeninfo) no console.
 */

routerAdd("POST", "/provision-sheet", (c) => {
    const prov = require(`${__hooks}/_provision-helper.js`);
    const gsheets = require(`${__hooks}/_google-sheets-helper.js`);

    const authUser = c.auth;
    if (!authUser || !authUser.id) {
        return c.json(401, {
            "error": "Usuário não autenticado",
            "message": "Usuário não autenticado"
        });
    }

    const userId = authUser.id;

    try {
        const googleInfo = gsheets.getGoogleInfo(userId);

        if (!googleInfo) {
            console.log(`❌ [provision-sheet] Google Info não encontrado para usuário ${userId}`);
            return c.json(404, {
                "error": "Informações do Google não encontradas. Execute primeiro a autorização OAuth.",
                "message": "Informações do Google não encontradas. Execute primeiro a autorização OAuth."
            });
        }

        let accessToken = googleInfo.get("access_token");
        if (!accessToken) {
            console.log(`❌ [provision-sheet] Access token não encontrado para usuário ${userId}`);
            return c.json(404, {
                "error": "Token de acesso não encontrado. Execute novamente a autorização OAuth.",
                "message": "Token de acesso não encontrado. Execute novamente a autorização OAuth."
            });
        }

        console.log(`📋 [provision-sheet] Google Info encontrado para usuário ${userId}`);
        console.log(`📋 [provision-sheet] Tem access_token: ${!!accessToken}`);
        console.log(`📋 [provision-sheet] Tem refresh_token: ${!!googleInfo.get("refresh_token")}`);
        console.log(`📋 [provision-sheet] Tem sheet_id: ${!!googleInfo.get("sheet_id")}`);

        // Planilha já configurada → nada a fazer
        const existingSheetId = googleInfo.get("sheet_id");
        if (existingSheetId && existingSheetId.trim() !== "") {
            console.log(`ℹ️ [provision-sheet] Usuário ${userId} já possui planilha: ${existingSheetId}`);
            return c.json(200, {
                "success": true,
                "message": "Usuário já possui uma planilha configurada",
                "sheet_id": existingSheetId,
                "action": "existing"
            });
        }

        console.log(`🔄 [provision-sheet] Criando nova planilha para usuário ${userId}`);

        // ---------------------------------------------------------------
        // 1) Caminho principal: Sheets API (cria arquivo + abas de uma vez)
        // ---------------------------------------------------------------
        let resultado = prov.criarViaSheets(accessToken);
        console.log(`📊 [provision-sheet] Sheets API create: status ${resultado.status || 200}`);

        // Token expirado (401) ou recusado (403): renova e tenta UMA vez.
        // O Google não é consistente em responder 401 vs 403 pra token
        // inválido/revogado — por isso os dois status renovam.
        if (!resultado.ok && (resultado.status === 401 || resultado.status === 403)) {
            console.log(`⚠️ [provision-sheet] Google respondeu ${resultado.status} — renovando token e tentando de novo...`);

            const novoToken = gsheets.refreshAccessToken(googleInfo);
            if (novoToken) {
                accessToken = novoToken;
                resultado = prov.criarViaSheets(accessToken);
                console.log(`📊 [provision-sheet] Sheets API create (2ª tentativa): status ${resultado.status || 200}`);
            } else {
                console.log(`❌ [provision-sheet] Não foi possível renovar o token`);
            }
        }

        // ---------------------------------------------------------------
        // 2) Fallback: Drive API (mesmo escopo drive.file)
        // ---------------------------------------------------------------
        if (!resultado.ok) {
            console.log(`⚠️ [provision-sheet] Sheets API recusou (${resultado.status}) — tentando fallback via Drive API...`);

            const viaDrive = prov.criarViaDrive(accessToken);
            console.log(`📊 [provision-sheet] Drive API create: status ${viaDrive.status || 200}`);

            if (viaDrive.ok) {
                const abas = prov.prepararAbas(accessToken, viaDrive.spreadsheetId);
                if (!abas.ok) {
                    console.log(`❌ [provision-sheet] Falha ao preparar abas (${abas.status}):`, JSON.stringify(abas.erro));
                    return c.json(abas.status || 500, {
                        "error": `Falha ao preparar as abas da planilha: ${abas.erro.message}`,
                        "message": `Falha ao preparar as abas da planilha: ${abas.erro.message}`,
                        "hint": abas.erro.hint,
                        "googleError": abas.erro
                    });
                }

                console.log(`✅ [provision-sheet] Planilha criada via Drive API: ${viaDrive.spreadsheetId}`);
                resultado = {
                    ok: true,
                    via: 'drive',
                    spreadsheetId: viaDrive.spreadsheetId,
                    spreadsheetUrl: viaDrive.spreadsheetUrl,
                    titulo: viaDrive.titulo
                };
            } else {
                // Falhou nos DOIS caminhos: devolve o erro do Google (o do
                // Sheets é o principal; o do Drive vai junto pra diagnóstico).
                console.log(`❌ [provision-sheet] Erro ao criar planilha (Sheets: ${resultado.status}, Drive: ${viaDrive.status})`);
                console.log(`❌ [provision-sheet] Erro Sheets API:`, JSON.stringify(resultado.erro));
                console.log(`❌ [provision-sheet] Erro Drive API:`, JSON.stringify(viaDrive.erro));

                // Diagnóstico: qual escopo o token realmente tem?
                const info = prov.tokenInfo(accessToken);
                console.log(`🔎 [provision-sheet] tokeninfo: ok=${info.ok} escopo="${info.scope || ''}" expira_em=${info.expiresIn || 0}s`);

                // Diagnóstico: quanto espaço tem no Drive? (best effort)
                const quota = prov.storageQuota(accessToken);
                if (quota) {
                    console.log(`💾 [provision-sheet] Drive: ${prov.formatarBytes(quota.uso)} usados de ${prov.formatarBytes(quota.limite)}`);
                }

                // Reporta o erro MAIS INFORMATIVO: a Sheets API costuma
                // responder 403 com "The caller does not have permission",
                // enquanto a Drive API diz o motivo real (ex.: cota do Drive
                // estourada). Sem isso o usuário lê "tente de novo" em vez de
                // "libere espaço no Drive".
                const principal = prov.escolherErroPrincipal(resultado.erro, viaDrive.erro);
                const status = resultado.status || viaDrive.status || 500;

                const semEspaco = !!(quota && quota.limite > 0 && quota.uso >= quota.limite);
                let mensagem = `Falha ao criar planilha: ${principal.message}`;
                if (semEspaco) {
                    mensagem += ` (Seu Google Drive está cheio: ${prov.formatarBytes(quota.uso)} de ${prov.formatarBytes(quota.limite)} usados.)`;
                }

                const dica = semEspaco
                    ? prov.sugerirHint(403, 'storage quota has been exceeded', 'storageQuotaExceeded')
                    : principal.hint;

                return c.json(status, {
                    "error": mensagem,
                    "message": mensagem,
                    "hint": dica,
                    "googleError": principal,
                    "googleErrorDrive": viaDrive.erro,
                    "scope": info.scope || '',
                    "driveQuota": quota
                });
            }
        }

        const newSheetId = resultado.spreadsheetId;
        const sheetUrl = resultado.spreadsheetUrl;
        const sheetTitle = resultado.titulo || prov.TITULO_PADRAO;

        console.log(`✅ [provision-sheet] Planilha criada com sucesso (via ${resultado.via}): ${newSheetId}`);

        // ---------------------------------------------------------------
        // 3) Popula as abas
        // ---------------------------------------------------------------
        const populado = prov.popularAbas(accessToken, newSheetId);

        if (!populado.lancamentos.ok) {
            console.log(`⚠️ [provision-sheet] Aviso: Falha ao popular Lançamentos. Status: ${populado.lancamentos.status}`);
            console.log(`⚠️ [provision-sheet] Resposta:`, JSON.stringify(populado.lancamentos.erro));
        } else {
            console.log(`✅ [provision-sheet] Cabeçalho de Lançamentos populado com sucesso`);
        }

        if (!populado.categorias.ok) {
            console.log(`⚠️ [provision-sheet] Aviso: Falha ao popular categorias. Status: ${populado.categorias.status}`);
            console.log(`⚠️ [provision-sheet] Resposta:`, JSON.stringify(populado.categorias.erro));
        } else {
            console.log(`✅ [provision-sheet] Categorias populadas com sucesso`);
        }

        if (!populado.contas.ok) {
            console.log(`⚠️ [provision-sheet] Aviso: Falha ao popular header de Contas. Status: ${populado.contas.status}`);
            console.log(`⚠️ [provision-sheet] Resposta:`, JSON.stringify(populado.contas.erro));
        } else {
            console.log(`✅ [provision-sheet] Cabeçalho de Contas populado com sucesso`);
        }

        // ---------------------------------------------------------------
        // 4) Salva a planilha no registro do usuário
        // ---------------------------------------------------------------
        googleInfo.set("sheet_id", newSheetId);
        googleInfo.set("sheet_name", sheetTitle);
        $app.save(googleInfo);

        console.log(`✅ [provision-sheet] Planilha provisionada com sucesso para usuário ${userId}`);
        console.log(`📋 [provision-sheet] Sheet ID: ${newSheetId}`);
        console.log(`📋 [provision-sheet] Sheet Name: ${sheetTitle}`);

        return c.json(200, {
            "success": true,
            "message": "Planilha criada com sucesso no seu Google Drive!",
            "sheet_id": newSheetId,
            "sheet_name": sheetTitle,
            "sheet_url": sheetUrl,
            "created_via": resultado.via,
            "action": "created"
        });

    } catch (error) {
        console.log(`❌ [provision-sheet] Erro interno ao provisionar planilha para usuário ${userId}:`, error);
        console.log(`❌ [provision-sheet] Stack trace:`, error.stack || "N/A");
        return c.json(500, {
            "error": "Erro interno do servidor ao criar planilha",
            "message": "Erro interno do servidor ao criar planilha",
            "details": error.message || String(error)
        });
    }
}, $apis.requireAuth());
