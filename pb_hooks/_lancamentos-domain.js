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
  buildAgentContext: buildAgentContext
};
