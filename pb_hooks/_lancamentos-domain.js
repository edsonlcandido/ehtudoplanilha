/// <reference path="../pb_data/types.d.ts" />

/**
 * Helper de DOMÍNIO de lançamentos — todas as regras de negócio do app.
 *
 * Este arquivo é a FONTE ÚNICA da verdade das transformações de lançamentos:
 * conversão Excel Serial <-> data, classificação (consolidado/futuro/transferência),
 * normalização de linhas da planilha, filtros, ordenação e agregações.
 *
 * O frontend (src/) NÃO deve reimplementar nada daqui: ele consome o DTO
 * pronto e só renderiza.
 *
 * ARQUIVO PURO (.js, NÃO .pb.js) de propósito:
 *  - o PocketBase rejeita `module.exports` em arquivos `.pb.js`
 *  - por ser CommonJS puro, dá pra rodar/testar fora do PocketBase (node)
 *
 * Carregado via require() DENTRO do handler:
 *   const domain = require(`${__hooks}/_lancamentos-domain.js`);
 *
 * SEM dependência de APIs do PocketBase (nada de $app/$http aqui) — assim o
 * mesmo arquivo serve pros hooks e pros testes.
 */

const CATEGORIA_TRANSFERENCIA = 'transferência';

const TIPOS_IGNORADOS_NO_GRAFICO = [
  'TRANSFERÊNCIA', 'TRANSFERENCIA', 'SALDO', 'RENDA', 'RECEITA'
];

// Excel epoch: 31/12/1899 00:00 UTC
const EXCEL_BASE_UTC = Date.UTC(1899, 11, 31);
const MS_PER_DAY = 86400000;

// ============================================================================
// Datas
// ============================================================================

/**
 * Converte Excel Serial em data "civil" (sem timezone).
 * Mesma semântica de `excelSerialToDate` do frontend: os componentes vêm
 * do UTC do serial (o frontend construía uma Date local com esses mesmos
 * componentes, então o resultado é idêntico em qualquer timezone).
 *
 * @param {number} serial
 * @returns {{y:number,m:number,d:number,hh:number,mi:number,ss:number}|null}
 */
function excelSerialToCivil(serial) {
  const s = Number(serial);
  if (!isFinite(s)) return null;

  const adj = s >= 60 ? s - 1 : s;
  const utc = new Date(EXCEL_BASE_UTC + adj * MS_PER_DAY);

  return {
    y: utc.getUTCFullYear(),
    m: utc.getUTCMonth() + 1,
    d: utc.getUTCDate(),
    hh: utc.getUTCHours(),
    mi: utc.getUTCMinutes(),
    ss: utc.getUTCSeconds()
  };
}

/**
 * Converte data "civil" em Excel Serial.
 * @param {{y:number,m:number,d:number,hh?:number,mi?:number,ss?:number}} civil
 * @returns {number} NaN se inválido
 */
function civilToExcelSerial(civil) {
  if (!civil) return NaN;
  const ts = Date.UTC(
    civil.y,
    civil.m - 1,
    civil.d,
    civil.hh || 0,
    civil.mi || 0,
    civil.ss || 0
  );
  let days = (ts - EXCEL_BASE_UTC) / MS_PER_DAY;

  // Corrige o bug do Excel: ele considera 29/02/1900 como dia válido
  if (ts > Date.UTC(1900, 1, 28)) {
    days += 1;
  }
  return Number(days.toFixed(10));
}

/**
 * Serial Excel (dia inteiro, sem hora) a partir de uma data civil.
 * @param {{y:number,m:number,d:number}} civil
 */
function civilToExcelSerialDia(civil) {
  if (!civil) return NaN;
  let days = Math.round((Date.UTC(civil.y, civil.m - 1, civil.d) - EXCEL_BASE_UTC) / MS_PER_DAY);
  if (days >= 60) days += 1;
  return days;
}

/**
 * "DD/MM/YYYY"
 */
function formatDateLabel(civil) {
  if (!civil) return null;
  return pad2(civil.d) + '/' + pad2(civil.m) + '/' + civil.y;
}

/**
 * "DD/MM/YYYY HH:MM"
 */
function formatDateTimeLabel(civil) {
  if (!civil) return null;
  return formatDateLabel(civil) + ' ' + pad2(civil.hh) + ':' + pad2(civil.mi);
}

/**
 * "YYYY-MM-DD" (formato de <input type="date">)
 */
function formatDateInput(civil) {
  if (!civil) return null;
  return civil.y + '-' + pad2(civil.m) + '-' + pad2(civil.d);
}

/**
 * "YYYY-MM-DDTHH:MM" (formato de <input type="datetime-local">)
 */
function formatDateTimeInput(civil) {
  if (!civil) return null;
  return formatDateInput(civil) + 'T' + pad2(civil.hh) + ':' + pad2(civil.mi);
}

/**
 * Converte um valor cru da planilha (serial numérico ou string) em data civil.
 * Aceita:
 *   - number  -> Excel Serial
 *   - "DD/MM/YYYY" / "DD/MM/YYYY HH:mm"  (formato brasileiro)
 *   - "YYYY-MM-DD" / "YYYY-MM-DDTHH:mm"  (formato ISO / input HTML5)
 *
 * @returns {{y,m,d,hh,mi,ss}|null}
 */
function parseDateValue(raw) {
  if (raw === null || raw === undefined || raw === '') return null;

  if (typeof raw === 'number') {
    return excelSerialToCivil(raw);
  }

  if (typeof raw !== 'string') return null;

  const trimmed = raw.trim();
  if (!trimmed) return null;

  // ISO: "YYYY-MM-DD" ou "YYYY-MM-DDTHH:mm(:ss)"
  const isoMatch = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/
  );
  if (isoMatch) {
    return {
      y: parseInt(isoMatch[1], 10),
      m: parseInt(isoMatch[2], 10),
      d: parseInt(isoMatch[3], 10),
      hh: isoMatch[4] ? parseInt(isoMatch[4], 10) : 0,
      mi: isoMatch[5] ? parseInt(isoMatch[5], 10) : 0,
      ss: isoMatch[6] ? parseInt(isoMatch[6], 10) : 0,
      hasTime: !!isoMatch[4]
    };
  }

  // Brasileiro: "DD/MM/YYYY" ou "DD/MM/YYYY HH:mm"
  const brMatch = trimmed.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ](\d{1,2}):(\d{2}))?$/
  );
  if (brMatch) {
    return {
      y: parseInt(brMatch[3], 10),
      m: parseInt(brMatch[2], 10),
      d: parseInt(brMatch[1], 10),
      hh: brMatch[4] ? parseInt(brMatch[4], 10) : 0,
      mi: brMatch[5] ? parseInt(brMatch[5], 10) : 0,
      ss: 0,
      hasTime: !!brMatch[4]
    };
  }

  return null;
}

/**
 * Normaliza um valor de data vindo do formulário (ou do PWA) para o texto
 * que o Sheets entende no write (valueInputOption=USER_ENTERED).
 *
 * Regras:
 *  - string que é data  -> "DD/MM/YYYY" (data) ou "DD/MM/YYYY HH:mm" (com hora)
 *  - string que não é data -> preserva (texto livre)
 *  - número (serial Excel) -> preserva (compatibilidade com o PWA)
 *
 * @param {string|number} raw
 * @param {boolean} comHora
 */
function normalizeWriteDate(raw, comHora) {
  if (raw === undefined || raw === null || raw === '') return '';
  if (typeof raw === 'number') return raw;
  if (typeof raw !== 'string') return raw;

  const civil = parseDateValue(raw);
  if (!civil) return raw;

  if (comHora && civil.hasTime) {
    return formatDateTimeLabel(civil);
  }
  return formatDateLabel(civil);
}

