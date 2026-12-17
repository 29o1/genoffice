import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { buildExtensions } from '../src/renderer/editor/extensions'
import { alertBlockStart } from '../src/renderer/editor/alertBlock'
import { footnoteDefStart } from '../src/renderer/editor/footnote'
import { blockIdMarkerKey } from '../src/renderer/editor/blockId'
import { wikiAliasDisplayKey } from '../src/renderer/editor/wikilink'
import { shikiPluginKey } from '../src/renderer/editor/shikiHighlight'
import { buildPrintHtml } from '../src/renderer/export/printHtml'
import { forceRenderAllDiagrams } from '../src/renderer/editor/diagrams'
import { resetMermaidCacheForTests } from '../src/renderer/editor/mermaid'
import { resetWavedromCacheForTests } from '../src/renderer/editor/wavedrom'
import { buildSourceMap, spliceMarkdown } from '../src/renderer/markdown/sourceSplice'
import { stripLegacyFencedDivs } from '../src/renderer/markdown/docText'
import type { WikiLinkResolved } from '../src/shared/ipc'

vi.mock('katex/dist/katex.min.css?inline', () => ({ default: '' }))

const editors: Editor[] = []

beforeEach(() => {
  resetMermaidCacheForTests()
  resetWavedromCacheForTests()
})

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function createEditor(
  markdown = '',
  options: {
    element?: HTMLElement
    wiki?: {
      resolve?: (from: string, targets: string[]) => Promise<Record<string, WikiLinkResolved>>
    }
  } = {},
): Editor {
  const editor = new Editor({
    ...(options.element ? { element: options.element } : {}),
    extensions: buildExtensions({
      slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
      slashItems: () => [],
      ...(options.wiki ? { wikiLink: options.wiki } : {}),
    }),
    content: '',
  })
  editors.push(editor)
  if (markdown) editor.commands.setContent(markdown, { contentType: 'markdown' })
  return editor
}

async function waitFor(check: () => boolean, timeoutMs = 10000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

function endOfBlock(editor: Editor, index: number): number {
  let pos = 0
  for (let i = 0; i < index; i++) pos += editor.state.doc.child(i).nodeSize
  return pos + editor.state.doc.child(index).nodeSize - 1
}

/** absolute document position of a text occurrence plus an optional character offset */
function textPos(editor: Editor, needle: string, offset = 0): number {
  let found = -1
  editor.state.doc.descendants((node, pos) => {
    if (found >= 0) return false
    if (node.isText && node.text) {
      const index = node.text.indexOf(needle)
      if (index >= 0) found = pos + index + offset
    }
    return found < 0
  })
  if (found < 0) throw new Error(`text not found: ${needle}`)
  return found
}

function codeBlockPos(editor: Editor, index = 0): number {
  let found = -1
  let count = 0
  editor.state.doc.descendants((node, pos) => {
    if (found >= 0) return false
    if (node.type.name === 'codeBlock') {
      if (count === index) found = pos
      count++
    }
    return true
  })
  if (found < 0) throw new Error('no code block')
  return found
}

class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = []
  observed = new Set<Element>()
  disconnected = false
  readonly rootMargin: string | undefined
  private readonly callback: IntersectionObserverCallback

  constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    this.callback = callback
    this.rootMargin = options?.rootMargin
    FakeIntersectionObserver.instances.push(this)
  }

  observe(target: Element): void {
    this.observed.add(target)
  }

  unobserve(target: Element): void {
    this.observed.delete(target)
  }

  disconnect(): void {
    this.disconnected = true
    this.observed.clear()
  }

  takeRecords(): IntersectionObserverEntry[] {
    return []
  }

  trigger(target: Element): void {
    this.callback(
      [{ target, isIntersecting: true, intersectionRatio: 1 } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver,
    )
  }
}

