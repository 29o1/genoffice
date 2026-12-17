import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { buildExtensions } from '../src/renderer/editor/extensions'
import { buildSourceMap, spliceMarkdown } from '../src/renderer/markdown/sourceSplice'

const editors: Editor[] = []

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy())
  vi.unstubAllGlobals()
})

function createEditor(): Editor {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const editor = new Editor({
    element: host,
    extensions: buildExtensions({
      slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
      slashItems: () => [],
    }),
    content: '',
  })
  editors.push(editor)
  return editor
}

function load(editor: Editor, markdown: string): void {
  editor
    .chain()
    .setMeta('addToHistory', false)
    .setContent(markdown, { contentType: 'markdown' })
    .run()
}

function topTypes(editor: Editor): string[] {
  const out: string[] = []
  editor.state.doc.forEach((node) => {
    if (!(node.type.name === 'paragraph' && node.childCount === 0)) out.push(node.type.name)
  })
  return out
}

function alertNode(editor: Editor): PmNode | null {
  let found: PmNode | null = null
  editor.state.doc.descendants((node) => {
    if (!found && node.type.name === 'alertBlock') found = node
  })
  return found
}

function caretAtText(editor: Editor, needle: string, offset: number): void {
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (at >= 0) return false
    if (node.isText && node.text?.includes(needle)) at = pos + node.text.indexOf(needle) + offset
  })
  expect(at).toBeGreaterThan(0)
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at)))
}

function caretInEmptyAlert(editor: Editor): void {
  let alertPos = -1
  editor.state.doc.descendants((node, pos) => {
    if (alertPos < 0 && node.type.name === 'alertBlock') alertPos = pos
  })
  expect(alertPos).toBeGreaterThanOrEqual(0)
  editor.view.dispatch(
    editor.state.tr.setSelection(TextSelection.create(editor.state.doc, alertPos + 2)),
  )
}

function pressKey(editor: Editor, key: string): boolean {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  const handled = editor.view.someProp('handleKeyDown', (handler) => handler(editor.view, event))
  return handled === true || event.defaultPrevented
}

function paste(editor: Editor, text: string, html = ''): void {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: {
      getData: (type: string) => (type === 'text/html' ? html : type === 'text/plain' ? text : ''),
      files: [],
      items: [],
      types: html ? ['text/plain', 'text/html'] : ['text/plain'],
    },
  })
  editor.view.dom.dispatchEvent(event)
}

describe('alert Enter contract', () => {
  it('Enter in a single empty-paragraph alert splits inside and keeps the alert', () => {
    const editor = createEditor()
    load(editor, '> [!NOTE]\n')
    caretInEmptyAlert(editor)
    pressKey(editor, 'Enter')
    expect(topTypes(editor)).toEqual(['alertBlock'])
    expect(alertNode(editor)?.childCount).toBe(2)
  })

  it('Enter exits a trailing empty paragraph of a multi-child alert after the alert', () => {
    const editor = createEditor()
    load(editor, '> [!NOTE]\n> one\n')
    caretAtText(editor, 'one', 3)
    pressKey(editor, 'Enter')
    expect(topTypes(editor)).toEqual(['alertBlock'])
    expect(alertNode(editor)?.childCount).toBe(2)
    pressKey(editor, 'Enter')
    const structure: string[] = []
    editor.state.doc.forEach((n) => structure.push(`${n.type.name}(${n.childCount})`))
    // the lifted empty paragraph sits right after the alert (a trailing-node
    // paragraph may follow it)
    expect(structure.slice(0, 2)).toEqual(['alertBlock(1)', 'paragraph(0)'])
    expect(alertNode(editor)?.childCount).toBe(1)
    expect(alertNode(editor)?.textContent).toBe('one')
  })
})