// ============================================================================
// Linhas da planilha -> DTO
// ============================================================================

/**
 * Verifica se uma linha da planilha está totalmente vazia.
 * Regra herdada do endpoint /get-sheet-entries (mantém uma linha se tiver
 * valor numérico != 0 OU qualquer campo textual preenchido).
 */
function isBlankRow(row) {
  if (!row || !row.length) return true;

  const valor = parseValor(row[2]);
  if (valor !== 0) return false;

  const campos = [row[0], row[1], row[3], row[4], row[5], row[6]];
  return !campos.some(function (v) {
    if (v === null || v === undefined) return false;
    if (typeof v === 'number') return v !== 0;
    return String(v).trim() !== '';
  });
}

/**
 * Converte as linhas cruas da aba "Lançamentos" no DTO normalizado.
 *
 * O DTO carrega o valor cru (compatibilidade com o PWA e com o payload de
 * escrita) E os campos derivados/prontos pra tela:
 *   dataLabel / dataInput / dataSerial
 *   orcamentoLabel / orcamentoSerial / orcamentoInput
 *   isFuturo / isTransferencia / isReceita / isDespesa
 *
 * @param {Array<Array<any>>} rows linhas sem o cabeçalho
 * @returns {Array<object>}
 */
function normalizeRows(rows) {
  const out = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (isBlankRow(row)) continue;

    const dataCivil = parseDateValue(row[0]);
    const orcamentoCivil = parseDateValue(row[5]);

    const rawData = row[0] === undefined || row[0] === null ? '' : row[0];
    const rawOrcamento = row[5] === undefined || row[5] === null ? '' : row[5];

    const valor = parseValor(row[2]);

    const dataLabel = dataCivil
      ? formatDateTimeLabel(dataCivil)
      : (typeof rawData === 'string' && rawData.trim() ? rawData : null);

    const categoria = String(row[4] || '');

    out.push({
      // --- campos crus (mantidos por compatibilidade) ---
      rowIndex: i + 2,
      data: rawData,
      conta: String(row[1] || ''),
      valor: isFinite(valor) ? valor : 0,
      descricao: String(row[3] || ''),
      categoria: categoria,
      orcamento: rawOrcamento,
      obs: String(row[6] || ''),

      // --- data derivada ---
      dataSerial: dataCivil ? civilToExcelSerial(dataCivil) : null,
      dataLabel: dataLabel,
      dataInput: dataCivil ? formatDateTimeInput(dataCivil) : null,
      dataCivil: dataCivil,

      // --- orçamento derivado ---
      // A data-chave É a identidade do orçamento (não existe chave de mês):
      // o serial do dia identifica o orçamento em todos os filtros/agregações.
      orcamentoSerial: orcamentoCivil ? civilToExcelSerialDia(orcamentoCivil) : null,
      orcamentoLabel: orcamentoCivil ? formatDateLabel(orcamentoCivil) : null,
      orcamentoInput: orcamentoCivil ? formatDateInput(orcamentoCivil) : null,

      // --- classificação ---
      isFuturo: !dataCivil,
      isTransferencia: categoria.trim().toLowerCase() === CATEGORIA_TRANSFERENCIA,
      isReceita: valor > 0,
      isDespesa: valor < 0
    });
  }

  return out;
}

/**
 * Serializa o DTO pro JSON (remove campos internos como `dataCivil`).
 */
function serializeEntry(entry) {
  const copy = {};
  for (const key in entry) {
    if (key === 'dataCivil') continue;
    copy[key] = entry[key];
  }
  return copy;
}

// ============================================================================
// Filtros
// ============================================================================

/**
 * Filtra por período (dataInicio/dataFim em "YYYY-MM-DD").
 * Entradas sem data são excluídas quando há filtro de período.
 */
function filterByPeriod(entries, dataInicio, dataFim) {
  if (!dataInicio && !dataFim) return entries;

  let inicio = null;
  let fim = null;

  if (dataInicio) {
    const c = parseDateValue(dataInicio);
    if (c) inicio = Date.UTC(c.y, c.m - 1, c.d, 0, 0, 0, 0);
  }
  if (dataFim) {
    const c = parseDateValue(dataFim);
    if (c) fim = Date.UTC(c.y, c.m - 1, c.d, 23, 59, 59, 999);
  }

  return entries.filter(function (e) {
    if (!e.dataCivil) return false;
    const ts = Date.UTC(
      e.dataCivil.y,
      e.dataCivil.m - 1,
      e.dataCivil.d,
      e.dataCivil.hh,
      e.dataCivil.mi,
      e.dataCivil.ss
    );
    if (inicio !== null && ts < inicio) return false;
    if (fim !== null && ts > fim) return false;
    return true;
  });
}

/**
 * Busca textual: data (DD/MM/YYYY), valor, descrição, categoria, conta e obs.
 */
function searchEntries(entries, term) {
  if (!term || !String(term).trim()) return entries;

  const needle = String(term).toLowerCase().trim();

  return entries.filter(function (e) {
    const data = e.dataCivil ? formatDateLabel(e.dataCivil) : '';
    const valor = e.valor ? String(e.valor) : '';
    const descricao = String(e.descricao || '').toLowerCase();
    const categoria = String(e.categoria || '').toLowerCase();
    const conta = String(e.conta || '').toLowerCase();
    const obs = String(e.obs || '').toLowerCase();

    return (
      data.indexOf(needle) !== -1 ||
      valor.indexOf(needle) !== -1 ||
      descricao.indexOf(needle) !== -1 ||
      categoria.indexOf(needle) !== -1 ||
      conta.indexOf(needle) !== -1 ||
      obs.indexOf(needle) !== -1
    );
  });
}

/**
 * Filtra por tipo: 'consolidado' (tem data), 'futuro' (sem data), 'todos'
 * (os dois) ou 'nenhum' (nenhum dos dois — os dois checkboxes desmarcados).
 */
function filterByType(entries, tipo) {
  if (!tipo || tipo === 'todos') return entries;
  if (tipo === 'consolidado') {
    return entries.filter(function (e) { return !e.isFuturo; });
  }
  if (tipo === 'futuro') {
    return entries.filter(function (e) { return e.isFuturo; });
  }
  if (tipo === 'nenhum') {
    return [];
  }
  return entries;
}

/**
 * Aplica todos os filtros da página de Lançamentos.
 *
 * @param {Array<object>} entries
 * @param {{q?:string,conta?:string,categoria?:string,orcamento?:string,
 *          dataInicio?:string,dataFim?:string,tipo?:string,
 *          tipoCategoria?:string}} filters
 * @param {Array<{categoria:string,tipo:string}>} [categoriasCompletas]
 *        aba Categorias (nome -> tipo); necessaria so pro filtro
 *        tipoCategoria (QUERO/PRECISO/RENDA/...). Sem ela, o filtro nao
 *        casa nada (melhor vazio que somar errado).
 */