describe('native CodeBlockNodeView', () => {
  it('defers offscreen diagrams until intersecting and force-renders them for export', async () => {
    FakeIntersectionObserver.instances = []
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
    const host = document.createElement('div')
    document.body.appendChild(host)
    const source = '```wavedrom\n{ "signal": [{ "name": "clk", "wave": "p.." }] }\n```\n'
    const editor = createEditor(source, { element: host })
    const root = host.querySelector<HTMLElement>('.md-codeblock')!
    expect(root).not.toBeNull()
    expect(root.classList.contains('md-diagram-pending')).toBe(true)
    expect(root.querySelector('.md-diagram-preview')).toBeNull()
    expect(root.getAttribute('data-diagram')).toBeNull()
    const observer = FakeIntersectionObserver.instances[0]!
    expect(observer.rootMargin).toBe('400px 0px')
    expect(observer.observed.has(root)).toBe(true)

    await forceRenderAllDiagrams(editor.view.dom)
    expect(root.classList.contains('md-diagram-pending')).toBe(false)
    expect(root.getAttribute('data-diagram')).toBe('rendered')
    expect(root.querySelector('.md-diagram-preview')).not.toBeNull()
    host.remove()
  })

  it('renders a pending diagram once the shared observer reports it intersecting', async () => {
    FakeIntersectionObserver.instances = []
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
    const host = document.createElement('div')
    document.body.appendChild(host)
    const editor = createEditor(
      '```wavedrom\n{ "signal": [{ "name": "clk", "wave": "p.." }] }\n```\n',
      { element: host },
    )
    const root = host.querySelector<HTMLElement>('.md-codeblock')!
    expect(root.classList.contains('md-diagram-pending')).toBe(true)
    const observer = FakeIntersectionObserver.instances[0]!
    observer.trigger(root)
    await waitFor(() => host.querySelector('.md-diagram-preview') !== null)
    expect(root.getAttribute('data-diagram')).toBe('rendered')
    expect(root.classList.contains('md-diagram-pending')).toBe(false)
    expect(editor.state.doc.textContent).toContain('signal')
    host.remove()
  })

  it('folds long code blocks, auto-expands on caret entry, and prints the full source', () => {
    const lines = Array.from({ length: 50 }, (_, i) => `line ${i}`)
    const language = 'js'
    const markdown = `Intro.\n\n\`\`\`${language}\n${lines.join('\n')}\n\`\`\`\n\nOutro.\n`
    const editor = createEditor(markdown)
    const root = editor.view.dom.querySelector<HTMLElement>('.md-codeblock')!
    expect(root.classList.contains('md-codeblock-folded')).toBe(true)
    const foldBtn = root.querySelector<HTMLButtonElement>('.md-codeblock-fold-btn')!
    expect(foldBtn).not.toBeNull()
    expect(foldBtn.textContent).toContain('50')
    const footer = root.querySelector<HTMLButtonElement>('.md-codeblock-fold-footer')!
    expect(footer).not.toBeNull()
    expect(footer.textContent).toContain('50')

    const html = buildPrintHtml(editor.view.dom, 'Fold test')
    expect(html).not.toContain('md-codeblock-fold-btn')
    expect(html).not.toContain('md-codeblock-fold-footer')
    expect(html).not.toContain('md-codeblock-folded')
    expect(html).toContain('line 0')
    expect(html).toContain('line 49')

    const pos = codeBlockPos(editor)
    const outroStart = editor.state.doc.content.size - 7
    // The caret moving inside auto-expands; leaving folds it back by default.
    editor.commands.setTextSelection(pos + 3)
    expect(root.classList.contains('md-codeblock-folded')).toBe(false)
    expect(root.querySelector('.md-codeblock-fold-footer')).toBeNull()
    editor.commands.setTextSelection(outroStart)
    expect(root.classList.contains('md-codeblock-folded')).toBe(true)

    // A manual expand sticks when the caret leaves.
    root.querySelector<HTMLButtonElement>('.md-codeblock-fold-btn')!.click()
    expect(root.classList.contains('md-codeblock-folded')).toBe(false)
    editor.commands.setTextSelection(outroStart + 1)
    expect(root.classList.contains('md-codeblock-folded')).toBe(false)
  })
})

