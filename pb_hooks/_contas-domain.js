/// <reference path="../pb_data/types.d.ts" />

/**
 * Helper de DOMÍNIO de contas — regras do registro de contas (aba `Contas`)
 * e das FATURAS de cartão de crédito (PRD-014, Fase 2).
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
 *
 * ⚠️ POR QUE A FATURA USA DATA CIVIL (ISO) E NÃO O SERIAL DO EXCEL:
 * a fatura é um eixo NOVO — ela não existe na planilha, então não tem
 * correspondência com a data-chave do orçamento (que é serial). Trabalhar
 * com data civil ("YYYY-MM-DD") mantém este módulo independente do
 * `_lancamentos-domain.js` (e testável em node sem o JSVM).
 */

const TIPO_CONTA = 'CONTA';
const TIPO_CARTAO = 'CARTAO';

const TIPOS_VALIDOS = [TIPO_CONTA, TIPO_CARTAO];

/** Categorias que NÃO compõem uma fatura (movimentação interna / ajuste). */
const CATEGORIAS_FORA_DA_FATURA = ['transferência', 'transferencia', 'saldo'];

/** Tolerância (em R$) para considerar uma fatura quitada. */
const TOLERANCIA_FATURA = 0.01;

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

// ============================================================================
// FATURAS DE CARTÃO DE CRÉDITO (PRD-014, Fase 2)
// ============================================================================
//
// A fatura NÃO é armazenada: ela é DERIVADA de (data da compra, dia de
// fechamento do cartão). A identidade da fatura é a DATA DE FECHAMENTO.
//
// ⚠️ Regra do mapeamento (decisão registrada no PRD-014):
//     data da compra ≤ fechamento(M)  →  fatura = fechamento(M)
//     data da compra > fechamento(M)  →  fatura = fechamento(M+1)
//
// Não existe "data de corte": o emissor conta a compra pela data de
// postagem, que costuma ser 1-3 dias depois. Quem precisa compensar
// ajusta a data do lançamento à mão.
//
// O pagamento da fatura é a TRANSFERÊNCIA que o app já faz (2 pernas:
// saída da conta de origem + entrada no cartão). A perna POSITIVA no
// cartão é o "pagamento" que quita a fatura.

// ---------------------------------------------------------------------------
// Datas civis (ISO) — helpers locais, sem dependência de outro módulo
// ---------------------------------------------------------------------------

/**
 * Último dia do mês.
 * @param {number} y
 * @param {number} m (1-12)
 * @returns {number}
 */
