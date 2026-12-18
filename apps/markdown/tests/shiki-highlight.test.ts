import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { Editor } from '@tiptap/core'
import { EditorContent } from '@tiptap/react'
import type { DecorationSet } from '@tiptap/pm/view'
import { buildExtensions } from '../src/renderer/editor/extensions'
import { shikiPluginKey } from '../src/renderer/editor/shikiHighlight'
import {
  clearHighlightCache,
  getCachedHighlight,
  highlightCode,
  resolveCodeTheme,
  resolveLanguage,
  resolveShikiTheme,
  watchCodeTheme,
} from '../src/renderer/editor/shikiHighlighter'

const root = document.documentElement
const THEME_ATTRS = ['data-theme', 'data-doc-theme', 'data-markdown-theme']

function clearThemeAttrs(): void {
  for (const name of THEME_ATTRS) root.removeAttribute(name)
}

function prefersDark(dark: boolean) {
  return (query: string) => ({ matches: dark && query.includes('dark') })
}

const editors: Editor[] = []
const cleanups: Array<() => void> = []

function makeEditor(markdown: string, editable = true): Editor {
  const editor = new Editor({
    extensions: buildExtensions({
      slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
      slashItems: () => [],
    }),
    content: markdown,
    contentType: 'markdown',
    editable,
  })
  editors.push(editor)
  return editor
}

function decorations(editor: Editor): DecorationSet {
  return shikiPluginKey.getState(editor.state)!.decorations
}

async function waitFor(check: () => boolean, timeoutMs = 10000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  clearThemeAttrs()
})

afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup())
  editors.splice(0).forEach((editor) => editor.destroy())
  clearThemeAttrs()
  vi.unstubAllGlobals()
})

describe('code theme selection', () => {
  it('follows data-theme', () => {
    root.setAttribute('data-theme', 'dark')
    expect(resolveCodeTheme(root, prefersDark(false))).toBe('dark')
    root.setAttribute('data-theme', 'light')
    expect(resolveCodeTheme(root, prefersDark(true))).toBe('light')
  })

  it('falls back to prefers-color-scheme when data-theme is unset', () => {
    expect(resolveCodeTheme(root, prefersDark(true))).toBe('dark')
    expect(resolveCodeTheme(root, prefersDark(false))).toBe('light')
    // no matchMedia at all (jsdom) means light
    expect(resolveCodeTheme(root, undefined)).toBe('light')
  })

  it('honors a forced light document page and paper themes', () => {
    root.setAttribute('data-theme', 'dark')
    root.setAttribute('data-doc-theme', 'light')
    expect(resolveCodeTheme(root, prefersDark(true))).toBe('light')
    // 'dark' document theme behaves as follow
    root.setAttribute('data-doc-theme', 'dark')
    expect(resolveCodeTheme(root, prefersDark(false))).toBe('dark')
    root.setAttribute('data-markdown-theme', 'nord')
    root.setAttribute('data-doc-theme', 'light')
    expect(resolveCodeTheme(root, prefersDark(false))).toBe('dark')
    root.setAttribute('data-markdown-theme', 'notion-light')
    expect(resolveCodeTheme(root, prefersDark(true))).toBe('light')
  })

  it('exposes a pure Shiki theme-name resolver', () => {
    expect(resolveShikiTheme(root, true)).toBe('github-dark')
    expect(resolveShikiTheme(root, false)).toBe('github-light')
    for (const darkPaper of ['notion-dark', 'drake-dark', 'nord', 'blubook']) {
      root.setAttribute('data-markdown-theme', darkPaper)
      expect(resolveShikiTheme(root, false)).toBe('github-dark')
    }
    for (const lightPaper of ['notion-light', 'newsprint']) {
      root.setAttribute('data-markdown-theme', lightPaper)
      expect(resolveShikiTheme(root, true)).toBe('github-light')
    }
    root.setAttribute('data-markdown-theme', 'default')
    root.setAttribute('data-theme', 'dark')
    root.setAttribute('data-doc-theme', 'light')
    expect(resolveShikiTheme(root, true)).toBe('github-light')
    root.removeAttribute('data-doc-theme')
    expect(resolveShikiTheme(root, false)).toBe('github-dark')
  })

  it('notifies on root attribute and prefers-color-scheme changes', async () => {
    let darkScheme = false
    const listeners = new Set<() => void>()
    vi.stubGlobal('matchMedia', () => ({
      get matches() {
        return darkScheme
      },
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    }))

    const seen: string[] = []
    const stop = watchCodeTheme((theme) => seen.push(theme))
    darkScheme = true
    listeners.forEach((fn) => fn())
    root.setAttribute('data-doc-theme', 'light')
    await Promise.resolve()
    root.setAttribute('data-markdown-theme', 'drake-dark')
    await Promise.resolve()
    stop()
    root.removeAttribute('data-markdown-theme')
    await Promise.resolve()
    expect(seen).toEqual(['dark', 'light', 'dark'])
    expect(listeners.size).toBe(0)
  })
})

