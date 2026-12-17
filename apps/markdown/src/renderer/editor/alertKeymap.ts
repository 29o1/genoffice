import { Extension } from '@tiptap/core'
import type { Editor } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { TextSelection } from '@tiptap/pm/state'
import type { Node as PmNode } from '@tiptap/pm/model'
import { parseMarkdownToNodes } from './ops'

/**
 * Keyboard and paste ergonomics for GitHub alert blocks. Runs above the
 * StarterKit keymap (priority 150) while AlertBlock stays at 99 so its
 * onBeforeCreate hook still sees the markdown manager.
 */

const ALERT_PASTE_RE = /^[ \t]{0,3}>[ \t]?\[!(?:note|tip|important|warning|caution)\](?=\s|$)/i

interface AlertContext {
  pos: number
  depth: number
  node: PmNode
}

function directParagraphAlert(editor: Editor): {
  alert: PmNode
  alertPos: number
  depth: number
  paragraph: PmNode
  index: number
} | null {
  const { selection } = editor.state
  if (!selection.empty) return null
  const { $from } = selection
  if ($from.parent.type.name !== 'paragraph') return null
  const depth = $from.depth - 1
  if (depth <= 0) return null
  const alert = $from.node(depth)
  if (alert.type.name !== 'alertBlock') return null
  return {
    alert,
    alertPos: $from.before(depth),
    depth,
    paragraph: $from.parent,
    index: $from.index(depth),
  }
}

function alertAncestor($pos: Editor['state']['selection']['$from']): AlertContext | null {
  for (let depth = $pos.depth; depth > 0; depth--) {
    const node = $pos.node(depth)
    if (node.type.name === 'alertBlock') {
      return { pos: $pos.before(depth), depth, node }
    }
  }
  return null
}

function isAtEndOfAlert(editor: Editor): boolean {
  const { selection } = editor.state
  if (!selection.empty) return false
  const { $to } = selection
  const ctx = alertAncestor($to)
  if (!ctx) return false
  // Every container between the alert and the innermost textblock adds one
  // closing token after the cursor when the selection sits at the very end.
  const nestedDepth = $to.depth - ctx.depth
  return $to.pos === ctx.pos + ctx.node.nodeSize - 1 - nestedDepth
}

function hasFollowingSibling(editor: Editor, ctx: AlertContext): boolean {
  const { $to } = editor.state.selection
  const alertEnd = ctx.pos + ctx.node.nodeSize
  const parentDepth = ctx.depth - 1
  if (parentDepth === 0) return alertEnd < editor.state.doc.content.size
  const parentPos = $to.before(parentDepth)
  const parent = $to.node(parentDepth)
  return alertEnd < parentPos + 1 + parent.content.size
}

function unwrapEmptyAlert(editor: Editor): boolean {
  const { state } = editor
  const ctx = alertAncestor(state.selection.$from)
  if (!ctx) return false
  const tr = state.tr.replaceWith(ctx.pos, ctx.pos + ctx.node.nodeSize, ctx.node.content)
  tr.setSelection(TextSelection.near(tr.doc.resolve(ctx.pos + 1)))
  editor.view.dispatch(tr)
  return true
}

function handleAlertEnter(editor: Editor): boolean {
  const ctx = directParagraphAlert(editor)
  if (!ctx) return false
  const { alert, paragraph, index } = ctx
  const isLast = index === alert.childCount - 1
  if (!isLast) return false
  const isEmpty = paragraph.content.size === 0
  if (!isEmpty) return false
  if (alert.childCount === 1) {
    // Split inside the alert so Enter adds a line without removing the wrapper.
    return editor.commands.splitBlock()
  }
  // A trailing empty paragraph in a multi-child alert exits after the alert.
  return editor.commands.liftEmptyBlock()
}

function handleAlertBackspace(editor: Editor): boolean {
  const { selection } = editor.state
  if (!selection.empty) return false
  const { $from } = selection
  if ($from.parentOffset !== 0) return false
  const ctx = directParagraphAlert(editor)
  if (!ctx) return false
  if (ctx.index !== 0) return false
  const { alert, paragraph } = ctx
  const isEmptyAlert =
    alert.childCount === 1 && paragraph.type.name === 'paragraph' && paragraph.content.size === 0
  if (isEmptyAlert) return unwrapEmptyAlert(editor)
  // Never merge the first character of a non-empty alert into the previous block.
  return true
}

function handleAlertDelete(editor: Editor): boolean {
  if (!isAtEndOfAlert(editor)) return false
  const ctx = alertAncestor(editor.state.selection.$to)
  if (!ctx) return false
  return hasFollowingSibling(editor, ctx)
}

export const AlertKeymap = Extension.create({
  name: 'alertKeymap',
  priority: 150,

  addKeyboardShortcuts() {
    return {
      Enter: () => handleAlertEnter(this.editor),
      Backspace: () => handleAlertBackspace(this.editor),
      Delete: () => handleAlertDelete(this.editor),
    }
  },

  addProseMirrorPlugins() {
    const editor = this.editor
    return [
      new Plugin({
        props: {
          handlePaste(_view, event) {
            const clipboard = event.clipboardData
            if (!clipboard) return false
            const html = clipboard.getData('text/html')
            if (html && html.trim() !== '') return false
            const text = clipboard.getData('text/plain')
            if (!text || !ALERT_PASTE_RE.test(text)) return false
            if (editor.isActive('codeBlock')) return false
            const nodes = parseMarkdownToNodes(editor, text)
            if (nodes.length === 0) return false
            return editor.commands.insertContent(nodes.map((node) => node.toJSON()))
          },
        },
      }),
    ]
  },
})
