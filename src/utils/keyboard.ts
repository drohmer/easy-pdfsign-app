// Whether keystrokes currently go to a text field, in which case Delete,
// Backspace and the like belong to that field rather than to the selected
// element. Non-text inputs (the colour picker above all) do not count: after
// picking a colour the focus stays in the picker, and Delete must still
// delete the selected element.
const NON_TEXT_INPUTS = new Set(['color', 'checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'file', 'image'])

export function isTypingInField(el: Element | null = document.activeElement): boolean {
  if (!el) return false
  if (el instanceof HTMLTextAreaElement) return true
  if (el instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(el.type)
  return (el as HTMLElement).isContentEditable === true
}
