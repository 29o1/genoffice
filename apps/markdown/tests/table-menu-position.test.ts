import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import type { RefObject } from 'react'
import { createRoot } from 'react-dom/client'
import { Editor } from '@tiptap/core'
import { buildExtensions } from '../src/renderer/editor/extensions'
import { TableMenu } from '../src/renderer/components/TableMenu'

const cleanups: Array<() => void> = []

beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true))
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mountMenu() {
  vi.stubGlobal('innerWidth', 800)
  vi.stubGlobal('innerHeight', 800)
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
  let cellPos = -1
  editor.state.doc.descendants((node, pos) => {
    if (cellPos < 0 && node.isText && node.text === 'A') cellPos = pos
  })
  editor.commands.setTextSelection(cellPos)
  const wrapper = editorHost.querySelector<HTMLElement>('.tableWrapper')!
  const tableEl = editorHost.querySelector<HTMLElement>('table')!
  let wrapperRect = new DOMRect(40, 120, 720, 200)
  vi.spyOn(wrapper, 'getBoundingClientRect').mockImplementation(() => wrapperRect)
  vi.spyOn(tableEl, 'getBoundingClientRect').mockReturnValue(new DOMRect(40, 120, 1460, 200))

  const scroller = document.createElement('div')
  document.body.appendChild(scroller)
  const scrollRef = { current: scroller } as RefObject<HTMLElement | null>
  const menuHost = document.createElement('div')
  document.body.appendChild(menuHost)
  const root = createRoot(menuHost)
  act(() => {
    root.render(createElement(TableMenu, { editor, scrollRef, zoom: 100 }))
  })
  cleanups.push(() => {
    act(() => root.unmount())
    editor.destroy()
    editorHost.remove()
    scroller.remove()
    menuHost.remove()
  })
  const menu = () => menuHost.querySelector<HTMLElement>('.table-menu')!
  return {
    wrapper,
    menu,
    setWrapperRect: (rect: DOMRect) => {
      wrapperRect = rect
    },
  }
}

describe('TableMenu vertical positioning', () => {
  it('flips below the table when the table top is under the ribbon', () => {
    const { wrapper, menu, setWrapperRect } = mountMenu()
    expect(menu().style.top).toBe('80px')
    setWrapperRect(new DOMRect(40, 30, 720, 200))
    act(() => {
      wrapper.dispatchEvent(new Event('scroll'))
    })
    expect(menu().style.top).toBe('238px')
  })

  it('clamps to the viewport top for a tall table scrolled past the top edge', () => {
    const { wrapper, menu, setWrapperRect } = mountMenu()
    setWrapperRect(new DOMRect(40, -100, 720, 1000))
    act(() => {
      wrapper.dispatchEvent(new Event('scroll'))
    })
    expect(menu().style.top).toBe('8px')
  })

  it('clamps the toolbar to the viewport left and bottom edges', () => {
    const { wrapper, menu, setWrapperRect } = mountMenu()
    // narrow table at the left edge: desired left is below the fallback width + margin
    setWrapperRect(new DOMRect(0, 120, 200, 200))
    act(() => {
      wrapper.dispatchEvent(new Event('scroll'))
    })
    // fallback width 380 + 8px margin with translateX(-100%)
    expect(menu().style.left).toBe('388px')

    // table near the bottom edge: top is clamped so the toolbar stays fully visible
    setWrapperRect(new DOMRect(40, 798, 720, 100))
    act(() => {
      wrapper.dispatchEvent(new Event('scroll'))
    })
    // innerHeight 800 - fallback height 36 - 8px margin
    expect(menu().style.top).toBe('756px')
  })
})

describe('TableMenu ResizeObserver', () => {
  it('observes the scroll container and repositions when it resizes', () => {
    let callback: (() => void) | null = null
    const observed: Element[] = []
    class MockResizeObserver {
      constructor(cb: () => void) {
        callback = cb
      }
      observe(element: Element) {
        observed.push(element)
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver)
    const { menu, setWrapperRect } = mountMenu()
    const scroller = observed[0]
    expect(scroller).toBeDefined()
    setWrapperRect(new DOMRect(40, 120, 880, 200))
    act(() => {
      callback?.()
    })
    expect(menu().style.left).toBe('792px')
  })
})
