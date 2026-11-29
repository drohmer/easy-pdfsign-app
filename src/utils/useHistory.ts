import { useCallback, useRef, useState } from 'react'

// Undo/redo over a whole value (here: the list of added elements). Each change
// pushes the previous value on the undo stack, except that consecutive changes
// sharing a `coalesce` key and arriving close together merge into one step:
// a drag sends an update per pointer move, and undoing it should take the
// element back to where it was picked up, not one pixel back.

const COALESCE_MS = 800
const MAX_STEPS = 100

interface History<T> {
  past: T[]
  present: T
  future: T[]
}

export function useHistory<T>(initial: T) {
  const [h, setH] = useState<History<T>>({ past: [], present: initial, future: [] })
  const last = useRef<{ key: string; at: number } | null>(null)

  const set = useCallback((update: (prev: T) => T, coalesce?: string) => {
    const now = Date.now()
    const merge = !!coalesce && last.current?.key === coalesce && now - last.current.at < COALESCE_MS
    last.current = coalesce ? { key: coalesce, at: now } : null
    setH(cur => {
      const next = update(cur.present)
      if (next === cur.present) return cur
      return merge
        ? { ...cur, present: next, future: [] }
        : { past: [...cur.past, cur.present].slice(-MAX_STEPS), present: next, future: [] }
    })
  }, [])

  const undo = useCallback(() => {
    last.current = null // the next change starts a step of its own
    setH(cur => cur.past.length
      ? { past: cur.past.slice(0, -1), present: cur.past[cur.past.length - 1], future: [cur.present, ...cur.future] }
      : cur)
  }, [])

  const redo = useCallback(() => {
    last.current = null
    setH(cur => cur.future.length
      ? { past: [...cur.past, cur.present], present: cur.future[0], future: cur.future.slice(1) }
      : cur)
  }, [])

  // Replaces the value and forgets the history (a new PDF was opened).
  const reset = useCallback((value: T) => {
    last.current = null
    setH({ past: [], present: value, future: [] })
  }, [])

  return {
    value: h.present,
    set,
    undo,
    redo,
    reset,
    canUndo: h.past.length > 0,
    canRedo: h.future.length > 0,
  }
}
