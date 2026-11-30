import { useCallback, useEffect, useRef } from 'react'
import { isDegenerate, type RectDraft } from '../utils/rectDraft'
import { DEFAULT_HIGHLIGHT_COLOR } from '../utils/constants'

interface Props {
  pageNumber: number
  pageWidth: number
  draft: RectDraft | null
  onDraftChange: (draft: RectDraft | null) => void
  onComplete: (draft: RectDraft) => void
  // Previews a highlight (yellow, multiplied) rather than a white mask.
  highlight?: boolean
}

// Below this distance (in screen pixels) a press-and-release counts as a click
// on a corner rather than a drag, so the next click sets the opposite corner.
const CLICK_SLOP_PX = 4

// Sits over one page while the rectangle tool is active. The rectangle can be
// traced either by dragging from one corner to the other, or by clicking one
// corner and then the opposite one; the draft is shared across pages (held by
// the viewer) so a second click on another page simply restarts there.
export function RectDrawOverlay({ pageNumber, pageWidth, draft, onDraftChange, onComplete, highlight }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const press = useRef<{ id: number; x: number; y: number; second: boolean } | null>(null)
  const draftRef = useRef(draft)
  useEffect(() => { draftRef.current = draft }, [draft])

  // Pointer position as element coordinates, clamped to the page.
  const toPage = useCallback((e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width
    const y = (e.clientY - r.top) / r.width
    return {
      x: Math.max(0, Math.min(1, x)),
      y: Math.max(0, Math.min(r.height / r.width, y)),
    }
  }, [])

  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    // Prevents text selection, touch scrolling and the compatibility mouse
    // events (which would otherwise clear the selection or start a pan).
    e.preventDefault()
    e.stopPropagation()
    // Keeps the drag going when the pointer leaves the page; best effort only.
    try { ref.current!.setPointerCapture(e.pointerId) } catch { /* no capture */ }
    const p = toPage(e)
    const current = draftRef.current
    const second = !!current && current.page === pageNumber
    press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, second }
    const next = second
      ? { ...current!, x1: p.x, y1: p.y }
      : { page: pageNumber, x0: p.x, y0: p.y, x1: p.x, y1: p.y }
    draftRef.current = next
    onDraftChange(next)
  }, [toPage, pageNumber, onDraftChange])

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    const current = draftRef.current
    // Follows the pointer while dragging, and also while hovering between the
    // two clicks so the user sees the rectangle they are about to create.
    if (!current || current.page !== pageNumber) return
    if (press.current && press.current.id !== e.pointerId) return
    const p = toPage(e)
    const next = { ...current, x1: p.x, y1: p.y }
    draftRef.current = next
    onDraftChange(next)
  }, [toPage, pageNumber, onDraftChange])

  const handlePointerUp = useCallback((e: React.PointerEvent) => {
    const start = press.current
    if (!start || start.id !== e.pointerId) return
    press.current = null
    const current = draftRef.current
    if (!current || current.page !== pageNumber) return
    const p = toPage(e)
    const moved = Math.hypot(e.clientX - start.x, e.clientY - start.y) > CLICK_SLOP_PX
    if (!moved && !start.second) return // first corner set, wait for the second
    const done = { ...current, x1: p.x, y1: p.y }
    draftRef.current = done
    // Too thin to be meant (e.g. second click on the anchor itself): keep waiting.
    if (isDegenerate(done, ref.current!.getBoundingClientRect().width)) {
      onDraftChange(done)
      return
    }
    onComplete(done)
  }, [toPage, pageNumber, onDraftChange, onComplete])

  const handlePointerCancel = useCallback(() => {
    press.current = null
    onDraftChange(null)
  }, [onDraftChange])

  // Reset the press if the overlay goes away mid-gesture (mode switched off).
  useEffect(() => () => { press.current = null }, [])

  const show = draft && draft.page === pageNumber
  return (
    <div
      ref={ref}
      data-rect-overlay
      // Tinted and framed so it is obvious the pages are waiting for a rectangle.
      className="absolute inset-0 cursor-crosshair select-none bg-blue-500/5 ring-2 ring-inset ring-blue-300"
      style={{ touchAction: 'none' }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
    >
      {show && (
        <div
          className={`absolute pointer-events-none border-2 border-dashed border-blue-500 ${highlight ? '' : 'bg-white/70'}`}
          style={{
            ...(highlight ? { backgroundColor: DEFAULT_HIGHLIGHT_COLOR, mixBlendMode: 'multiply' as const } : {}),
            left: Math.min(draft.x0, draft.x1) * pageWidth,
            top: Math.min(draft.y0, draft.y1) * pageWidth,
            width: Math.abs(draft.x1 - draft.x0) * pageWidth,
            height: Math.abs(draft.y1 - draft.y0) * pageWidth,
          }}
        />
      )}
      {show && (
        // Marks the first corner, which a zero-size preview would not show.
        <div
          data-rect-anchor
          className="absolute pointer-events-none w-2.5 h-2.5 -ml-[5px] -mt-[5px] rounded-full bg-blue-500 ring-2 ring-white"
          style={{ left: draft.x0 * pageWidth, top: draft.y0 * pageWidth }}
        />
      )}
    </div>
  )
}
