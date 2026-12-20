<script setup lang="ts">
/**
 * Lista do registro de contas.
 *
 * Porta do card da tela do app web (`src/dashboard/contas.ts`): ícone, nome,
 * badge de tipo, dados do cartão (fecha/vence/limite) e as ações.
 *
 * ⚠️ Cartão de crédito NÃO compõe o saldo total (regra do backend) — o card
 * deixa isso explícito.
 */
import type { Conta } from '../../types/contas'
import { formatarMoeda } from '../../utils/format'

defineProps<{
  contas: Conta[]
}>()

const emit = defineEmits<{
  (e: 'edit', index: number): void
  (e: 'delete', index: number): void
}>()

/** "fecha dia 10 • vence dia 20 • limite R$ 1.000,00" (só o que existir). */
const faturaInfo = (conta: Conta): string => {
  const partes: string[] = []

  if (conta.diaFechamento) partes.push(`fecha dia ${conta.diaFechamento}`)
  if (conta.diaVencimento) partes.push(`vence dia ${conta.diaVencimento}`)
  if (conta.limite > 0) partes.push(`limite ${formatarMoeda(conta.limite)}`)

  return partes.join(' • ')
}
</script>

<template>
  <ul class="contas">
    <li
      v-for="(conta, index) in contas"
      :key="conta.conta"
      class="conta"
      :class="{ 'conta--cartao': conta.isCartao }"
    >
      <span class="conta__icon" aria-hidden="true">{{ conta.isCartao ? '💳' : '🏦' }}</span>

      <div class="conta__content">
        <span class="conta__name">{{ conta.conta }}</span>

        <span
          class="conta__badge"
          :class="conta.isCartao ? 'conta__badge--cartao' : 'conta__badge--conta'"
        >
          {{ conta.isCartao ? '💳 Cartão de crédito' : 'Conta' }}
        </span>

        <span v-if="faturaInfo(conta)" class="conta__fatura">🧾 {{ faturaInfo(conta) }}</span>
        <span v-if="conta.isCartao" class="conta__note">Fora da soma do saldo total</span>
      </div>

      <div class="conta__actions">
        <button
          type="button"
          class="conta__action"
          aria-label="Editar conta"
          title="Editar conta"
          @click="emit('edit', index)"
        >
          ✏️
        </button>
        <button
          type="button"
          class="conta__action conta__action--delete"
          aria-label="Excluir conta"
          title="Excluir conta"
          @click="emit('delete', index)"
        >
          🗑️
        </button>
      </div>
    </li>
  </ul>
</template>

<style scoped>
.contas {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.conta {
  display: flex;
  align-items: flex-start;
  gap: 0.7rem;
  background: var(--color-card-background);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  padding: 0.75rem;
}

.conta--cartao {
  border-left: 3px solid var(--color-primary);
}

.conta__icon {
  font-size: 1.35rem;
  line-height: 1.2;
  flex-shrink: 0;
}

.conta__content {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  flex: 1;
  min-width: 0;
}

.conta__name {
  font-size: 0.98rem;
  font-weight: 600;
  color: var(--color-text-dark);
  overflow-wrap: anywhere;
}

.conta__badge {
  align-self: flex-start;
  font-size: 0.7rem;
  font-weight: 600;
  padding: 0.15rem 0.5rem;
  border-radius: 999px;
  border: 1px solid transparent;
}

.conta__badge--conta {
  background: var(--color-background-light);
  border-color: var(--color-border);
  color: var(--color-text-light);
}

.conta__badge--cartao {
  background: rgba(59, 130, 246, 0.1);
  border-color: rgba(59, 130, 246, 0.35);
  color: var(--color-hover-blue);
}

.conta__fatura {
  font-size: 0.78rem;
  color: var(--color-text-light);
}

.conta__note {
  font-size: 0.75rem;
  color: var(--color-text-light);
  font-style: italic;
}

.conta__actions {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  flex-shrink: 0;
}

.conta__action {
  font-size: 1rem;
  line-height: 1;
  padding: 0.45rem;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: var(--color-card-background);
}

.conta__action--delete {
  color: var(--color-accent);
}
</style>
