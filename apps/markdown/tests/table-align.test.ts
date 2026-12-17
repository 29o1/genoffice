import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { buildExtensions } from '../src/renderer/editor/extensions'
import { TABLE_ACTIONS, runOps, validateOps } from '../src/renderer/editor/ops'

const editors: Editor[] = []

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy())
})

function createEditor(markdown: string): Editor {
  const editor = new Editor({
    extensions: buildExtensions({
      slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
      slashItems: () => [],
    }),
    content: '',
  })
  editor.commands.setContent(markdown, { contentType: 'markdown' })
  editors.push(editor)
  return editor
}

function columnAligns(editor: Editor, column: number): Array<string | null> {
  const table = editor.state.doc.firstChild!
  const out: Array<string | null> = []
  table.forEach((row) => out.push(row.child(column).attrs.align ?? null))
  return out
}

describe('table column alignment ops', () => {
  it('exposes alignment actions through validation and OP_SPECS', () => {
    for (const action of ['alignLeft', 'alignCenter', 'alignRight', 'alignClear']) {
      expect(TABLE_ACTIONS).toContain(action)
      expect(validateOps([{ op: 'editTable', target: 'selection', action }])).toHaveProperty('ops')
    }
  })

  it('sets and clears the target column alignment across header and body cells', () => {
    const editor = createEditor('| A | B |\n| --- | --- |\n| 1 | 2 |\n')
    const run = (action: (typeof TABLE_ACTIONS)[number]) =>
      runOps(editor, [{ op: 'editTable', target: { start: 0 }, action, col: 1 }], {
        source: 'ui',
      })
    expect(run('alignCenter').applied).toBe(1)
    expect(columnAligns(editor, 1)).toEqual(['center', 'center'])
    expect(editor.getMarkdown()).toContain(':---:')
    expect(run('alignRight').applied).toBe(1)
    expect(columnAligns(editor, 1)).toEqual(['right', 'right'])
    expect(editor.getMarkdown()).toContain('---:')
    expect(run('alignLeft').applied).toBe(1)
    expect(columnAligns(editor, 1)).toEqual(['left', 'left'])
    expect(editor.getMarkdown()).toContain(':---')
    expect(run('alignClear').applied).toBe(1)
    expect(columnAligns(editor, 1)).toEqual([null, null])
    expect(editor.getMarkdown()).not.toContain(':---')
  })

  it('acts on the selection column', () => {
    const editor = createEditor('| A | B |\n| --- | --- |\n| 1 | 2 |\n')
    let pos = -1
    editor.state.doc.descendants((node, p) => {
      if (pos < 0 && node.isText && node.text === 'B') pos = p
    })
    editor.commands.setTextSelection(pos)
    const result = runOps(
      editor,
      [{ op: 'editTable', target: 'selection', action: 'alignCenter' }],
      { source: 'ui' },
    )
    expect(result.applied).toBe(1)
    expect(columnAligns(editor, 1)).toEqual(['center', 'center'])
    expect(columnAligns(editor, 0)).toEqual([null, null])
  })
})