describe('bounded block tokenizers', () => {
  it('bounds probes to the current paragraph window while still finding local openers', () => {
    expect(alertBlockStart('Intro line\n> [!NOTE]\n> body')).toBe(11)
    expect(alertBlockStart('Intro line\n\n> [!NOTE]\n> body')).toBe(-1)
    expect(footnoteDefStart('Intro line\n[^1]: note')).toBe(11)
    expect(footnoteDefStart('Intro line\n\n[^1]: note')).toBe(-1)
  })

  it('stays fast on large prose and still parses real alerts and footnotes', () => {
    const prose = Array.from(
      { length: 3000 },
      (_, i) => `Paragraph ${i} with a normal sentence and no markers.`,
    )
    const large = `${prose.join('\n\n')}\n\n> [!WARNING]\n> after\n`
    const started = performance.now()
    for (let i = 0; i < 20; i++) {
      expect(alertBlockStart(large)).toBe(-1)
      expect(footnoteDefStart(large)).toBe(-1)
    }
    expect(performance.now() - started).toBeLessThan(500)

    const editor = createEditor(
      '# Title\n\n> [!WARNING]\n> alerted body\n\nText[^1].\n\n[^1]: footnote body\n',
    )
    const types: string[] = []
    editor.state.doc.descendants((node) => {
      if (['alertBlock', 'footnoteDefinition', 'footnoteReference'].includes(node.type.name)) {
        types.push(node.type.name)
      }
    })
    expect(types).toEqual(['alertBlock', 'footnoteReference', 'footnoteDefinition'])
  })
})

describe('incremental decoration plugins', () => {
  it('updates block id markers incrementally across prose and marker edits', () => {
    const editor = createEditor('First ^abc123\n\nSecond alpha\n\nThird ^xyz789')
    const markers = () =>
      [...editor.view.dom.querySelectorAll('.md-block-id')].map((el) => el.textContent)
    expect(markers()).toEqual(['^abc123', '^xyz789'])

    const secondStart = editor.state.doc.child(1).nodeSize + 1 + 1
    editor.view.dispatch(editor.state.tr.insertText(' beta', secondStart + 'Second'.length))
    expect(markers()).toEqual(['^abc123', '^xyz789'])
    expect(blockIdMarkerKey.getState(editor.state)!.find().length).toBe(2)

    // Editing the marker updates its decoration; removing it drops only it.
    const markerStart = textPos(editor, '^abc123')
    editor.view.dispatch(
      editor.state.tr.delete(markerStart + '^abc12'.length, markerStart + '^abc123'.length),
    )
    expect(markers()).toEqual(['^abc12', '^xyz789'])
    const shortenedStart = textPos(editor, '^abc12')
    editor.view.dispatch(editor.state.tr.delete(shortenedStart, shortenedStart + '^abc12'.length))
    expect(markers()).toEqual(['^xyz789'])
  })

  it('maps and rescans aliased links only around touched textblocks', () => {
    const editor = createEditor('Intro text.\n\n[[Note|Alias]] and [[Other|Second]]\n\nTail.\n')
    const hiddenTexts = () =>
      [...editor.view.dom.querySelectorAll('.wiki-alias-hidden')].map((el) => el.textContent)
    editor.commands.setTextSelection(editor.state.doc.content.size)
    expect(hiddenTexts()).toEqual(['[[Note|', ']]', '[[Other|', ']]'])

    // Selection moving between two spots outside links does not rebuild the set.
    const before = wikiAliasDisplayKey.getState(editor.state)!
    const tailPos = editor.state.doc.content.size - 2
    editor.commands.setTextSelection(tailPos)
    expect(wikiAliasDisplayKey.getState(editor.state)).toBe(before)

    editor.commands.setTextSelection(editor.state.doc.content.size)
    const first = before.links[0]!
    const tailInsert = textPos(editor, 'Tail.', 4)
    editor.view.dispatch(editor.state.tr.insertText('!', tailInsert))
    const shifted = wikiAliasDisplayKey.getState(editor.state)!.links
    expect(shifted[0]!.from).toBe(first.from)
    expect(hiddenTexts()).toEqual(['[[Note|', ']]', '[[Other|', ']]'])

    // Editing the alias itself refreshes that link's hidden syntax.
    const insideAlias = textPos(editor, 'Alias', 3)
    editor.view.dispatch(editor.state.tr.insertText('X', insideAlias))
    expect(editor.state.doc.textContent).toContain('[[Note|AliXas]]')
    expect(hiddenTexts()).toEqual(['[[Note|', ']]', '[[Other|', ']]'])
  })

  it('keeps Shiki decorations through prose edits and prunes a code block turned into prose', async () => {
    const editor = createEditor(
      'Before\n\n```ts\nconst a = 1\n```\n\n```ts\nconst b = 2\n```\n\nTail\n',
    )
    await waitFor(
      () =>
        shikiPluginKey.getState(editor.state)?.hasUncached === false &&
        shikiPluginKey.getState(editor.state)!.decorations.find().length > 0,
    )
    const workSeq = shikiPluginKey.getState(editor.state)!.workSeq
    const before = shikiPluginKey.getState(editor.state)!.decorations.find()
    editor.view.dispatch(editor.state.tr.insertText('!', 1))
    const afterProse = shikiPluginKey.getState(editor.state)!
    expect(afterProse.hasUncached).toBe(false)
    expect(afterProse.workSeq).toBe(workSeq)
    expect(afterProse.decorations.find()).toHaveLength(before.length)

    const firstCode = codeBlockPos(editor)
    editor.commands.setTextSelection(firstCode + 3)
    editor.commands.setParagraph()
    const kept = shikiPluginKey.getState(editor.state)!.decorations.find()
    expect(kept.length).toBeGreaterThan(0)
    const firstParaEnd = editor.state.doc.child(1).nodeSize + 1
    expect(kept.every((deco) => deco.from > firstParaEnd)).toBe(true)
  })

  it('skips full-document wiki resolution while typing prose in a link-free document', async () => {
    const resolve = vi.fn(async () => ({}))
    const paragraphs = Array.from(
      { length: 1200 },
      (_, i) => `Paragraph ${i} has ordinary prose without any links.`,
    )
    const editor = createEditor(paragraphs.join('\n\n'), {
      wiki: { resolve },
    })
    await new Promise((resolveWait) => setTimeout(resolveWait, 200))
    expect(resolve).not.toHaveBeenCalled()
    const started = performance.now()
    for (let i = 0; i < 30; i++) {
      editor.view.dispatch(editor.state.tr.insertText('x', 1 + i))
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 200))
    expect(performance.now() - started).toBeLessThan(1500)
    expect(resolve).not.toHaveBeenCalled()
  })
})