function applyFilters(entries, filters, categoriasCompletas) {
  const f = filters || {};
  let out = entries;

  if (f.conta) {
    out = out.filter(function (e) {
      return e.conta && e.conta.trim() === f.conta;
    });
  }

  if (f.categoria) {
    out = out.filter(function (e) {
      return e.categoria && e.categoria.trim() === f.categoria;
    });
  }

  if (f.orcamento) {
    // O orçamento é identificado pela DATA (serial do dia). Aceita o serial
    // ("45991") ou a data em qualquer formato ("30/11/2025", "2025-11-30").
    const serial = parseOrcamentoFiltro(f.orcamento);
    if (serial !== null) {
      out = out.filter(function (e) {
        return e.orcamentoSerial === serial;
      });
    }
  }

  if (f.tipoCategoria) {
    // Tipo da CATEGORIA (QUERO/PRECISO/RENDA/...), nao confundir com o
    // filtro `tipo` (consolidado/futuro). O mapa vem da aba Categorias.
    const alvo = String(f.tipoCategoria).trim().toUpperCase();
    const tipoPorCategoria = new Map();
    (categoriasCompletas || []).forEach(function (c) {
      if (c && c.categoria) {
        tipoPorCategoria.set(
          String(c.categoria).trim().toLowerCase(),
          String(c.tipo || '').trim().toUpperCase()
        );
      }
    });
    out = out.filter(function (e) {
      const tipo = tipoPorCategoria.get(
        String(e.categoria || '').trim().toLowerCase()
      );
      return tipo === alvo;
    });
  }

  out = filterByPeriod(out, f.dataInicio, f.dataFim);
  out = filterByType(out, f.tipo);
  out = searchEntries(out, f.q);

  return out;
}

/**
 * Filtra por intervalo de orçamento (serial). Usado no dashboard pra
 * destacar os orçamentos "atuais" (hoje-5 .. hoje+35).
 */
function filterByInterval(entries, startSerial, endSerial) {
  return entries.filter(function (e) {
    // Comportamento original: só considera orçamento numérico cru.
    const v = typeof e.orcamento === 'number' ? e.orcamento : null;
    return v !== null && isFinite(v) && v >= startSerial && v <= endSerial;
  });
}

/**
 * Seriais do intervalo padrão (hoje-5 .. hoje+35).
 *
 * Mesma semântica do `getIntervalSerials` do frontend: os limites são
 * calculados ao meio-dia, o que faz o orçamento do dia inicial ficar
 * FORA do intervalo (exatamente como antes da migração).
 *
 * @param {string} hojeISO "YYYY-MM-DD" (dia local do cliente)
 */
function intervalSerials(hojeISO, offsetStart, offsetEnd) {
  const start = offsetStart === undefined ? -5 : offsetStart;
  const end = offsetEnd === undefined ? 35 : offsetEnd;

  const base = parseDateValue(hojeISO) || civilToday();
  const inicio = civilToExcelSerial({
    y: base.y, m: base.m, d: base.d + start, hh: 12
  });
  const fim = civilToExcelSerial({
    y: base.y, m: base.m, d: base.d + end, hh: 12
  });

  return { startSerial: inicio, endSerial: fim };
}

/**
 * Intervalo padrão (hoje-5 .. hoje+35) em DATA CIVIL.
 *
 * Mesma semântica de `intervalSerials` (mesmos offsets), mas devolvendo
 * {y,m,d} em vez de serial: é o formato que a FATURA usa (a fatura é data
 * civil, não serial — ver `_contas-domain.js`).
 *
 * @param {string} hojeISO "YYYY-MM-DD" (dia local do cliente)
 * @returns {{inicio:{y,m,d}, fim:{y,m,d}}}
 */
function intervalCivil(hojeISO, offsetStart, offsetEnd) {
  const serials = intervalSerials(hojeISO, offsetStart, offsetEnd);
  return {
    inicio: excelSerialToCivil(serials.startSerial),
    fim: excelSerialToCivil(serials.endSerial)
  };
}

/**
 * "hoje" do servidor em horário local do servidor (fallback quando o
 * cliente não manda o parâmetro `hoje`).
 */
function civilToday() {
  const now = new Date();
  return {
    y: now.getFullYear(),
    m: now.getMonth() + 1,
    d: now.getDate(),
    hh: now.getHours(),
    mi: now.getMinutes(),
    ss: now.getSeconds()
  };
}

// ============================================================================
// Ordenação
// ============================================================================

/**
 * sortBy: 'original' (rowIndex desc) | 'date' | 'budget_date'
 */
function sortEntries(entries, sortBy) {
  const sorted = entries.slice();

  if (sortBy === 'date') {
    return sorted.sort(function (a, b) {
      return dateSortValue(b) - dateSortValue(a);
    });
  }

  if (sortBy === 'budget_date') {
    return sorted.sort(function (a, b) {
      const ba = a.orcamentoSerial === null ? -Infinity : a.orcamentoSerial;
      const bb = b.orcamentoSerial === null ? -Infinity : b.orcamentoSerial;
      if (ba !== bb) return bb - ba;
      return dateSortValue(b) - dateSortValue(a);
    });
  }

  return sorted.sort(function (a, b) {
    return (b.rowIndex || 0) - (a.rowIndex || 0);
  });
}

function dateSortValue(entry) {
  if (!entry.dataCivil) return Number.MAX_SAFE_INTEGER;
  return Date.UTC(
    entry.dataCivil.y,
    entry.dataCivil.m - 1,
    entry.dataCivil.d,
    entry.dataCivil.hh,
    entry.dataCivil.mi,
    entry.dataCivil.ss
  );
}

// ============================================================================
// Agregações
// ============================================================================

/**
 * Agrega por orçamento (data-chave).
 *
 * O orçamento é a DATA: cada data-chave é um orçamento (mensal). Duas datas
 * diferentes no mesmo mês são DOIS orçamentos.
 *
 * incomes/expenses seguem o sinal do valor (expenses acumula negativo).
 */
function aggregateByBudget(entries) {
  const map = new Map();

  (entries || []).forEach(function (e) {
    const key = e.orcamentoSerial;
    if (key === null || key === undefined || !isFinite(key)) return;

    const valor = Number(e.valor) || 0;
    const current = map.get(key) || { serial: key, sum: 0, count: 0, incomes: 0, expenses: 0 };

    current.sum += valor;
    current.count += 1;
    if (valor >= 0) {
      current.incomes += valor;
    } else {
      current.expenses += valor;
    }

    map.set(key, current);
  });

  const result = [];
  map.forEach(function (item) {
    const civil = excelSerialToCivil(item.serial);
    result.push({
      serial: item.serial,
      label: formatDateLabel(civil),
      sum: round2(item.sum),
      incomes: round2(item.incomes),
      expenses: round2(item.expenses),
      count: item.count
    });
  });

  // Mais recente primeiro
  result.sort(function (a, b) { return b.serial - a.serial; });

  return result;
}

/**
 * Agrega por conta (saldo total + quantidade). Ignora contas vazias.
 */
function aggregateByAccount(entries) {
  const map = new Map();

  (entries || []).forEach(function (e) {
    const conta = String(e.conta || '');
    if (!conta || conta.trim() === '') return;

    const valor = Number(e.valor) || 0;
    const current = map.get(conta) || { total: 0, count: 0 };

    current.total += valor;
    current.count += 1;

    map.set(conta, current);
  });

  const result = [];
  map.forEach(function (data, conta) {
    result.push({ conta: conta, total: round2(data.total), count: data.count });
  });

  return result.sort(compareConta);
}

/**
 * Agrega por categoria (soma dos valores, inclusive receitas).
 */
function aggregateByCategory(entries) {
  const map = new Map();

  (entries || []).forEach(function (e) {
    const key = e.categoria || 'Sem categoria';
    const current = map.get(key) || { categoria: key, total: 0, count: 0 };
    current.total += Number(e.valor) || 0;
    current.count += 1;
    map.set(key, current);
  });

  const result = [];
  map.forEach(function (item) {
    result.push({
      categoria: item.categoria,
      total: round2(item.total),
      count: item.count
    });
  });

  return result;
}

