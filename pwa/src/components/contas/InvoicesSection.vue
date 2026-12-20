<script setup lang="ts">
/**
 * Faturas dos cartões de crédito (PRD-014, Fase 2).
 *
 * A fatura NÃO existe na planilha: ela é DERIVADA no backend a partir dos
 * lançamentos + do registro de contas (dia de fechamento do cartão). Aqui a
 * tela só renderiza o que o backend devolveu.
 *
 * ⚠️ O TÍTULO usa o VENCIMENTO (é como o usuário pensa: "a fatura de
 * dezembro") e a linha de baixo mostra o FECHAMENTO (que é a identidade real
 * da fatura no app) — mesma regra do app web.
 */
import type { CardInvoice, Fatura, FaturaStatus } from '../../types/contas'
import { formatarMoeda } from '../../utils/format'

defineProps<{
  faturas: CardInvoice[]
  /** erro da carga (a seção mostra o aviso em vez de sumir) */
  erro: string | null
  /** contas que existem nos lançamentos mas NÃO estão no registro */
  contasSemRegistro: string[]
}>()

const emit = defineEmits<{
  (e: 'pay', payload: { conta: string; fatura: Fatura }): void
  (e: 'edit-cartao', conta: string): void
}>()

/** Rótulo e classe de cada status (o status é decidido pelo BACKEND). */
const STATUS: Record<FaturaStatus, { rotulo: string; classe: string }> = {
  aberta: { rotulo: 'Em aberto', classe: 'fatura__badge--aberta' },
  aguardando: { rotulo: 'Aguardando vencimento', classe: 'fatura__badge--aguardando' },
  vencida: { rotulo: 'Vencida', classe: 'fatura__badge--vencida' },
  paga: { rotulo: 'Paga', classe: 'fatura__badge--paga' },
}

/** "fecha dia 10 • vence dia 20 • limite R$ 1.000,00" (só o que existir). */
const metaCartao = (cartao: CardInvoice): string => {
  const partes: string[] = []

  if (cartao.diaFechamento) partes.push(`fecha dia ${cartao.diaFechamento}`)
  if (cartao.diaVencimento) partes.push(`vence dia ${cartao.diaVencimento}`)
  if (cartao.limite > 0) partes.push(`limite ${formatarMoeda(cartao.limite)}`)

  return partes.join(' • ')
}

/** Linha de valores da fatura: total / pago / falta. */
const valoresFatura = (fatura: Fatura): string => {
  const valores: string[] = [`Total ${formatarMoeda(fatura.total)}`]

  if (fatura.pago > 0.009) valores.push(`pago ${formatarMoeda(fatura.pago)}`)
  if (fatura.pago > 0.009 || (fatura.adiantamento && fatura.adiantamento > 0.009)) {
    valores.push(`falta ${formatarMoeda(fatura.restante)}`)
  }

  return valores.join(' • ')
}
</script>

