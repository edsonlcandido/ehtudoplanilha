/**
 * Arrasto (drag & drop) que funciona no CELULAR.
 *
 * O drag-and-drop nativo do HTML5 (`draggable="true"`) não funciona em
 * touch — no Android ele simplesmente não arrasta. Por isso o arrasto aqui é
 * feito com **Pointer Events** (mouse + toque + caneta):
 *
 * 1. `pointerdown` no botão de arrasto → começa o arrasto (com `pointercapture`);
 * 2. `pointermove` → o item arrastado acompanha o dedo (`translateY`) e o card
 *    de destino fica destacado;
 * 3. `pointerup` → a reordenação é aplicada (e só ela toca o backend).
 *
 * A lista **não** é reordenada durante o arrasto: o item só se move visualmente.
 * Assim o elemento arrastado não é destruído pelo Vue no meio da interação.
 */
import { ref } from 'vue'

export interface SortableOptions {
  /** Elementos da lista, na MESMA ordem do array reativo. */
  getItems: () => (HTMLElement | undefined)[]
  /** Chamado no fim do arrasto, quando a posição mudou. */
  onReorder: (from: number, to: number) => void
}

export function useSortable(options: SortableOptions) {
  /** Índice do item arrastado (null = nenhum arrasto em andamento). */
  const draggingIndex = ref<number | null>(null)
  /** Índice onde o item vai cair. */
  const targetIndex = ref<number | null>(null)
  /** Deslocamento vertical do item arrastado (px). */
  const offsetY = ref(0)

  let startY = 0

  /**
   * Calcula em qual posição o item arrastado vai cair.
   *
   * O centro do item arrastado (posição original + deslocamento) é comparado
   * com o centro dos demais cards: quando passa do meio de um vizinho, esse
   * vizinho vira o destino.
   */
  const computeTarget = (): number => {
    const from = draggingIndex.value
    if (from === null) return 0

    const items = options.getItems()
    const dragged = items[from]
    if (!dragged) return from

    const rect = dragged.getBoundingClientRect()
    const center = rect.top + rect.height / 2 + offsetY.value

    let target = from

    for (let i = 0; i < items.length; i++) {
      if (i === from) continue

      const item = items[i]
      if (!item) continue

      const itemRect = item.getBoundingClientRect()
      const middle = itemRect.top + itemRect.height / 2

      if (i < from && center < middle) {
        target = i
        break
      }
      if (i > from && center > middle) {
        target = i
        break
      }
    }

    return target
  }

  const onPointerMove = (event: PointerEvent) => {
    if (draggingIndex.value === null) return

    offsetY.value = event.clientY - startY
    targetIndex.value = computeTarget()
  }

  const onPointerUp = () => {
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', onPointerUp)

    const from = draggingIndex.value
    const to = targetIndex.value

    draggingIndex.value = null
    targetIndex.value = null
    offsetY.value = 0

    if (from !== null && to !== null && from !== to) {
      options.onReorder(from, to)
    }
  }

  /** Inicia o arrasto (use no `@pointerdown` do botão de arrasto). */
  const startDrag = (event: PointerEvent, index: number) => {
    // Só o botão principal do mouse (no toque não existe `button`).
    if (event.pointerType === 'mouse' && event.button !== 0) return

    const handle = event.currentTarget as HTMLElement | null

    try {
      // Prende o ponteiro no botão: o arrasto continua mesmo se o dedo sair
      // do card. Alguns navegadores lançam erro se o ponteiro não estiver
      // ativo — nesse caso seguimos sem capture.
      handle?.setPointerCapture?.(event.pointerId)
    } catch {
      /* segue sem capture */
    }

    draggingIndex.value = index
    targetIndex.value = index
    offsetY.value = 0
    startY = event.clientY

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerUp)

    // Impede a rolagem da página enquanto o dedo arrasta o card.
    event.preventDefault()
  }

  return { draggingIndex, targetIndex, offsetY, startDrag }
}
