// Numbers for the elements that have no text of their own to tell them apart
// in the layer list ("Rectangle 2", "Surlignage 1", "Signature 3"...). The
// number is given once, at creation, and kept: deleting "Rectangle 1" does
// not rename "Rectangle 2", and undo brings back the same names.

interface Numbered {
  type: string
  highlight?: boolean
  n?: number
}

// Elements numbered together; null for texts, which show their content.
export function kindOf(el: Numbered): string | null {
  if (el.type === 'rect') return el.highlight ? 'highlight' : 'rect'
  if (el.type === 'signature' || el.type === 'drawing' || el.type === 'check' || el.type === 'cross') return el.type
  return null
}

// `el` with the next free number of its kind (one more than the highest one
// in use), replacing any number it was copied with.
export function withNumber<T extends Numbered>(existing: T[], el: T): T {
  const kind = kindOf(el)
  if (!kind) return el
  const used = existing.filter(e => kindOf(e) === kind).map(e => e.n ?? 0)
  return { ...el, n: Math.max(0, ...used) + 1 }
}

// Whether the list should show the number: when another element of the same
// kind exists, or this one is not the first (so "Signature 2" stays "2" after
// "Signature 1" was deleted, matching what the user saw before).
export function showNumber<T extends Numbered>(elements: T[], el: T): boolean {
  const kind = kindOf(el)
  if (!kind || el.n === undefined) return false
  return el.n > 1 || elements.some(e => e !== el && kindOf(e) === kind)
}
