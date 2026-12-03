/// <reference path="../pb_data/types.d.ts" />

/**
 * Helper de DOMÍNIO de contas — regras do registro de contas (aba `Contas`).
 *
 * ARQUIVO PURO (.js, NÃO .pb.js) de propósito:
 *  - o PocketBase rejeita `module.exports` em arquivos `.pb.js`
 *  - por ser CommonJS puro, dá pra rodar/testar fora do PocketBase (node)
 *
 * Carregado via require() DENTRO do handler:
 *   const contas = require(`${__hooks}/_contas-domain.js`);
 *
 * SEM dependência de APIs do PocketBase (nada de $app/$http aqui) — assim o
 * mesmo arquivo serve pros hooks e pros testes.
 *
 * ⚠️ NÃO usar `String.prototype.normalize` aqui: o JSVM do PocketBase (goja)
 * não implementa esse método. A dobra de acentos é feita por uma tabela
 * explícita (PT-BR), que é determinística e roda em qualquer runtime.
 */

const TIPO_CONTA = 'CONTA';
const TIPO_CARTAO = 'CARTAO';

const TIPOS_VALIDOS = [TIPO_CONTA, TIPO_CARTAO];

// ============================================================================
// Normalização de texto
// ============================================================================

/**
 * Dobra acentos e remove espaços extras (sem usar `normalize`, que não
 * existe no goja).
 *
 * @param {string} text
 * @returns {string}
 */
function removeAcentos(text) {
    if (text === null || text === undefined) return '';

    let out = String(text);

    // maiúsculas -> minúsculas (o registro casa "NUBANK" com "Nubank")
    out = out.toLowerCase();

    // tabela explícita PT-BR (ordem importa: maiúsculas primeiro)
    const mapa = {
        'á': 'a', 'à': 'a', 'â': 'a', 'ã': 'a', 'ä': 'a',
        'é': 'e', 'è': 'e', 'ê': 'e', 'ë': 'e',
        'í': 'i', 'ì': 'i', 'î': 'i', 'ï': 'i',
        'ó': 'o', 'ò': 'o', 'ô': 'o', 'õ': 'o', 'ö': 'o',
        'ú': 'u', 'ù': 'u', 'û': 'u', 'ü': 'u',
        'ç': 'c', 'ñ': 'n'
    };

    out = out.replace(/[áàâãäéèêëíìîïóòôõöúùûüçñ]/g, function (c) {
        return mapa[c] || c;
    });

    return out;
}

/**
 * Chave de comparação de nomes de conta.
 *
 * A coluna `conta` de `Lançamentos` é TEXTO LIVRE (o registro não é uma
 * foreign key). Pra que o registro "Nubank" valha pra um lançamento escrito
 * como "nubank " (com espaço no fim), a comparação precisa ser tolerante:
 * case-insensitive, sem acentos e sem espaços extras.
 *
 * @param {string} conta
 * @returns {string}
 */
function normalizeContaKey(conta) {
    if (conta === null || conta === undefined) return '';
    return removeAcentos(conta).replace(/\s+/g, ' ').trim();
}

// ============================================================================
// Normalização dos campos
// ============================================================================

/**
 * Normaliza o tipo da conta.
 *
 * Só `CARTAO` (case-insensitive) marca cartão de crédito. Qualquer outro
 * valor — ou valor vazio, ou lixo que o user digitou na planilha — cai em
 * `CONTA`.
 *
 * @param {*} raw
 * @returns {string} 'CONTA' | 'CARTAO'
 */
function normalizeTipoConta(raw) {
    if (raw === null || raw === undefined) return TIPO_CONTA;

    // removeAcentos já-lowercase; o trim pega "cartao " (com espaço no fim).
    // Qualquer coisa que não seja exatamente CONTA/CARTAO cai em CONTA.
    const tipo = removeAcentos(String(raw)).trim().toUpperCase();
    return TIPOS_VALIDOS.indexOf(tipo) !== -1 ? tipo : TIPO_CONTA;
}

/**
 * Converte um valor cru em número (aceita "12", "12,5", "12.5").
 *
 * @param {*} raw
 * @returns {number} 0 se inválido
 */
function parseNumero(raw) {
    if (raw === null || raw === undefined || raw === '') return 0;
    if (typeof raw === 'number') return isFinite(raw) ? raw : 0;
    if (typeof raw !== 'string') return 0;

    let text = raw.trim();
    if (!text) return 0;

    // "1.234,56" -> "1234.56"  |  "1234.56" -> "1234.56"
    if (text.indexOf(',') !== -1) {
        text = text.replace(/\./g, '').replace(',', '.');
    }

    const num = Number(text);
    return isFinite(num) ? num : 0;
}

/**
 * Dia do mês (1–31). Qualquer coisa fora da faixa vira `null` (sem dia).
 *
 * @param {*} raw
 * @returns {number|null}
 */
function normalizeDia(raw) {
    if (raw === null || raw === undefined || raw === '') return null;

    const num = parseNumero(raw);
    if (!isFinite(num)) return null;

    const dia = Math.round(num);
    if (dia < 1 || dia > 31) return null;

    return dia;
}

/**
 * Limite do cartão (R$). Negativo vira 0 (sem limite).
 *
 * @param {*} raw
 * @returns {number}
 */
function normalizeLimite(raw) {
    const num = parseNumero(raw);
    return num > 0 ? num : 0;
}