/**
 * Resumo (receitas/despesas/saldo/contagem) de um conjunto de lançamentos.
 *
 * A REGRA é simples: soma o que foi entregue. Quem decide o que entra no
 * conjunto é a pilha de filtros (`applyFilters`), inclusive a camada de tipo
 * (checkbox "consolidados"/"futuros"):
 *   - página de Lançamentos: o conjunto já vem filtrado pelo `tipo`, então
 *     se "mostrar futuros" estiver marcado os futuros entram na soma, e se
 *     só "futuros" estiver marcado a soma é só dos futuros;
 *   - dashboard: não tem filtro de tipo, então soma tudo (inclui futuros),
 *     igual aos cards por orçamento e ao saldo por conta.
 *
 * Exceção:
 *  - lançamento SEM data-chave (orçamento) NÃO entra.
 *
 * TRANSFERÊNCIA: entra como QUALQUER outro lançamento — o valor da perna
 * (entrada +X / saída -X) compõe o total pelo sinal, e conta no `count`.
 * Antes a transferência era ignorada por completo, e o "Total de filtros
 * aplicados" da página de Lançamentos não batia com o saldo por conta nem
 * com o card por orçamento do dashboard (que já contavam a transferência).
 *
 * ⚠️ Os RESUMOS DO DASHBOARD são a exceção: lá quem chama passa o conjunto
 * por `semTransferencias()` antes (ver `get-dashboard-data.pb.js`).
 *
 * @param {Array<object>} entries conjunto (já filtrado, quando aplicável)
 */
function summarize(entries) {
  let receitas = 0;
  let despesas = 0;
  let count = 0;

  (entries || []).forEach(function (e) {
    // sem data-chave não entra no resumo
    if (e.orcamentoSerial === null || e.orcamentoSerial === undefined) return;

    const valor = Number(e.valor) || 0;

    if (valor >= 0) {
      receitas += valor;
    } else {
      despesas += valor;
    }
    count += 1;
  });

  return {
    receitas: round2(receitas),
    despesas: round2(despesas),
    saldo: round2(receitas + despesas),
    count: count
  };
}

/**
 * Tira do conjunto os lançamentos da categoria "Transferência".
 *
 * Usado SÓ nos RESUMOS DO DASHBOARD (os cards por orçamento e o `resumo`
 * geral de `/get-dashboard-data`): transferência é dinheiro trocando de
 * conta, não receita nem despesa — somar as duas pernas inflava os dois
 * lados do mês.
 *
 * A página de Lançamentos NÃO usa isto (lá a perna precisa compor o total,
 * senão o "Total de filtros aplicados" diverge do saldo da conta), e o SALDO
 * POR CONTA do dashboard também não: a transferência move o saldo real.
 *
 * @param {Array<object>} entries conjunto de lançamentos (DTO normalizado)
 * @returns {Array<object>} novo array, sem as transferências
 */
function semTransferencias(entries) {
  return (entries || []).filter(function (e) {
    if (!e) return false;
    if (e.isTransferencia === true) return false;
    const categoria = typeof e.categoria === 'string' ? e.categoria.trim().toLowerCase() : '';
    return categoria !== CATEGORIA_TRANSFERENCIA;
  });
}

// ============================================================================
// Opções de filtro (populam os selects da UI)
// ============================================================================

/**
 * Monta as opções de filtro a partir de TODOS os lançamentos (não só dos
 * filtrados), pra lista de opções não mudar conforme o filtro.
 *
 * @param {Array<object>} entries
 * @param {{y,m,d}} [hojeCivil] dia de referência (default: hoje do servidor)
 */
function buildMeta(entries, hojeCivil) {
  const contas = new Set();
  const categorias = new Set();
  const descricoes = new Set();
  const orcamentos = new Map();
  // Par descrição -> categoria, pro autocomplete do frontend preencher a
  // categoria automaticamente quando o usuário escolhe uma descrição já usada.
  // A chave é a descrição normalizada (trim + minúsculas) — o front faz a
  // busca com `descricao.trim().toLowerCase()`.
  const descricoesCategorias = {};

  (entries || []).forEach(function (e) {
    if (e.conta && e.conta.trim()) contas.add(e.conta.trim());
    if (e.categoria && e.categoria.trim()) categorias.add(e.categoria.trim());
    if (e.descricao && e.descricao.trim()) {
      const descricao = e.descricao.trim();
      descricoes.add(descricao);

      const chave = descricao.toLowerCase();
      if (chave !== '__proto__' && !Object.prototype.hasOwnProperty.call(descricoesCategorias, chave)) {
        descricoesCategorias[chave] = e.categoria || '';
      }
    }

    if (e.orcamentoSerial !== null && e.orcamentoSerial !== undefined) {
      // Uma opção por DATA-chave (o orçamento é a data, não o mês).
      if (!orcamentos.has(e.orcamentoSerial)) {
        orcamentos.set(e.orcamentoSerial, {
          serial: e.orcamentoSerial,
          label: e.orcamentoLabel
        });
      }
    }
  });

  const orcamentosList = Array.from(orcamentos.values());
  orcamentosList.sort(function (a, b) { return b.serial - a.serial; });

  return {
    contas: Array.from(contas).sort(compareText),
    categorias: Array.from(categorias).sort(compareText),
    descricoes: Array.from(descricoes).sort(compareText),
    orcamentos: orcamentosList,
    // Par descrição -> categoria (chave normalizada) pro autocomplete
    descricoesCategorias: descricoesCategorias,
    // Sugestões de data-chave pros formulários (prontas pro <input type="date">)
    proximoOrcamento: resolveProximoOrcamento(entries, hojeCivil),
    orcamentoMesAtual: resolveOrcamentoMesAtual(entries, hojeCivil)
  };
}

/**
 * Data de orçamento que o backend sugere para um novo lançamento.
 *
 * Regra (era calculada no frontend, em 3 modais):
 *  - primeira data-chave que ainda vai acontecer (>= hoje);
 *  - se não houver nenhuma, a última data-chave existente;
 *  - se não existir data-chave nenhuma, o primeiro dia do mês de hoje.
 *
 * @param {Array<object>} entries
 * @param {{y,m,d}} [hojeCivil]
 * @returns {string} "YYYY-MM-DD"
 */
function resolveProximoOrcamento(entries, hojeCivil) {
  const hoje = hojeCivil || civilToday();

  const seriais = new Set();
  (entries || []).forEach(function (e) {
    if (e.orcamentoSerial !== null && e.orcamentoSerial !== undefined) {
      seriais.add(e.orcamentoSerial);
    }
  });

  const ordenados = Array.from(seriais).sort(function (a, b) { return a - b; });
  if (ordenados.length === 0) {
    return formatDateInput({ y: hoje.y, m: hoje.m, d: 1 });
  }

  const hojeSerial = civilToExcelSerialDia(hoje);
  const futuros = ordenados.filter(function (s) { return s >= hojeSerial; });
  const escolhido = futuros.length > 0 ? futuros[0] : ordenados[ordenados.length - 1];

  return formatDateInput(excelSerialToCivil(escolhido));
}

/**
 * Data-chave do mês corrente (usada no ajuste de saldo).
 *  - usa a data-chave que já existe no mês de hoje;
 *  - se não houver nenhuma, o primeiro dia do mês.
 *
 * @param {Array<object>} entries
 * @param {{y,m,d}} [hojeCivil]
 * @returns {string} "YYYY-MM-DD"
 */
function resolveOrcamentoMesAtual(entries, hojeCivil) {
  const hoje = hojeCivil || civilToday();
  const prefixo = hoje.y + '-' + pad2(hoje.m);

  const candidatos = new Set();
  (entries || []).forEach(function (e) {
    if (!e.orcamentoInput) return;
    if (e.orcamentoInput.slice(0, 7) !== prefixo) return;
    candidatos.add(e.orcamentoInput);
  });

  const lista = Array.from(candidatos).sort();
  if (lista.length > 0) return lista[0];

  return prefixo + '-01';
}

