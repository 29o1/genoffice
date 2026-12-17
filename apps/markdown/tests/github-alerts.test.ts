import { afterAll, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { buildExtensions } from '../src/renderer/editor/extensions'
import {
  ALERT_TYPES,
  alertBlockStart,
  escapeQuotedTag,
  tokenizeAlertBlock,
} from '../src/renderer/editor/alertBlock'
import { buildSlashItems, filterSlashItems } from '../src/renderer/editor/slashCommand'
import {
  parseDocText,
  serializeDocText,
  stripLegacyFencedDivs,
} from '../src/renderer/markdown/docText'
import {
  captureMarkdownSource,
  serializeMarkdown,
} from '../src/renderer/markdown/roundtripSerializer'
import { buildSourceMap, spliceMarkdown } from '../src/renderer/markdown/sourceSplice'
import { applySourceText } from '../src/renderer/markdown/sourceView'
import { mapDocToSaveBlocks } from '../src/renderer/export/docxExport'
import { buildPrintHtml } from '../src/renderer/export/printHtml'

/**
 * GitHub alerts (`> [!NOTE]` ...): a dedicated `alertBlock` node that parses
 * only when the quote's first line is exactly the tag, serializes canonically,
 * and survives the lossless save and the source view untouched.
 */

const editors: Editor[] = []
afterAll(() => {
  for (const e of editors) e.destroy()
})

function createEditor(): Editor {
  const editor = new Editor({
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

function firstOf(editor: Editor, type: string): { node: PmNode; pos: number } {
  let found: { node: PmNode; pos: number } | null = null
  editor.state.doc.descendants((node, pos) => {
    if (found) return false
    if (node.type.name === type) found = { node, pos }
  })
  expect(found).not.toBeNull()
  return found!
}

/** caret at the end of the first text containing `needle` */
function caretAfter(editor: Editor, needle: string): void {
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (at >= 0) return false
    if (node.isText && node.text!.includes(needle))
      at = pos + node.text!.indexOf(needle) + needle.length
  })
  expect(at).toBeGreaterThan(0)
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at)))
}

/** the lossless save: unchanged blocks verbatim, changed ones re-serialized */
function spliceSave(editor: Editor, source: string, edit?: () => void): string {
  load(editor, source)
  const map = buildSourceMap(editor, editor.state.doc, source)
  expect(map).not.toBeNull()
  edit?.()
  return spliceMarkdown(editor, editor.state.doc, map!)
}

const RICH = [
  '# Title',
  '',
  '> [!WARNING]',
  '> Mind the **bold** and `code`.',
  '>',
  '> - one',
  '> - two',
  '>',
  '> ```ts',
  '> const x = 1',
  '> ```',
  '',
  'Tail paragraph.',
  '',
].join('\n')

