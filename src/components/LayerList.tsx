import { useCallback, useEffect, useRef, useState } from 'react'
import type { SignatureElement } from '../App'
import { useLanguage } from '../i18n'
import { canMove, type LayerMove } from '../utils/layers'
import { showNumber } from '../utils/numbering'
import { DEFAULT_RECT_COLOR, DEFAULT_TEXT_COLOR } from '../utils/constants'

interface Props {
  elements: SignatureElement[]
  selectedElementId: string | null
  onSelectElement: (id: string) => void
  onRemoveElement: (id: string) => void
  onMoveLayer: (id: string, move: LayerMove) => void
  // `index` counts from the bottom of the element's page (0 = underneath).
  onMoveToStackIndex: (id: string, index: number) => void
}

interface Drag {
  id: string
  page: number
  pointerId: number
  // Insertion slot among the page's other rows, in display order (0 = top).
  slot: number | null
}

// The added elements as layers, the way drawing tools show them: grouped by
// page, topmost first. Rows can be dragged by their handle (pointer events,
// so mouse and touch alike) or nudged with the arrows; clicking a row selects
// its element, the way back to one hidden under others.
export function LayerList({ elements, selectedElementId, onSelectElement, onRemoveElement, onMoveLayer, onMoveToStackIndex }: Props) {
  const { t } = useLanguage()
  const listRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)

  // "Peek": while a row is hovered (or for a moment after it is tapped, touch
  // having no hover), its element is shown above the others and outlined, see
  // [data-peek] in index.css. Only the DOM node's attribute changes.
  const peekTimer = useRef<number | undefined>(undefined)
  const peek = useCallback((id: string | null, ms?: number) => {
    window.clearTimeout(peekTimer.current)
    document.querySelectorAll('[data-peek]').forEach(n => n.removeAttribute('data-peek'))
    if (!id) return
    document.querySelector(`[data-element-id="${id}"]`)?.setAttribute('data-peek', '')
    if (ms) peekTimer.current = window.setTimeout(() => peek(null), ms)
  }, [])
  useEffect(() => () => peek(null), [peek])

  const pages = [...new Set(elements.map(el => el.page))].sort((a, b) => a - b)
  // Array order is bottom to top; the list shows the top first.
  const stackOf = (page: number) => elements.filter(el => el.page === page).reverse()

  const label = (el: SignatureElement) => {
    const name = el.type === 'signature' ? t('layer.signature')
      : el.type === 'drawing' ? t('layer.drawing')
      : el.type === 'rect' ? t(el.highlight ? 'layer.highlight' : 'layer.rect')
      : el.type === 'check' ? '✓'
      : el.type === 'cross' ? '✗'
      : el.content
    return showNumber(elements, el) ? `${name} ${el.n}` : name
  }

  // Slot under the pointer, among the rows of the dragged element's page
  // other than the dragged one: the number of those rows above the pointer.
  const slotAt = useCallback((clientY: number, d: Drag) => {
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>(`[data-layer-row][data-layer-page="${d.page}"]`) ?? [])]
      .filter(r => r.dataset.id !== d.id)
    return rows.filter(r => {
      const b = r.getBoundingClientRect()
      return b.top + b.height / 2 < clientY
    }).length
  }, [])

  const handlePointerDown = (e: React.PointerEvent, el: SignatureElement) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch { /* best effort */ }
    onSelectElement(el.id)
    setDrag({ id: el.id, page: el.page, pointerId: e.pointerId, slot: null })
  }

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!drag || drag.pointerId !== e.pointerId) return
    const slot = slotAt(e.clientY, drag)
    if (slot !== drag.slot) setDrag({ ...drag, slot })
  }

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!drag || drag.pointerId !== e.pointerId) return
    if (drag.slot !== null) {
      const others = elements.filter(el => el.page === drag.page && el.id !== drag.id).length
      onMoveToStackIndex(drag.id, others - drag.slot)
    }
    setDrag(null)
  }

  const indicator = <div data-drop-indicator className="h-0.5 -my-px rounded bg-blue-500" />

  return (
    <div ref={listRef} className="space-y-2">
      {pages.map(page => {
        const stack = stackOf(page)
        let other = -1 // index among the rows other than the dragged one
        const dragging = drag?.page === page && drag.slot !== null
        return (
          <div key={page}>
            <div className="text-[10px] uppercase tracking-wide text-gray-400 mb-0.5">Page {page}</div>
            <div className="space-y-1">
              {stack.map(el => {
                const isDragged = drag?.id === el.id
                if (!isDragged) other++
                const showLine = dragging && !isDragged && drag.slot === other
                const selected = el.id === selectedElementId
                const swatch = el.type === 'rect' ? (el.color || DEFAULT_RECT_COLOR)
                  : el.type === 'signature' ? null
                  : (el.color || DEFAULT_TEXT_COLOR)
                const arrow = (move: LayerMove, shiftMove: LayerMove, glyph: string) => {
                  const enabled = canMove(elements, el.id, move)
                  return (
                    <button
                      data-layer={move}
                      disabled={!enabled}
                      onClick={(e) => { e.stopPropagation(); onMoveLayer(el.id, e.shiftKey ? shiftMove : move) }}
                      title={t(`layer.${move}`)}
                      aria-label={t(`layer.${move}`)}
                      className="w-5 h-5 flex items-center justify-center rounded text-gray-500 enabled:hover:bg-white enabled:hover:text-gray-800 enabled:cursor-pointer disabled:text-gray-300"
                    >
                      {glyph}
                    </button>
                  )
                }
                return (
                  <div key={el.id}>
                    {showLine && indicator}
                    <div
                      data-layer-row
                      data-layer-page={page}
                      data-id={el.id}
                      data-keep-selection
                      onClick={(e) => {
                        onSelectElement(el.id)
                        document.querySelector(`[data-element-id="${el.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                        // With a mouse the hover already shows it, until the pointer leaves.
                        const mouse = (e.nativeEvent as PointerEvent).pointerType === 'mouse'
                        peek(el.id, mouse ? undefined : 1500)
                      }}
                      onPointerEnter={(e) => { if (e.pointerType === 'mouse' && !drag) peek(el.id) }}
                      onPointerLeave={(e) => { if (e.pointerType === 'mouse') peek(null) }}
                      className={`flex items-center gap-1 text-xs rounded pl-0.5 pr-1 py-0.5 cursor-pointer select-none ${
                        selected ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-300' : 'text-gray-600 bg-gray-50 hover:bg-gray-100'
                      } ${isDragged ? 'opacity-50' : ''}`}
                    >
                      <span
                        data-layer-handle
                        onPointerDown={(e) => handlePointerDown(e, el)}
                        onPointerMove={handlePointerMove}
                        onPointerUp={handlePointerUp}
                        onPointerCancel={() => setDrag(null)}
                        onClick={(e) => e.stopPropagation()}
                        title={t('layer.drag')}
                        className="w-5 h-6 flex items-center justify-center shrink-0 text-gray-400 hover:text-gray-700 cursor-grab active:cursor-grabbing"
                        style={{ touchAction: 'none' }}
                      >
                        ⋮⋮
                      </span>
                      {swatch && (
                        <span className="w-2.5 h-2.5 shrink-0 rounded-sm border border-gray-300" style={{ backgroundColor: swatch }} />
                      )}
                      <span className="truncate flex-1 min-w-0">{label(el)}</span>
                      {arrow('forward', 'front', '↑')}
                      {arrow('backward', 'back', '↓')}
                      <button
                        onClick={(e) => { e.stopPropagation(); onRemoveElement(el.id) }}
                        title={t('remove')}
                        aria-label={t('remove')}
                        className="w-5 h-5 flex items-center justify-center rounded text-red-400 hover:text-red-600 hover:bg-white cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                )
              })}
              {/* Last slot: below every other row of the page. */}
              {dragging && drag.slot === stack.length - 1 && indicator}
            </div>
          </div>
        )
      })}
    </div>
  )
}