// ============================================================================
// Linhas da planilha -> DTO de conta
// ============================================================================

/**
 * Converte as linhas cruas da aba "Contas" (A:E) no DTO normalizado.
 *
 * Linhas vazias são ignoradas. Nomes duplicados: vence a PRIMEIRA ocorrência.
 *
 * @param {Array<Array<any>>} rows linhas sem o cabeçalho
 * @returns {Array<object>}
 */
function normalizeContasRows(rows) {
    const out = [];
    const vistas = {};

    (rows || []).forEach(function (row) {
        if (!row || !row.length) return;

        const nome = row[0] === null || row[0] === undefined ? '' : String(row[0]).trim();
        if (!nome) return;

        const chave = normalizeContaKey(nome);
        if (!chave) return;
        if (vistas[chave]) return; // duplicado: mantém a primeira
        vistas[chave] = true;

        const tipo = normalizeTipoConta(row[1]);

        out.push({
            conta: nome,
            tipo: tipo,
            isCartao: tipo === TIPO_CARTAO,
            diaFechamento: normalizeDia(row[2]),
            diaVencimento: normalizeDia(row[3]),
            limite: normalizeLimite(row[4])
        });
    });

    return out;
}

/**
 * Índice de contas por chave de comparação (pra lookup rápido).
 *
 * @param {Array<object>} contas
 * @returns {Map<string, object>}
 */
function buildContasIndex(contas) {
    const index = new Map();

    (contas || []).forEach(function (c) {
        if (!c) return;
        const chave = normalizeContaKey(c.conta);
        if (!chave) return;
        if (!index.has(chave)) index.set(chave, c);
    });

    return index;
}

// ============================================================================
// Regra de negócio: cartão de crédito fora do saldo total
// ============================================================================

/**
 * Anota as contas agregadas do dashboard com o que o registro de contas sabe
 * sobre elas.
 *
 * ESTA É A REGRA DE NEGÓCIO DA FASE 1: uma conta marcada como `CARTAO` tem
 * `excluidoDoTotal: true` — o saldo de um cartão de crédito é DÍVIDA (fatura
 * em aberto), não dinheiro na conta, então não compõe o saldo total.
 *
 * A função NÃO decide o que entra no total: ela só marca. Quem soma é o
 * frontend, obedecendo a marca (igual já fazia com a exclusão manual em
 * localStorage).
 *
 * @param {Array<object>} accounts contas agregadas ({conta, total, count})
 * @param {Array<object>} contas registro de contas (do `normalizeContasRows`)
 * @returns {Array<object>} os mesmos accounts, com os campos novos
 */
function annotateAccounts(accounts, contas) {
    const index = buildContasIndex(contas);

    return (accounts || []).map(function (acc) {
        const registro = index.get(normalizeContaKey(acc.conta));
        const tipo = registro ? registro.tipo : TIPO_CONTA;
        const isCartao = tipo === TIPO_CARTAO;

        return {
            conta: acc.conta,
            total: acc.total,
            count: acc.count,
            tipo: tipo,
            isCartao: isCartao,
            // Cartão de crédito NÃO entra na soma do saldo total.
            excluidoDoTotal: isCartao
        };
    });
}

/**
 * Contas do registro que não aparecem no dashboard (sem lançamento nenhum).
 * Útil pra UI mostrar "cadastrada mas sem uso".
 *
 * @param {Array<object>} accounts contas agregadas do dashboard
 * @param {Array<object>} contas registro de contas
 * @returns {Array<object>}
 */
function findContasSemMovimento(accounts, contas) {
    const usadas = {};
    (accounts || []).forEach(function (acc) {
        usadas[normalizeContaKey(acc.conta)] = true;
    });

    return (contas || []).filter(function (c) {
        return !usadas[normalizeContaKey(c.conta)];
    });
}

// ============================================================================
// Escrita na planilha
// ============================================================================

/**
 * Monta as linhas da aba `Contas` (A:E) a partir do DTO.
 *
 * @param {Array<object>} contas
 * @returns {Array<Array<any>>}
 */
function buildContasSheetRows(contas) {
    return (contas || []).map(function (c) {
        const diaFechamento = normalizeDia(c.diaFechamento);
        const diaVencimento = normalizeDia(c.diaVencimento);

        return [
            String(c.conta || '').trim(),
            normalizeTipoConta(c.tipo),
            diaFechamento === null ? '' : diaFechamento,
            diaVencimento === null ? '' : diaVencimento,
            normalizeLimite(c.limite)
        ];
    });
}

/**
 * Header da aba `Contas` (A1:E1).
 */
function buildContasHeader() {
    return [['conta', 'tipo', 'dia_fechamento', 'dia_vencimento', 'limite']];
}

module.exports = {
    TIPO_CONTA: TIPO_CONTA,
    TIPO_CARTAO: TIPO_CARTAO,

    removeAcentos: removeAcentos,
    normalizeContaKey: normalizeContaKey,
    normalizeTipoConta: normalizeTipoConta,
    normalizeDia: normalizeDia,
    normalizeLimite: normalizeLimite,
    parseNumero: parseNumero,

    normalizeContasRows: normalizeContasRows,
    buildContasIndex: buildContasIndex,
    annotateAccounts: annotateAccounts,
    findContasSemMovimento: findContasSemMovimento,

    buildContasSheetRows: buildContasSheetRows,
    buildContasHeader: buildContasHeader
};