describe('parsing', () => {
  it.each(ALERT_TYPES)('`> [!%s]` in any case becomes an alertBlock of that type', (type) => {
    const editor = createEditor()
    for (const tag of [type.toUpperCase(), type, type[0]!.toUpperCase() + type.slice(1)]) {
      load(editor, `> [!${tag}]\n> Body text.\n`)
      expect(topTypes(editor)).toEqual(['alertBlock'])
      const { node } = firstOf(editor, 'alertBlock')
      expect(node.attrs.type).toBe(type)
      expect(node.textContent).toBe('Body text.')
    }
  })

  it('keeps nested formatting, lists and code fences inside the alert', () => {
    const editor = createEditor()
    load(editor, RICH)
    expect(topTypes(editor)).toEqual(['heading', 'alertBlock', 'paragraph'])
    const { node } = firstOf(editor, 'alertBlock')
    expect(node.attrs.type).toBe('warning')
    expect([...Array(node.childCount).keys()].map((i) => node.child(i).type.name)).toEqual([
      'paragraph',
      'bulletList',
      'codeBlock',
    ])
    const marks = new Set<string>()
    node.child(0).descendants((n) => n.marks.forEach((m) => marks.add(m.type.name)))
    expect(marks).toEqual(new Set(['bold', 'code']))
    expect(node.child(2).attrs.language).toBe('ts')
    expect(node.child(2).textContent).toBe('const x = 1')
  })

  it('takes lazy continuation lines like a blockquote does', () => {
    const editor = createEditor()
    load(editor, '> [!TIP]\n> first\nlazy line\n\nafter\n')
    expect(topTypes(editor)).toEqual(['alertBlock', 'paragraph'])
    expect(firstOf(editor, 'alertBlock').node.textContent).toBe('first\nlazy line')
  })

  it('an alert with only the tag holds one empty paragraph', () => {
    const editor = createEditor()
    load(editor, '> [!CAUTION]\n')
    const { node } = firstOf(editor, 'alertBlock')
    expect(node.childCount).toBe(1)
    expect(node.child(0).type.name).toBe('paragraph')
    expect(node.child(0).childCount).toBe(0)
  })

  it('ordinary blockquotes stay blockquotes', () => {
    const editor = createEditor()
    const cases = [
      '> just a quote\n',
      '> quote\n> [!NOTE]\n',
      '> [!FOO]\n> unknown tag\n',
      '> [!NOTE] with a title\n> body\n',
      '>\n> [!NOTE]\n> blank first line\n',
      '> \\[!NOTE]\n> escaped\n',
      '[!NOTE]\n\nnot quoted\n',
    ]
    for (const source of cases) {
      load(editor, source)
      expect(topTypes(editor), source).not.toContain('alertBlock')
    }
    load(editor, '> quote\n> [!NOTE]\n')
    expect(topTypes(editor)).toEqual(['blockquote'])
    expect(editor.getMarkdown().trimEnd()).toBe('> quote\n> [!NOTE]')
  })

  it('alerts nested in a quote or an alert are recognized', () => {
    const editor = createEditor()
    load(editor, '> [!NOTE]\n> outer\n>\n> > [!TIP]\n> > inner\n')
    const outer = firstOf(editor, 'alertBlock').node
    expect(outer.attrs.type).toBe('note')
    expect(outer.child(1).type.name).toBe('alertBlock')
    expect(outer.child(1).attrs.type).toBe('tip')
  })

  it('the paragraph-cutting probe skips position 0 and finds later openers', () => {
    expect(alertBlockStart('> [!NOTE]\n')).toBe(-1)
    expect(alertBlockStart('text\n> [!note]\n> x')).toBe(5)
    expect(alertBlockStart('text\n> [!NOTE] x\n')).toBe(-1)
  })

  it('does not turn `> ---` under the tag into a setext heading', () => {
    const editor = createEditor()
    load(editor, '> [!NOTE]\n> ---\n')
    expect(topTypes(editor)).toEqual(['alertBlock'])
    const { node } = firstOf(editor, 'alertBlock')
    expect(node.child(0).type.name).toBe('horizontalRule')
  })

  it('keeps blank lines inside fenced code and stops lazy continuation after a closed fence', () => {
    const editor = createEditor()
    const source = '> [!NOTE]\n> ```js\n> const a = 1\n>\n> const b = 2\n> ```\noutside\n'
    load(editor, source)
    expect(topTypes(editor)).toEqual(['alertBlock', 'paragraph'])
    const code = firstOf(editor, 'alertBlock').node.child(0)
    expect(code.type.name).toBe('codeBlock')
    expect(code.textContent).toBe('const a = 1\n\nconst b = 2')
    expect(editor.state.doc.child(1).textContent).toBe('outside')
    expect(spliceSave(editor, source)).toBe(source)
  })

  it('handles interrupting blocks without a blank line and multi-blank-line gaps byte-for-byte', () => {
    const editor = createEditor()
    for (const source of [
      '> [!NOTE]\n> hello\n# Heading\n',
      '> [!TIP]\n> hello\n- list\n',
      '> [!WARNING]\n> hello\n\n\n\npara\n',
      '> [!CAUTION]\n> hello\n \npara\n',
    ]) {
      expect(spliceSave(editor, source), source).toBe(source)
    }
    load(editor, '> [!WARNING]\n> hello\n\n\n\npara\n')
    // 3 blank lines (4 newlines) between blocks: 1 separator + 1 implicit empty paragraph
    expect(editor.state.doc.childCount).toBe(3)
    expect(editor.state.doc.child(0).type.name).toBe('alertBlock')
    expect(editor.state.doc.child(1).type.name).toBe('paragraph')
    expect(editor.state.doc.child(1).childCount).toBe(0)
    expect(editor.state.doc.child(2).textContent).toBe('para')
  })

  it('deeply nested alerts tokenize linearly', () => {
    const editor = createEditor()
    const depth = 12
    const lines: string[] = []
    for (let i = 0; i < depth; i++) {
      lines.push(`${'> '.repeat(i + 1)}[!NOTE]`)
    }
    lines.push(`${'> '.repeat(depth)}leaf`)
    const source = `${lines.join('\n')}\n`
    load(editor, source)
    let cur = firstOf(editor, 'alertBlock').node
    for (let i = 1; i < depth; i++) {
      expect(cur.child(0).type.name).toBe('alertBlock')
      cur = cur.child(0)
    }
    expect(cur.textContent).toBe('leaf')
  })

  it('handles CRLF line endings cleanly without splitting \\r\\n boundaries', () => {
    const token = tokenizeAlertBlock('> [!NOTE]\r\n> first line\r\n\r\nafter\r\n', (s) => [
      { type: 'paragraph', raw: s, text: s.trim() },
    ])
    expect(token).toBeDefined()
    expect(token!.alertType).toBe('note')
    expect(token!.raw).toBe('> [!NOTE]\r\n> first line')
    expect(alertBlockStart('intro\r\n> [!WARNING]\r\n> x')).toBe(7)
    expect(escapeQuotedTag('> [!NOTE]\r\n> x')).toBe('> \\[!NOTE]\r\n> x')

    const eofToken = tokenizeAlertBlock('> [!TIP]\r\n> body\r\n', (s) => [
      { type: 'paragraph', raw: s, text: s.trim() },
    ])
    expect(eofToken?.raw).toBe('> [!TIP]\r\n> body\r\n')
  })

  it('stops lazy continuation after an indented code block on the first body line', () => {
    const editor = createEditor()
    const source = '> [!NOTE]\n>     const x = 1\noutside paragraph\n'
    load(editor, source)
    expect(topTypes(editor)).toEqual(['alertBlock', 'paragraph'])
    const alert = firstOf(editor, 'alertBlock').node
    expect(alert.child(0).type.name).toBe('codeBlock')
    expect(alert.child(0).textContent).toBe('const x = 1')
    expect(editor.state.doc.child(1).textContent).toBe('outside paragraph')
    expect(spliceSave(editor, source)).toBe(source)
  })
})