describe('language resolution', () => {
  it('maps aliases to canonical ids', () => {
    expect(resolveLanguage('ts')).toBe('typescript')
    expect(resolveLanguage('JS')).toBe('javascript')
    expect(resolveLanguage('sh')).toBe('bash')
    expect(resolveLanguage('py')).toBe('python')
    expect(resolveLanguage('yml')).toBe('yaml')
    expect(resolveLanguage('md')).toBe('markdown')
    expect(resolveLanguage('objective-c')).toBe('objectivec')
    expect(resolveLanguage('ts title="a.ts"')).toBe('typescript')
  })

  it('keeps plain text, diagrams and unknown names unhighlighted', () => {
    for (const lang of [
      null,
      undefined,
      '',
      'plaintext',
      'text',
      'mermaid',
      'wavedrom',
      'klingon',
    ]) {
      expect(resolveLanguage(lang)).toBeNull()
    }
  })
})

describe('token highlighting', () => {
  beforeEach(() => clearHighlightCache())

  it('colors TypeScript tokens', async () => {
    const code = 'const answer: number = 42\n'
    const spans = await highlightCode(code, 'ts', 'light')
    expect(spans).not.toBeNull()
    expect(spans!.length).toBeGreaterThan(1)
    expect(spans!.every((span) => /color: #[0-9a-f]{6}/i.test(span.style))).toBe(true)
    const keyword = spans!.find((span) => code.slice(span.from, span.to) === 'const')
    expect(keyword).toBeDefined()
    expect(getCachedHighlight(code, 'typescript', 'light')).toBe(spans)
  })

  it('colors Python tokens differently per theme', async () => {
    const code = 'def greet(name):\n    return f"hi {name}"\n'
    const light = await highlightCode(code, 'python', 'light')
    const dark = await highlightCode(code, 'py', 'dark')
    expect(light!.length).toBeGreaterThan(1)
    expect(dark!.length).toBeGreaterThan(1)
    const def = (spans: typeof light) =>
      spans!.find((s) => code.slice(s.from, s.to) === 'def')!.style
    expect(def(light)).not.toBe(def(dark))
  })

  it('falls back to plain text for unknown languages without throwing', async () => {
    await expect(highlightCode('just words', 'klingon', 'light')).resolves.toBeNull()
    await expect(highlightCode('graph TD; A-->B', 'mermaid', 'dark')).resolves.toBeNull()
    expect(getCachedHighlight('x', 'klingon', 'light')).toBeNull()
  })

  it('recovers after a transient language grammar load failure', async () => {
    vi.resetModules()
    let attempts = 0
    vi.doMock('shiki/langs/zig.mjs', async () => {
      attempts++
      if (attempts === 1) throw new Error('transient chunk error')
      return await vi.importActual('shiki/langs/zig.mjs')
    })
    try {
      const mod = await import('../src/renderer/editor/shikiHighlighter')
      // First call fails transiently -> returns null without caching the failure
      await expect(mod.highlightCode('const x = 1\n', 'zig', 'light')).resolves.toBeNull()
      expect(mod.getCachedHighlight('const x = 1\n', 'zig', 'light')).toBeUndefined()
      // Second call retries the evicted loader and succeeds
      const spans = await mod.highlightCode('const x = 1\n', 'zig', 'light')
      expect(spans).not.toBeNull()
      expect(spans!.length).toBeGreaterThan(0)
      expect(attempts).toBe(2)
    } finally {
      vi.doUnmock('shiki/langs/zig.mjs')
      vi.resetModules()
    }
  })
})

describe('decoration plugin', () => {
  const markdown = [
    '# Title',
    '',
    '```ts',
    'const answer: number = 42',
    'function greet(name: string) {',
    '  return `hi ${name}`',
    '}',
    '```',
    '',
    'Some text.',
    '',
    '```python',
    'def f(x):',
    '    return x * 2',
    '```',
    '',
    '```mermaid',
    'graph TD; A-->B',
    '```',
    '',
  ].join('\n')

  it('decorates code blocks without changing the markdown', async () => {
    const editor = makeEditor(markdown)
    // settle unrelated first-transaction normalization (trailing paragraph) before the baseline
    editor.view.dispatch(editor.state.tr.setMeta('uiOnly', true).setMeta('addToHistory', false))
    const before = editor.getMarkdown()
    const docBefore = editor.state.doc
    let dirtyTransactions = 0
    let shikiTransactions = 0
    editor.on('transaction', ({ transaction }) => {
      if (transaction.getMeta(shikiPluginKey)) {
        shikiTransactions++
        expect(transaction.docChanged).toBe(false)
        expect(transaction.getMeta('addToHistory')).toBe(false)
      }
      if (!transaction.getMeta('uiOnly')) dirtyTransactions++
    })

    await waitFor(() => decorations(editor).find().length > 0)
    const found = decorations(editor).find()
    expect(found.length).toBeGreaterThan(3)

    // every decoration sits inside a highlightable code block
    const blocks: Array<{ from: number; to: number; lang: string }> = []
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'codeBlock') {
        blocks.push({ from: pos + 1, to: pos + node.nodeSize - 1, lang: node.attrs.language })
      }
    })
    for (const deco of found) {
      const block = blocks.find((b) => deco.from >= b.from && deco.to <= b.to)
      expect(block).toBeDefined()
      expect(block!.lang).not.toBe('mermaid')
    }
    await waitFor(() => {
      const langs = new Set(
        decorations(editor)
          .find()
          .map((d) => blocks.find((b) => d.from >= b.from && d.to <= b.to)!.lang),
      )
      return langs.has('ts') && langs.has('python')
    })

    // decorations carry inline color styles
    const styles = decorations(editor)
      .find()
      .map((d) => (d as unknown as { type: { attrs: { style: string } } }).type.attrs.style)
    expect(styles.some((style) => /^color: #[0-9a-f]{6}/i.test(style))).toBe(true)

    expect(shikiTransactions).toBeGreaterThan(0)
    expect(editor.state.doc).toBe(docBefore)
    expect(editor.getMarkdown()).toBe(before)
    expect(dirtyTransactions).toBe(0)
  })

  it('maps decorations through edits and re-highlights', async () => {
    const editor = makeEditor(markdown)
    await waitFor(() => decorations(editor).find().length > 0)
    let codeStart = -1
    editor.state.doc.descendants((node, pos) => {
      if (codeStart < 0 && node.type.name === 'codeBlock') codeStart = pos + 1
    })
    const firstBefore = decorations(editor).find(codeStart, codeStart + 5)[0]!
    editor.commands.insertContentAt(codeStart, '// note\n')
    // mapped immediately, before the async pass finishes
    const shifted = decorations(editor).find(codeStart + 8, codeStart + 13)[0]
    expect(shifted?.from).toBe(firstBefore.from + 8)
    // the comment gets its own color once the new text is highlighted
    await waitFor(() => decorations(editor).find(codeStart, codeStart + 7).length > 0)
    expect(editor.getMarkdown()).toContain('```ts\n// note\nconst answer')
    // undo history is untouched by the decoration refreshes
    editor.commands.undo()
    expect(editor.getMarkdown()).not.toContain('// note')
  })

  it('switches token colors when the theme changes', async () => {
    root.setAttribute('data-theme', 'light')
    const editor = makeEditor('```ts\nconst a = 1\n```\n')
    await waitFor(() => decorations(editor).find().length > 0)
    const lightStyles = decorations(editor)
      .find()
      .map((d) => (d as unknown as { type: { attrs: { style: string } } }).type.attrs.style)
    root.setAttribute('data-theme', 'dark')
    await waitFor(() => shikiPluginKey.getState(editor.state)!.theme === 'dark')
    await waitFor(() => {
      const styles = decorations(editor)
        .find()
        .map((d) => (d as unknown as { type: { attrs: { style: string } } }).type.attrs.style)
      return styles.length > 0 && styles.join() !== lightStyles.join()
    })
  })

  it('decorates in read-only mode and drops colors when the fence turns plain', async () => {
    const editor = makeEditor('```ts\nconst a = 1\n```\n', false)
    await waitFor(() => decorations(editor).find().length > 0)
    editor.setEditable(true)
    editor.commands.setTextSelection(3)
    editor.commands.updateAttributes('codeBlock', { language: 'klingon' })
    expect(decorations(editor).find()).toHaveLength(0)
    expect(editor.getMarkdown().trimEnd()).toBe('```klingon\nconst a = 1\n```')
  })

  it('marks inline token spans with data-shiki="1" and prunes them when a codeBlock turns into prose', async () => {
    const editor = makeEditor('```ts\nconst a = 1\n```\n\n```ts\nconst b = 2\n```\n')
    await waitFor(
      () =>
        shikiPluginKey.getState(editor.state)?.hasUncached === false &&
        decorations(editor).find().length >= 6,
    )

    const initial = decorations(editor).find()
    expect(
      initial.every(
        (d) =>
          (d as unknown as { type: { attrs: Record<string, string> } }).type.attrs['data-shiki'] ===
          '1',
      ),
    ).toBe(true)

    // Convert the first codeBlock into a paragraph; its decorations must disappear
    // while the second codeBlock keeps its highlighting.
    editor.commands.setTextSelection(3)
    editor.commands.setParagraph()
    const afterPara = decorations(editor).find()
    expect(afterPara.length).toBeGreaterThan(0)
    const firstParaEnd = editor.state.doc.child(0).nodeSize
    expect(afterPara.every((d) => d.from > firstParaEnd)).toBe(true)

    // Convert the remaining codeBlock into a heading; zero decorations may remain.
    let secondCodePos = -1
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'codeBlock') secondCodePos = pos + 1
    })
    expect(secondCodePos).toBeGreaterThan(0)
    editor.commands.setTextSelection(secondCodePos)
    editor.commands.setHeading({ level: 2 })
    expect(decorations(editor).find()).toHaveLength(0)
  })

  it('does not schedule highlight work or touch code blocks while typing in prose', async () => {
    const editor = makeEditor('Hello\n\n```ts\nconst x = 1\n```\n')
    await waitFor(() => decorations(editor).find().length > 0)
    expect(shikiPluginKey.getState(editor.state)?.hasUncached).toBe(false)

    const workSeqBefore = shikiPluginKey.getState(editor.state)?.workSeq
    let shikiRefreshes = 0
    editor.on('transaction', ({ transaction }) => {
      if (transaction.getMeta(shikiPluginKey)) shikiRefreshes++
    })

    editor.commands.insertContentAt(6, ' world')
    expect(shikiPluginKey.getState(editor.state)?.hasUncached).toBe(false)
    expect(shikiPluginKey.getState(editor.state)?.workSeq).toBe(workSeqBefore)
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(shikiRefreshes).toBe(0)
  })
})

