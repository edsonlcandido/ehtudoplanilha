/**
 * Teste do helper do /provision-sheet (pb_hooks/_provision-helper.js).
 *
 *   node tests/provision-helper.test.mjs
 *
 * POR QUE: em 2026-12-04 um usuário novo tomou **403** ao criar a planilha
 * e o hook logava `[object Object]` — a mensagem real do Google era
 * descartada. O helper passa a traduzir a resposta do Google
 * (status/reason/message/hint) e a explicar o que fazer em cada caso.
 * Aqui travamos essa tradução, que é o que o usuário finally vê no toast.
 */

import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require_ = createRequire(import.meta.url);
const prov = require_(path.join(__dirname, '../pb_hooks/_provision-helper.js'));

let passed = 0;
function check(nome, fn) {
    try {
        fn();
        console.log('  ok  ' + nome);
        passed++;
    } catch (e) {
        console.log('  FAIL ' + nome);
        console.log('       ' + (e && e.message));
        process.exitCode = 1;
    }
}

/** Corpo de erro real devolvido pelo Google (formato sheets.googleapis.com). */
function erroGoogle(status, message, reason) {
    return {
        status: status,
        json: {
            error: {
                code: status,
                message: message,
                status: reason || 'PERMISSION_DENIED',
                errors: [{ domain: 'usageLimits', reason: reason || 'PERMISSION_DENIED', message: message }]
            }
        },
        raw: JSON.stringify({ error: { message: message } })
    };
}

// ============================================================================
// 1. TRADUÇÃO DE ERRO (o que o usuário vê no toast)
// ============================================================================

check('escopo insuficiente -> manda reautorizar', () => {
    const r = prov.resumirErroGoogle(erroGoogle(403, 'Request had insufficient authentication scopes.', 'ACCESS_TOKEN_SCOPE_INSUFFICIENT'));
    assert.equal(r.status, 403);
    assert.match(r.message, /insufficient authentication scopes/);
    assert.match(r.hint, /Autorize o Google novamente/);
});

check('API desabilitada no projeto -> aviso de configuração', () => {
    const r = prov.resumirErroGoogle(erroGoogle(403, 'Google Sheets API has not been used in project 123 before or it is disabled.', 'SERVICE_DISABLED'));
    assert.match(r.hint, /projeto/i);
});

check('sem espaço no Drive -> manda liberar espaço', () => {
    const r = prov.resumirErroGoogle(erroGoogle(403, 'The shared drive has insufficient storage quota.', 'storageQuotaExceeded'));
    assert.match(r.hint, /espaço/i);
});

check('app bloqueado/nao verificado -> aviso de bloqueio', () => {
    const r = prov.resumirErroGoogle(erroGoogle(403, "Access blocked: This app isn't verified.", 'PERMISSION_DENIED'));
    assert.match(r.hint, /bloqueou/i);
});

check('401 -> manda reautorizar (token expirado)', () => {
    const r = prov.resumirErroGoogle(erroGoogle(401, 'Request had invalid authentication credentials.', 'UNAUTHENTICATED'));
    assert.equal(r.status, 401);
    assert.match(r.hint, /Autorize o Google novamente/);
});

check('403 genérico -> aviso genérico (sem texto vazio)', () => {
    const r = prov.resumirErroGoogle(erroGoogle(403, 'PERMISSION_DENIED', 'PERMISSION_DENIED'));
    assert.ok(r.hint.length > 0, 'hint não pode ficar vazio em 403');
});

check('erro sem JSON cai pro corpo bruto', () => {
    const r = prov.resumirErroGoogle({ status: 500, json: null, raw: 'boom' });
    assert.equal(r.message, 'boom');
});

check('erro sem corpo nenhum não quebra', () => {
    const r = prov.resumirErroGoogle({ status: 500, json: null, raw: '' });
    assert.equal(r.status, 500);
    assert.ok(r.message.length > 0);
});

// ============================================================================
// 2. CONTRATO DAS ABAS E CATEGORIAS
// ============================================================================

check('abas esperadas pelo app: Lançamentos, Categorias, Contas', () => {
    assert.deepEqual(prov.TABS, ['Lançamentos', 'Categorias', 'Contas']);
});

check('categorias padrão têm header + Transferência + Saldo', () => {
    assert.deepEqual(prov.CATEGORIAS_PADRAO[0], ['Categoria', 'Tipo']);
    assert.ok(prov.CATEGORIAS_PADRAO.some((c) => c[0] === 'Transferência' && c[1] === 'TRANSFERÊNCIA'));
    assert.ok(prov.CATEGORIAS_PADRAO.some((c) => c[0] === 'Saldo' && c[1] === 'SALDO'));
});

check('categorias padrão não têm título duplicado', () => {
    const nomes = prov.CATEGORIAS_PADRAO.map((c) => c[0]);
    assert.equal(new Set(nomes).size, nomes.length);
});

// ============================================================================
// 3. GUARDA: o hook precisa usar o helper via require() DENTRO do handler
// ============================================================================

check('provision-sheet.pb.js carrega o helper dentro do handler', async () => {
    const fs = await import('node:fs');
    const bruto = fs.readFileSync(path.join(__dirname, '../pb_hooks/provision-sheet.pb.js'), 'utf8');
    assert.match(bruto, /require\(`\$\{__hooks\}\/_provision-helper\.js`\)/);
});

console.log('');
console.log(passed + ' verificações passaram');