describe('serialization', () => {
  it('getMarkdown emits the canonical upper-case tag and `>`-prefixed body', () => {
    const editor = createEditor()
    load(editor, '> [!note]\n> Hello **world**\n>\n> second\n')
    expect(editor.getMarkdown().trimEnd()).toBe('> [!NOTE]\n> Hello **world**\n>\n> second')
  })

  it('re-parses its own output to the same document', () => {
    const editor = createEditor()
    load(editor, RICH)
    const first = editor.getJSON()
    const out = editor.getMarkdown()
    expect(out).toContain('> [!WARNING]\n> Mind the **bold** and `code`.')
    expect(out).toContain('> ```ts\n> const x = 1\n> ```')
    load(editor, out)
    expect(editor.getJSON()).toEqual(first)
  })

  it('an empty alert is the tag line alone', () => {
    const editor = createEditor()
    load(editor, '> [!IMPORTANT]\n')
    expect(editor.getMarkdown().trimEnd()).toBe('> [!IMPORTANT]')
  })

  it('a stock blockquote whose first line reads like a tag is escaped, so it stays a quote', () => {
    expect(escapeQuotedTag('> [!NOTE]\n> x')).toBe('> \\[!NOTE]\n> x')
    expect(escapeQuotedTag('> [!NOTE] title')).toBe('> [!NOTE] title')
    const editor = createEditor()
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'blockquote',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: '[!NOTE]' }] }],
        },
      ],
    })
    const out = editor.getMarkdown()
    load(editor, out)
    expect(topTypes(editor)).toEqual(['blockquote'])
    expect(firstOf(editor, 'blockquote').node.textContent).toBe('[!NOTE]')
  })
})

