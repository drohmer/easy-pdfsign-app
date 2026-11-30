// Default styling
export const DEFAULT_TEXT_COLOR = '#1f2937'

// Text sizes are relative to the page, like every other coordinate: a font
// size of N means N px when the page is displayed this wide (the usual width
// at 100% on a desktop). Elsewhere it scales with the page, so text keeps
// its size relative to the document at any zoom level, and the export no
// longer depends on the zoom at the time it is made.
export const TEXT_REF_PAGE_WIDTH = 800
export const textScale = (pageWidth: number) => pageWidth / TEXT_REF_PAGE_WIDTH
// Font of placed text. Helvetica/Arial keeps its proportions at every size;
// the system font (San Francisco) does not — its optical sizes widen small
// text and tighten large text — so text would change width relative to the
// page with the zoom, and the export would differ from the preview.
export const TEXT_FONT_FAMILY = 'Helvetica, Arial, sans-serif'

// Default signature widths (fraction of page width)
export const DEFAULT_SIG_WIDTH_DROP = 0.18         // when image is dropped onto a page
export const DEFAULT_SIG_WIDTH_NO_DETECTION = 0.2  // when no auto-placement was detected

// Fallback signature position (fraction of page width)
export const FALLBACK_SIG_X = 0.6
export const FALLBACK_SIG_Y = 0.82

// Default x offset for added text fields (date, name, location, text, checkbox)
export const TEXT_FIELD_X = 0.1

// Default rectangle (mask / highlight) colour — its size is traced by the user
export const DEFAULT_RECT_COLOR = '#ffffff'
// Highlighter colour. Highlights are drawn in "multiply" blend mode, like ink
// on paper: the page's text stays black and only the paper takes the colour.
export const DEFAULT_HIGHLIGHT_COLOR = '#ffeb3b'

// The two kinds of rectangle traced on the page: an opaque mask, or a highlight.
export type RectTool = 'mask' | 'highlight'
