import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { buildExtensions } from '../src/renderer/editor/extensions'
import { buildSourceMap, spliceMarkdown } from '../src/renderer/markdown/sourceSplice'

const editors: Editor[] = []

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy())
})

function createEditor(markdown = ''): Editor {
  const editor = new Editor({
    extensions: buildExtensions({
      slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
      slashItems: () => [],
    }),
    content: '',
  })
  editors.push(editor)
  if (markdown) editor.commands.setContent(markdown, { contentType: 'markdown' })
  return editor
}

function marksFor(editor: Editor, needle: string): string[] {
  const marks = new Set<string>()
  editor.state.doc.descendants((node) => {
    if (node.isText && node.text?.includes(needle)) {
      for (const mark of node.marks) marks.add(mark.type.name)
    }
  })
  return [...marks].sort()
}

function hasDuplicateMarks(editor: Editor): boolean {
  let duplicate = false
  editor.state.doc.descendants((node) => {
    const types = node.marks.map((mark) => mark.type.name)
    if (new Set(types).size !== types.length) duplicate = true
  })
  return duplicate
}

describe('CJK-aware emphasis parsing', () => {
  it.each([
    ['中文**“加粗”**中文', '“加粗”'],
    ['中文**（注释）**中文', '（注释）'],
    ['中文**加粗，**测试', '加粗，'],
    ['请读**《书名》**。', '《书名》'],
    ['中文**《书名》**中文', '《书名》'],
    ['中文__加粗__中文', '加粗'],
  ])('parses %s as strong', (source, inner) => {
    const editor = createEditor(source)
    expect(marksFor(editor, inner)).toContain('bold')
  })

  it.each([
    ['中文_斜体_中文', '斜体'],
    ['中文*斜体*中文', '斜体'],
  ])('parses %s as italic', (source, inner) => {
    const editor = createEditor(source)
    expect(marksFor(editor, inner)).toContain('italic')
  })

  it('parses multiple CJK emphasis runs in one sentence', () => {
    const editor = createEditor('中文**《书名》**和**《书》**。')
    expect(marksFor(editor, '《书名》')).toContain('bold')
    expect(marksFor(editor, '和')).not.toContain('bold')
    expect(marksFor(editor, '《书》')).toContain('bold')
  })

  it('keeps escaped asterisks literal', () => {
    const editor = createEditor('\\*not em\\*')
    expect(editor.getText()).toBe('*not em*')
    expect(marksFor(editor, 'not em')).toEqual([])

    const mixed = createEditor('中文**“a\\*b”**中文')
    expect(marksFor(mixed, '“a*b”')).toContain('bold')
  })

  it('never emits duplicate nested marks', () => {
    for (const source of ['加粗**“x”**和**“y”**后', '**a **b** c**', '中文***粗斜***中文']) {
      const editor = createEditor(source)
      expect(() => editor.state.doc.check()).not.toThrow()
      expect(hasDuplicateMarks(editor), source).toBe(false)
    }
  })

  it('round-trips serialized CJK emphasis and preserves untouched source bytes', () => {
    const source = '# Title\n\n中文**“加粗”**中文\n\nkeep\n'
    const editor = createEditor('')
    editor.commands.setContent(source, { contentType: 'markdown' })
    const map = buildSourceMap(editor, editor.state.doc, source)
    expect(map).not.toBeNull()
    expect(spliceMarkdown(editor, editor.state.doc, map!)).toBe(source)

    const serialized = editor.getMarkdown()
    expect(serialized).toContain('**“加粗”**')
    const reopened = createEditor(serialized)
    expect(marksFor(reopened, '“加粗”')).toContain('bold')
  })
})

describe('CJK-aware emphasis input rules', () => {
  function typeText(editor: Editor, text: string): void {
    for (const ch of text) {
      const view = editor.view
      const { from, to } = editor.state.selection
      const deflt = () => view.state.tr.insertText(ch, from, to)
      const handled = view.someProp('handleTextInput', (handler) =>
        handler(view, from, to, ch, deflt),
      )
      if (!handled) view.dispatch(deflt())
    }
  }

  function typeAfter(initial: string, typed: string): Editor {
    const editor = createEditor(initial)
    const end = editor.state.doc.content.size - 1
    editor.commands.setTextSelection(end)
    typeText(editor, typed)
    return editor
  }

  it('converts bold after CJK text and CJK punctuation without deleting the prefix', () => {
    const editor = typeAfter('中文', '**加粗**')
    expect(editor.getText()).toBe('中文加粗')
    expect(marksFor(editor, '加粗')).toContain('bold')
    expect(editor.getMarkdown()).toContain('**加粗**')

    const quoted = typeAfter('请读', '**《书名》**')
    expect(quoted.getText()).toBe('请读《书名》')
    expect(marksFor(quoted, '《书名》')).toContain('bold')
  })

  it('converts italic and underscore emphasis mid-sentence', () => {
    const star = typeAfter('中文', '*斜体*')
    expect(star.getText()).toBe('中文斜体')
    expect(marksFor(star, '斜体')).toContain('italic')

    const underscore = typeAfter('中文', '_斜体_')
    expect(underscore.getText()).toBe('中文斜体')
    expect(marksFor(underscore, '斜体')).toContain('italic')

    const latinUnderscore = typeAfter('a', '__b__c')
    expect(latinUnderscore.getText()).toBe('a__b__c')
    expect(marksFor(latinUnderscore, 'b')).not.toContain('bold')
  })
})