/**
 * Converte uma data ISO ("YYYY-MM-DD") no label brasileiro ("DD/MM/YYYY").
 * Usado nos rótulos de filtro (o frontend não deve converter nada).
 */
function formatIsoDateLabel(iso) {
  if (!iso) return '';
  const civil = parseDateValue(iso);
  if (!civil) return String(iso);
  return formatDateLabel(civil);
}

/**
 * Interpreta o valor do filtro de orçamento.
 *
 * O orçamento é identificado pela DATA (serial Excel do dia). Aceita:
 *   - "45991"                (serial)
 *   - "30/11/2025"           (data BR)
 *   - "2025-11-30"           (data ISO)
 *
 * @returns {number|null} serial do dia ou null se não deu pra interpretar
 */
function parseOrcamentoFiltro(raw) {
  if (raw === null || raw === undefined || raw === '') return null;

  const num = Number(raw);
  if (isFinite(num) && num > 0) return Math.round(num);

  const civil = parseDateValue(raw);
  if (!civil) return null;

  return civilToExcelSerialDia(civil);
}

/**
 * Monta a lista de filtros ATIVOS já com o texto pronto pra tela.
 *
 * É a única fonte do "Filtros aplicados" da página de Lançamentos: o frontend
 * só desenha os pills e decide se mostra o resumo (quantidade > 0).
 *
 * Regra importante: o orçamento aparece SEMPRE como data completa
 * ("30/11/2026") — filtrar por orçamento não pode mudar a forma como o
 * lançamento é exibido.
 *
 * @param {object} filtros filtros interpretados (eco do backend)
 * @param {object} meta opções de filtro (resolve a data do orçamento)
 * @returns {Array<{tipo:string,rotulo:string,valor:string}>}
 */
function buildActiveFilters(filtros, meta) {
  const f = filtros || {};
  const opcoes = (meta && meta.orcamentos) || [];
  const ativos = [];

  if (f.conta) {
    ativos.push({ tipo: 'conta', rotulo: 'Conta', valor: String(f.conta) });
  }

  if (f.categoria) {
    ativos.push({ tipo: 'categoria', rotulo: 'Categoria', valor: String(f.categoria) });
  }

  if (f.tipoCategoria) {
    ativos.push({
      tipo: 'tipoCategoria',
      rotulo: 'Tipo',
      valor: String(f.tipoCategoria).trim().toUpperCase()
    });
  }

  if (f.orcamento) {
    const serial = parseOrcamentoFiltro(f.orcamento);
    const opcao = serial !== null
      ? opcoes.find(function (o) { return o.serial === serial; })
      : null;
    let valor = opcao ? opcao.label : String(f.orcamento);
    if (!opcao && serial !== null) {
      valor = formatDateLabel(excelSerialToCivil(serial));
    }
    ativos.push({ tipo: 'orcamento', rotulo: 'Orçamento', valor: valor });
  }

  if (f.dataInicio || f.dataFim) {
    const inicio = f.dataInicio ? formatIsoDateLabel(f.dataInicio) : '...';
    const fim = f.dataFim ? formatIsoDateLabel(f.dataFim) : '...';
    ativos.push({ tipo: 'periodo', rotulo: 'Período', valor: inicio + ' — ' + fim });
  }

  if (f.q) {
    // aspas no valor porque o pill é "Busca: "termo""
    ativos.push({ tipo: 'busca', rotulo: 'Busca', valor: '"' + String(f.q) + '"' });
  }

  return ativos;
}

// ============================================================================
// Detalhes do dashboard (seleção de orçamentos)
// ============================================================================

/**
 * Monta o bloco "Detalhes" (top categorias, contas do orçamento, gráfico por
 * tipo e lançamentos por categoria) para os orçamentos selecionados.
 *
 * @param {Array<object>} entries todos os lançamentos
 * @param {Array<number>} serialsOrcamentos orçamentos selecionados (serial)
 * @param {Array<{categoria:string,tipo:string}>} categoriasCompletas
 */
function buildDetails(entries, serialsOrcamentos, categoriasCompletas) {
  const selected = (serialsOrcamentos || []).map(Number);

  const doOrcamento = (entries || []).filter(function (e) {
    return e.orcamentoSerial !== null && selected.indexOf(e.orcamentoSerial) !== -1;
  });

  // --- top 10 categorias (só despesas) ---
  const porCategoria = aggregateByCategory(doOrcamento);
  const topCategorias = porCategoria
    .filter(function (item) {
      return item.total < 0
        && String(item.categoria).trim().toLowerCase() !== CATEGORIA_TRANSFERENCIA;
    })
    .sort(function (a, b) { return a.total - b.total; })
    .slice(0, 10);

  // --- contas + total geral do orçamento selecionado ---
  const contas = aggregateByAccount(doOrcamento);
  let totalGeral = 0;
  doOrcamento.forEach(function (e) { totalGeral += Number(e.valor) || 0; });

  // --- gráfico de rosca: despesas por TIPO de categoria ---
  const tipoPorCategoria = new Map();
  (categoriasCompletas || []).forEach(function (c) {
    if (c && c.categoria) {
      tipoPorCategoria.set(String(c.categoria).toLowerCase(), c.tipo || '');
    }
  });

  const porTipo = new Map();
  doOrcamento.forEach(function (e) {
    const valor = Number(e.valor) || 0;
    if (valor >= 0) return;

    const tipo = tipoPorCategoria.get(String(e.categoria || '').toLowerCase()) || 'Sem Tipo';
    if (TIPOS_IGNORADOS_NO_GRAFICO.indexOf(String(tipo).toUpperCase().trim()) !== -1) return;

    porTipo.set(tipo, (porTipo.get(tipo) || 0) + Math.abs(valor));
  });

  let graficoTotal = 0;
  porTipo.forEach(function (v) { graficoTotal += v; });

  const grafico = [];
  porTipo.forEach(function (valor, tipo) {
    grafico.push({
      tipo: tipo,
      valor: round2(valor),
      percentual: graficoTotal > 0 ? round2((valor / graficoTotal) * 100) : 0
    });
  });
  grafico.sort(function (a, b) { return b.valor - a.valor; });

  // --- lançamentos por categoria (só despesas, mais recentes primeiro) ---
  const entradasPorCategoria = {};
  doOrcamento.forEach(function (e) {
    const valor = Number(e.valor) || 0;
    if (valor >= 0) return;

    const key = e.categoria || 'Sem categoria';
    if (!entradasPorCategoria[key]) entradasPorCategoria[key] = [];
    entradasPorCategoria[key].push(e);
  });
  Object.keys(entradasPorCategoria).forEach(function (key) {
    entradasPorCategoria[key].sort(function (a, b) {
      return dateSortValue(b) - dateSortValue(a);
    });
  });

  return {
    orcamentos: selected,
    topCategorias: topCategorias,
    contas: contas,
    totalGeral: round2(totalGeral),
    grafico: grafico,
    graficoTotal: round2(graficoTotal),
    entradasPorCategoria: entradasPorCategoria
  };
}

// ============================================================================
// Contexto pro agente de IA (n8n)
// ============================================================================

