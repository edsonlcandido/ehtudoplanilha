/**
 * Saldo inicial de uma conta.
 *
 * O saldo inicial NÃO é um campo do registro de contas: ele é um LANÇAMENTO
 * na planilha (categoria `Saldo`, tipo `SALDO` na aba `Categorias`).
 *
 * Usado em dois lugares:
 *   - criação de conta em `dashboard/contas.html` (só na CRIAÇÃO);
 *   - passo 3 do onboarding (`onboarding.html`).
 *
 * ⚠️ NÃO confundir com o "Ajuste de Saldo" (`balance-adjust-modal.ts`): ele
 * ajusta uma conta que JÁ EXISTE e grava a categoria "Outras". O "Saldo" é
 * só o valor inicial — e, no cartão, compõe a fatura do ciclo em que foi
 * datado.
 */

import { SheetsService } from './sheets';
import lancamentosService, { hojeLocal, primeiroDiaDoMes } from './lancamentos';

/** Categoria do lançamento de saldo inicial (nome canônico na aba Categorias). */
export const CATEGORIA_SALDO_INICIAL = 'Saldo';

/** Descrição do lançamento de saldo inicial. */
export const DESCRICAO_SALDO_INICIAL = 'Saldo inicial';

/** Resultado da criação do lançamento de saldo inicial. */
export interface ResultadoSaldoInicial {
  ok: boolean;
  /** mensagem do erro (só quando `ok` é false) */
  erro?: string;
}

/**
 * Data/hora atual no formato do formulário ("YYYY-MM-DDTHH:MM") — o backend
 * normaliza pra planilha.
 */
export function formatarDataHoraAgora(): string {
  const agora = new Date();
  const pad = (n: number): string => String(n).padStart(2, '0');

  return `${agora.getFullYear()}-${pad(agora.getMonth() + 1)}-${pad(agora.getDate())}T${pad(agora.getHours())}:${pad(agora.getMinutes())}`;
}

/**
 * Data-chave (orçamento) do lançamento de saldo inicial.
 *
 * A REGRA é do backend (`meta.orcamentoMesAtual`): a data-chave que já existe
 * no mês corrente; se não houver, o primeiro dia do mês. O `hoje` enviado é o
 * dia LOCAL do cliente. Se a consulta falhar, cai no primeiro dia do mês.
 */
export async function resolverOrcamentoMesAtual(): Promise<string> {
  try {
    const data = await lancamentosService.fetchDashboardData(hojeLocal());
    return data.meta?.orcamentoMesAtual || primeiroDiaDoMes();
  } catch (error) {
    console.warn('[SaldoInicial] Não foi possível resolver a data-chave do mês; usando o dia 1.', error);
    return primeiroDiaDoMes();
  }
}

/**
 * Cria o lançamento de SALDO INICIAL de uma conta.
 *
 * Não lança erro: devolve `{ ok, erro }` pra quem chamou decidir como avisar
 * (toast na tela de contas, mensagem inline no onboarding).
 */
export async function criarLancamentoSaldoInicial(
  conta: string,
  valor: number
): Promise<ResultadoSaldoInicial> {
  try {
    await SheetsService.appendEntry({
      data: formatarDataHoraAgora(),
      conta,
      valor,
      descricao: DESCRICAO_SALDO_INICIAL,
      categoria: CATEGORIA_SALDO_INICIAL,
      orcamento: await resolverOrcamentoMesAtual()
    });

    return { ok: true };
  } catch (error: unknown) {
    const mensagem = error instanceof Error ? error.message : 'Erro desconhecido';
    console.error('[SaldoInicial] Erro ao lançar o saldo inicial:', error);
    return { ok: false, erro: mensagem };
  }
}