<template>
  <section class="faturas">
    <h3 class="faturas__title">Faturas dos cartões</h3>

    <!-- Erro na carga: mostra o aviso em vez de esconder a seção -->
    <div v-if="erro" class="faturas__erro">⚠️ {{ erro }}</div>

    <template v-else>
      <!-- Contas que aparecem nos lançamentos mas não estão no registro -->
      <div v-if="contasSemRegistro.length > 0" class="faturas__aviso">
        <strong>⚠️ Contas fora do registro:</strong>
        {{ contasSemRegistro.slice(0, 10).join(', ')
        }}{{ contasSemRegistro.length > 10 ? ` e mais ${contasSemRegistro.length - 10}` : '' }}.
        Se alguma delas for um cartão de crédito, cadastre com o
        <strong>mesmo nome</strong> usado nos lançamentos — senão as compras não
        entram em nenhuma fatura.
      </div>

      <div v-for="cartao in faturas" :key="cartao.conta" class="cartao">
        <div class="cartao__topo">
          <div class="cartao__nome">💳 {{ cartao.conta }}</div>
          <div v-if="metaCartao(cartao)" class="cartao__meta">{{ metaCartao(cartao) }}</div>
        </div>

        <!-- Cartão sem dia de fechamento: não dá pra fechar fatura -->
        <div v-if="cartao.semFechamento" class="cartao__sem-fechamento">
          <span>
            ⚠️ Falta o <strong>dia de fechamento</strong> — sem ele o app não sabe
            em qual fatura cada compra cai.
          </span>
          <button type="button" class="cartao__editar" @click="emit('edit-cartao', cartao.conta)">
            Editar cartão
          </button>
        </div>

        <template v-else>
          <div class="cartao__resumo">
            <div class="cartao__em-aberto">
              <span class="cartao__em-aberto-label">Em aberto</span>
              <span class="cartao__em-aberto-valor">{{ formatarMoeda(cartao.totalEmAberto) }}</span>
            </div>
            <div class="cartao__resumo-meta">
              {{ cartao.qtdEmAberto }}
              {{ cartao.qtdEmAberto === 1 ? 'fatura em aberto' : 'faturas em aberto' }}
              <template v-if="cartao.limiteDisponivel !== null">
                • limite disponível {{ formatarMoeda(cartao.limiteDisponivel) }}
              </template>
              <template v-if="cartao.pagamentoExtra > 0">
                • crédito de {{ formatarMoeda(cartao.pagamentoExtra) }}
              </template>
            </div>
          </div>

          <div class="cartao__faturas">
            <div v-if="cartao.faturas.length === 0" class="cartao__vazio">
              Nenhuma compra neste cartão ainda.
            </div>

            <article
              v-for="fatura in cartao.faturas"
              :key="fatura.fechamento"
              class="fatura"
              :class="`fatura--${fatura.status}`"
            >
              <div class="fatura__titulo">
                Fatura {{ fatura.vencimentoLabel || fatura.fechamentoLabel }}
                <span class="fatura__badge" :class="STATUS[fatura.status].classe">
                  {{ STATUS[fatura.status].rotulo }}
                </span>
              </div>

              <div class="fatura__valores">{{ valoresFatura(fatura) }}</div>

              <div v-if="fatura.vencimentoLabel" class="fatura__fechamento">
                Fechamento {{ fatura.fechamentoLabel }}
              </div>

              <div v-if="fatura.adiantamento && fatura.adiantamento > 0.009" class="fatura__adiantamento">
                Adiantamento de {{ formatarMoeda(fatura.adiantamento) }} (pago antes do fechamento)
              </div>

              <div v-if="fatura.credito && fatura.credito > 0" class="fatura__credito">
                Crédito de {{ formatarMoeda(fatura.credito) }}
              </div>

              <details v-if="fatura.itens && fatura.itens.length > 0" class="fatura__detalhes">
                <summary>
                  {{ fatura.count }} {{ fatura.count === 1 ? 'compra' : 'compras' }} nesta fatura
                </summary>
                <ul class="fatura__compras">
                  <li v-for="item in fatura.itens" :key="item.rowIndex" class="fatura__compra">
                    <span class="fatura__compra-data">{{ item.data || '' }}</span>
                    <span class="fatura__compra-desc">{{ item.descricao || item.categoria || '' }}</span>
                    <span class="fatura__compra-valor">{{ formatarMoeda(Math.abs(item.valor)) }}</span>
                  </li>
                </ul>
              </details>

              <button
                v-if="fatura.restante > 0.009"
                type="button"
                class="fatura__pagar"
                @click="emit('pay', { conta: cartao.conta, fatura })"
              >
                💳 Pagar fatura
              </button>
            </article>
          </div>
        </template>
      </div>
    </template>
  </section>
</template>

<style scoped>
.faturas {
  margin-top: 1.5rem;
}

.faturas__title {
  font-size: 1.05rem;
  margin: 0 0 0.75rem 0;
}

.faturas__erro {
  background: rgba(239, 68, 68, 0.1);
  border: 1px solid rgba(239, 68, 68, 0.3);
  color: #b91c1c;
  border-radius: 6px;
  padding: 0.7rem 0.9rem;
  font-size: 0.85rem;
}

.faturas__aviso {
  background: rgba(245, 158, 11, 0.1);
  border-left: 3px solid rgba(245, 158, 11, 0.7);
  border-radius: 4px;
  padding: 0.7rem 0.9rem;
  font-size: 0.8rem;
  color: var(--color-text-dark);
  margin-bottom: 0.75rem;
}

