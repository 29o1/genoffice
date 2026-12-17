import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'

export interface OutlineItem {
  /** heading level, 1-6 */
  level: number
  /** collapsed single-line heading text */
  text: string
  /** document position before the heading node (resolves to a cursor inside it) */
  pos: number
}

/** Immutable documents are stable cache keys across unchanged editor states. */
const outlineCache = new WeakMap<PmNode, OutlineItem[]>()

/**
 * Headings in document order for the outline sidebar (PDF bookmark parity:
 * {@link apps/pdf/src/renderer/OutlinePanel.tsx}). Empty headings are skipped
 * so the pane never shows blank rows.
 */
export function collectOutline(editor: Editor): OutlineItem[] {
  const doc = editor.state.doc
  const cached = outlineCache.get(doc)
  if (cached) return cached
  const items: OutlineItem[] = []
  doc.descendants((node, pos) => {
    if (node.isTextblock) {
      // Textblocks are leaves for outline purposes: skipping their inline
      // children keeps the walk scoped to block structure.
      if (node.type.name === 'heading') {
        const text = node.textContent.replace(/\s+/g, ' ').trim()
        if (text) {
          const level = node.attrs.level
          items.push({
            level: typeof level === 'number' ? Math.min(Math.max(Math.round(level), 1), 6) : 1,
            text,
            pos,
          })
        }
      }
      return false
    }
    return true
  })
  outlineCache.set(doc, items)
  return items
}
