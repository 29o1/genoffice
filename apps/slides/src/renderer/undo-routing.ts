type UndoTarget = {
  tagName?: string
  isContentEditable?: boolean
  getAttribute?: (name: string) => string | null
} | null

// a radio or a checkbox keeps focus after a click and has no text history of its own
const CHOICE_INPUTS = new Set(['radio', 'checkbox'])

export function isTextUndoTarget(target: UndoTarget): boolean {
  return (
    !!target &&
    ((target.tagName === 'INPUT' && !CHOICE_INPUTS.has(target.getAttribute?.('type') ?? '')) ||
      target.tagName === 'TEXTAREA' ||
      target.isContentEditable === true)
  )
}

export function shouldRouteHistoryToDeck(_target: UndoTarget): boolean {
  return false
}
