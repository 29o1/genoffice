import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement, createRef } from 'react'
import type { RefObject } from 'react'
import { createRoot } from 'react-dom/client'
import { SplitResizer } from '../src/renderer/components/SplitResizer'
import { SourcePane } from '../src/renderer/components/SourcePane'
import {
  SPLIT_RATIO_STORAGE_KEY,
  clampSplitRatio,
  parseSplitRatio,
  persistSplitRatio,
  readSplitRatio,
} from '../src/renderer/splitView'
import { applyScrollFraction, createScrollSync, scrollFraction } from '../src/renderer/splitScroll'

beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('split ratio state', () => {
  it('defaults to 0.5, clamps to 0.25..0.75, and persists in localStorage', () => {
    expect(parseSplitRatio(null)).toBe(0.5)
    expect(parseSplitRatio('nope')).toBe(0.5)
    expect(parseSplitRatio('0.1')).toBe(0.25)
    expect(parseSplitRatio('0.9')).toBe(0.75)
    expect(clampSplitRatio(0.6)).toBe(0.6)
    expect(readSplitRatio()).toBe(0.5)
    persistSplitRatio(0.65)
    expect(localStorage.getItem(SPLIT_RATIO_STORAGE_KEY)).toBe('0.65')
    expect(readSplitRatio()).toBe(0.65)
  })
})

describe('SplitResizer', () => {
  it('drags with pointer capture, supports keyboard and double-click reset', () => {
    const container = document.createElement('div')
    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600))
    const containerRef = { current: container } as RefObject<HTMLElement | null>
    const onRatioChange = vi.fn()
    const onDragChange = vi.fn()
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    act(() => {
      root.render(
        createElement(SplitResizer, {
          ratio: 0.5,
          onRatioChange,
          onDragChange,
          containerRef,
          label: 'Resize split view',
        }),
      )
    })
    const resizer = host.querySelector<HTMLElement>('.md-split-resizer')!
    expect(resizer.getAttribute('aria-valuenow')).toBe('50')
    expect(resizer.getAttribute('aria-valuemin')).toBe('25')
    expect(resizer.getAttribute('aria-valuemax')).toBe('75')

    const pointer = (type: string, clientX: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperties(event, {
        button: { value: 0 },
        clientX: { value: clientX },
        pointerId: { value: 1 },
      })
      return event
    }
    act(() => {
      resizer.dispatchEvent(pointer('pointerdown', 400))
      resizer.dispatchEvent(pointer('pointermove', 600))
    })
    expect(onRatioChange).toHaveBeenLastCalledWith(0.75)
    expect(onDragChange).toHaveBeenLastCalledWith(true)
    act(() => {
      resizer.dispatchEvent(pointer('pointerup', 600))
    })
    expect(onDragChange).toHaveBeenLastCalledWith(false)

    onRatioChange.mockClear()
    act(() => {
      resizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
      resizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
      resizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
      resizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
      resizer.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    expect(onRatioChange.mock.calls.map(([ratio]) => ratio)).toEqual([0.45, 0.55, 0.25, 0.75, 0.5])
    act(() => root.unmount())
    host.remove()
  })
})

describe('split scroll sync', () => {
  const metrics = (scrollTop: number, scrollHeight = 1000, clientHeight = 100) => ({
    scrollTop,
    scrollHeight,
    clientHeight,
  })

  it('maps proportional scroll positions and releases the feedback lock on rAF', () => {
    expect(scrollFraction(metrics(450))).toBe(0.5)
    const target = metrics(0)
    applyScrollFraction(target, 0.5)
    expect(target.scrollTop).toBe(450)

    const frames: Array<() => void> = []
    let paused = false
    const sync = createScrollSync({
      isPaused: () => paused,
      raf: (callback) => {
        frames.push(callback)
        return frames.length
      },
      cancelRaf: () => {},
    })
    const source = metrics(450)
    const canvas = metrics(0)
    sync.fromSource(source, canvas)
    expect(canvas.scrollTop).toBe(450)
    // The reverse event from the programmatic scroll is ignored while locked.
    canvas.scrollTop = 900
    sync.fromCanvas(canvas, source)
    expect(source.scrollTop).toBe(450)
    frames.shift()!()
    canvas.scrollTop = 900
    sync.fromCanvas(canvas, source)
    expect(source.scrollTop).toBe(900)

    paused = true
    canvas.scrollTop = 0
    sync.fromCanvas(canvas, source)
    expect(source.scrollTop).toBe(900)
    sync.dispose()
  })

  it('SourcePane reports scroll events and exposes its textarea ref', () => {
    const onScroll = vi.fn()
    const ref = createRef<HTMLTextAreaElement>()
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    act(() => {
      root.render(
        createElement(SourcePane, {
          value: 'text',
          onChange: () => {},
          onFocusChange: () => {},
          autoFocus: false,
          onScroll,
          textareaRef: ref,
        }),
      )
    })
    const textarea = host.querySelector<HTMLTextAreaElement>('.source-textarea')!
    expect(ref.current).toBe(textarea)
    act(() => {
      textarea.dispatchEvent(new Event('scroll', { bubbles: true }))
    })
    expect(onScroll).toHaveBeenCalledWith(textarea)
    act(() => root.unmount())
    host.remove()
  })
})
