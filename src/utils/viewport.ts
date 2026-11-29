import type { Area, Box } from './placement'

// Part of `page` the user is currently looking at, in element coordinates
// (fractions of the page width), clamped to the page. Used to drop newly
// added elements where they can actually be seen.
export function getVisibleArea(page: number): Area {
  const scrollContainer = document.querySelector('main')
  const pageEl = document.querySelector(`[data-page="${page}"]`)
  if (!scrollContainer || !pageEl) return { left: 0, right: 1, top: 0.3, bottom: 0.6 }
  const s = scrollContainer.getBoundingClientRect()
  const p = pageEl.getBoundingClientRect()
  const w = p.width
  const pageBottom = p.height / w
  const clampX = (v: number) => Math.max(0, Math.min(1, v))
  const clampY = (v: number) => Math.max(0, Math.min(pageBottom, v))
  const area = {
    left: clampX((s.left - p.left) / w),
    right: clampX((s.right - p.left) / w),
    top: clampY((s.top - p.top) / w),
    bottom: clampY((s.bottom - p.top) / w),
  }
  // Page scrolled out of view (should not happen for the visible page):
  // fall back to the middle of the page.
  if (area.bottom - area.top < 0.05) return { left: 0, right: 1, top: pageBottom * 0.3, bottom: pageBottom * 0.6 }
  return area
}

// The whole of `page`, in the same coordinates.
export function getPageArea(page: number): Area {
  const r = document.querySelector(`[data-page="${page}"]`)?.getBoundingClientRect()
  return { left: 0, right: 1, top: 0, bottom: r && r.width ? r.height / r.width : 1.414 }
}

// The elements' boxes as drawn on screen: a text's stored height is only
// nominal (its real one follows the font size), so overlap checks measure
// the DOM, falling back to the stored box for an element not rendered yet.
export function measuredBoxes(elements: (Box & { id: string })[]): Box[] {
  return elements.map(el => {
    const node = document.querySelector(`[data-element-id="${el.id}"]`)
    const pageEl = document.querySelector(`[data-page="${el.page}"]`)
    if (!node || !pageEl) return el
    const r = node.getBoundingClientRect()
    const p = pageEl.getBoundingClientRect()
    return { page: el.page, x: (r.left - p.left) / p.width, y: (r.top - p.top) / p.width, width: r.width / p.width, height: r.height / p.width }
  })
}
