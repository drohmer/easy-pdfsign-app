import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

// Keeps the spot the user is looking at in place when the pages change width
// (zoom buttons, Ctrl/Cmd+wheel, sidebar opened or closed). Without it the
// scroll offset stays the same number of pixels while everything above grows
// or shrinks, so the view drifts towards another part of the document.
//
// The anchor is a point of a page, in fractions of that page's width (zoom
// independent), plus where it sat in the viewport. It follows the centre of
// the view as the user scrolls, and the cursor during a Ctrl/Cmd+wheel zoom,
// so that zooming that way goes towards the cursor.

interface Anchor {
  page: number
  fx: number
  fy: number
  sx: number // position in the scroll viewport, in screen pixels
  sy: number
}

export function useScrollAnchor(containerRef: RefObject<HTMLElement | null>, pageWidth: number, numPages: number) {
  const anchor = useRef<Anchor | null>(null)

  useEffect(() => {
    const container = containerRef.current
    const main = container?.closest('main')
    if (!container || !main) return

    const capture = (clientX: number, clientY: number) => {
      const pages = [...container.querySelectorAll<HTMLElement>('[data-page]')]
      if (!pages.length) return
      // The page under the point, or the nearest one (the point can be in the
      // gap between two pages).
      let best = pages[0]
      let bestDist = Infinity
      for (const p of pages) {
        const r = p.getBoundingClientRect()
        const dist = clientY < r.top ? r.top - clientY : clientY > r.bottom ? clientY - r.bottom : 0
        if (dist < bestDist) { bestDist = dist; best = p }
      }
      const r = best.getBoundingClientRect()
      const m = main.getBoundingClientRect()
      anchor.current = {
        page: Number(best.dataset.page),
        fx: (clientX - r.left) / r.width,
        fy: (clientY - r.top) / r.width,
        sx: clientX - m.left,
        sy: clientY - m.top,
      }
    }
    const captureCentre = () => {
      const m = main.getBoundingClientRect()
      capture(m.left + m.width / 2, m.top + m.height / 2)
    }
    // Runs before the app's window-level listener changes the zoom.
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) capture(e.clientX, e.clientY)
    }

    captureCentre()
    main.addEventListener('scroll', captureCentre, { passive: true })
    main.addEventListener('wheel', onWheel, { passive: true })
    return () => {
      main.removeEventListener('scroll', captureCentre)
      main.removeEventListener('wheel', onWheel)
    }
  }, [containerRef, numPages])

  // After the new width is laid out, before paint: scroll so that the anchor
  // point is back where it was in the viewport.
  useLayoutEffect(() => {
    const a = anchor.current
    const main = containerRef.current?.closest('main')
    const pageEl = containerRef.current?.querySelector<HTMLElement>(`[data-page="${a?.page}"]`)
    if (!a || !main || !pageEl) return
    const r = pageEl.getBoundingClientRect()
    const m = main.getBoundingClientRect()
    main.scrollLeft += r.left + a.fx * r.width - (m.left + a.sx)
    main.scrollTop += r.top + a.fy * r.width - (m.top + a.sy)
  }, [pageWidth, containerRef])
}
