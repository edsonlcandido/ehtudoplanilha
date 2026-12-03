/// <reference path="../pb_data/types.d.ts" />

/**
 * Hooks do REGISTRO DE CONTAS (aba "Contas" da planilha do usuário).
 *
 * Endpoints:
 *   - GET  /get-contas        → lê a aba Contas (com cache) + se a aba existe
 *   - POST /post-contas       → sobrescreve a aba Contas inteira
 *   - POST /ensure-contas-tab → cria a aba Contas (idempotente), populada com
 *                               as contas já detectadas nos lançamentos
 *
 * ⚠️ REGRA DO JSVM (AGENTS.md §6): cada handler roda em contexto isolado.
 * Por isso NADA é declarado no top-level deste arquivo — tudo vive dentro
 * do callback do `routerAdd`, e o `require()` dos helpers é feito DENTRO do
 * handler. Os helpers são `.js` puro (o PB rejeita `module.exports` em
 * `.pb.js`).
 *
 * Contrato da aba "Contas" (A:E):
 *   A=conta | B=tipo (CONTA|CARTAO) | C=dia_fechamento | D=dia_vencimento | E=limite
 *
 * A coluna `conta` da aba "Lançamentos" continua TEXTO LIVRE: o registro é
 * vinculado por NOME (case-insensitive, sem acentos), não por id.
 */

routerAdd("GET", "/get-contas", (c) => {
    try {
        const gsheets = require(`${__hooks}/_google-sheets-helper.js`);
        const contasDomain = require(`${__hooks}/_contas-domain.js`);

        const auth = c.auth;
        if (!auth || !auth.id) {
            return c.json(401, { "error": "Usuário não autenticado" });
        }

        const googleInfo = gsheets.getGoogleInfo(auth.id);
        if (!googleInfo) {
            return c.json(404, { "error": "Informações do Google não encontradas. Execute a autorização OAuth." });
        }

        const sheet = gsheets.getContasRows(googleInfo, {});
        if (!sheet.ok) {
            const status = sheet.status >= 400 && sheet.status < 600 ? sheet.status : 500;
            return c.json(status, { "error": "Erro ao buscar as contas da planilha" });
        }

        const contas = contasDomain.normalizeContasRows(sheet.rows);

        return c.json(200, {
            "success": true,
            "contas": contas,
            // false = a planilha do usuário ainda não tem a aba Contas
            // (planilha criada antes da feature). Não é erro.
            "tabExists": sheet.tabExists === true
        });
    } catch (e) {
        console.log('[get-contas] EXCEÇÃO não tratada:', e && e.message, e && e.stack);
        return c.json(500, { "error": "Erro interno do servidor", "detail": e && e.message });
    }
}, $apis.requireAuth());

routerAdd("POST", "/post-contas", (c) => {
    try {
        const gsheets = require(`${__hooks}/_google-sheets-helper.js`);
        const contasDomain = require(`${__hooks}/_contas-domain.js`);

        const auth = c.auth;
        if (!auth || !auth.id) {
            return c.json(401, { "error": "Usuário não autenticado" });
        }

        const body = c.requestInfo().body || {};
        if (!Array.isArray(body.contas)) {
            return c.json(400, { "error": "Campo 'contas' é obrigatório e deve ser um array" });
        }

        // Normaliza e valida antes de tocar na planilha
        const contas = [];
        const vistas = {};
        for (let i = 0; i < body.contas.length; i++) {
            const item = body.contas[i] || {};
            const nome = typeof item.conta === 'string' ? item.conta.trim() : '';
            if (!nome) {
                return c.json(400, { "error": `Conta na posição ${i} deve ter o campo 'conta' preenchido` });
            }

            const chave = contasDomain.normalizeContaKey(nome);
            if (vistas[chave]) {
                return c.json(400, { "error": `Conta duplicada: "${nome}"` });
            }
            vistas[chave] = true;

            contas.push({
                conta: nome,
                tipo: contasDomain.normalizeTipoConta(item.tipo),
                diaFechamento: contasDomain.normalizeDia(item.diaFechamento),
                diaVencimento: contasDomain.normalizeDia(item.diaVencimento),
                limite: contasDomain.normalizeLimite(item.limite)
            });
        }

        const googleInfo = gsheets.getGoogleInfo(auth.id);
        if (!googleInfo) {
            return c.json(404, { "error": "Informações do Google não encontradas. Execute a autorização OAuth." });
        }

        // A aba pode não existir (planilha antiga) — cria antes de escrever
        const ensured = gsheets.ensureContasSheet(googleInfo);
        if (!ensured.ok) {
            const status = ensured.status >= 400 && ensured.status < 600 ? ensured.status : 500;
            return c.json(status, { "error": "Erro ao preparar a aba de contas na planilha" });
        }

        const rows = contasDomain.buildContasSheetRows(contas);

        // Limpa os dados (preserva o header) e reescreve a lista inteira
        const clearUrl = gsheets.buildClearUrl(gsheets.CONTAS_SHEET_NAME + '!A2:E');
        const clearResult = gsheets.callWithRefresh(googleInfo, {
            method: 'POST',
            url: clearUrl,
            body: {}
        });

        if (!clearResult.ok) {
            console.log('[post-contas] Erro ao limpar a aba Contas:', clearResult.status, clearResult.error);
            const status = clearResult.status >= 400 && clearResult.status < 600 ? clearResult.status : 500;
            return c.json(status, { "error": "Erro ao limpar as contas existentes na planilha" });
        }

        if (rows.length > 0) {
            const writeUrl = gsheets.buildSheetUrl(
                gsheets.CONTAS_SHEET_NAME + '!A2:E',
                'valueInputOption=USER_ENTERED'
            );
            const writeResult = gsheets.callWithRefresh(googleInfo, {
                method: 'PUT',
                url: writeUrl,
                body: { values: rows }
            });

            if (!writeResult.ok) {
                console.log('[post-contas] Erro ao gravar as contas:', writeResult.status, writeResult.error);
                const status = writeResult.status >= 400 && writeResult.status < 600 ? writeResult.status : 500;
                return c.json(status, { "error": "Erro ao salvar as contas na planilha" });
            }
        }

        gsheets.clearContasCache(googleInfo);

        return c.json(200, {
            "success": true,
            "message": "Contas atualizadas com sucesso na planilha",
            "count": rows.length
        });
    } catch (e) {
        console.log('[post-contas] EXCEÇÃO não tratada:', e && e.message, e && e.stack);
        return c.json(500, { "error": "Erro interno do servidor", "detail": e && e.message });
    }
}, $apis.requireAuth());

