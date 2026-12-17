import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement, useState } from 'react'
import type { ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { Editor } from '@tiptap/core'
import { computeActiveOutlinePos } from '../src/renderer/editorScroll'
import { OutlinePane } from '../src/renderer/components/OutlinePane'
import { HeadingPalette } from '../src/renderer/components/HeadingPalette'
import { buildExtensions } from '../src/renderer/editor/extensions'
import type { OutlineItem } from '../src/renderer/editor/outline'
import { statsOf, statsOfDoc } from '../src/renderer/App'

const cleanups: Array<() => void> = []

beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true))
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function mount(element: ReactElement): {
  container: HTMLDivElement
  root: ReturnType<typeof createRoot>
} {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  act(() => {
    root.render(element)
  })
  return { container, root }
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  act(() => {
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function pressKey(
  target: Element,
  key: string,
  init: { isComposing?: boolean; keyCode?: number; shiftKey?: boolean } = {},
): void {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    shiftKey: init.shiftKey ?? false,
  })
  if (init.isComposing !== undefined) {
    Object.defineProperty(event, 'isComposing', {
      configurable: true,
      get: () => init.isComposing,
    })
  }
  if (init.keyCode !== undefined) {
    Object.defineProperty(event, 'keyCode', { configurable: true, get: () => init.keyCode })
  }
  act(() => {
    target.dispatchEvent(event)
  })
}

describe('computeActiveOutlinePos binary search', () => {
  it('finds the exact active heading among 2,000 headings within 25 rect reads', () => {
    const scroller = document.createElement('div')
    let scrollerTop = 0
    vi.spyOn(scroller, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(0, scrollerTop, 800, 600),
    )

    let headingRectCalls = 0
    const positions = new Map<number, HTMLElement>()
    const items: OutlineItem[] = []
    for (let index = 0; index < 2000; index += 1) {
      const heading = document.createElement('h2')
      const top = index * 100
      heading.getBoundingClientRect = () => {
        headingRectCalls += 1
        return new DOMRect(0, top, 800, 30)
      }
      const pos = index * 10
      positions.set(pos, heading)
      items.push({ level: 2, text: `Heading ${index}`, pos })
    }
    const editor = {
      view: { nodeDOM: (pos: number) => positions.get(pos) ?? null },
    } as unknown as Editor

    const check = (scrollTop: number, expected: number | null) => {
      scrollerTop = scrollTop
      headingRectCalls = 0
      expect(computeActiveOutlinePos(scroller, editor, items)).toBe(expected)
      expect(headingRectCalls).toBeLessThanOrEqual(25)
    }

    check(0, items[0]!.pos)
    check(100_000, items[1000]!.pos)
    check(200_000, items[1999]!.pos)
    check(-200, null)
  })
})

describe('OutlinePane filter and virtualization', () => {
  const items: OutlineItem[] = [
    { level: 1, text: 'Alpha', pos: 0 },
    { level: 2, text: 'Beta', pos: 10 },
    { level: 3, text: 'Gamma', pos: 20 },
    { level: 2, text: 'Delta', pos: 30 },
    { level: 1, text: 'Epsilon', pos: 40 },
  ]

  it('filters instantly, jumps on Enter, clears on Escape and restores all items', () => {
    const onJump = vi.fn()
    const { container } = mount(
      createElement(OutlinePane, {
        items,
        onJump,
        width: 232,
        onResize: vi.fn(),
      }),
    )
    const input = container.querySelector<HTMLInputElement>('.md-outline-filter')!
    expect(input).not.toBeNull()
    expect(input.type).toBe('search')
    expect(container.querySelectorAll('.md-outline-item')).toHaveLength(items.length)

    setInputValue(input, 'be')
    let buttons = container.querySelectorAll<HTMLButtonElement>('.md-outline-item')
    expect(buttons).toHaveLength(1)
    expect(buttons[0]!.textContent).toBe('Beta')

    pressKey(input, 'Enter')
    expect(onJump).toHaveBeenCalledWith(items[1]!.pos)

    setInputValue(input, 'zzzz')
    expect(container.querySelectorAll('.md-outline-item')).toHaveLength(0)
    expect(container.querySelector('.md-outline-empty')).not.toBeNull()

    pressKey(input, 'Escape')
    expect(input.value).toBe('')
    buttons = container.querySelectorAll<HTMLButtonElement>('.md-outline-item')
    expect(buttons).toHaveLength(items.length)
  })

  it('virtualizes 500 headings and mounts far fewer than 80 buttons', () => {
    const many: OutlineItem[] = Array.from({ length: 500 }, (_, index) => ({
      level: 1,
      text: `Heading ${index}`,
      pos: index * 10,
    }))
    const { container } = mount(
      createElement(OutlinePane, {
        items: many,
        onJump: vi.fn(),
        width: 232,
        onResize: vi.fn(),
      }),
    )
    const virtual = container.querySelector<HTMLElement>('.md-outline-virtual')
    expect(virtual).not.toBeNull()
    expect(virtual!.style.height).toBe(`${500 * 30}px`)
    const buttons = container.querySelectorAll('.md-outline-item')
    expect(buttons.length).toBeGreaterThan(0)
    expect(buttons.length).toBeLessThan(80)
  })
})

function PaletteHarness({
  items,
  onJump,
}: {
  items: OutlineItem[]
  onJump: (pos: number) => void
}): ReactElement {
  const [open, setOpen] = useState(false)
  return createElement(
    'div',
    null,
    createElement(
      'button',
      { type: 'button', className: 'palette-trigger', onClick: () => setOpen(true) },
      'Open palette',
    ),
    createElement(HeadingPalette, {
      open,
      items,
      onJump,
      onClose: () => setOpen(false),
    }),
  )
}

describe('HeadingPalette', () => {
  const items: OutlineItem[] = [
    { level: 2, text: 'a big cat', pos: 10 },
    { level: 3, text: 'xabc', pos: 20 },
    { level: 2, text: 'abc guide', pos: 30 },
    { level: 1, text: 'unrelated', pos: 40 },
    { level: 1, text: 'abc', pos: 50 },
  ]

  it('ranks fuzzy matches and jumps on ArrowDown plus Enter', () => {
    const onJump = vi.fn()
    const { container } = mount(
      createElement(HeadingPalette, {
        open: true,
        items,
        onJump,
        onClose: vi.fn(),
      }),
    )
    const dialog = container.querySelector('.md-palette')
    expect(dialog?.getAttribute('role')).toBe('dialog')
    expect(dialog?.getAttribute('aria-modal')).toBe('true')
    expect(dialog?.getAttribute('aria-label')).toBeTruthy()

    const input = container.querySelector<HTMLInputElement>('.md-palette-input')!
    expect(document.activeElement).toBe(input)

    setInputValue(input, 'abc')
    const texts = Array.from(container.querySelectorAll('.md-palette-text')).map(
      (node) => node.textContent,
    )
    expect(texts).toEqual(['abc', 'abc guide', 'xabc', 'a big cat'])
    expect(container.querySelectorAll('.md-palette-level')[0]!.textContent).toBe('H1')

    pressKey(input, 'ArrowDown')
    expect(container.querySelector('.md-palette-item.active .md-palette-text')?.textContent).toBe(
      'abc guide',
    )
    pressKey(input, 'Enter')
    expect(onJump).toHaveBeenCalledWith(30)
  })

  it('closes on Escape and restores focus to the previously active element', () => {
    const { container } = mount(createElement(PaletteHarness, { items, onJump: vi.fn() }))
    const trigger = container.querySelector<HTMLButtonElement>('.palette-trigger')!
    trigger.focus()
    expect(document.activeElement).toBe(trigger)

    act(() => {
      trigger.click()
    })
    const input = container.querySelector<HTMLInputElement>('.md-palette-input')!
    expect(input).not.toBeNull()
    expect(document.activeElement).toBe(input)

    pressKey(input, 'Escape')
    expect(container.querySelector('.md-palette')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('shows the no-match state when nothing matches', () => {
    const { container } = mount(
      createElement(HeadingPalette, {
        open: true,
        items,
        onJump: vi.fn(),
        onClose: vi.fn(),
      }),
    )
    const input = container.querySelector<HTMLInputElement>('.md-palette-input')!
    setInputValue(input, 'zzzzz')
    const empty = container.querySelector('.md-palette-empty')
    expect(empty).not.toBeNull()
    expect(empty!.textContent?.trim().length).toBeGreaterThan(0)
    expect(container.querySelectorAll('.md-palette-item')).toHaveLength(0)
  })
})

describe('OutlinePane Round 2 regression fixes', () => {
  const items: OutlineItem[] = [
    { level: 1, text: 'Alpha', pos: 0 },
    { level: 2, text: 'Beta', pos: 10 },
    { level: 3, text: 'Gamma', pos: 20 },
  ]

  it('ignores IME composition keys in the filter input', () => {
    const onJump = vi.fn()
    const { container } = mount(
      createElement(OutlinePane, {
        items,
        onJump,
        width: 232,
        onResize: vi.fn(),
      }),
    )
    const input = container.querySelector<HTMLInputElement>('.md-outline-filter')!
    setInputValue(input, 'be')

    pressKey(input, 'Enter', { isComposing: true })
    expect(onJump).not.toHaveBeenCalled()
    pressKey(input, 'Escape', { isComposing: true })
    expect(input.value).toBe('be')

    pressKey(input, 'Enter', { keyCode: 229 })
    expect(onJump).not.toHaveBeenCalled()
    pressKey(input, 'Escape', { keyCode: 229 })
    expect(input.value).toBe('be')

    pressKey(input, 'Enter')
    expect(onJump).toHaveBeenCalledWith(items[1]!.pos)
  })

  it('scrolls the highlighted non-virtualized row into view on ArrowDown', () => {
    const { container } = mount(
      createElement(OutlinePane, {
        items,
        onJump: vi.fn(),
        width: 232,
        onResize: vi.fn(),
      }),
    )
    const input = container.querySelector<HTMLInputElement>('.md-outline-filter')!
    const rows = Array.from(container.querySelectorAll<HTMLElement>('.md-outline-item'))
    const scrollSpies = rows.map((row) => {
      const spy = vi.fn()
      ;(
        row as unknown as { scrollIntoView: (arg?: ScrollIntoViewOptions) => void }
      ).scrollIntoView = spy
      return spy
    })

    pressKey(input, 'ArrowDown')
    expect(scrollSpies[0]).toHaveBeenCalledWith({ block: 'nearest' })
    expect(container.querySelector('.md-outline-item.highlighted')?.textContent).toBe('Alpha')

    pressKey(input, 'ArrowDown')
    expect(scrollSpies[1]).toHaveBeenCalledWith({ block: 'nearest' })
    expect(container.querySelector('.md-outline-item.highlighted')?.textContent).toBe('Beta')
  })
})

describe('HeadingPalette Round 2 regression fixes', () => {
  const items: OutlineItem[] = [
    { level: 2, text: 'a big cat', pos: 10 },
    { level: 3, text: 'xabc', pos: 20 },
    { level: 2, text: 'abc guide', pos: 30 },
    { level: 1, text: 'unrelated', pos: 40 },
    { level: 1, text: 'abc', pos: 50 },
  ]

  it('wires combobox/listbox ARIA and traps Tab focus inside the dialog', () => {
    const { container } = mount(
      createElement(HeadingPalette, {
        open: true,
        items,
        onJump: vi.fn(),
        onClose: vi.fn(),
      }),
    )
    const input = container.querySelector<HTMLInputElement>('.md-palette-input')!
    expect(input.getAttribute('role')).toBe('combobox')
    expect(input.getAttribute('aria-expanded')).toBe('true')
    expect(input.getAttribute('aria-controls')).toBe('md-palette-list')
    expect(input.getAttribute('aria-activedescendant')).toBe('md-palette-opt-0')

    const list = container.querySelector<HTMLElement>('.md-palette-list')!
    expect(list.id).toBe('md-palette-list')
    expect(list.getAttribute('role')).toBe('listbox')

    const options = container.querySelectorAll<HTMLElement>('.md-palette-item')
    expect(options).toHaveLength(items.length)
    expect(options[0]!.id).toBe('md-palette-opt-0')
    expect(options[0]!.getAttribute('role')).toBe('option')
    expect(options[0]!.getAttribute('aria-selected')).toBe('true')
    expect(options[0]!.getAttribute('aria-current')).toBeNull()

    pressKey(input, 'ArrowDown')
    expect(input.getAttribute('aria-activedescendant')).toBe('md-palette-opt-1')
    expect(options[1]!.getAttribute('aria-selected')).toBe('true')
    expect(options[0]!.getAttribute('aria-selected')).toBe('false')

    const last = options[options.length - 1]!
    last.focus()
    pressKey(last, 'Tab')
    expect(document.activeElement).toBe(input)
    pressKey(input, 'Tab', { shiftKey: true })
    expect(document.activeElement).toBe(last)
  })

  it('ignores Enter, Escape and ArrowDown during IME composition', () => {
    const onJump = vi.fn()
    const onClose = vi.fn()
    const { container } = mount(
      createElement(HeadingPalette, {
        open: true,
        items,
        onJump,
        onClose,
      }),
    )
    const input = container.querySelector<HTMLInputElement>('.md-palette-input')!

    pressKey(input, 'ArrowDown', { isComposing: true })
    expect(input.getAttribute('aria-activedescendant')).toBe('md-palette-opt-0')
    pressKey(input, 'Enter', { isComposing: true })
    expect(onJump).not.toHaveBeenCalled()
    pressKey(input, 'Escape', { isComposing: true })
    expect(onClose).not.toHaveBeenCalled()
    expect(container.querySelector('.md-palette')).not.toBeNull()

    pressKey(input, 'ArrowDown', { keyCode: 229 })
    expect(input.getAttribute('aria-activedescendant')).toBe('md-palette-opt-0')
    pressKey(input, 'Enter', { keyCode: 229 })
    expect(onJump).not.toHaveBeenCalled()
    pressKey(input, 'Escape', { keyCode: 229 })
    expect(onClose).not.toHaveBeenCalled()

    act(() => {
      input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    })
    pressKey(input, 'Enter')
    expect(onJump).not.toHaveBeenCalled()
    act(() => {
      input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    })
    pressKey(input, 'Enter')
    expect(onJump).toHaveBeenCalledWith(items[0]!.pos)
  })

  it('clears the stale query and selection when reopened', () => {
    const { container, root } = mount(
      createElement(HeadingPalette, {
        open: true,
        items,
        onJump: vi.fn(),
        onClose: vi.fn(),
      }),
    )
    const input = container.querySelector<HTMLInputElement>('.md-palette-input')!
    setInputValue(input, 'abc')
    pressKey(input, 'ArrowDown')
    expect(container.querySelectorAll('.md-palette-item')).toHaveLength(4)

    act(() => {
      root.render(
        createElement(HeadingPalette, {
          open: false,
          items,
          onJump: vi.fn(),
          onClose: vi.fn(),
        }),
      )
    })
    expect(container.querySelector('.md-palette')).toBeNull()

    act(() => {
      root.render(
        createElement(HeadingPalette, {
          open: true,
          items,
          onJump: vi.fn(),
          onClose: vi.fn(),
        }),
      )
    })
    const reopened = container.querySelector<HTMLInputElement>('.md-palette-input')!
    expect(reopened.value).toBe('')
    expect(container.querySelectorAll('.md-palette-item')).toHaveLength(items.length)
    expect(reopened.getAttribute('aria-activedescendant')).toBe('md-palette-opt-0')
    expect(container.querySelector('.md-palette-item.active .md-palette-text')?.textContent).toBe(
      'a big cat',
    )
  })
})

describe('statsOfDoc parity with editor.getText()', () => {
  it('matches char and word counts for lists, tables, blockquotes and code blocks', () => {
    const editor = new Editor({
      extensions: buildExtensions({
        slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
        slashItems: () => [],
      }),
      content: '',
    })
    try {
      const markdown = [
        '# Title',
        '',
        'Intro paragraph with several words.',
        '',
        '- first item',
        '  - nested item one',
        '  - nested item two',
        '- second item',
        '',
        '> quoted line one',
        '> quoted line two',
        '',
        '| Column A | Column B |',
        '| --- | --- |',
        '| cell one | cell two |',
        '',
        '```js',
        'const answer = 42',
        'console.log(answer)',
        '```',
        '',
      ].join('\n')
      editor.commands.setContent(markdown, { contentType: 'markdown' })
      expect(statsOfDoc(editor.state.doc, editor.schema)).toEqual(statsOf(editor.getText()))
    } finally {
      editor.destroy()
    }
  })
})
