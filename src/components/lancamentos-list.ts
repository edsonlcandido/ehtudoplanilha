/**
 * Componente de Lista de Lançamentos
 * Renderiza a visualização de lançamentos em formato tabela (desktop) e
 * cards (mobile), no visual dos componentes do PWA
 * (pwa/src/components/lancamentos/EntryList.vue).
 *
 * Os rótulos de data/orçamento já vêm prontos do backend (`dataLabel`,
 * `orcamentoLabel`) — aqui não existe nenhuma conversão.
 */

import type { SheetEntry } from '../types';

const currencyFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL'
});

function formatCurrency(value: number): string {
  return currencyFormatter.format(value);
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/** Selos em pílula (Futuro / Transferência), como nos chips do card do PWA */
function renderBadges(entry: SheetEntry): string {
  const badges: string[] = [];
  if (entry.isFuturo) {
    badges.push('<span class="lancamentos__badge lancamentos__badge--futuro">Futuro</span>');
  }
  if (entry.isTransferencia) {
    badges.push('<span class="lancamentos__badge lancamentos__badge--transferencia">Transferência</span>');
  }
  if (badges.length === 0) return '';
  return `<div class="lancamentos__badges">${badges.join('')}</div>`;
}

/** Botões de ação (ícones) para a linha da tabela desktop */
function renderActions(entry: SheetEntry): string {
  return `
    <button type="button" class="lancamentos__action" onclick="window.editEntry(${entry.rowIndex})" title="Editar" aria-label="Editar lançamento ${entry.rowIndex}">✏️</button>
    <button type="button" class="lancamentos__action" onclick="window.copyEntry(${entry.rowIndex})" title="Copiar" aria-label="Copiar lançamento ${entry.rowIndex}">📑</button>
    <button type="button" class="lancamentos__action lancamentos__action--danger" onclick="window.deleteEntry(${entry.rowIndex})" title="Excluir" aria-label="Excluir lançamento ${entry.rowIndex}">🗑️</button>
  `;
}

/**
 * Botão tracejado estilo card de novo lançamento (acima da tabela/lista,
 * mesmo padrão das páginas de contas e categorias). Abre o modal de
 * receita/despesa; o FAB com as 4 opções continua como está.
 */
function renderAddCard(): string {
  return `
    <button type="button" class="lancamentos__add-card" onclick="window.newEntry()" title="Novo lançamento">
      <span class="lancamentos__add-card-icon">➕</span>
      <span>Novo Lançamento</span>
    </button>
  `;
}

function renderEmpty(): string {
  return `
    <div class="lancamentos__empty">
      <div class="lancamentos__empty-icon">📋</div>
      <p class="lancamentos__empty-text">Nenhum lançamento encontrado</p>
      <p>Ajuste os filtros ou use o botão "➕ Novo Lançamento" acima para adicionar um lançamento.</p>
    </div>
  `;
}

/**
 * Renderiza tabela de lançamentos (Desktop)
 * Colunas: # | Data | Descrição | Conta | Categoria | Orçamento | Valor | Ações
 */
function renderTable(entries: SheetEntry[]): string {
  const rows = entries.map(entry => {
    const valorClass = entry.valor < 0
      ? 'lancamentos__table-cell--expense'
      : 'lancamentos__table-cell--income';
    const obs = entry.obs
      ? `<div class="lancamentos__table-obs">${escapeHtml(entry.obs)}</div>`
      : '';

    return `
      <div class="lancamentos__table-row">
        <div class="lancamentos__table-cell lancamentos__table-cell--row">${entry.rowIndex || '-'}</div>
        <div class="lancamentos__table-cell lancamentos__table-cell--date">${escapeHtml(entry.dataLabel || 'Sem data')}</div>
        <div class="lancamentos__table-cell lancamentos__table-cell--description">
          <div class="lancamentos__table-description">${escapeHtml(entry.descricao || 'Sem descrição')}</div>
          ${renderBadges(entry)}
          ${obs}
        </div>
        <div class="lancamentos__table-cell">${entry.conta ? `🏦 ${escapeHtml(entry.conta)}` : '—'}</div>
        <div class="lancamentos__table-cell">${entry.categoria ? `🏷️ ${escapeHtml(entry.categoria)}` : '—'}</div>
        <div class="lancamentos__table-cell lancamentos__table-cell--date">${escapeHtml(entry.orcamentoLabel || '—')}</div>
        <div class="lancamentos__table-cell lancamentos__table-cell--number ${valorClass}">${formatCurrency(entry.valor)}</div>
        <div class="lancamentos__table-cell lancamentos__table-cell--actions">${renderActions(entry)}</div>
      </div>
    `;
  }).join('');

  return `
    <div class="lancamentos__table">
      <div class="lancamentos__table-header">
        <div class="lancamentos__table-row">
          <div class="lancamentos__table-cell lancamentos__table-cell--header">#</div>
          <div class="lancamentos__table-cell lancamentos__table-cell--header">Data</div>
          <div class="lancamentos__table-cell lancamentos__table-cell--header">Descrição</div>
          <div class="lancamentos__table-cell lancamentos__table-cell--header">Conta</div>
          <div class="lancamentos__table-cell lancamentos__table-cell--header">Categoria</div>
          <div class="lancamentos__table-cell lancamentos__table-cell--header">Orçamento</div>
          <div class="lancamentos__table-cell lancamentos__table-cell--header lancamentos__table-cell--number">Valor</div>
          <div class="lancamentos__table-cell lancamentos__table-cell--header lancamentos__table-cell--actions">Ações</div>
        </div>
      </div>
      ${rows}
    </div>
  `;
}

/**
 * Renderiza lista de lançamentos (Mobile): card do PWA (EntryList.vue) —
 * data + valor no topo, descrição, chips, obs e ações embaixo.
 * O número da linha (#) fica junto da data, como na tabela.
 */
function renderList(entries: SheetEntry[]): string {
  const items = entries.map(entry => {
    const valorClass = entry.valor < 0
      ? 'lancamentos__item-value--expense'
      : 'lancamentos__item-value--income';
    const chips: string[] = [];
    if (entry.conta) chips.push(`<span class="lancamentos__chip">🏦 ${escapeHtml(entry.conta)}</span>`);
    if (entry.categoria) chips.push(`<span class="lancamentos__chip">🏷️ ${escapeHtml(entry.categoria)}</span>`);
    chips.push(`<span class="lancamentos__chip">📅 ${escapeHtml(entry.orcamentoLabel || 'Sem orçamento')}</span>`);
    if (entry.isFuturo) chips.push('<span class="lancamentos__chip lancamentos__chip--futuro">Futuro</span>');
    if (entry.isTransferencia) chips.push('<span class="lancamentos__chip lancamentos__chip--transferencia">Transferência</span>');
    const obs = entry.obs
      ? `<p class="lancamentos__item-obs">${escapeHtml(entry.obs)}</p>`
      : '';

    return `
      <div class="lancamentos__item">
        <div class="lancamentos__item-top">
          <span class="lancamentos__item-date"><span class="lancamentos__item-row">#${entry.rowIndex || '-'}</span> · ${escapeHtml(entry.dataLabel || 'Sem data')}</span>
          <span class="lancamentos__item-value ${valorClass}">${formatCurrency(entry.valor)}</span>
        </div>
        <p class="lancamentos__item-description">${escapeHtml(entry.descricao || 'Sem descrição')}</p>
        <div class="lancamentos__item-chips">${chips.join('')}</div>
        ${obs}
        <div class="lancamentos__item-actions">
          <button type="button" class="lancamentos__item-action" onclick="window.editEntry(${entry.rowIndex})" title="Editar">✏️ Editar</button>
          <button type="button" class="lancamentos__item-action" onclick="window.copyEntry(${entry.rowIndex})" title="Copiar">📑 Copiar</button>
          <button type="button" class="lancamentos__item-action lancamentos__item-action--danger" onclick="window.deleteEntry(${entry.rowIndex})" title="Excluir">🗑️ Excluir</button>
        </div>
      </div>
    `;
  }).join('');

  return `
    <div class="lancamentos__list">
      ${items}
    </div>
  `;
}

/** Renderiza visualização completa (botão card + tabela desktop + cards mobile) */
export function renderEntries(entries: SheetEntry[]): string {
  if (entries.length === 0) {
    return `
      ${renderAddCard()}
      ${renderEmpty()}
    `;
  }

  return `
    ${renderAddCard()}
    ${renderTable(entries)}
    ${renderList(entries)}
  `;
}