describe('lossless save', () => {
  it('an unedited file is saved byte for byte (source splice)', () => {
    const editor = createEditor()
    const sources = [
      RICH,
      '> [!note]\n>   odd   spacing\n>\n>\n> * star list\n',
      'intro\n\n>[!Tip]\n>no space after marker\nlazy\n\n> plain quote\n',
      '> [!CAUTION]\n',
    ]
    for (const source of sources) expect(spliceSave(editor, source)).toBe(source)
  })

  it('an unedited file is saved byte for byte (round-trip snapshot)', () => {
    const editor = createEditor()
    const source = `---\ntitle: x\n---\n\n${RICH}`.replace(/\n/g, '\r\n')
    const envelope = parseDocText(source)
    load(editor, stripLegacyFencedDivs(envelope.body))
    const original = captureMarkdownSource(source, envelope, editor.state.doc)
    const saved = serializeMarkdown(
      envelope,
      editor.state.doc,
      () => editor.getMarkdown(),
      original,
    )
    expect(saved).toBe(source)
  })

  it('editing inside an alert re-serializes only that block', () => {
    const editor = createEditor()
    const source = 'before  \ntext\n\n> [!note]\n> Hello\n\n* keep star\n'
    const saved = spliceSave(editor, source, () => {
      caretAfter(editor, 'Hello')
      editor.commands.insertContent(' there')
    })
    expect(saved).toBe('before  \ntext\n\n> [!NOTE]\n> Hello there\n\n* keep star\n')
  })

  it('changing the type re-serializes the tag', () => {
    const editor = createEditor()
    const source = 'para\n\n> [!NOTE]\n> body\n'
    const saved = spliceSave(editor, source, () => {
      caretAfter(editor, 'body')
      expect(editor.commands.setAlert('caution')).toBe(true)
    })
    expect(saved).toBe('para\n\n> [!CAUTION]\n> body\n')
    expect(firstOf(editor, 'alertBlock').node.attrs.type).toBe('caution')
  })

  it('an edit next to an ordinary blockquote leaves the quote untouched', () => {
    const editor = createEditor()
    const source = '> [!FOO]\n> quote\n\n> [!TIP]\n> tip\n'
    const saved = spliceSave(editor, source, () => {
      caretAfter(editor, 'tip')
      editor.commands.insertContent('!')
    })
    expect(saved).toBe('> [!FOO]\n> quote\n\n> [!TIP]\n> tip!\n')
  })
})

describe('source view', () => {
  it('applySourceText keeps the alert and its exact text through Source/Split/Read switches', () => {
    const editor = createEditor()
    const text = `intro\n\n${RICH}`
    const applied = applySourceText(editor, text)
    expect(applied.sourceMap).not.toBeNull()
    expect(topTypes(editor)).toContain('alertBlock')
    const saved = serializeDocText(
      applied.envelope,
      spliceMarkdown(editor, editor.state.doc, applied.sourceMap!),
    )
    expect(saved).toBe(text)
    // a source edit inside the alert body
    const edited = text.replace('> - two', '> - two\n> - three')
    const again = applySourceText(editor, edited)
    expect(firstOf(editor, 'alertBlock').node.child(1).childCount).toBe(3)
    expect(
      serializeDocText(again.envelope, spliceMarkdown(editor, editor.state.doc, again.sourceMap!)),
    ).toBe(edited)
  })
})

describe('commands', () => {
  it('setAlert wraps, retypes; toggleAlert unwraps the same type; unsetAlert lifts', () => {
    const editor = createEditor()
    load(editor, 'plain text\n')
    caretAfter(editor, 'plain')
    expect(editor.commands.setAlert('tip')).toBe(true)
    expect(firstOf(editor, 'alertBlock').node.attrs.type).toBe('tip')
    expect(editor.getMarkdown().trimEnd()).toBe('> [!TIP]\n> plain text')
    editor.commands.toggleAlert('warning')
    expect(firstOf(editor, 'alertBlock').node.attrs.type).toBe('warning')
    editor.commands.toggleAlert('warning')
    expect(topTypes(editor)).toEqual(['paragraph'])
    editor.commands.toggleAlert()
    expect(firstOf(editor, 'alertBlock').node.attrs.type).toBe('note')
    editor.commands.unsetAlert()
    expect(topTypes(editor)).toEqual(['paragraph'])
  })

  it('unsetAlert and toggleAlert preserve nested bulletList, orderedList, table, and blockquote intact', () => {
    const editor = createEditor()

    // 1) Alert containing a bulletList
    load(editor, '> [!NOTE]\n> - alpha\n> - beta\n')
    caretAfter(editor, 'alpha')
    expect(editor.commands.unsetAlert()).toBe(true)
    expect(topTypes(editor)).toEqual(['bulletList'])
    expect(editor.state.doc.child(0).childCount).toBe(2)

    // 2) Alert containing an orderedList (via toggleAlert with same type)
    load(editor, '> [!TIP]\n> 1. first\n> 2. second\n')
    caretAfter(editor, 'second')
    expect(editor.commands.toggleAlert('tip')).toBe(true)
    expect(topTypes(editor)).toEqual(['orderedList'])
    expect(editor.state.doc.child(0).childCount).toBe(2)

    // 3) Alert containing a table
    load(editor, '> [!WARNING]\n> | A | B |\n> | - | - |\n> | 1 | 2 |\n')
    caretAfter(editor, '1')
    expect(editor.commands.unsetAlert()).toBe(true)
    expect(topTypes(editor)).toEqual(['table'])
    expect(editor.getText()).toContain('A')
    expect(editor.getText()).toContain('2')

    // 4) Alert containing a nested blockquote
    load(editor, '> [!CAUTION]\n> > inner quote\n')
    caretAfter(editor, 'inner quote')
    expect(editor.commands.toggleAlert('caution')).toBe(true)
    expect(topTypes(editor)).toEqual(['blockquote'])
    expect(firstOf(editor, 'blockquote').node.textContent).toBe('inner quote')
  })

  it('reads tr.selection inside chained commands instead of stale editor.state.selection', () => {
    const editor = createEditor()
    load(editor, 'outside\n\n> [!NOTE]\n> inside\n')
    // Start with caret outside the alert, then chain setTextSelection into the alert + setAlert/unsetAlert.
    caretAfter(editor, 'outside')
    let insidePos = -1
    editor.state.doc.descendants((node, pos) => {
      if (node.isText && node.text === 'inside') insidePos = pos + 2
    })
    expect(insidePos).toBeGreaterThan(0)
    expect(editor.chain().setTextSelection(insidePos).setAlert('important').run()).toBe(true)
    expect(firstOf(editor, 'alertBlock').node.attrs.type).toBe('important')

    caretAfter(editor, 'outside')
    expect(editor.chain().setTextSelection(insidePos).unsetAlert().run()).toBe(true)
    expect(topTypes(editor)).toEqual(['paragraph', 'paragraph'])
  })
})