function pressKey(editor: Editor, key: string): boolean {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  const handled = editor.view.someProp('handleKeyDown', (handler) => handler(editor.view, event))
  return handled === true || event.defaultPrevented
}

describe('round 1 engine regressions', () => {
  it('resolves an embed-only document loaded into a settled empty editor', async () => {
    const resolve = vi.fn(async (_from: string, targets: string[]) => {
      const out: Record<string, WikiLinkResolved> = {}
      for (const target of targets) {
        out[target] = { path: `/vault/${target}`, fragment: '', found: true }
      }
      return out
    })
    const editor = createEditor('', { wiki: { resolve } })
    await new Promise((resolveWait) => setTimeout(resolveWait, 220))
    expect(resolve).not.toHaveBeenCalled()
    editor.commands.setContent('![[image.png]]', { contentType: 'markdown' })
    await waitFor(() => resolve.mock.calls.length > 0)
    await waitFor(() => editor.view.dom.querySelector('.wiki-embed-resolved') !== null)
    expect(resolve.mock.calls[0]![1]).toEqual(['image.png'])
  })

  it('re-resolves a split wiki link after joining paragraphs with Backspace', async () => {
    const resolve = vi.fn(async (_from: string, targets: string[]) => {
      const out: Record<string, WikiLinkResolved> = {}
      for (const target of targets) {
        out[target] = { path: '/notes/Note.md', fragment: '', found: true }
      }
      return out
    })
    const editor = createEditor('[[Note]]', { wiki: { resolve } })
    await waitFor(() => editor.view.dom.querySelector('.wiki-link-resolved') !== null)

    // Split inside the literal while preserving the wikiLink mark on both sides.
    const splitPos = textPos(editor, '[[Note]]', '[[Note'.length)
    editor.view.dispatch(editor.state.tr.split(splitPos))
    expect(editor.state.doc.childCount).toBeGreaterThanOrEqual(2)
    await new Promise((resolveWait) => setTimeout(resolveWait, 220))

    const secondStart = editor.state.doc.child(0).nodeSize + 1
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, secondStart)),
    )
    const callsBeforeJoin = resolve.mock.calls.length
    expect(pressKey(editor, 'Backspace')).toBe(true)
    expect(editor.state.doc.textContent).toBe('[[Note]]')
    await waitFor(() => resolve.mock.calls.length > callsBeforeJoin)
    await waitFor(() => editor.view.dom.querySelector('.wiki-link-resolved') !== null)
    expect(resolve.mock.calls[resolve.mock.calls.length - 1]![1]).toEqual(['Note'])
  })

  it('resets a Shiki viewport window cleanly on full-document setContent', async () => {
    const editor = createEditor('```ts\nconst first = 1\n```\n')
    await waitFor(
      () =>
        shikiPluginKey.getState(editor.state)?.hasUncached === false &&
        shikiPluginKey.getState(editor.state)!.decorations.find().length > 0,
    )
    const beforeWorkSeq = shikiPluginKey.getState(editor.state)!.workSeq
    editor.view.dispatch(
      editor.state.tr
        .setMeta(shikiPluginKey, { window: { from: 0, to: editor.state.doc.content.size } })
        .setMeta('addToHistory', false)
        .setMeta('uiOnly', true),
    )
    expect(shikiPluginKey.getState(editor.state)?.window).not.toBeNull()

    editor.commands.setContent('```ts\nconst second = 2\n```\n', { contentType: 'markdown' })
    const afterReplace = shikiPluginKey.getState(editor.state)!
    expect(afterReplace.window).toBeNull()
    expect(afterReplace.workSeq).toBeGreaterThan(beforeWorkSeq)
    await waitFor(() => {
      const state = shikiPluginKey.getState(editor.state)!
      return state.hasUncached === false && state.decorations.find().length > 0
    })
    expect(shikiPluginKey.getState(editor.state)!.window).toBeNull()
    expect(editor.state.doc.textContent).toContain('const second = 2')
    expect(editor.state.doc.textContent).not.toContain('const first = 1')
  })

  it('closes an open language menu and rejects picks when editability flips to false', async () => {
    const frames = new Map<number, FrameRequestCallback>()
    let frameSeq = 1
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      const id = frameSeq++
      frames.set(id, callback)
      return id
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      frames.delete(id)
    })
    const source = Array.from(
      { length: 40 },
      (_, index) => `\`\`\`ts\nconst value${index} = ${index}\n\`\`\``,
    ).join('\n\n')
    const editor = createEditor(source)
    const roots = [...editor.view.dom.querySelectorAll<HTMLElement>('.md-codeblock')]
    expect(roots).toHaveLength(40)
    const trigger = roots[roots.length - 1]!.querySelector<HTMLButtonElement>(
      '.md-codeblock-lang .gs-dd-btn',
    )!
    trigger.click()
    const menu = document.querySelector<HTMLElement>('.gs-dd-menu')
    expect(menu).not.toBeNull()
    const pythonItem = menu!.querySelector<HTMLButtonElement>('.gs-dd-item[data-value="python"]')!

    editor.setEditable(false, false)
    editor.view.dispatch(editor.state.tr.setMeta('uiOnly', true).setMeta('addToHistory', false))
    expect(document.querySelector('.gs-dd-menu')).toBeNull()
    pythonItem.click()
    await Promise.resolve()
    const languages: string[] = []
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'codeBlock') languages.push(String(node.attrs.language))
    })
    expect(languages).toEqual(Array.from({ length: 40 }, () => 'ts'))
  })

  it('preserves ProseMirror-selectednode on an alert root across locale refresh', async () => {
    const editor = createEditor('> [!NOTE]\n> alert body\n')
    let alertPos = -1
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'alertBlock') alertPos = pos
    })
    expect(alertPos).toBeGreaterThanOrEqual(0)
    editor.view.dispatch(
      editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, alertPos)),
    )
    const root = editor.view.dom.querySelector<HTMLElement>('.md-alert')!
    expect(root.classList.contains('ProseMirror-selectednode')).toBe(true)
    const iconBefore = root.querySelector('.md-alert-icon')
    const previousLang = document.documentElement.lang
    document.documentElement.lang = previousLang === 'en' ? 'fr' : 'en'
    await waitFor(() => root.querySelector('.md-alert-icon') !== iconBefore)
    expect(root.classList.contains('ProseMirror-selectednode')).toBe(true)
    document.documentElement.lang = previousLang
  })

  it('clears the Shiki viewport window when deleting a code block drops count to or below threshold', async () => {
    const blocks = Array.from(
      { length: 25 },
      (_, i) => `\`\`\`ts\nconst v${i} = ${i}\n\`\`\``,
    ).join('\n\n')
    const editor = createEditor(blocks)
    // Simulate an active viewport window covering only the first code block.
    const first = editor.state.doc.child(0)
    editor.view.dispatch(
      editor.state.tr
        .setMeta(shikiPluginKey, { window: { from: 0, to: first.nodeSize } })
        .setMeta('addToHistory', false)
        .setMeta('uiOnly', true),
    )
    expect(shikiPluginKey.getState(editor.state)!.window).not.toBeNull()

    // Convert the last code block (outside the window) into a paragraph -> 24 blocks remain.
    let lastCodePos = -1
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'codeBlock') lastCodePos = pos
    })
    editor.commands.setTextSelection(lastCodePos + 1)
    editor.commands.setParagraph()
    expect(shikiPluginKey.getState(editor.state)!.window).toBeNull()
  })

  it('keeps hidden dropdown items collapsed and scopes codeblock containment to large docs', async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const css = readFileSync(join(__dirname, '../src/renderer/codeblock.css'), 'utf8')
    expect(css).toMatch(/\.gs-dd-menu\s+\.gs-dd-item\[hidden\]\s*\{[^}]*display:\s*none;/)
    expect(css).toMatch(
      /\.doc-page\.doc-large\s+\.doc-editor\s+\.md-codeblock\s*\{[^}]*content-visibility:\s*auto;/,
    )
    expect(css).not.toMatch(
      /(?:^|\n)\.doc-editor\s+\.md-codeblock\s*\{[^}]*content-visibility:\s*auto;/,
    )
  })
})

