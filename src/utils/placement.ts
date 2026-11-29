// Where to drop a new element so that it is seen and does not land on top of
// one already there. Pure (no DOM), so it can be checked on its own; the
// visible area comes from utils/viewport. Coordinates are fractions of the
// page width, like every element coordinate.

export interface Box { x: number; y: number; width: number; height: number; page: number }

// Part of a page currently on screen (y can exceed 1 on portrait pages).
export interface Area { left: number; right: number; top: number; bottom: number }

const MARGIN = 0.02

function overlaps(a: Box, b: Box): boolean {
  return a.page === b.page
    && a.x < b.x + b.width && b.x < a.x + a.width
    && a.y < b.y + b.height && b.y < a.y + a.height
}

// Keeps `x` (the preferred left edge) if the element fits there within the
// visible area, otherwise moves it inside.
export function fitX(x: number, width: number, area: Area): number {
  const min = area.left + MARGIN
  const max = area.right - width - MARGIN
  if (max < min) return Math.max(0, area.left + MARGIN)
  return Math.min(max, Math.max(min, x))
}

// Starting from the wanted box, steps down (then up) one element height at a
// time until the box no longer overlaps an existing element of its page,
// staying inside `area`. When the area is full, falls back to the wanted box
// nudged diagonally, so at least the new element is not exactly hidden.
export function findFreeSpot(wanted: Box, others: Box[], area: Area): Box {
  const free = (b: Box) => !others.some(o => overlaps(b, o))
  if (free(wanted)) return wanted
  const step = wanted.height + 0.01
  const top = area.top + MARGIN
  const bottom = area.bottom - wanted.height - MARGIN
  // Downwards first, so successive additions read in order (name, then
  // date, then place), then upwards once the bottom of the area is reached.
  for (let y = wanted.y + step; y <= bottom; y += step) {
    if (free({ ...wanted, y })) return { ...wanted, y }
  }
  for (let y = wanted.y - step; y >= top; y -= step) {
    if (free({ ...wanted, y })) return { ...wanted, y }
  }
  // Area full: diagonal offset from the last element sitting on the spot.
  let b = wanted
  for (let i = 0; i < 20 && !free(b); i++) b = { ...b, x: b.x + 0.015, y: b.y + 0.015 }
  return b
}