.cartao {
  background: var(--color-card-background);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  padding: 0.9rem;
  margin-bottom: 0.75rem;
}

.cartao__topo {
  margin-bottom: 0.6rem;
}

.cartao__nome {
  font-size: 1rem;
  font-weight: 600;
  color: var(--color-text-dark);
}

.cartao__meta {
  font-size: 0.78rem;
  color: var(--color-text-light);
  margin-top: 0.15rem;
}

.cartao__sem-fechamento {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  font-size: 0.82rem;
  color: var(--color-text-dark);
  background: rgba(245, 158, 11, 0.1);
  border-left: 3px solid rgba(245, 158, 11, 0.7);
  border-radius: 4px;
  padding: 0.7rem;
}

.cartao__editar {
  align-self: flex-start;
  padding: 0.4rem 0.8rem;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: var(--color-card-background);
  color: var(--color-primary);
  font-size: 0.85rem;
  font-weight: 500;
}

.cartao__resumo {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  background: var(--color-background-light);
  border-radius: 6px;
  padding: 0.65rem 0.8rem;
  margin-bottom: 0.7rem;
}

.cartao__em-aberto {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
}

.cartao__em-aberto-label {
  font-size: 0.8rem;
  color: var(--color-text-light);
}

.cartao__em-aberto-valor {
  font-size: 1.05rem;
  font-weight: 700;
  color: var(--color-text-dark);
}

.cartao__resumo-meta {
  font-size: 0.78rem;
  color: var(--color-text-light);
}

.cartao__vazio {
  font-size: 0.85rem;
  color: var(--color-text-light);
  padding: 0.5rem 0;
}

/* Fatura */
.fatura {
  border-top: 1px solid var(--color-border);
  padding: 0.7rem 0 0.2rem;
}

.fatura:first-child {
  border-top: none;
  padding-top: 0;
}

.fatura__titulo {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.4rem;
  font-size: 0.92rem;
  font-weight: 600;
  color: var(--color-text-dark);
}

.fatura__badge {
  font-size: 0.68rem;
  font-weight: 600;
  padding: 0.12rem 0.5rem;
  border-radius: 999px;
  border: 1px solid transparent;
}

.fatura__badge--aberta {
  background: rgba(59, 130, 246, 0.1);
  border-color: rgba(59, 130, 246, 0.35);
  color: var(--color-hover-blue);
}

.fatura__badge--aguardando {
  background: rgba(245, 158, 11, 0.12);
  border-color: rgba(245, 158, 11, 0.4);
  color: #b45309;
}

.fatura__badge--vencida {
  background: rgba(239, 68, 68, 0.1);
  border-color: rgba(239, 68, 68, 0.35);
  color: #b91c1c;
}

.fatura__badge--paga {
  background: rgba(16, 185, 129, 0.12);
  border-color: rgba(16, 185, 129, 0.35);
  color: #047857;
}

.fatura__valores {
  font-size: 0.82rem;
  color: var(--color-text-dark);
  margin-top: 0.25rem;
}

.fatura__fechamento {
  font-size: 0.75rem;
  color: var(--color-text-light);
}

.fatura__adiantamento,
.fatura__credito {
  font-size: 0.75rem;
  color: var(--color-text-light);
  margin-top: 0.2rem;
}

.fatura__detalhes {
  margin-top: 0.4rem;
  font-size: 0.8rem;
  color: var(--color-text-light);
}

.fatura__detalhes summary {
  cursor: pointer;
}

.fatura__compras {
  list-style: none;
  margin: 0.4rem 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}

.fatura__compra {
  display: flex;
  gap: 0.5rem;
  font-size: 0.78rem;
  color: var(--color-text-dark);
  background: var(--color-background-light);
  border-radius: 4px;
  padding: 0.35rem 0.5rem;
}

.fatura__compra-data {
  color: var(--color-text-light);
  flex-shrink: 0;
}

.fatura__compra-desc {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.fatura__compra-valor {
  font-weight: 600;
  flex-shrink: 0;
}

.fatura__pagar {
  margin-top: 0.5rem;
  padding: 0.5rem 0.9rem;
  border-radius: 6px;
  border: 1px solid var(--color-primary);
  background: var(--color-primary);
  color: #fff;
  font-size: 0.85rem;
  font-weight: 500;
}
</style>