describe('fast parsers and source splice', () => {
  it('skips legacy fence scanning on documents without ::: markers', () => {
    const plain = '# Title\n\nBody text with no legacy fences.\n'
    expect(stripLegacyFencedDivs(plain)).toBe(plain)
  })

  it('uses reference-equal nodes for untouched blocks while splicing one edit losslessly', () => {
    const source = '# Title\n\nPara *one*.\n\n- a\n- b\n\nLast para.\n'
    const editor = createEditor()
    editor.commands.setContent(source, { contentType: 'markdown' })
    const map = buildSourceMap(editor, editor.state.doc, source)!
    expect(map).not.toBeNull()
    expect(map.nodes).toBeDefined()
    expect(map.nodes!.length).toBe(editor.state.doc.childCount)
    const originalChildren = map.nodes!
    const untouched = originalChildren[3]!
    const toJSONSpy = vi.spyOn(untouched, 'toJSON')

    editor.commands.insertContentAt(endOfBlock(editor, 0), ' edited')
    expect(editor.state.doc.child(3)).toBe(untouched)
    const saved = spliceMarkdown(editor, editor.state.doc, map)
    expect(saved).toContain('# Title edited')
    expect(saved).toContain('Para *one*.')
    expect(saved).toContain('- a\n- b')
    expect(saved).toContain('Last para.')
    expect(toJSONSpy).not.toHaveBeenCalled()
  })
})
