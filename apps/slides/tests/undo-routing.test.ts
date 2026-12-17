import { describe, expect, it } from 'vitest'
import { isTextUndoTarget, shouldRouteHistoryToDeck } from '../src/renderer/undo-routing'

function target(tagName: string, attributes: Record<string, string> = {}) {
  return {
    tagName,
    isContentEditable: false,
    getAttribute: (name: string) => attributes[name] ?? null,
  }
}

describe('Slides history shortcut routing', () => {
  it('preserves native history in ordinary inputs and editable text', () => {
    expect(shouldRouteHistoryToDeck(target('INPUT'))).toBe(false)
    expect(isTextUndoTarget({ isContentEditable: true })).toBe(true)
    expect(isTextUndoTarget(target('INPUT', { type: 'text' }))).toBe(true)
    expect(isTextUndoTarget(target('INPUT'))).toBe(true)
  })

  it('a focused radio or checkbox leaves undo to the deck', () => {
    expect(isTextUndoTarget(target('INPUT', { type: 'radio' }))).toBe(false)
    expect(isTextUndoTarget(target('INPUT', { type: 'checkbox' }))).toBe(false)
  })
})
