import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { Editor } from '@tiptap/core'
import { buildExtensions } from '../src/renderer/editor/extensions'
import { openMathEditor } from '../src/renderer/editor/mathEdit'
import { Ribbon } from '../src/renderer/components/Ribbon'
import { strings } from '../src/renderer/i18n/strings'
import {
  VIEW_MODES,
  paneTransition,
  parseViewMode,
  selectMode,
  toggleSourceView,
  viewFlags,
  viewModeForShortcut,
  type ViewMode,
  type ViewState,
} from '../src/renderer/viewMode'

beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true))
const cleanups: Array<() => void> = []
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup())
  vi.unstubAllGlobals()
})

function makeEditor(content = 'Hello **world**\n\n> quoted\n'): Editor {
  const editor = new Editor({
    extensions: buildExtensions({
      slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
      slashItems: () => [],
    }),
    content: '',
  })
  // the load path: the initial content is not an undoable step
  editor
    .chain()
    .setMeta('addToHistory', false)
    .setContent(content, { contentType: 'markdown' })
    .run()
  cleanups.push(() => editor.destroy())
  return editor
}

describe('view mode state machine', () => {
  it('parses stored values and falls back to rich', () => {
    expect(parseViewMode('split')).toBe('split')
    expect(parseViewMode('read')).toBe('read')
    expect(parseViewMode('rich')).toBe('rich')
    expect(parseViewMode(null)).toBe('rich')
    expect(parseViewMode('preview')).toBe('rich')
    expect(VIEW_MODES).toEqual(['rich', 'split', 'read'])
  })

  it('maps each layout to what is on screen and what is editable', () => {
    expect(viewFlags({ mode: 'rich', source: false })).toEqual({
      canvasVisible: true,
      editable: true,
      paneVisible: false,
      paneAutoFocus: false,
      formatting: true,
      find: true,
    })
    expect(viewFlags({ mode: 'split', source: false })).toMatchObject({
      canvasVisible: true,
      editable: true,
      paneVisible: true,
      paneAutoFocus: false,
      formatting: true,
    })
    expect(viewFlags({ mode: 'read', source: false })).toMatchObject({
      canvasVisible: true,
      editable: false,
      paneVisible: false,
      formatting: false,
      find: true,
    })
    // the source view covers every mode the same way; the hidden canvas keeps
    // the underlying mode's editability so Read mode stays read-only
    for (const mode of VIEW_MODES) {
      expect(viewFlags({ mode, source: true })).toMatchObject({
        canvasVisible: false,
        editable: mode !== 'read',
        paneVisible: true,
        paneAutoFocus: true,
        formatting: false,
        find: false,
      })
    }
  })

  it('picking a mode closes the source view; re-picking the current mode is a no-op', () => {
    const rich: ViewState = { mode: 'rich', source: false }
    expect(selectMode(rich, 'rich')).toBe(rich)
    expect(selectMode(rich, 'read')).toEqual({ mode: 'read', source: false })
    expect(selectMode({ mode: 'read', source: true }, 'read')).toEqual({
      mode: 'read',
      source: false,
    })
  })

  it('the source view toggles on top of the mode and returns to it', () => {
    const split: ViewState = { mode: 'split', source: false }
    const covered = toggleSourceView(split)
    expect(covered).toEqual({ mode: 'split', source: true })
    expect(toggleSourceView(covered)).toEqual(split)
  })

  it('tells the caller when the pane needs seeding or flushing', () => {
    const at = (mode: ViewMode, source = false): ViewState => ({ mode, source })
    expect(paneTransition(at('rich'), at('split'))).toBe('open')
    expect(paneTransition(at('split'), at('read'))).toBe('close')
    expect(paneTransition(at('rich'), at('read'))).toBe('none')
    // source view -> split keeps the same pane on screen
    expect(paneTransition(at('rich', true), at('split'))).toBe('none')
    expect(paneTransition(at('read', true), at('read'))).toBe('close')
  })

  it('Mod+Alt+1/2/3 picks Rich/Split/Read by physical key', () => {
    const press = (code: string, extra: Partial<Record<string, boolean>> = {}) =>
      viewModeForShortcut({ code, altKey: true, shiftKey: false, commandKey: true, ...extra })
    expect(press('Digit1')).toBe('rich')
    expect(press('Digit2')).toBe('split')
    expect(press('Digit3')).toBe('read')
    expect(press('Digit4')).toBeNull()
    expect(press('Digit1', { altKey: false })).toBeNull()
    expect(press('Digit1', { commandKey: false })).toBeNull()
    expect(press('Digit1', { shiftKey: true })).toBeNull()
  })
})