describe('code block header bar', () => {
  it('switches language picker to a static pill in Read mode while Copy stays active', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })

    const editor = makeEditor('```ts\nconst answer = 42\n```\n', true)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const reactRoot = createRoot(container)
    cleanups.push(() => {
      act(() => reactRoot.unmount())
      container.remove()
    })
    await act(async () => {
      reactRoot.render(createElement(EditorContent, { editor }))
      await Promise.resolve()
    })

    await waitFor(() => container.querySelector('.md-codeblock-bar') !== null)
    expect(container.querySelector('.md-codeblock-lang .gs-dd-btn')).not.toBeNull()
    expect(container.querySelector('.md-codeblock-lang-pill')).toBeNull()

    // App Read-mode contract: setEditable(false, false) + empty uiOnly transaction
    act(() => {
      editor.setEditable(false, false)
      editor.view.dispatch(editor.state.tr.setMeta('uiOnly', true).setMeta('addToHistory', false))
    })

    await waitFor(() => container.querySelector('.md-codeblock-lang-pill') !== null)
    expect(container.querySelector('.md-codeblock-lang-pill')?.textContent).toBe('ts')
    expect(container.querySelector('.md-codeblock-lang')).toBeNull()

    const copyBtn = container.querySelector<HTMLButtonElement>('.md-codeblock-copy')!
    expect(copyBtn).not.toBeNull()
    await act(async () => {
      copyBtn.click()
      await Promise.resolve()
    })
    expect(writeText).toHaveBeenCalledWith('const answer = 42')
    expect(copyBtn.getAttribute('data-copied')).toBe('true')
  })

  it('lists all Shiki-supported languages in the language picker', async () => {
    const editor = makeEditor('```plaintext\nx\n```\n', true)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const reactRoot = createRoot(container)
    cleanups.push(() => {
      act(() => reactRoot.unmount())
      container.remove()
    })
    await act(async () => {
      reactRoot.render(createElement(EditorContent, { editor }))
      await Promise.resolve()
    })

    await waitFor(() => container.querySelector('.md-codeblock-lang .gs-dd-btn') !== null)
    const trigger = container.querySelector<HTMLButtonElement>('.md-codeblock-lang .gs-dd-btn')!
    act(() => trigger.click())
    const labels = [...document.querySelectorAll('.gs-dd-item')].map((el) => el.textContent?.trim())
    for (const lang of [
      'dart',
      'elixir',
      'haskell',
      'ini',
      'jsonc',
      'jsx',
      'latex',
      'makefile',
      'perl',
      'powershell',
      'toml',
      'tsx',
      'vue',
      'zig',
    ]) {
      expect(labels, `picker should include ${lang}`).toContain(lang)
    }
  })

  it('collapses rendered diagrams and hides source editing while keeping inspect semantics in Read mode', async () => {
    const editor = makeEditor(
      '```wavedrom\n{ "signal": [{ "name": "clk", "wave": "p.." }] }\n```\n',
      true,
    )
    const container = document.createElement('div')
    document.body.appendChild(container)
    const reactRoot = createRoot(container)
    cleanups.push(() => {
      act(() => reactRoot.unmount())
      container.remove()
    })
    await act(async () => {
      reactRoot.render(createElement(EditorContent, { editor }))
      await Promise.resolve()
    })

    await waitFor(() => container.querySelector('.md-diagram-preview') !== null)
    // Put caret inside the diagram block so source is expanded while editable
    act(() => {
      editor.commands.setTextSelection(2)
    })
    await waitFor(
      () => !container.querySelector('.md-codeblock')?.classList.contains('md-diagram-collapsed'),
    )
    const preview = container.querySelector<HTMLElement>('.md-diagram-preview')!
    expect(preview.getAttribute('role')).toBe('button')
    expect(preview.getAttribute('tabindex')).toBe('0')

    // Switch to Read mode: diagram collapses even though caret was inside,
    // stays clickable to inspect in the lightbox, and hides the Edit Source action.
    act(() => {
      editor.setEditable(false, false)
      editor.view.dispatch(editor.state.tr.setMeta('uiOnly', true).setMeta('addToHistory', false))
    })
    await waitFor(
      () =>
        container.querySelector('.md-codeblock')?.classList.contains('md-diagram-collapsed') ===
        true,
    )
    const readPreview = container.querySelector<HTMLElement>('.md-diagram-preview')!
    expect(readPreview.getAttribute('role')).toBe('button')
    expect(readPreview.getAttribute('tabindex')).toBe('0')
    const editBtn = container.querySelector<HTMLButtonElement>('.md-diagram-edit-btn')
    expect(editBtn?.hidden).toBe(true)
  })
})
