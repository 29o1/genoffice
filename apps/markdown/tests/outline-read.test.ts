import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { Editor } from '@tiptap/core'
import { buildExtensions } from '../src/renderer/editor/extensions'
import { collectOutline } from '../src/renderer/editor/outline'
import {
  computeActiveOutlinePos,
  focusReadScroller,
  headingElementAt,
  isInteractiveScrollTarget,
  scrollHeadingIntoView,
} from '../src/renderer/editorScroll'
import { OutlinePane } from '../src/renderer/components/OutlinePane'

const editors: Editor[] = []
const cleanups: Array<() => void> = []

beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true))
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup())
  editors.splice(0).forEach((editor) => editor.destroy())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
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

describe('outline navigation in Read mode', () => {
  it('resolves the heading element with nodeDOM instead of the editor root', () => {
    const editor = createEditor('# One\n\n## Two\n')
    const items = collectOutline(editor)
    const heading = headingElementAt(editor, items[1]!.pos)
    expect(heading?.tagName).toBe('H2')
    expect(heading).not.toBe(editor.view.dom)
  })

  it('scrolls the editor scroller to the heading with the shared motion preference', () => {
    const editor = createEditor('# One\n\n## Two\n')
    const items = collectOutline(editor)
    const scroller = document.createElement('div')
    scroller.scrollTop = 50
    vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 800, 600))
    const heading = headingElementAt(editor, items[1]!.pos)!
    vi.spyOn(heading, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 300, 800, 40))
    const scrollTo = vi.fn()
    ;(scroller as unknown as { scrollTo: typeof scrollTo }).scrollTo = scrollTo
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    expect(scrollHeadingIntoView(scroller, editor, items[1]!.pos)).toBe(true)
    expect(scrollTo).toHaveBeenCalledWith({ top: 226, behavior: 'smooth' })
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    scrollTo.mockClear()
    scrollHeadingIntoView(scroller, editor, items[1]!.pos)
    expect(scrollTo).toHaveBeenCalledWith({ top: 226, behavior: 'auto' })
  })

  it('tracks the last heading above the scroll-spy threshold', () => {
    const editor = createEditor('# One\n\n## Two\n\n## Three\n')
    const items = collectOutline(editor)
    const scroller = document.createElement('div')
    vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 800, 600))
    const headings = items.map((item) => headingElementAt(editor, item.pos)!)
    vi.spyOn(headings[0]!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 40, 800, 30))
    vi.spyOn(headings[1]!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 180, 800, 30))
    vi.spyOn(headings[2]!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 280, 800, 30))
    expect(computeActiveOutlinePos(scroller, editor, items)).toBe(items[1]!.pos)
    vi.spyOn(headings[2]!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 190, 800, 30))
    expect(computeActiveOutlinePos(scroller, editor, items)).toBe(items[2]!.pos)
  })
})

describe('OutlinePane active state and resizer', () => {
  it('marks the active entry and scrolls it into view, and resizes with the keyboard', () => {
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    const items = [
      { level: 1, text: 'One', pos: 0 },
      { level: 2, text: 'Two', pos: 10 },
    ]
    const onResize = vi.fn()
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    cleanups.push(() => {
      act(() => root.unmount())
      container.remove()
    })
    act(() => {
      root.render(
        createElement(OutlinePane, {
          items,
          onJump: () => {},
          width: 232,
          onResize,
          activePos: 10,
        }),
      )
    })
    const active = container.querySelector<HTMLButtonElement>('.md-outline-item.active')!
    expect(active.textContent).toBe('Two')
    expect(active.getAttribute('aria-current')).toBe('location')
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
    const resizer = container.querySelector<HTMLElement>('.md-outline-resizer')!
    expect(resizer.getAttribute('aria-valuenow')).toBe('232')
    expect(resizer.getAttribute('aria-valuemin')).toBe('160')
    expect(resizer.getAttribute('aria-valuemax')).toBe('480')
    act(() => {
      resizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    })
    expect(onResize).toHaveBeenLastCalledWith(248)
    act(() => {
      resizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    })
    expect(onResize).toHaveBeenLastCalledWith(160)
    act(() => {
      resizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    })
    expect(onResize).toHaveBeenLastCalledWith(480)
  })

  it('styles the sticky title and active row, and defines the read-mode measure', () => {
    const css = readFileSync(join(__dirname, '../src/renderer/styles.css'), 'utf8')
    expect(css).toMatch(/\.md-outline-title\s*\{[^}]*position:\s*sticky;[^}]*top:\s*0;/)
    expect(css).toMatch(
      /\.md-outline-item\.active\s*\{[^}]*box-shadow:\s*inset 2px 0 0 var\(--accent\);/,
    )
    expect(css).toMatch(
      /\.editor-scroll\.view-read \.doc-page\s*\{[^}]*max-width:\s*var\(--md-page-width, 760px\);/,
    )
    expect(css).toMatch(/\.editor-scroll\.view-read \.doc-editor\s*\{[^}]*line-height:\s*1\.8;/)
  })
})

describe('Read-mode scroll focus', () => {
  it('ignores interactive targets and focuses the scroller elsewhere', () => {
    const scroller = document.createElement('div')
    scroller.tabIndex = 0
    const paragraph = document.createElement('p')
    paragraph.textContent = 'text'
    const link = document.createElement('a')
    link.href = '#x'
    link.textContent = 'link'
    scroller.append(paragraph, link)
    document.body.appendChild(scroller)
    cleanups.push(() => scroller.remove())

    expect(isInteractiveScrollTarget(link)).toBe(true)
    expect(isInteractiveScrollTarget(paragraph)).toBe(false)
    focusReadScroller(scroller, paragraph)
    expect(document.activeElement).toBe(scroller)
    link.focus()
    focusReadScroller(scroller, link)
    expect(document.activeElement).toBe(link)
  })
})