describe('Read mode on a live editor', () => {
  it('stops taking edits without touching the document or the history', () => {
    const editor = makeEditor()
    const before = editor.getMarkdown()
    const updates = vi.fn()
    editor.on('update', updates)
    const transactions: boolean[] = []
    editor.on('transaction', ({ transaction }) => transactions.push(transaction.getMeta('uiOnly')))

    // the exact sequence App runs when Read is picked
    editor.setEditable(false, false)
    editor.view.dispatch(editor.state.tr.setMeta('uiOnly', true).setMeta('addToHistory', false))

    expect(editor.isEditable).toBe(false)
    expect(editor.view.dom.getAttribute('contenteditable')).toBe('false')
    expect(updates).not.toHaveBeenCalled()
    expect(transactions).toEqual([true])
    expect(editor.getMarkdown()).toBe(before)
    expect(editor.can().undo()).toBe(false)

    editor.setEditable(true, false)
    expect(editor.isEditable).toBe(true)
    expect(editor.getMarkdown()).toBe(before)
  })

  it('closes an open math popover on Read-mode transition and ignores apply/delete when non-editable', () => {
    const editor = makeEditor('$$\nx^2\n$$\n')
    let mathPos = -1
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'blockMath') mathPos = pos
    })
    expect(mathPos).toBeGreaterThanOrEqual(0)

    openMathEditor(editor, { pos: mathPos, anchor: { left: 20, top: 20, bottom: 40 } })
    expect(document.querySelector('.md-math-pop')).not.toBeNull()

    // Read-mode transition (no doc change): closes the popover immediately
    editor.setEditable(false, false)
    editor.view.dispatch(editor.state.tr.setMeta('uiOnly', true).setMeta('addToHistory', false))
    expect(document.querySelector('.md-math-pop')).toBeNull()

    // Re-opening while non-editable is ignored
    openMathEditor(editor, { pos: mathPos, anchor: { left: 20, top: 20, bottom: 40 } })
    expect(document.querySelector('.md-math-pop')).toBeNull()

    // Re-open while editable, then flip editable=false without a transaction:
    // clicking Apply or Delete must not mutate the document.
    editor.setEditable(true, false)
    openMathEditor(editor, { pos: mathPos, anchor: { left: 20, top: 20, bottom: 40 } })
    const pop = document.querySelector<HTMLElement>('.md-math-pop')!
    const input = pop.querySelector<HTMLTextAreaElement>('.md-math-input')!
    input.value = 'y^3'
    editor.setEditable(false, false)
    pop.querySelector<HTMLButtonElement>('.md-math-apply')!.click()
    expect(document.querySelector('.md-math-pop')).toBeNull()
    expect(editor.getMarkdown()).toContain('x^2')
    expect(editor.getMarkdown()).not.toContain('y^3')
  })

  it('closes an open block drag-handle menu and clears genoffice-popover-open when entering Read mode', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const editor = new Editor({
      element: host,
      extensions: buildExtensions({
        slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
        slashItems: () => [],
      }),
      content: 'Paragraph one\n',
      contentType: 'markdown',
    })
    cleanups.push(() => {
      editor.destroy()
      host.remove()
    })

    // Simulate hovering over the top-level block so the gutter appears, then open its menu.
    vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: 1, inside: 0 })
    const p = host.querySelector('p')!
    vi.spyOn(p, 'getBoundingClientRect').mockReturnValue(new DOMRect(80, 40, 200, 20))
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 600, 400))

    editor.view.dom.dispatchEvent(
      new MouseEvent('mousemove', { clientX: 90, clientY: 50, bubbles: true }),
    )
    const grip = host.querySelector<HTMLButtonElement>('.md-gutter-grip')!
    grip.click()
    const menu = host.querySelector<HTMLElement>('.md-block-menu')!
    expect(menu.style.display).toBe('block')
    expect(document.documentElement.classList.contains('genoffice-popover-open')).toBe(true)

    // Switch to Read mode: menu hides and popover-open flag is torn down
    editor.setEditable(false, false)
    editor.view.dispatch(editor.state.tr.setMeta('uiOnly', true).setMeta('addToHistory', false))
    expect(menu.style.display).toBe('none')
    expect(document.documentElement.classList.contains('genoffice-popover-open')).toBe(false)
  })
})