/**
 * Monta o CONTEXTO que o agente de IA (fórmula do n8n) precisa a partir dos
 * lançamentos normalizados.
 *
 * É o antigo node "Code in JavaScript" do workflow n8n, movido pro backend
 * (vide `pb_hooks/analyze.pb.js`): o agente recebe só esse contexto, não a
 * lista crua de lançamentos.
 *
 * AMOSTRA x PLANILHA INTEIRA:
 *  - o CSV "descricao,categoria" é uma AMOSTRA (por padrão as últimas N
 *    lançamentos): é referência de classificação e mandar a planilha inteira
 *    estouraria o prompt do agente;
 *  - as LISTAS (categorias, contas, datas-chave) vêm da PLANILHA INTEIRA.
 *    Antes elas saíam só da amostra — porque era o Code node do n8n que
 *    recebia os lançamentos, já recortados nas últimas 100 (AGENTS.md §6.2).
 *    No backend a leitura é completa, então o agente passa a conhecer todas
 *    as categorias e contas que o usuário realmente usa.
 *
 * @param {Array<object>} entries lançamentos já normalizados (normalizeRows)
 *        — a lista COMPLETA da planilha
 * @param {Array<object>} [amostra] lançamentos que vão no CSV de referência
 *        (default: a própria lista)
 * @returns {{csvDescricaoCategoria:string, categorias_unicas:Array<string>,
 *            contas_unicas:Array<string>, orcamentosUnicos:Array<string>}}
 */
