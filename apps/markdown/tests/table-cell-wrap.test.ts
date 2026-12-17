/**
 * On screen, wide tables scroll horizontally inside `.tableWrapper` instead of
 * crushing columns mid-token (`overflow-wrap: break-word` + cell `min-width`).
 * On paper / PDF export there is no horizontal scroll, so print cells keep
 * `overflow-wrap: anywhere` so long tokens never clip off the page.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, createElement, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { buildExtensions } from '../src/renderer/editor/extensions'
import { TableMenu } from '../src/renderer/components/TableMenu'
import { buildPrintHtml } from '../src/renderer/export/printHtml'

vi.mock('katex/dist/katex.min.css?inline', () => ({ default: '' }))

const styles = readFileSync(join(__dirname, '../src/renderer/styles.css'), 'utf8')

/** does some rule in `css` that selects `el` match `propRe`? */
function matchesProp(css: string, el: Element, propRe: RegExp): boolean {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, , body]) => propRe.test(body))
    .some(([, sel]) => {
      try {
        return el.matches(sel.replace(/\/\*[\s\S]*?\*\//g, '').trim())
      } catch {
        return false
      }
    })
}

function table(): { wrapper: Element; th: Element; td: Element; code: Element } {
  const host = document.createElement('div')
  host.innerHTML =
    '<div class="tableWrapper"><table><tbody>' +
    '<tr><th><p>위치</p></th></tr>' +
    "<tr><td><p><code>split_part(src_schema_id,'.',1)</code></p></td></tr>" +
    '</tbody></table></div>'
  return {
    wrapper: host.querySelector('.tableWrapper')!,
    th: host.querySelector('th')!,
    td: host.querySelector('td')!,
    code: host.querySelector('td code')!,
  }
}

describe('table layout in editor and export', () => {
  it('scrolls wide tables horizontally without dead code overrides or nowrap headers', () => {
    const editor = document.createElement('div')
    editor.className = 'doc-editor'
    const { wrapper, th, td, code } = table()
    editor.appendChild(wrapper)
    expect(matchesProp(styles, wrapper, /\boverflow-x\s*:\s*auto\b/)).toBe(true)
    expect(matchesProp(styles, th, /\boverflow-wrap\s*:\s*break-word\b/)).toBe(true)
    expect(matchesProp(styles, td, /\boverflow-wrap\s*:\s*break-word\b/)).toBe(true)
    expect(matchesProp(styles, th, /\bmin-width\s*:\s*6em\b/)).toBe(true)
    expect(matchesProp(styles, th, /\bwhite-space\s*:\s*nowrap\b/)).toBe(false)
    expect(matchesProp(styles, td, /\boverflow-wrap\s*:\s*anywhere\b/)).toBe(false)
    expect(matchesProp(styles, code, /\boverflow-wrap\s*:\s*break-word\b/)).toBe(true)
    expect(matchesProp(styles, code, /\bword-break\s*:\s*normal\b/)).toBe(true)
    expect(matchesProp(styles, code, /\bwhite-space\s*:\s*break-spaces\b/)).toBe(true)
    expect(matchesProp(styles, code, /\bwhite-space\s*:\s*nowrap\b/)).toBe(false)
  })

  it('wraps long tokens anywhere in print / PDF export', () => {
    const root = document.createElement('div')
    root.appendChild(table().wrapper)
    const doc = new DOMParser().parseFromString(buildPrintHtml(root, 'Notes'), 'text/html')
    const css = [...doc.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n')
    expect(matchesProp(css, doc.querySelector('th')!, /\boverflow-wrap\s*:\s*anywhere\b/)).toBe(
      true,
    )
    expect(matchesProp(css, doc.querySelector('td')!, /\boverflow-wrap\s*:\s*anywhere\b/)).toBe(
      true,
    )
  })
})

describe('TableMenu positioning for wide tables', () => {
  const cleanups: Array<() => void> = []

  beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true))
  afterEach(() => {
    cleanups.splice(0).forEach((fn) => fn())
    vi.unstubAllGlobals()
  })

  it('anchors to .tableWrapper and clamps within the viewport when the table overflows horizontally', () => {
    vi.stubGlobal('innerWidth', 800)
    const editorHost = document.createElement('div')
    document.body.appendChild(editorHost)
    const editor = new Editor({
      element: editorHost,
      extensions: buildExtensions({
        slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
        slashItems: () => [],
      }),
      content: '| A | B |\n| - | - |\n| 1 | 2 |\n',
      contentType: 'markdown',
    })
    cleanups.push(() => {
      editor.destroy()
      editorHost.remove()
    })

    // Place caret inside the first table cell.
    let cellPos = -1
    editor.state.doc.descendants((node, pos) => {
      if (cellPos < 0 && node.isText && node.text === 'A') cellPos = pos
    })
    expect(cellPos).toBeGreaterThan(0)
    editor.commands.setTextSelection(cellPos)

    const wrapper = editorHost.querySelector<HTMLElement>('.tableWrapper')!
    const tableEl = editorHost.querySelector<HTMLElement>('table')!
    expect(wrapper).not.toBeNull()
    expect(tableEl).not.toBeNull()

    // Simulate a wide table (right = 1500) inside a visible wrapper (right = 760).
    vi.spyOn(tableEl, 'getBoundingClientRect').mockReturnValue(new DOMRect(40, 120, 1460, 200))
    let wrapperRect = new DOMRect(40, 120, 720, 200)
    vi.spyOn(wrapper, 'getBoundingClientRect').mockImplementation(() => wrapperRect)

    const menuHost = document.createElement('div')
    document.body.appendChild(menuHost)
    const root = createRoot(menuHost)
    const scrollRef = createRef<HTMLElement>()
    act(() => {
      root.render(createElement(TableMenu, { editor, scrollRef, zoom: 100 }))
    })
    cleanups.push(() => {
      act(() => root.unmount())
      menuHost.remove()
    })

    const menu = menuHost.querySelector<HTMLElement>('.table-menu')!
    expect(menu).not.toBeNull()
    // Anchored to wrapper.right - 8 = 752 (not table.right - 8 = 1492)
    expect(menu.style.left).toBe('752px')

    // Even if wrapper extends past the viewport (right = 920), clamp to innerWidth - 8 = 792
    wrapperRect = new DOMRect(40, 120, 880, 200)
    act(() => {
      wrapper.dispatchEvent(new Event('scroll'))
    })
    expect(menu.style.left).toBe('792px')
  })
})