function renderRibbon(props: Record<string, unknown>) {
  const editor = makeEditor()
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => {
    root.render(
      createElement(Ribbon, {
        editor,
        disabled: false,
        dirty: false,
        onSave: vi.fn(),
        onSaveAs: vi.fn(),
        onFind: vi.fn(),
        autoSave: false,
        onToggleAutoSave: vi.fn(),
        imageEnabled: true,
        onInsertImage: vi.fn(),
        frontmatterOpen: false,
        onToggleFrontmatter: vi.fn(),
        outlineOpen: false,
        onToggleOutline: vi.fn(),
        hasOutline: false,
        spellcheck: true,
        onToggleSpellcheck: vi.fn(),
        sourceViewOpen: false,
        onToggleSource: vi.fn(),
        ...props,
      } as never),
    )
  })
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return container
}

const options = (container: HTMLElement) => [
  ...container.querySelectorAll<HTMLButtonElement>('.rb-view-seg .rb-view-opt'),
]

describe('Ribbon view mode toggle', () => {
  it('renders Rich / Split / Read as one radio group with the current mode checked', () => {
    const container = renderRibbon({ viewMode: 'split', onViewMode: vi.fn() })
    const group = container.querySelector('.rb-view-seg')!
    expect(group.getAttribute('role')).toBe('radiogroup')
    const buttons = options(container)
    expect(buttons.map((b) => b.dataset.viewMode)).toEqual(['rich', 'split', 'read'])
    expect(buttons.map((b) => b.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false'])
    // labels come from the locale table (zh is the suite default)
    expect(buttons.map((b) => b.textContent)).toEqual([
      strings.zh.viewRich,
      strings.zh.viewSplit,
      strings.zh.viewRead,
    ])
  })

  it('reports the picked mode', () => {
    const onViewMode = vi.fn()
    const container = renderRibbon({ viewMode: 'rich', onViewMode })
    act(() => options(container)[2]!.click())
    expect(onViewMode).toHaveBeenCalledWith('read')
  })

  it('checks no mode while the source view covers the canvas', () => {
    const container = renderRibbon({ viewMode: 'rich', onViewMode: vi.fn(), sourceViewOpen: true })
    expect(options(container).every((b) => b.getAttribute('aria-checked') === 'false')).toBe(true)
  })

  it('Read disables the formatting controls but keeps the toggle live', () => {
    const disabledIn = (container: HTMLElement) =>
      container.querySelectorAll('.ribbon-body button.rb-btn:disabled').length
    const rich = renderRibbon({ viewMode: 'rich', onViewMode: vi.fn() })
    const read = renderRibbon({ viewMode: 'read', onViewMode: vi.fn() })
    expect(disabledIn(read)).toBeGreaterThan(disabledIn(rich))
    expect(read.querySelector<HTMLElement>('.rb-style .gs-dd-btn, .rb-style button')).not.toBeNull()
    expect(options(read).every((b) => !b.disabled)).toBe(true)
  })

  it('is absent for a .txt/.json file, which has only one surface', () => {
    const container = renderRibbon({ viewMode: 'rich', onViewMode: vi.fn(), sourceMode: true })
    expect(container.querySelector('.rb-view-seg')).toBeNull()
  })

  it('includes the modifier prefix in view-mode tooltips and disables Image Host when loading', () => {
    const container = renderRibbon({ viewMode: 'rich', onViewMode: vi.fn(), disabled: false })
    const tips = options(container).map((b) => b.dataset.tip ?? '')
    expect(tips[0]).toMatch(/\((?:⌘⌥|Ctrl\+Alt\+)1\)$/)
    expect(tips[1]).toMatch(/\((?:⌘⌥|Ctrl\+Alt\+)2\)$/)
    expect(tips[2]).toMatch(/\((?:⌘⌥|Ctrl\+Alt\+)3\)$/)

    const loading = renderRibbon({ viewMode: 'rich', onViewMode: vi.fn(), disabled: true })
    const imageHostBtn = loading.querySelector<HTMLButtonElement>(
      `button[aria-label="${strings.zh.imageHostTitle}"]`,
    )
    expect(imageHostBtn).not.toBeNull()
    expect(imageHostBtn!.disabled).toBe(true)
  })

  it('closes an open link popover when switching into Read mode', () => {
    const editor = makeEditor('Hello world\n')
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const baseProps = {
      editor,
      disabled: false,
      dirty: false,
      onSave: vi.fn(),
      onSaveAs: vi.fn(),
      onFind: vi.fn(),
      autoSave: false,
      onToggleAutoSave: vi.fn(),
      imageEnabled: true,
      onInsertImage: vi.fn(),
      onImageHost: vi.fn(),
      frontmatterOpen: false,
      onToggleFrontmatter: vi.fn(),
      outlineOpen: false,
      onToggleOutline: vi.fn(),
      hasOutline: false,
      backlinksOpen: false,
      tagsOpen: false,
      onToggleTags: vi.fn(),
      onToggleBacklinks: vi.fn(),
      onOpenGraph: vi.fn(),
      onCopyBlockLink: vi.fn(),
      spellcheck: true,
      onToggleSpellcheck: vi.fn(),
      mdTheme: 'default' as const,
      onMarkdownTheme: vi.fn(),
      mdPageSize: 'auto' as const,
      onMarkdownPageSize: vi.fn(),
      sourceViewOpen: false,
      onToggleSource: vi.fn(),
      onViewMode: vi.fn(),
    }
    act(() => {
      root.render(createElement(Ribbon, { ...baseProps, viewMode: 'rich' }))
    })
    cleanups.push(() => {
      act(() => root.unmount())
      container.remove()
    })

    const linkBtn = container.querySelector<HTMLButtonElement>('.rb-link-anchor > .rb-btn')!
    act(() => linkBtn.click())
    expect(container.querySelector('.rb-link-pop')).not.toBeNull()

    // Switch into Read mode: the link popover must close immediately
    act(() => {
      editor.setEditable(false, false)
      root.render(createElement(Ribbon, { ...baseProps, viewMode: 'read' }))
    })
    expect(container.querySelector('.rb-link-pop')).toBeNull()
  })
})

describe('view mode and callout strings', () => {
  const KEYS = [
    'viewModeTitle',
    'viewRich',
    'viewSplit',
    'viewRead',
    'codeLanguage',
    'alertNote',
    'alertTip',
    'alertImportant',
    'alertWarning',
    'alertCaution',
    'alertTypeTitle',
    'insertCallout',
  ] as const

  it('every one of the 23 locales carries every new label, non-empty', () => {
    const locales = Object.keys(strings) as Array<keyof typeof strings>
    expect(locales).toHaveLength(23)
    for (const lang of locales) {
      for (const key of KEYS) {
        const value = (strings[lang] as Record<string, string>)[key]
        expect(value, `${lang}.${key}`).toBeTruthy()
      }
    }
  })

  it('no assistant-era labels remain in any locale', () => {
    for (const [lang, table] of Object.entries(strings)) {
      for (const [key, value] of Object.entries(table)) {
        expect(key, `${lang}.${key}`).not.toMatch(/^(ai[A-Z]|redact)/)
        expect(value, `${lang}.${key}`).not.toMatch(/Genspark|genspark\.ai/)
      }
    }
  })
})