describe('slash commands', () => {
  const items = buildSlashItems()
  it.each(ALERT_TYPES)('/%s wraps the caret block in that alert', (type) => {
    const hit = filterSlashItems(items, type).find((i) => i.id === type)
    expect(hit).toBeDefined()
    const editor = createEditor()
    load(editor, `x /${type}\n`)
    const end = editor.state.doc.child(0).nodeSize - 1
    hit!.run(editor, { from: end - type.length - 1, to: end })
    const { node } = firstOf(editor, 'alertBlock')
    expect(node.attrs.type).toBe(type)
    expect(node.textContent).toBe('x ')
  })

  it('/callout and /alert list every type', () => {
    for (const q of ['callout', 'alert']) {
      const ids = filterSlashItems(items, q).map((i) => i.id)
      for (const type of ALERT_TYPES) expect(ids).toContain(type)
    }
    expect(items.find((i) => i.id === 'callout')?.labelKey).toBe('insertCallout')
  })
})

describe('node view', () => {
  function mount(markdown: string): { editor: Editor; root: HTMLElement } {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const editor = new Editor({
      element: root,
      extensions: buildExtensions({
        slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
        slashItems: () => [],
      }),
      content: markdown,
      contentType: 'markdown',
    })
    editors.push(editor)
    return { editor, root }
  }

  it('renders the header outside the editable body and switches type from the badge', () => {
    const { editor, root } = mount('> [!NOTE]\n> body\n')
    const alert = root.querySelector<HTMLElement>('.md-alert')!
    expect(alert.classList.contains('md-alert-note')).toBe(true)
    const header = alert.querySelector<HTMLElement>('.md-alert-header')!
    expect(header.contentEditable).toBe('false')
    expect(header.querySelector('svg.md-alert-icon')).not.toBeNull()
    expect(alert.querySelector('.md-alert-body')!.textContent).toBe('body')
    const badge = header.querySelector<HTMLButtonElement>('.md-alert-badge')!
    const menu = header.querySelector<HTMLElement>('.md-alert-menu')!
    expect(menu.hidden).toBe(true)
    badge.click()
    expect(menu.hidden).toBe(false)
    expect(menu.querySelectorAll('.md-alert-menu-item')).toHaveLength(5)
    menu.querySelector<HTMLButtonElement>('[data-alert-type="warning"]')!.click()
    expect(menu.hidden).toBe(true)
    expect(firstOf(editor, 'alertBlock').node.attrs.type).toBe('warning')
    expect(root.querySelector('.md-alert')!.classList.contains('md-alert-warning')).toBe(true)
    expect(editor.getMarkdown().trimEnd()).toBe('> [!WARNING]\n> body')
  })

  it('Read mode disables the switcher and Escape closes an open menu', () => {
    const { editor, root } = mount('> [!TIP]\n> body\n')
    const badge = root.querySelector<HTMLButtonElement>('.md-alert-badge')!
    const menu = root.querySelector<HTMLElement>('.md-alert-menu')!
    badge.click()
    expect(menu.hidden).toBe(false)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(menu.hidden).toBe(true)

    editor.setEditable(false, false)
    editor.view.dispatch(editor.state.tr.setMeta('uiOnly', true).setMeta('addToHistory', false))
    expect(badge.disabled).toBe(true)
    badge.click()
    expect(menu.hidden).toBe(true)
    editor.setEditable(true, false)
    editor.view.dispatch(editor.state.tr.setMeta('uiOnly', true).setMeta('addToHistory', false))
    expect(badge.disabled).toBe(false)
  })

  it('closes the type menu on body click, nested alert click, and window blur, and skips header rebuild on body typing', () => {
    const { editor, root } = mount('> [!NOTE]\n> outer\n>\n> > [!TIP]\n> > inner\n')
    const alerts = [...root.querySelectorAll<HTMLElement>('.md-alert')]
    expect(alerts).toHaveLength(2)
    const outerBadge = alerts[0]!.querySelector<HTMLButtonElement>(
      ':scope > .md-alert-header .md-alert-badge',
    )!
    const outerMenu = alerts[0]!.querySelector<HTMLElement>(
      ':scope > .md-alert-header .md-alert-menu',
    )!
    const outerBody = alerts[0]!.querySelector<HTMLElement>(':scope > .md-alert-body')!
    const innerBadge = alerts[1]!.querySelector<HTMLButtonElement>(
      ':scope > .md-alert-header .md-alert-badge',
    )!

    // Clicking inside .md-alert-body closes the menu via installPopoverDismiss
    outerBadge.click()
    expect(outerMenu.hidden).toBe(false)
    expect(document.documentElement.classList.contains('genoffice-popover-open')).toBe(true)
    outerBody.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(outerMenu.hidden).toBe(true)
    expect(document.documentElement.classList.contains('genoffice-popover-open')).toBe(false)

    // Clicking a nested alert closes the outer menu
    outerBadge.click()
    expect(outerMenu.hidden).toBe(false)
    innerBadge.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(outerMenu.hidden).toBe(true)

    // Window blur closes the menu
    outerBadge.click()
    expect(outerMenu.hidden).toBe(false)
    window.dispatchEvent(new Event('blur'))
    expect(outerMenu.hidden).toBe(true)

    // Typing inside the alert body keeps the existing title element intact (no SVG/DOM rebuild)
    const titleElBefore = outerBadge.querySelector('.md-alert-title')
    caretAfter(editor, 'outer')
    editor.commands.insertContent(' text')
    expect(outerBadge.querySelector('.md-alert-title')).toBe(titleElBefore)
  })
})