function buildAgentContext(entries, amostra) {
  const list = entries || [];
  const ref = Array.isArray(amostra) ? amostra : list;

  // --- CSV "descricao,categoria" (aspas duplas escapadas) — só da amostra ---
  const csvLines = ['descricao,categoria'];
  ref.forEach(function (e) {
    const descricao = String(e.descricao || '').replace(/"/g, '""');
    const categoria = String(e.categoria || '').replace(/"/g, '""');
    csvLines.push('"' + descricao + '","' + categoria + '"');
  });

  // --- listas únicas — da PLANILHA INTEIRA (não só da amostra) ---
  const categorias = [];
  const contas = [];
  const orcamentos = {}; // serial -> label ("DD/MM/YYYY")

  list.forEach(function (e) {
    const categoria = String(e.categoria || '').trim();
    if (categoria && categorias.indexOf(categoria) === -1) categorias.push(categoria);

    const conta = String(e.conta || '').trim();
    if (conta && contas.indexOf(conta) === -1) contas.push(conta);

    // só entram as datas-chave que existem de verdade (lançamento sem
    // orçamento não gera data-chave)
    if (e.orcamentoSerial !== null && e.orcamentoSerial !== undefined) {
      orcamentos[e.orcamentoSerial] = e.orcamentoLabel;
    }
  });

  categorias.sort();
  contas.sort();

  const orcamentosUnicos = Object.keys(orcamentos)
    .map(Number)
    .sort(function (a, b) { return a - b; })
    .map(function (serial) { return orcamentos[serial]; });

  return {
    csvDescricaoCategoria: csvLines.join('\n'),
    categorias_unicas: categorias,
    contas_unicas: contas,
    orcamentosUnicos: orcamentosUnicos
  };
}

// ===========================================================================
// Planejamento do próximo mês (rascunho de previsões pro agente)
// ===========================================================================

/**
 * Normaliza texto pra comparar descrições/categorias: minúsculas, sem
 * acento (dobra por tabela — `String.prototype.normalize` NÃO existe no
 * goja), espaços colapsados e pontuação das bordas removida.
 */
function normalizarTextoPlanejamento(raw) {
  const mapa = {
    'á': 'a', 'à': 'a', 'â': 'a', 'ã': 'a', 'ä': 'a',
    'é': 'e', 'è': 'e', 'ê': 'e', 'ë': 'e',
    'í': 'i', 'ì': 'i', 'î': 'i', 'ï': 'i',
    'ó': 'o', 'ò': 'o', 'ô': 'o', 'õ': 'o', 'ö': 'o',
    'ú': 'u', 'ù': 'u', 'û': 'u', 'ü': 'u',
    'ç': 'c', 'ñ': 'n'
  };
  let texto = String(raw || '').toLowerCase();
  texto = texto.replace(/[áàâãäéèêëíìîïóòôõöúùûüçñ]/g, function (c) {
    return mapa[c] || c;
  });
  return texto.replace(/\s+/g, ' ').replace(/^[\s\-–—:;,.]+|[\s\-–—:;,.]+$/g, '').trim();
}

/**
 * Detecta parcela "n/total" na descrição (ou observação).
 * Aceita "9/12", "09/12", "parcela 9 de 12" e "9x de 12"? Não: o "x"
 * sozinho ("3x") não diz o total, então só os dois formatos com total.
 * Ignora frações que são data ("12/2026") e total implausível (> 60).
 *
 * @returns {{atual:number,total:number,trecho:string,indice:number}|null}
 */
function detectarParcela(descricao, obs) {
  const fontes = [String(descricao || ''), String(obs || '')];
  for (let f = 0; f < fontes.length; f++) {
    const texto = fontes[f];
    let m = texto.match(/(\d{1,2})\s*\/\s*(\d{1,2})(?!\d)/);
    if (!m) {
      m = texto.match(/parcela\s+(\d{1,2})\s+de\s+(\d{1,2})(?!\d)/i);
    }
    if (!m) continue;
    const atual = parseInt(m[1], 10);
    const total = parseInt(m[2], 10);
    if (atual >= 1 && total >= 2 && total <= 60 && atual <= total) {
      return { atual: atual, total: total, trecho: m[0], indice: m.index, fonte: f };
    }
  }
  return null;
}

/**
 * Descrição-base sem o marcador de parcela: "Empréstimo caução 9/12" ->
 * "Empréstimo caução". É a identidade do item entre meses (a parcela muda,
 * a base não).
 */
function descricaoBasePlanejamento(descricao, obs) {
  let texto = String(descricao || '');
  const parcela = detectarParcela(texto, '');
  if (parcela) {
    texto = texto.slice(0, parcela.indice) + texto.slice(parcela.indice + parcela.trecho.length);
  }
  texto = texto.replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').trim();
  texto = texto.replace(/[\s\-–—:;,]+$/, '').trim();
  return texto || String(descricao || '').trim();
}

/**
 * Avança o marcador de parcela na descrição preservando o formato:
 * "9/12" -> "10/12", "09/12" -> "10/12", "parcela 9 de 12" ->
 * "parcela 10 de 12". Se a parcela só estava na observação, a descrição
 * ganha o marcador novo no fim (pra próxima rodada enxergar o avanço).
 */
function avancarDescricaoParcela(descricao, obs, parcela) {
  const proxima = parcela.atual + 1;
  const texto = String(descricao || '');
  if (parcela.fonte === 0) {
    const largura = parcela.trecho.match(/^\d+/)[0].length;
    let numero = String(proxima);
    while (numero.length < largura) numero = '0' + numero;
    const novoTrecho = parcela.trecho.replace(/^\d+/, numero);
    return texto.slice(0, parcela.indice) + novoTrecho +
      texto.slice(parcela.indice + parcela.trecho.length);
  }
  return (texto + ' ' + proxima + '/' + parcela.total).trim();
}

/**
 * Data-chave do mês seguinte mantendo o dia, com clamp no fim do mês:
 * 31/12/2026 -> 31/01/2027; 31/01/2027 -> 28/02/2027.
 */
function proximoMesCivil(civil) {
  let y = civil.y;
  let m = civil.m + 1;
  if (m > 12) { m = 1; y += 1; }
  const ultimoDia = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { y: y, m: m, d: Math.min(civil.d, ultimoDia), hh: 0, mi: 0, ss: 0 };
}

/**
 * Totais do rascunho por tipo de categoria. Receita prevista zerada nunca
 * entra (valor 0 não é item); saldoBase = renda - preciso - quero - outros.
 */
function resumirPlanejamento(itens) {
  let renda = 0;
  let preciso = 0;
  let quero = 0;
  let outros = 0;
  (itens || []).forEach(function (item) {
    const valor = Number(item.valor) || 0;
    const tipo = String(item.tipoCategoria || '').toUpperCase();
    if (valor > 0) {
      renda += valor;
    } else if (tipo === 'PRECISO') {
      preciso += Math.abs(valor);
    } else if (tipo === 'QUERO') {
      quero += Math.abs(valor);
    } else {
      outros += Math.abs(valor);
    }
  });
  return {
    rendaPrevista: round2(renda),
    preciso: round2(preciso),
    queroComprometido: round2(quero),
    outros: round2(outros),
    saldoBase: round2(renda - preciso - quero - outros),
    quantidade: (itens || []).length
  };
}

/**
 * Monta o RASCUNHO de previsões do próximo orçamento a partir dos
 * recorrentes do orçamento de origem. NÃO grava nada: quem grava é o
 * agente (append-entry) depois da aprovação explícita do usuário no chat.
 *
 * Regras de recorrência (o orçamento é a data-chave, competência):
 *  - Parcela "n/total" na descrição/obs: entra avançada (n+1/total);
 *    parcela final (n == total) NÃO repete.
 *  - RENDA/PRECISO: entra se a mesma descrição-base+categoria já apareceu
 *    em pelo menos 1 orçamento anterior (recorrente de verdade).
 *  - QUERO: só o comprometido — entra se apareceu em pelo menos 2
 *    orçamentos anteriores com valor estável (±15%); QUERO do dia a dia
 *    (restaurante, bar) não vira previsão item a item.
 *  - Sem tipo conhecido: só entra como parcela; o resto vai pra
 *    `duvidosos` pra o usuário decidir na conversa.
 *  - Item sem evidência suficiente mas plausível (PRECISO/RENDA sem
 *    histórico, QUERO repetido com valor instável) vai pra `duvidosos`,
 *    fora dos totais do rascunho.
 *  - Transferência, ajuste de saldo e valor zerado (receita zerada de
 *    propósito NÃO é dinheiro disponível) ficam fora, listados em
 *    `ignorados` com o motivo.
 *  - Se o mês alvo já tem lançamento/previsão com a mesma base+categoria,
 *    o item vai pra `jaExistentes` e não é duplicado no rascunho.
 *
 * @param {Array<object>} entries lançamentos normalizados (normalizeRows)
 * @param {Array<{categoria:string,tipo:string}>} categoriasCompletas
 * @param {{orcamentoOrigem?:string, orcamentoAlvo?:string, hoje?:string}} opts
 *        datas em dd/mm/yyyy ou yyyy-mm-dd; alvo default = origem + 1 mês
 */
function buildPlanejamentoProximoMes(entries, categoriasCompletas, opts) {
  const opcoes = opts || {};
  const list = entries || [];

  const tipoPorCategoria = new Map();
  (categoriasCompletas || []).forEach(function (c) {
    if (c && c.categoria) {
      tipoPorCategoria.set(
        normalizarTextoPlanejamento(c.categoria),
        String(c.tipo || '').trim().toUpperCase()
      );
    }
  });

  // --- orçamento de origem -------------------------------------------------
  let origemSerial = parseOrcamentoFiltro(opcoes.orcamentoOrigem);
  if (origemSerial === null) {
    // Default: a data-chave mais recente que já começou (<= hoje); se
    // nenhuma começou, a mais antiga existente.
    const hojeCivil = parseDateValue(opcoes.hoje) || civilToday();
    const hojeSerial = civilToExcelSerialDia(hojeCivil);
    const seriais = new Set();
    list.forEach(function (e) {
      if (e.orcamentoSerial !== null && e.orcamentoSerial !== undefined) {
        seriais.add(e.orcamentoSerial);
      }
    });
    const ordenados = Array.from(seriais).sort(function (a, b) { return a - b; });
    const comecados = ordenados.filter(function (s) { return s <= hojeSerial; });
    origemSerial = comecados.length > 0
      ? comecados[comecados.length - 1]
      : (ordenados.length > 0 ? ordenados[0] : hojeSerial);
  }
  const origemCivil = excelSerialToCivil(origemSerial);

  // --- orçamento alvo ------------------------------------------------------
  let alvoSerial = parseOrcamentoFiltro(opcoes.orcamentoAlvo);
  if (alvoSerial === null) {
    alvoSerial = civilToExcelSerialDia(proximoMesCivil(origemCivil));
  }
  const alvoCivil = excelSerialToCivil(alvoSerial);
  const alvoLabel = formatDateLabel(alvoCivil);

  // --- histórico: orçamentos anteriores (até 6, dentro de ~7 meses) -------
  const seriaisAnteriores = new Set();
  list.forEach(function (e) {
    if (e.orcamentoSerial !== null && e.orcamentoSerial !== undefined &&
        e.orcamentoSerial < origemSerial &&
        e.orcamentoSerial >= origemSerial - 220) {
      seriaisAnteriores.add(e.orcamentoSerial);
    }
  });
  const anteriores = Array.from(seriaisAnteriores)
    .sort(function (a, b) { return b - a; })
    .slice(0, 6);
  const temHistorico = anteriores.length > 0;

  function chaveItem(e) {
    const base = normalizarTextoPlanejamento(
      descricaoBasePlanejamento(e.descricao, e.obs)
    );
    const categoria = normalizarTextoPlanejamento(e.categoria);
    const sinal = (Number(e.valor) || 0) >= 0 ? '+' : '-';
    return base + '|' + categoria + '|' + sinal;
  }

  // Evidência histórica por chave: em quantos orçamentos anteriores a
  // chave apareceu e com quais valores.
  const historico = new Map();
  list.forEach(function (e) {
    if (anteriores.indexOf(e.orcamentoSerial) === -1) return;
    const chave = chaveItem(e);
    let reg = historico.get(chave);
    if (!reg) {
      reg = { orcamentos: new Set(), valores: [] };
      historico.set(chave, reg);
    }
    reg.orcamentos.add(e.orcamentoSerial);
    reg.valores.push(Math.abs(Number(e.valor) || 0));
  });

  // O que já existe no mês alvo (previsão ou lançamento): anti-duplicado.
  const existentesAlvo = new Map();
  list.forEach(function (e) {
    if (e.orcamentoSerial !== alvoSerial) return;
    existentesAlvo.set(chaveItem(e), e);
  });

  // --- candidatos do mês de origem, agrupados por chave --------------------
  const grupos = new Map();
  list.forEach(function (e) {
    if (e.orcamentoSerial !== origemSerial) return;
    const chave = chaveItem(e);
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave).push(e);
  });

  const itens = [];
  const duvidosos = [];
  const jaExistentes = [];
  const ignorados = [];

  grupos.forEach(function (grupo, chave) {
    // Representante: o lançamento mais recente do grupo no mês de origem.
    const ordenado = grupo.slice().sort(function (a, b) {
      return (b.rowIndex || 0) - (a.rowIndex || 0);
    });
    const e = ordenado[0];
    const valor = round2(Number(e.valor) || 0);
    const categoria = String(e.categoria || '').trim();
    const tipoCategoria = tipoPorCategoria.get(normalizarTextoPlanejamento(categoria)) || '';
    const descricaoOriginal = String(e.descricao || '').trim();
    const parcela = detectarParcela(descricaoOriginal, e.obs);
    const reg = historico.get(chave);
    const ocorrenciasAnteriores = reg ? reg.orcamentos.size : 0;

    function registrarIgnorado(motivo) {
      ignorados.push({
        descricao: descricaoOriginal,
        categoria: categoria,
        tipoCategoria: tipoCategoria,
        valor: valor,
        motivo: motivo
      });
    }

    if (e.isTransferencia || tipoCategoria === 'TRANSFERÊNCIA' ||
        tipoCategoria === 'TRANSFERENCIA' || tipoCategoria === 'SALDO') {
      registrarIgnorado('transferencia-ou-saldo');
      return;
    }
    if (valor === 0) {
      // Receita zerada de propósito não é dinheiro disponível; despesa
      // zerada também não vira previsão.
      registrarIgnorado('valor-zerado');
      return;
    }
    if (parcela && parcela.atual >= parcela.total) {
      registrarIgnorado('parcela-final');
      return;
    }
    if (!parcela && grupo.length > 1) {
      // Repetido várias vezes no mesmo mês = consumo variável, não conta
      // fixa. (Parcela é exceção: compras parceladas distintas coexistem,
      // mas aqui o grupo é a mesma base+categoria — fica a mais recente.)
      registrarIgnorado('repetido-no-mes');
      return;
    }

    const descricao = parcela
      ? avancarDescricaoParcela(descricaoOriginal, e.obs, parcela)
      : descricaoOriginal;

    const item = {
      data: '',
      conta: '',
      valor: valor,
      descricao: descricao,
      categoria: categoria,
      orcamento: alvoLabel,
      obs: 'Previsão planejada a partir do orçamento ' + formatDateLabel(origemCivil),
      tipoCategoria: tipoCategoria,
      motivo: parcela ? 'parcela' : 'recorrente',
      parcela: parcela
        ? { atual: parcela.atual, total: parcela.total, proxima: parcela.atual + 1 }
        : null,
      ocorrenciasAnteriores: ocorrenciasAnteriores
    };

    // Anti-duplicado: já existe no mês alvo com a mesma base+categoria.
    if (existentesAlvo.has(chave)) {
      const existente = existentesAlvo.get(chave);
      jaExistentes.push({
        descricao: String(existente.descricao || '').trim(),
        categoria: categoria,
        tipoCategoria: tipoCategoria,
        valor: round2(Number(existente.valor) || 0),
        orcamento: alvoLabel,
        isFuturo: !!existente.isFuturo,
        motivo: 'ja-existe-no-mes-alvo'
      });
      return;
    }

    if (parcela) {
      itens.push(item);
      return;
    }

    if (tipoCategoria === 'RENDA' || tipoCategoria === 'PRECISO') {
      if (ocorrenciasAnteriores >= 1) {
        itens.push(item);
      } else if (!temHistorico) {
        item.motivo = 'sem-historico';
        duvidosos.push(item);
      } else {
        registrarIgnorado('sem-recorrencia');
      }
      return;
    }

    if (tipoCategoria === 'QUERO') {
      const valores = reg ? reg.valores : [];
      const estavel = valores.length > 0 && valores.every(function (v) {
        const base = Math.max(Math.abs(valor), 0.01);
        return Math.abs(v - Math.abs(valor)) / base <= 0.15;
      });
      if (ocorrenciasAnteriores >= 2 && estavel) {
        item.motivo = 'quero-comprometido';
        itens.push(item);
      } else if (ocorrenciasAnteriores >= 2) {
        item.motivo = 'quero-valor-instavel';
        duvidosos.push(item);
      } else {
        registrarIgnorado('quero-dia-a-dia');
      }
      return;
    }

    // Categoria sem tipo conhecido: não chuta — pergunta na conversa.
    item.motivo = 'categoria-sem-tipo';
    duvidosos.push(item);
  });

  function ordenarItens(a, b) {
    if ((a.valor > 0) !== (b.valor > 0)) return a.valor > 0 ? -1 : 1;
    return Math.abs(b.valor) - Math.abs(a.valor);
  }
  itens.sort(ordenarItens);
  duvidosos.sort(ordenarItens);
  jaExistentes.sort(ordenarItens);

  const avisos = [];
  if (!temHistorico) {
    avisos.push('Sem orçamentos anteriores para confirmar recorrência: itens sem parcela foram para duvidosos.');
  }
  if (jaExistentes.length > 0) {
    avisos.push(jaExistentes.length + ' item(ns) já existiam no mês alvo e não foram duplicados.');
  }
  if (itens.length === 0 && duvidosos.length === 0) {
    avisos.push('Nenhum recorrente encontrado no orçamento de origem.');
  }

  return {
    orcamentoOrigem: {
      label: formatDateLabel(origemCivil),
      input: formatDateInput(origemCivil),
      serial: origemSerial
    },
    orcamentoAlvo: {
      label: alvoLabel,
      input: formatDateInput(alvoCivil),
      serial: alvoSerial
    },
    itens: itens,
    duvidosos: duvidosos,
    jaExistentes: jaExistentes,
    ignorados: ignorados,
    resumo: resumirPlanejamento(itens),
    resumoDuvidosos: resumirPlanejamento(duvidosos),
    resumoComExistentes: resumirPlanejamento(itens.concat(jaExistentes)),
    avisos: avisos
  };
}

// ============================================================================
// Helpers internos
// ============================================================================

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Converte o valor da coluna C em número.
 * Aceita número, "12.5" e "12,50" (vírgula decimal). Vazio/inválido => 0.
 */
function parseValor(raw) {
  if (raw === undefined || raw === null || raw === '') return 0;
  if (typeof raw === 'number') return isFinite(raw) ? raw : 0;
  if (typeof raw !== 'string') return 0;

  let text = raw.trim();
  if (!text) return 0;
  if (text.indexOf(',') !== -1 && text.indexOf('.') === -1) {
    text = text.replace(',', '.');
  }
  const num = Number(text);
  return isFinite(num) ? num : 0;
}

function round2(n) {
  return Number((Number(n) || 0).toFixed(2));
}

/**
 * Comparação de texto que aproxima o `localeCompare` do frontend
 * (ordena ignorando caixa; empate desempata pelo texto original).
 */
function compareText(a, b) {
  const la = String(a).toLowerCase();
  const lb = String(b).toLowerCase();
  if (la < lb) return -1;
  if (la > lb) return 1;
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function compareConta(a, b) {
  return compareText(a.conta, b.conta);
}

module.exports = {
  // datas
  excelSerialToCivil: excelSerialToCivil,
  civilToExcelSerial: civilToExcelSerial,
  civilToExcelSerialDia: civilToExcelSerialDia,
  formatDateLabel: formatDateLabel,
  formatDateTimeLabel: formatDateTimeLabel,
  formatDateInput: formatDateInput,
  formatDateTimeInput: formatDateTimeInput,
  parseDateValue: parseDateValue,
  normalizeWriteDate: normalizeWriteDate,
  civilToday: civilToday,

  // entradas
  isBlankRow: isBlankRow,
  normalizeRows: normalizeRows,
  serializeEntry: serializeEntry,

  // filtros
  filterByPeriod: filterByPeriod,
  searchEntries: searchEntries,
  filterByType: filterByType,
  applyFilters: applyFilters,
  filterByInterval: filterByInterval,
  intervalSerials: intervalSerials,
  intervalCivil: intervalCivil,
  parseOrcamentoFiltro: parseOrcamentoFiltro,

  // ordenação
  sortEntries: sortEntries,

  // agregações
  aggregateByBudget: aggregateByBudget,
  aggregateByAccount: aggregateByAccount,
  aggregateByCategory: aggregateByCategory,
  summarize: summarize,
  semTransferencias: semTransferencias,

  // opções e detalhes
  buildMeta: buildMeta,
  buildActiveFilters: buildActiveFilters,
  formatIsoDateLabel: formatIsoDateLabel,
  resolveProximoOrcamento: resolveProximoOrcamento,
  resolveOrcamentoMesAtual: resolveOrcamentoMesAtual,
  buildDetails: buildDetails,

  // contexto pro agente de IA (n8n)
  buildAgentContext: buildAgentContext,

  // planejamento do próximo mês (rascunho pro agente)
  buildPlanejamentoProximoMes: buildPlanejamentoProximoMes,
  detectarParcela: detectarParcela,
  descricaoBasePlanejamento: descricaoBasePlanejamento
};