routerAdd("POST", "/ensure-contas-tab", (c) => {
    try {
        const gsheets = require(`${__hooks}/_google-sheets-helper.js`);
        const contasDomain = require(`${__hooks}/_contas-domain.js`);
        const lancamentosDomain = require(`${__hooks}/_lancamentos-domain.js`);

        const auth = c.auth;
        if (!auth || !auth.id) {
            return c.json(401, { "error": "Usuário não autenticado" });
        }

        const googleInfo = gsheets.getGoogleInfo(auth.id);
        if (!googleInfo) {
            return c.json(404, { "error": "Informações do Google não encontradas. Execute a autorização OAuth." });
        }

        const ensured = gsheets.ensureContasSheet(googleInfo);
        if (!ensured.ok) {
            const status = ensured.status >= 400 && ensured.status < 600 ? ensured.status : 500;
            return c.json(status, { "error": "Erro ao criar a aba de contas na planilha" });
        }

        // Pré-popula com as contas já usadas nos lançamentos (todas como CONTA).
        // O usuário só precisa marcar quais são cartões de crédito.
        //
        // ⚠️ SÓ quando a aba ACABOU de ser criada — se ela já existia, os
        // dados do usuário NÃO podem ser sobrescritos (o endpoint é
        // idempotente: rodar de novo não muda nada).
        const sheet = gsheets.getLancamentosRows(googleInfo, {});
        let detectadas = [];
        if (sheet.ok) {
            const entries = lancamentosDomain.normalizeRows(sheet.rows);
            const meta = lancamentosDomain.buildMeta(entries);
            detectadas = (meta && meta.contas) || [];
        }

        if (ensured.created === true && detectadas.length > 0) {
            const rows = detectadas.map(function (nome) {
                return [nome, contasDomain.TIPO_CONTA, '', '', 0];
            });

            const clearUrl = gsheets.buildClearUrl(gsheets.CONTAS_SHEET_NAME + '!A2:E');
            const clearResult = gsheets.callWithRefresh(googleInfo, {
                method: 'POST',
                url: clearUrl,
                body: {}
            });

            if (clearResult.ok) {
                const writeUrl = gsheets.buildSheetUrl(
                    gsheets.CONTAS_SHEET_NAME + '!A2:E',
                    'valueInputOption=USER_ENTERED'
                );
                const writeResult = gsheets.callWithRefresh(googleInfo, {
                    method: 'PUT',
                    url: writeUrl,
                    body: { values: rows }
                });

                if (!writeResult.ok) {
                    console.log('[ensure-contas-tab] Erro ao popular as contas detectadas:', writeResult.status, writeResult.error);
                }
            }
        }

        gsheets.clearContasCache(googleInfo);

        const finalSheet = gsheets.getContasRows(googleInfo, { fresh: true });
        const contas = finalSheet.ok ? contasDomain.normalizeContasRows(finalSheet.rows) : [];

        return c.json(200, {
            "success": true,
            "created": ensured.created === true,
            "alreadyExists": ensured.alreadyExists === true,
            "contas": contas,
            "message": ensured.created === true
                ? "Aba de contas criada na planilha"
                : "A aba de contas já existia"
        });
    } catch (e) {
        console.log('[ensure-contas-tab] EXCEÇÃO não tratada:', e && e.message, e && e.stack);
        return c.json(500, { "error": "Erro interno do servidor", "detail": e && e.message });
    }
}, $apis.requireAuth());