describe('alert Backspace and Delete guards', () => {
  it('Backspace at the start of an empty alert unwraps it to a paragraph', () => {
    const editor = createEditor()
    load(editor, '> [!NOTE]\n')
    caretInEmptyAlert(editor)
    pressKey(editor, 'Backspace')
    expect(alertNode(editor)).toBeNull()
    expect(editor.state.doc.firstChild?.type.name).toBe('paragraph')
  })

  it('Backspace at the first character of a non-empty alert is a safe no-op', () => {
    const editor = createEditor()
    load(editor, '> [!NOTE]\n> body\n')
    caretAtText(editor, 'body', 0)
    const handled = pressKey(editor, 'Backspace')
    expect(handled).toBe(true)
    expect(alertNode(editor)?.textContent).toBe('body')
  })

  it('Delete at the end of an alert does not absorb the following block', () => {
    const editor = createEditor()
    load(editor, '> [!NOTE]\n> body\n\nafter\n')
    caretAtText(editor, 'body', 4)
    const handled = pressKey(editor, 'Delete')
    expect(handled).toBe(true)
    expect(topTypes(editor)).toEqual(['alertBlock', 'paragraph'])
    expect(alertNode(editor)?.textContent).toBe('body')
    expect(editor.state.doc.child(1).textContent).toBe('after')
  })
})

describe('alert paste', () => {
  it('parses plain-text alert markdown into a real alertBlock', () => {
    const editor = createEditor()
    load(editor, '')
    paste(editor, '> [!TIP]\n> pasted body\n')
    expect(topTypes(editor)).toEqual(['alertBlock'])
    const alert = alertNode(editor)!
    expect(alert.attrs.type).toBe('tip')
    expect(alert.textContent).toBe('pasted body')
  })

  it('does not intercept paste inside a code block or when HTML is present', () => {
    const editor = createEditor()
    load(editor, '```\ncode\n```\n')
    caretAtText(editor, 'code', 2)
    paste(editor, '> [!NOTE]\n> pasted\n')
    expect(alertNode(editor)).toBeNull()
    expect(editor.state.doc.textContent).toContain('[!NOTE]')

    load(editor, '')
    paste(editor, '> [!NOTE]\n> pasted\n', '<p>rich</p>')
    expect(alertNode(editor)).toBeNull()
  })
})

describe('alert tokenizer edge cases', () => {
  it('handles space+tab indented code on the first body line', () => {
    const editor = createEditor()
    const source = '> [!NOTE]\n>    \tcode\noutside\n'
    load(editor, source)
    expect(topTypes(editor)).toEqual(['alertBlock', 'paragraph'])
    expect(alertNode(editor)?.child(0).type.name).toBe('codeBlock')
    expect(editor.state.doc.child(1).textContent).toBe('outside')
    const map = buildSourceMap(editor, editor.state.doc, source)
    expect(spliceMarkdown(editor, editor.state.doc, map!)).toBe(source)
  })

  it('tracks fenced code inside a nested blockquote so lazy lines are not swallowed', () => {
    const editor = createEditor()
    const source = '> [!NOTE]\n> > ```\n> > code\nlazy\n'
    load(editor, source)
    expect(topTypes(editor)).toEqual(['alertBlock', 'paragraph'])
    expect(editor.state.doc.child(1).textContent).toBe('lazy')
    const map = buildSourceMap(editor, editor.state.doc, source)
    expect(spliceMarkdown(editor, editor.state.doc, map!)).toBe(source)
  })
})

describe('alert menu keyboard accessibility', () => {
  it('connects the badge with aria-controls and roves focus with arrow keys', () => {
    const editor = createEditor()
    load(editor, '> [!NOTE]\n> body\n')
    const badge = editor.view.dom.querySelector<HTMLButtonElement>('.md-alert-badge')!
    const menu = editor.view.dom.querySelector<HTMLElement>('.md-alert-menu')!
    expect(badge.getAttribute('aria-controls')).toBe(menu.id)
    badge.click()
    const items = [...menu.querySelectorAll<HTMLButtonElement>('.md-alert-menu-item')]
    expect(document.activeElement).toBe(items[0])
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(document.activeElement).toBe(items[1])
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    expect(document.activeElement).toBe(items[0])
  })
})