describe('exports', () => {
  it('docx export degrades an alert to a bordered quote led by a bold localized title', async () => {
    const editor = createEditor()
    load(editor, '> [!WARNING]\n> Watch out.\n')
    const mapped = await mapDocToSaveBlocks(editor.getJSON(), () => Promise.resolve(null))
    const paras = mapped.blocks.filter((b) => b.kind === 'generated').map((b) => b.block)
    expect(paras.length).toBeGreaterThanOrEqual(2)
    expect(paras[0]!.format?.borders).toBe('l')
    expect(paras[0]!.runs[0]!.bold).toBe(true)
    expect(paras[0]!.runs[0]!.text.length).toBeGreaterThan(0)
    expect(paras[1]!.format?.borders).toBe('l')
    expect(paras[1]!.runs.map((r) => r.text).join('')).toBe('Watch out.')
  })

  it('print HTML keeps the alert badge and body while stripping edit-only chrome', () => {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const editor = new Editor({
      element: root,
      extensions: buildExtensions({
        slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
        slashItems: () => [],
      }),
      content: '> [!CAUTION]\n> Careful here.\n',
      contentType: 'markdown',
    })
    editors.push(editor)
    const html = buildPrintHtml(root, 'Alerts')
    expect(html).toContain('md-alert-caution')
    expect(html).toContain('Careful here.')
    expect(html).not.toContain('md-alert-menu')
    expect(html).not.toContain('md-alert-caret')
  })
})
