/**
 * Derives a default file name for an untitled markdown document from its
 * content: the first heading, else the first few words. Re-exported from
 * `App` so existing importers keep working.
 */
import type { Editor } from '@tiptap/core'

/** File name for an untitled document: first heading, else first words */
export function deriveAutoFileName(editor: Editor): string {
  const doc = editor.state.doc
  for (let i = 0; i < doc.childCount; i++) {
    const node = doc.child(i)
    const text = node.textContent.replace(/\s+/g, ' ').trim()
    if (!text) continue
    if (node.type.name === 'heading') return text.slice(0, 60)
    return text.split(' ').slice(0, 8).join(' ').slice(0, 60)
  }
  return ''
}