function lastDayOf(y, m) {
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Compara duas datas civis.
 * @returns {number} -1, 0 ou 1
 */
function compareCivil(a, b) {
    if (!a || !b) return 0;
    if (a.y !== b.y) return a.y < b.y ? -1 : 1;
    if (a.m !== b.m) return a.m < b.m ? -1 : 1;
    if (a.d !== b.d) return a.d < b.d ? -1 : 1;
    return 0;
}

/**
 * Soma meses a uma data civil (mantendo o dia, com clamp no último dia).
 */
function addMonthsToCivil(civil, n) {
    const total = civil.y * 12 + (civil.m - 1) + n;
    const y = Math.floor(total / 12);
    const m = (total % 12) + 1;
    const ultimo = lastDayOf(y, m);
    return { y: y, m: m, d: Math.min(civil.d, ultimo) };
}

/**
 * "YYYY-MM-DD"
 */
function civilToISO(civil) {
    if (!civil) return null;
    return civil.y + '-' + pad2(civil.m) + '-' + pad2(civil.d);
}

/**
 * "YYYY-MM-DD" → {y,m,d}
 */
function isoToCivil(iso) {
    if (!iso || typeof iso !== 'string') return null;
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return { y: parseInt(m[1], 10), m: parseInt(m[2], 10), d: parseInt(m[3], 10) };
}

/**
 * "YYYY-MM-DD" → "DD/MM/YYYY"
 */
function labelFromISO(iso) {
    const c = isoToCivil(iso);
    if (!c) return null;
    return pad2(c.d) + '/' + pad2(c.m) + '/' + c.y;
}

function pad2(n) {
    return String(n).padStart(2, '0');
}

function round2(n) {
    return Number((Number(n) || 0).toFixed(2));
}

/**
 * "Hoje" do servidor (fallback). O hook DEVE mandar o `hoje` do cliente —
 * o fuso do servidor não pode decidir em qual fatura estamos.
 */
function civilToday() {
    const now = new Date();
    return { y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() };
}

// ---------------------------------------------------------------------------
// Resolução da fatura
// ---------------------------------------------------------------------------

/**
 * Resolve a data de fechamento da fatura de uma compra.
 *
 * @param {{y,m,d}} dataCivil data da compra
 * @param {number} diaFechamento dia do mês em que a fatura fecha
 * @returns {{fechamento:string, fechamentoLabel:string}|null}
 */
function resolveFatura(dataCivil, diaFechamento) {
    if (!dataCivil) return null;

    const dia = Math.round(Number(diaFechamento));
    if (!isFinite(dia) || dia < 1 || dia > 31) return null;

    const ultimo = lastDayOf(dataCivil.y, dataCivil.m);
    const fechamentoMes = { y: dataCivil.y, m: dataCivil.m, d: Math.min(dia, ultimo) };

    // A compra entra na fatura que fecha neste mês se for até o dia do
    // fechamento; senão, entra na próxima.
    const alvo = compareCivil(dataCivil, fechamentoMes) <= 0
        ? fechamentoMes
        : addMonthsToCivil(fechamentoMes, 1);

    const iso = civilToISO(alvo);

    return { fechamento: iso, fechamentoLabel: labelFromISO(iso) };
}

/**
 * Resolve o vencimento da fatura.
 *
 * O vencimento SEMPRE cai na janela (fechamento, próximo fechamento] — é o
 * ciclo do cartão. Isso traduz em duas regras:
 *
 *   - `diaVencimento >= diaFechamento` → vence NO MESMO MÊS do fechamento
 *     (ex.: fecha dia 1, vence dia 10 → vence 10 do mesmo mês;
 *            fecha dia 25, vence dia 28 → vence 28 do mesmo mês)
 *   - `diaVencimento < diaFechamento`  → vence NO MÊS SEGUINTE
 *     (ex.: fecha dia 25, vence dia 5 → vence 05 do mês seguinte)
 *
 * O dia é clampado no último dia do mês (fevereiro).
 *
 * @param {string} fechamentoISO "YYYY-MM-DD"
 * @param {number} diaVencimento dia do mês do vencimento (1–31)
 * @param {number} [diaFechamento] dia do mês do fechamento (1–31) — usado
 *        pra decidir se o vencimento cai no mesmo mês ou no seguinte
 * @returns {string|null} "YYYY-MM-DD"
 */
function resolveVencimento(fechamentoISO, diaVencimento, diaFechamento) {
    if (!fechamentoISO) return null;

    const dia = Math.round(Number(diaVencimento));
    if (!isFinite(dia) || dia < 1 || dia > 31) return null;

    const fechamento = isoToCivil(fechamentoISO);
    if (!fechamento) return null;

    const diaF = Math.round(Number(diaFechamento));
    const mesmoMes = isFinite(diaF) && diaF >= 1 && diaF <= 31 && dia >= diaF;

    const alvo = mesmoMes
        ? { y: fechamento.y, m: fechamento.m, d: dia }
        : addMonthsToCivil({ y: fechamento.y, m: fechamento.m, d: dia }, 1);

    const ultimo = lastDayOf(alvo.y, alvo.m);

    return civilToISO({ y: alvo.y, m: alvo.m, d: Math.min(dia, ultimo) });
}

/**
 * Estado da fatura:
 *  - 'aberta'     — ainda está acumulando compras (fecha depois de hoje)
 *  - 'aguardando' — já fechou, mas ainda não venceu
 *  - 'vencida'    — venceu e não foi quitada
 *  - 'paga'       — quitada
 */
function statusFatura(fatura, hoje) {
    const fechamento = isoToCivil(fatura.fechamento);
    const vencimento = isoToCivil(fatura.vencimento);

    if (fatura.restante <= TOLERANCIA_FATURA) return 'paga';
    if (vencimento && compareCivil(vencimento, hoje) < 0) return 'vencida';
    if (fechamento && compareCivil(fechamento, hoje) <= 0) return 'aguardando';
    return 'aberta';
}

// ---------------------------------------------------------------------------
// Construção das faturas
// ---------------------------------------------------------------------------

/**
 * Extrai a fatura (data de fechamento) marcada na descrição do pagamento.
 *
 * A ação "Pagar fatura" do app escreve a transferência com a nota
 * `fatura 25/11/2026`. Essa nota é o que torna o pagamento DETERMINÍSTICO:
 * sem ela, um pagamento parcial (ou duas faturas com o mesmo restante) pode
 * cair na fatura errada.
 *
 * O padrão é tolerante (1 ou 2 dígitos, com ou sem ":" depois de "fatura")
 * pra não depender do formato exato que o app escreve.
 *
 * @param {string} descricao
 * @returns {string|null} "YYYY-MM-DD" da data de fechamento
 */
function extrairFaturaDaDescricao(descricao) {
    if (!descricao) return null;

    const m = String(descricao).match(/fatura\s*:?\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/i);
    if (!m) return null;

    const dia = parseInt(m[1], 10);
    const mes = parseInt(m[2], 10);
    const ano = parseInt(m[3], 10);

    if (!dia || !mes || !ano) return null;
    if (dia < 1 || dia > 31 || mes < 1 || mes > 12) return null;

    return ano + '-' + pad2(mes) + '-' + pad2(dia);
}

/**
 * Ordena as faturas em aberto da mais ANTIGA pra mais nova (por data de
 * fechamento). É a ordem FIFO usada na alocação dos pagamentos.
 *
 * @param {Array<object>} faturas
 * @returns {Array<object>} nova cópia ordenada
 */
function ordenarPorFechamento(faturas) {
    return (faturas || []).slice().sort(function (a, b) {
        return compareCivil(isoToCivil(a.fechamento), isoToCivil(b.fechamento));
    });
}

/**
 * Aloca os pagamentos (pernas positivas de Transferência no cartão) nas
 * faturas em aberto.
 *
 * REGRAS (em ordem):
 *  0. a descrição do pagamento marca uma fatura ("fatura 25/11/2026") →
 *     o pagamento é dessa fatura (é o que a ação "Pagar fatura" faz);
 *  1. o valor do pagamento bate EXATAMENTE com o restante de uma fatura em
 *     aberto → é essa (pagamento manual de fatura específica);
 *  2. FIFO: a fatura em aberto mais ANTIGA (por fechamento) que já fechou até
 *     a data do pagamento — é o comportamento dos emissores (o pagamento vai
 *     pra fatura mais antiga em aberto);
 *  3. FIFO: a fatura em aberto mais antiga que já fechou até hoje;
 *  4. o que sobrar (pagamento em excesso, tipo rotativo) vira
 *     `pagamentoExtra`.
 *
 * ⚠️ A ORDEM É POR FECHAMENTO, nunca por vencimento: o vencimento pode não
 * existir (cartão sem `dia_vencimento`) e, quando existe, não define a
 * ordem FIFO — o que define é o ciclo do cartão.
 *
 * @param {Array<object>} faturas faturas com `restante` já inicializado
 * @param {Array<{dataCivil:object, valor:number, descricao?:string}>} pagamentos
 * @param {{y,m,d}} [hojeCivil] dia de referência (fallback: dia do servidor)
 * @returns {number} valor que não coube em nenhuma fatura
 */
function alocarPagamentos(faturas, pagamentos, hojeCivil) {
    const hoje = hojeCivil || civilToday();
    let extra = 0;

    const ordenados = (pagamentos || []).slice().sort(function (a, b) {
        return compareCivil(a.dataCivil, b.dataCivil);
    });

    ordenados.forEach(function (pagamento) {
        let restante = Math.abs(Number(pagamento.valor) || 0);
        const faturaMarcada = extrairFaturaDaDescricao(pagamento.descricao);

        // o pagamento pode quitar mais de uma fatura
        while (restante > TOLERANCIA_FATURA) {
            const emAberto = ordenarPorFechamento(faturas.filter(function (f) {
                return f.restante > TOLERANCIA_FATURA;
            }));

            if (emAberto.length === 0) break; // não há fatura que receba

            // 0) fatura marcada na descrição do pagamento
            let alvo = null;
            if (faturaMarcada) {
                for (let i = 0; i < emAberto.length; i++) {
                    if (emAberto[i].fechamento === faturaMarcada) {
                        alvo = emAberto[i];
                        break;
                    }
                }
            }

            // 1) correspondência exata de valor
            if (!alvo) {
                for (let i = 0; i < emAberto.length; i++) {
                    if (Math.abs(emAberto[i].restante - restante) <= TOLERANCIA_FATURA) {
                        alvo = emAberto[i];
                        break;
                    }
                }
            }

            // 2) FIFO: a mais antiga que já fechou até a data do pagamento
            if (!alvo) {
                for (let i = 0; i < emAberto.length; i++) {
                    const fechamento = isoToCivil(emAberto[i].fechamento);
                    if (fechamento && compareCivil(fechamento, pagamento.dataCivil) <= 0) {
                        alvo = emAberto[i];
                        break;
                    }
                }
            }

            // 3) FIFO: a mais antiga que já fechou até hoje
            if (!alvo) {
                for (let i = 0; i < emAberto.length; i++) {
                    const fechamento = isoToCivil(emAberto[i].fechamento);
                    if (fechamento && compareCivil(fechamento, hoje) <= 0) {
                        alvo = emAberto[i];
                        break;
                    }
                }
            }

            // 4) não cabe em fatura nenhuma (pagamento adiantado/rotativo)
            if (!alvo) break;

            const alocado = Math.min(restante, alvo.restante);
            alvo.pago = round2(alvo.pago + alocado);
            alvo.restante = round2(alvo.restante - alocado);
            restante = round2(restante - alocado);
        }

        // Tudo que sobrou (inclusive o resto ABAIXO da tolerância — o centavo
        // não pode sumir) vira pagamento extra (crédito/rotativo).
        if (restante > 0) {
            extra += restante;
        }
    });

    return round2(extra);
}

/**
 * Monta as faturas de todos os cartões de crédito do registro de contas.
 *
 * @param {Array<object>} entries lançamentos já normalizados (normalizeRows)
 * @param {Array<object>} contas registro de contas (normalizeContasRows)
 * @param {{y,m,d}} hojeCivil dia de referência (do CLIENTE)
 * @param {{maxFaturas?:number, incluirItensPagas?:boolean}} [opts]
 * @returns {Array<object>} um item por cartão
 */
function buildFaturas(entries, contas, hojeCivil, opts) {
    const options = opts || {};
    const maxFaturas = options.maxFaturas === undefined ? 24 : options.maxFaturas;
    const incluirItensPagas = options.incluirItensPagas === true;
    const hoje = hojeCivil || civilToday();

    const cartoes = (contas || []).filter(function (c) {
        return c && c.isCartao;
    });

    const resultado = [];

    cartoes.forEach(function (cartao) {
        const chave = normalizeContaKey(cartao.conta);
        // As compras do cartão são ordenadas pela DATA DA COMPRA (da mais
        // antiga pra mais nova) — e NÃO pela linha da planilha. Sem isso a
        // lista de compras da fatura sai na ordem em que o user foi
        // digitando, que não é a ordem em que ele gastou.
        // (empate de data/hora desempata pela linha, pra ser estável)
        const doCartao = (entries || [])
            .filter(function (e) {
                return normalizeContaKey(e.conta) === chave;
            })
            .sort(function (a, b) {
                const cmp = compareCivil(a.dataCivil, b.dataCivil);
                if (cmp !== 0) return cmp;
                return (a.rowIndex || 0) - (b.rowIndex || 0);
            });

        // Cartão SEM dia de fechamento: não existe fatura (a fatura É
        // definida pelo fechamento). O cartão continua aparecendo na tela
        // pra o app avisar que falta o dado — não some silenciosamente.
        if (!cartao.diaFechamento) {
            resultado.push({
                conta: cartao.conta,
                tipo: cartao.tipo,
                isCartao: true,
                limite: cartao.limite || 0,
                limiteDisponivel: null,
                diaFechamento: null,
                diaVencimento: cartao.diaVencimento || null,
                semFechamento: true,
                totalEmAberto: 0,
                qtdEmAberto: 0,
                pagamentoExtra: 0,
                faturas: []
            });
            return;
        }

        const itens = [];
        const pagamentos = [];

        doCartao.forEach(function (e) {
            if (!e.dataCivil) return; // lançamento sem data: não está em fatura

            const categoria = String(e.categoria || '').trim().toLowerCase();

            if (CATEGORIAS_FORA_DA_FATURA.indexOf(categoria) !== -1) {
                // Transferência = pagamento da fatura (perna positiva no cartão)
                if (categoria !== 'saldo' && Number(e.valor) > 0) {
                    pagamentos.push({
                        dataCivil: e.dataCivil,
                        valor: Number(e.valor),
                        // a descrição pode marcar a fatura ("fatura 25/11/2026")
                        descricao: e.descricao
                    });
                }
                return;
            }

            const fatura = resolveFatura(e.dataCivil, cartao.diaFechamento);
            if (!fatura) return;

            itens.push({ entry: e, fechamento: fatura.fechamento });
        });

        // agrupa por fatura (o fechamento É a identidade da fatura)
        const grupos = {};
        const ordemFechamentos = [];
        itens.forEach(function (item) {
            const k = item.fechamento;
            if (!grupos[k]) {
                grupos[k] = { fechamento: k, itens: [], soma: 0 };
                ordemFechamentos.push(k);
            }
            grupos[k].itens.push(item);
            grupos[k].soma += Number(item.entry.valor) || 0;
        });

        const faturas = [];
        ordemFechamentos.forEach(function (k) {
            const g = grupos[k];
            const vencimento = resolveVencimento(g.fechamento, cartao.diaVencimento, cartao.diaFechamento);

            // as compras são negativas no cartão; a fatura é o valor a pagar
            let total = round2(-g.soma);
            let credito = 0;

            // estorno maior que as compras → a fatura vira crédito (nada a pagar)
            if (total < 0) {
                credito = round2(-total);
                total = 0;
            }

            faturas.push({
                fechamento: g.fechamento,
                fechamentoLabel: labelFromISO(g.fechamento),
                vencimento: vencimento,
                vencimentoLabel: vencimento ? labelFromISO(vencimento) : null,
                total: total,
                pago: 0,
                restante: total,
                status: 'aberta',
                parcial: false,
                count: g.itens.length,
                credito: credito,
                itens: g.itens.map(function (item) {
                    const e = item.entry;
                    return {
                        rowIndex: e.rowIndex,
                        data: e.dataLabel,
                        descricao: e.descricao,
                        categoria: e.categoria,
                        valor: Number(e.valor) || 0
                    };
                })
            });
        });

        // ordena por fechamento (mais recente primeiro) para a alocação
        const ordenadas = faturas.slice().sort(function (a, b) {
            return compareCivil(isoToCivil(b.fechamento), isoToCivil(a.fechamento));
        });

        const extra = alocarPagamentos(ordenadas, pagamentos, hoje);

        // status final
        ordenadas.forEach(function (f) {
            f.status = statusFatura(f, hoje);
            f.parcial = f.pago > TOLERANCIA_FATURA && f.restante > TOLERANCIA_FATURA;
        });

        // as faturas em aberto sempre entram; o histórico é limitado
        const abertas = ordenadas.filter(function (f) { return f.restante > TOLERANCIA_FATURA; });
        const fechadas = ordenadas.filter(function (f) { return f.restante <= TOLERANCIA_FATURA; });
        const historico = fechadas.slice(0, Math.max(0, maxFaturas - abertas.length));
        const lista = abertas.concat(historico);

        // itens só nas faturas em aberto (histórico é metadado)
        if (!incluirItensPagas) {
            lista.forEach(function (f) {
                if (f.restante <= TOLERANCIA_FATURA) {
                    delete f.itens;
                }
            });
        }

        const totalEmAberto = round2(abertas.reduce(function (acc, f) {
            return acc + f.restante;
        }, 0));

        // Crédito em favor (estorno maior que as compras): o cartão usou MENOS
        // limite do que o total em aberto sugere, então o disponível é MAIOR.
        const creditoTotal = round2(ordenadas.reduce(function (acc, f) {
            return acc + (f.credito || 0);
        }, 0));

        // Limite disponível: o que ainda cabe no cartão.
        // O pagamento em excesso (rotativo) e o crédito em favor liberam
        // limite, então entram com sinal +.
        const limite = cartao.limite || 0;
        const limiteDisponivel = limite > 0
            ? round2(limite - totalEmAberto + extra + creditoTotal)
            : null;

        resultado.push({
            conta: cartao.conta,
            tipo: cartao.tipo,
            isCartao: true,
            limite: limite,
            limiteDisponivel: limiteDisponivel,
            diaFechamento: cartao.diaFechamento,
            diaVencimento: cartao.diaVencimento || null,
            semFechamento: false,
            totalEmAberto: totalEmAberto,
            qtdEmAberto: abertas.length,
            pagamentoExtra: extra,
            faturas: lista
        });
    });

    return resultado;
}

/**
 * Resumo enxuto das faturas em aberto (para o card do dashboard).
 *
 * @param {Array<object>} faturas resultado de buildFaturas
 * @returns {Array<object>} [{conta, qtd, total, proximoVencimento}]
 */
function resumoFaturasAbertas(faturas) {
    return (faturas || []).map(function (cartao) {
        const emAberto = (cartao.faturas || []).filter(function (f) {
            return f.restante > TOLERANCIA_FATURA;
        });

        const vencimentos = emAberto
            .map(function (f) { return f.vencimento; })
            .filter(function (v) { return !!v; })
            .sort();

        return {
            conta: cartao.conta,
            qtd: emAberto.length,
            total: cartao.totalEmAberto || 0,
            proximoVencimento: vencimentos.length > 0 ? vencimentos[0] : null,
            proximoVencimentoLabel: vencimentos.length > 0 ? labelFromISO(vencimentos[0]) : null
        };
    });
}

/**
 * Contas que existem nos lançamentos mas NÃO estão no registro de contas.
 *
 * É a explicação de "por que minha fatura está vazia?": o lançamento foi
 * gravado com um nome de conta diferente do que está no registro (o `conta`
 * da aba `Lançamentos` é texto livre).
 *
 * @param {Array<object>} entries lançamentos normalizados
 * @param {Array<object>} contas registro de contas
 * @returns {Array<string>} nomes distintos (ordem alfabética)
 */
function findContasSemRegistro(entries, contas) {
    const registro = buildContasIndex(contas);
    const vistas = {};

    (entries || []).forEach(function (e) {
        if (!e) return;
        const chave = normalizeContaKey(e.conta);
        if (!chave) return;
        if (registro.has(chave)) return;
        vistas[chave] = String(e.conta).trim();
    });

    const nomes = Object.keys(vistas).map(function (k) {
        return vistas[k];
    });

    // ⚠️ sem `localeCompare`: comparação simples (o goja do PocketBase é
    // maisMagro que o V8 e a ordenação por locale é dispensável aqui).
    return nomes.sort(function (a, b) {
        if (a === b) return 0;
        return a < b ? -1 : 1;
    });
}

module.exports = {
    TIPO_CONTA: TIPO_CONTA,
    TIPO_CARTAO: TIPO_CARTAO,
    CATEGORIAS_FORA_DA_FATURA: CATEGORIAS_FORA_DA_FATURA,
    TOLERANCIA_FATURA: TOLERANCIA_FATURA,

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
    buildContasHeader: buildContasHeader,

    // --- faturas (PRD-014, Fase 2) ---
    civilToday: civilToday,
    isoToCivil: isoToCivil,
    civilToISO: civilToISO,
    labelFromISO: labelFromISO,
    compareCivil: compareCivil,
    resolveFatura: resolveFatura,
    resolveVencimento: resolveVencimento,
    statusFatura: statusFatura,
    extrairFaturaDaDescricao: extrairFaturaDaDescricao,
    alocarPagamentos: alocarPagamentos,
    buildFaturas: buildFaturas,
    resumoFaturasAbertas: resumoFaturasAbertas,
    findContasSemRegistro: findContasSemRegistro
};
