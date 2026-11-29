// A rectangle being traced with the rectangle tool: the anchor corner and the
// corner currently under the pointer, both in element coordinates (fractions
// of the page width, for y as well as x).
export interface RectDraft {
  page: number
  x0: number
  y0: number
  x1: number
  y1: number
}

// Smallest side, in screen pixels, a traced rectangle may have.
export const MIN_RECT_SIDE_PX = 2

// Normalises a draft into the element's top-left corner and size, whichever
// corner the user started from.
export function draftToBox(d: RectDraft) {
  return {
    x: Math.min(d.x0, d.x1),
    y: Math.min(d.y0, d.y1),
    width: Math.abs(d.x1 - d.x0),
    height: Math.abs(d.y1 - d.y0),
  }
}

export function isDegenerate(d: RectDraft, pageWidthPx: number): boolean {
  const { width, height } = draftToBox(d)
  return width * pageWidthPx < MIN_RECT_SIDE_PX || height * pageWidthPx < MIN_RECT_SIDE_PX
}
