import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { Editor } from '@tiptap/core'
import { EditorContent } from '@tiptap/react'
import { buildExtensions } from '../src/renderer/editor/extensions'
import { diagramLanguage, splitInfoString } from '../src/renderer/editor/diagrams'
import { resolveLanguage } from '../src/renderer/editor/shikiHighlighter'
import { strings } from '../src/renderer/i18n/strings'

const editors: Editor[] = []
const cleanups: Array<() => void> = []

beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true))
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup())
  editors.splice(0).forEach((editor) => editor.destroy())
  vi.unstubAllGlobals()
})

function createEditor(markdown: string): Editor {
  const editor = new Editor({
    extensions: buildExtensions({
      slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
      slashItems: () => [],
    }),
    content: markdown,
    contentType: 'markdown',
  })
  editors.push(editor)
  return editor
}

async function waitFor(check: () => boolean, timeoutMs = 5000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

describe('splitInfoString', () => {
  it('splits the language name from trailing metadata', () => {
    expect(splitInfoString('ts title="x"')).toEqual({ name: 'ts', meta: 'title="x"' })
    expect(splitInfoString('  mermaid   title="diagram"  ')).toEqual({
      name: 'mermaid',
      meta: 'title="diagram"',
    })
    expect(splitInfoString('python')).toEqual({ name: 'python', meta: '' })
    expect(splitInfoString('')).toEqual({ name: '', meta: '' })
    expect(splitInfoString(null)).toEqual({ name: '', meta: '' })
  })

  it('resolves diagrams and Shiki languages from full info strings', () => {
    expect(diagramLanguage('mermaid title="x"')).toBe('mermaid')
    expect(diagramLanguage('wavedrom')).toBe('wavedrom')
    expect(diagramLanguage('ts')).toBeNull()
    expect(resolveLanguage('ts title="x"')).toBe('typescript')
    expect(resolveLanguage('mermaid title="x"')).toBeNull()
  })

  it('keeps the full fence info string in the code block attr and serialization', () => {
    const editor = createEditor('```mermaid title="x"\nflowchart LR\n  A --> B\n```\n')
    expect(editor.state.doc.firstChild?.attrs.language).toBe('mermaid title="x"')
    expect(editor.getMarkdown()).toContain('```mermaid title="x"')
  })
})

describe('CodeBlockView info string display', () => {
  it('shows a clean badge name, exposes the full info string, searches languages and preserves meta', async () => {
    const editor = createEditor('```ts title="x"\nconst a = 1\n```\n')
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    cleanups.push(() => {
      act(() => root.unmount())
      container.remove()
    })
    await act(async () => {
      root.render(createElement(EditorContent, { editor }))
      await Promise.resolve()
    })
    await waitFor(() => container.querySelector('.md-codeblock-lang .gs-dd-btn') !== null)
    const trigger = container.querySelector<HTMLButtonElement>('.md-codeblock-lang .gs-dd-btn')!
    expect(trigger.textContent?.trim()).toBe('ts')
    expect(trigger.getAttribute('data-tip')).toBe('ts title="x"')
    act(() => trigger.click())
    const search = document.querySelector<HTMLInputElement>('.gs-dd-search')!
    expect(search.placeholder).toBe(strings.zh.codeLanguageSearch)
    const items = [...document.querySelectorAll<HTMLButtonElement>('.gs-dd-item')]
    expect(items[0]?.textContent?.trim()).toBe('plaintext')
    const python = items.find((item) => item.dataset.value === 'python')!
    act(() => python.click())
    expect(editor.state.doc.firstChild?.attrs.language).toBe('python title="x"')

    act(() => {
      editor.setEditable(false, false)
      editor.view.dispatch(editor.state.tr.setMeta('uiOnly', true).setMeta('addToHistory', false))
    })
    await waitFor(() => container.querySelector('.md-codeblock-lang-pill') !== null)
    const pill = container.querySelector<HTMLElement>('.md-codeblock-lang-pill')!
    expect(pill.textContent).toBe('python')
    expect(pill.title).toBe('python title="x"')
  })
})
