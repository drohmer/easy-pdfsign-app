// Stacking order of the added elements. There is no z-index: the order of the
// elements array is the paint order, both on screen (DOM order) and in the
// exported PDF (drawn in array order), so reordering the array is all it takes.
// Only elements of the same page overlap, so "one step" means past the next
// element of that page, never past one on another page.

export type LayerMove = 'front' | 'forward' | 'backward' | 'back'

export function reorderElement<T extends { id: string; page: number }>(
  elements: T[],
  id: string,
  move: LayerMove,
): T[] {
  const i = elements.findIndex(el => el.id === id)
  if (i < 0) return elements
  const el = elements[i]
  const samePage = (j: number) => elements[j].page === el.page

  let target: number // index the element ends up at, in the original numbering
  if (move === 'front' || move === 'forward') {
    let j = -1
    for (let k = i + 1; k < elements.length; k++) {
      if (samePage(k)) {
        j = k
        if (move === 'forward') break
      }
    }
    if (j < 0) return elements // already on top of its page
    target = j
  } else {
    let j = -1
    for (let k = i - 1; k >= 0; k--) {
      if (samePage(k)) {
        j = k
        if (move === 'backward') break
      }
    }
    if (j < 0) return elements // already at the bottom of its page
    target = j
  }

  const next = elements.slice()
  next.splice(i, 1)
  // Removing index i shifts everything after it down by one, so inserting at
  // `target` lands right after the old element j when moving up, and right
  // before it when moving down.
  next.splice(target, 0, el)
  return next
}

// Whether a move would change anything, to enable or disable its button.
export function canMove<T extends { id: string; page: number }>(
  elements: T[],
  id: string,
  move: LayerMove,
): boolean {
  return reorderElement(elements, id, move) !== elements
}

// Moves an element to position `index` in the stack of its page, counted from
// the bottom (0 = underneath everything else on that page). Used by drag and
// drop in the layer list. Elements of other pages keep their places.
export function moveToStackIndex<T extends { id: string; page: number }>(
  elements: T[],
  id: string,
  index: number,
): T[] {
  const el = elements.find(e => e.id === id)
  if (!el) return elements
  const rest = elements.filter(e => e.id !== id)
  const stack = rest.filter(e => e.page === el.page)
  const k = Math.max(0, Math.min(stack.length, index))
  // Already at that height: leave the array alone.
  if (elements.filter(e => e.page === el.page).indexOf(el) === k) return elements
  let at: number
  if (k < stack.length) {
    at = rest.indexOf(stack[k]) // just below the element now at that height
  } else {
    // On top of its page: right after the current top one, or at the end.
    at = stack.length ? rest.indexOf(stack[stack.length - 1]) + 1 : rest.length
  }
  const next = rest.slice()
  next.splice(at, 0, el)
  return next
}
