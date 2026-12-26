/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook do planejamento do próximo mês (rascunho de previsões pro agente).
 * Endpoint: GET /planejamento-proximo-mes
 *
 * Monta, a partir dos recorrentes do orçamento de origem, o RASCUNHO de
 * previsões do próximo orçamento: receitas/despesas recorrentes, parcelas
 * avançadas (9/12 -> 10/12; parcela final não repete), QUERO só o
 * comprometido, sem duplicar o que já existe no mês alvo.
 *
 * É SÓ LEITURA: nada é gravado aqui. O fluxo é o do agente no chat — ele
 * apresenta o rascunho, o usuário aprova na conversa e só então o agente
 * grava item a item via POST /append-entry (sem data e sem conta). Nenhum
 * token fica guardado pra rodar sozinho depois.
 *
 * Query params (todos opcionais):
 *   - orcamentoOrigem  data-chave de origem ("31/12/2026" ou "2026-12-31";
 *                      default: data-chave mais recente que já começou)
 *   - orcamentoAlvo    data-chave alvo (default: origem + 1 mês, mesmo dia
 *                      com clamp no fim do mês)
 *   - hoje             "YYYY-MM-DD" dia local do cliente
 *   - fresh            '1' ignora o cache do servidor
 *
 * Resposta: { success, orcamentoOrigem, orcamentoAlvo, itens[], duvidosos[],
 *             jaExistentes[], ignorados[], resumo, resumoDuvidosos,
 *             resumoComExistentes, avisos[] }
 * Cada item já vem no formato do append-entry (data/conta vazios, valor,
 * descricao, categoria, orcamento do mês alvo, obs) + tipoCategoria,
 * motivo, parcela e ocorrenciasAnteriores pra explicar o rascunho.
 *
 * A regra mora em `_lancamentos-domain.js` (buildPlanejamentoProximoMes),
 * JS puro e testado fora do PocketBase.
 */

routerAdd('GET', '/planejamento-proximo-mes', (c) => {
  try {
    const gsheets = require(`${__hooks}/_google-sheets-helper.js`);
    const domain = require(`${__hooks}/_lancamentos-domain.js`);

    const auth = c.auth;
    if (!auth || !auth.id) {
      return c.json(401, { error: 'Usuário não autenticado' });
    }

    const query = c.requestInfo().query || {};
    const fresh = query.fresh === '1' || query.fresh === 'true';

    const googleInfo = gsheets.getGoogleInfo(auth.id);
    if (!googleInfo) {
      return c.json(404, { error: 'Informações do Google não encontradas. Execute a autorização OAuth.' });
    }

    const sheet = gsheets.getLancamentosRows(googleInfo, { fresh: fresh });
    if (!sheet.ok) {
      console.log('[planejamento-proximo-mes] Falha ao buscar:', sheet.status, sheet.error);
      const status = sheet.status >= 400 && sheet.status < 600 ? sheet.status : 500;
      return c.json(status, { error: 'Erro ao buscar dados da planilha' });
    }

    // Tipos de categoria (RENDA/PRECISO/QUERO) vêm da aba Categorias.
    const catResult = gsheets.getCategoriasCompletas(googleInfo, { fresh: fresh });
    const categoriasCompletas = catResult.ok ? catResult.categorias : [];

    const allEntries = domain.normalizeRows(sheet.rows);
    const rascunho = domain.buildPlanejamentoProximoMes(allEntries, categoriasCompletas, {
      orcamentoOrigem: query.orcamentoOrigem ? String(query.orcamentoOrigem) : '',
      orcamentoAlvo: query.orcamentoAlvo ? String(query.orcamentoAlvo) : '',
      hoje: query.hoje ? String(query.hoje) : ''
    });

    return c.json(200, Object.assign({ success: true }, rascunho));
  } catch (e) {
    console.log('[planejamento-proximo-mes] EXCEÇÃO não tratada:', e && e.message, e && e.stack);
    return c.json(500, { error: 'Erro interno do servidor', detail: e && e.message });
  }
}, $apis.requireAuth());
