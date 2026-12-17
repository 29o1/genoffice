import { memo, useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent, ReactElement, RefObject } from 'react'
import type { Editor } from '@tiptap/core'
import { useI18n } from '../i18n/locale'
import type { OutlineItem } from '../editor/outline'
import { computeActiveOutlinePos } from '../editorScroll'

export const OUTLINE_MIN_WIDTH = 160
export const OUTLINE_MAX_WIDTH = 480
const OUTLINE_DEFAULT_WIDTH = 232
const OUTLINE_KEY_STEP = 16
const OUTLINE_ROW_HEIGHT = 30
const OUTLINE_ROW_OVERSCAN = 12
const OUTLINE_VIRTUAL_THRESHOLD = 120
const OUTLINE_VIEWPORT_FALLBACK = 600

export function clampOutlineWidth(width: number): number {
  return Math.min(OUTLINE_MAX_WIDTH, Math.max(OUTLINE_MIN_WIDTH, Math.round(width)))
}

/** Resolve the layout direction; jsdom does not inherit computed direction, so
 * fall back to inline styles and `dir` attributes when the computed value is unset. */
function directionOf(el: HTMLElement | null | undefined): number {
  if (!el) return 1
  const computed = typeof getComputedStyle === 'function' ? getComputedStyle(el).direction : ''
  if (computed === 'rtl') return -1
  if (computed === 'ltr') return 1
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    const inline = node.style?.direction
    if (inline === 'rtl') return -1
    if (inline === 'ltr') return 1
    const attr = node.getAttribute?.('dir')?.toLowerCase()
    if (attr === 'rtl') return -1
    if (attr === 'ltr') return 1
  }
  return 1
}

/**
 * Document outline sidebar: heading list in document order, indented by level
 * (PDF bookmark parity). Clicking an entry jumps the editor cursor there; the
 * right edge drags (or arrows/Home/End resize) the pane.
 */
export const OutlinePane = memo(function OutlinePane({
  items,
  onJump,
  width,
  onResize,
  activePos,
  editor,
  scrollRef,
  layoutKey,
}: {
  items: OutlineItem[]
  onJump: (pos: number) => void
  width?: number
  onResize: (width: number) => void
  activePos?: number | null
  editor?: Editor | null
  scrollRef?: RefObject<HTMLDivElement | null>
  layoutKey?: string
}): ReactElement {
  const { t } = useI18n()
  const [dragging, setDragging] = useState(false)
  const [query, setQuery] = useState('')
  const [highlightIndex, setHighlightIndex] = useState(-1)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(OUTLINE_VIEWPORT_FALLBACK)
  const [trackedActivePos, setTrackedActivePos] = useState<number | null>(null)
  const drag = useRef<{ x: number; width: number } | null>(null)
  const asideRef = useRef<HTMLElement>(null)
  const navRef = useRef<HTMLElement>(null)
  const current = clampOutlineWidth(width ?? OUTLINE_DEFAULT_WIDTH)
  const resolvedActivePos = activePos !== undefined ? activePos : trackedActivePos

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return items
    return items.filter((item) => item.text.toLowerCase().includes(needle))
  }, [items, query])

  const virtualized = filtered.length > OUTLINE_VIRTUAL_THRESHOLD

  const maxScrollTop = Math.max(0, filtered.length * OUTLINE_ROW_HEIGHT - viewportHeight)
  const clampedScrollTop = Math.min(Math.max(0, scrollTop), maxScrollTop)
  const startIndex = Math.max(
    0,
    Math.floor(clampedScrollTop / OUTLINE_ROW_HEIGHT) - OUTLINE_ROW_OVERSCAN,
  )
  const endIndex = Math.min(
    filtered.length,
    Math.ceil((clampedScrollTop + viewportHeight) / OUTLINE_ROW_HEIGHT) + OUTLINE_ROW_OVERSCAN,
  )
  const visibleItems = virtualized ? filtered.slice(startIndex, endIndex) : filtered

  // Self-contained rAF-throttled scroll spy used when the parent does not own
  // activePos. The first measurement waits for the next frame so opening the
  // outline never forces a synchronous layout before paint.
  useEffect(() => {
    if (activePos !== undefined) return
    const scroller = scrollRef?.current
    if (!editor || !scroller) {
      setTrackedActivePos((previous) => (previous === null ? previous : null))
      return
    }
    let frame: number | null = null
    const update = () => {
      frame = null
      const next = computeActiveOutlinePos(scroller, editor, items)
      setTrackedActivePos((previous) => (previous === next ? previous : next))
    }
    const onScroll = () => {
      if (frame !== null) return
      frame = window.requestAnimationFrame(update)
    }
    const observer =
      typeof ResizeObserver === 'function' ? new ResizeObserver(() => onScroll()) : null
    observer?.observe(scroller)
    scroller.addEventListener('scroll', onScroll, { passive: true })
    frame = window.requestAnimationFrame(update)
    return () => {
      scroller.removeEventListener('scroll', onScroll)
      observer?.disconnect()
      if (frame !== null) {
        window.cancelAnimationFrame(frame)
        frame = null
      }
    }
  }, [activePos, editor, items, scrollRef, layoutKey])

  useEffect(() => {
    if (resolvedActivePos === null || resolvedActivePos === undefined) return
    if (virtualized) {
      const nav = navRef.current
      if (!nav) return
      const index = filtered.findIndex((item) => item.pos === resolvedActivePos)
      if (index < 0) return
      const rowTop = index * OUTLINE_ROW_HEIGHT
      const rowBottom = rowTop + OUTLINE_ROW_HEIGHT
      const viewport = nav.clientHeight || viewportHeight
      let next = nav.scrollTop
      if (rowTop < next) next = rowTop
      else if (rowBottom > next + viewport) next = rowBottom - viewport
      if (next !== nav.scrollTop) {
        nav.scrollTop = Math.max(0, next)
        setScrollTop(nav.scrollTop)
      }
      return
    }
    const active = navRef.current?.querySelector<HTMLElement>('[aria-current="location"]')
    active?.scrollIntoView?.({ block: 'nearest' })
  }, [resolvedActivePos, items, filtered, virtualized, viewportHeight])

  // Track scroll position and viewport height only while virtualizing.
  useEffect(() => {
    if (!virtualized) return
    const nav = navRef.current
    if (!nav) return
    const update = () => {
      setScrollTop(nav.scrollTop)
      const height = nav.clientHeight
      if (height > 0) setViewportHeight((prev) => (prev === height ? prev : height))
    }
    update()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null
    observer?.observe(nav)
    nav.addEventListener('scroll', update, { passive: true })
    return () => {
      nav.removeEventListener('scroll', update)
      observer?.disconnect()
    }
  }, [virtualized])

  const resetFilter = () => {
    setQuery('')
    setHighlightIndex(-1)
    setScrollTop(0)
    if (navRef.current) navRef.current.scrollTop = 0
  }

  const ensureRowVisible = (index: number) => {
    const nav = navRef.current
    if (!nav) return
    if (!virtualized) {
      const row = nav.querySelectorAll<HTMLElement>('.md-outline-item')[index]
      row?.scrollIntoView?.({ block: 'nearest' })
      return
    }
    const rowTop = index * OUTLINE_ROW_HEIGHT
    const rowBottom = rowTop + OUTLINE_ROW_HEIGHT
    const viewport = nav.clientHeight || viewportHeight
    let next = nav.scrollTop
    if (rowTop < next) next = rowTop
    else if (rowBottom > next + viewport) next = rowBottom - viewport
    if (next !== nav.scrollTop) {
      nav.scrollTop = Math.max(0, next)
      setScrollTop(nav.scrollTop)
    }
  }

  const onFilterChange = (value: string) => {
    setQuery(value)
    setHighlightIndex(-1)
    setScrollTop(0)
    if (navRef.current) navRef.current.scrollTop = 0
  }

  const onFilterKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'Escape') {
      e.preventDefault()
      resetFilter()
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      const target = filtered[highlightIndex] ?? filtered[0]
      if (target) onJump(target.pos)
      return
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (filtered.length === 0) return
      e.preventDefault()
      const delta = e.key === 'ArrowDown' ? 1 : -1
      const base = highlightIndex < 0 ? (delta > 0 ? -1 : filtered.length) : highlightIndex
      const next = Math.max(0, Math.min(filtered.length - 1, base + delta))
      setHighlightIndex(next)
      ensureRowVisible(next)
    }
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    drag.current = { x: e.clientX, width: current }
    e.currentTarget.setPointerCapture?.(e.pointerId)
    setDragging(true)
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    const dir = directionOf(asideRef.current)
    onResize(clampOutlineWidth(drag.current.width + dir * (e.clientX - drag.current.x)))
  }
  const finish = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    drag.current = null
    const target = e.currentTarget
    if (!target.hasPointerCapture || target.hasPointerCapture(e.pointerId)) {
      target.releasePointerCapture?.(e.pointerId)
    }
    setDragging(false)
  }
  const onResizerKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const dir = directionOf(asideRef.current)
    let next: number | null = null
    if (e.key === 'ArrowLeft') next = current - dir * OUTLINE_KEY_STEP
    else if (e.key === 'ArrowRight') next = current + dir * OUTLINE_KEY_STEP
    else if (e.key === 'Home') next = OUTLINE_MIN_WIDTH
    else if (e.key === 'End') next = OUTLINE_MAX_WIDTH
    if (next === null) return
    e.preventDefault()
    onResize(clampOutlineWidth(next))
  }

  const renderItem = (item: OutlineItem, index: number) => {
    const active =
      resolvedActivePos !== null &&
      resolvedActivePos !== undefined &&
      item.pos === resolvedActivePos
    const highlighted = index === highlightIndex
    const virtualStyle = virtualized
      ? {
          paddingLeft: 10 + (item.level - 1) * 14,
          top: index * OUTLINE_ROW_HEIGHT,
        }
      : { paddingLeft: 10 + (item.level - 1) * 14 }
    return (
      <button
        key={`${item.pos}-${index}`}
        type="button"
        className={`md-outline-item${active ? ' active' : ''}${highlighted ? ' highlighted' : ''}`}
        style={virtualStyle}
        aria-current={active ? 'location' : undefined}
        data-tip={item.text}
        title={item.text}
        onClick={() => onJump(item.pos)}
      >
        {item.text}
      </button>
    )
  }

  return (
    <>
      <aside
        ref={asideRef}
        className="md-outline"
        aria-label={t('outline')}
        style={{ width: current }}
      >
        <div className="md-outline-title">{t('outline')}</div>
        {items.length > 0 ? (
          <input
            type="search"
            className="md-outline-filter"
            value={query}
            placeholder={t('outlineFilterPlaceholder')}
            aria-label={t('outlineFilterPlaceholder')}
            onChange={(e) => onFilterChange(e.target.value)}
            onKeyDown={onFilterKeyDown}
          />
        ) : null}
        {items.length === 0 ? (
          <div className="md-outline-empty">{t('outlineEmpty')}</div>
        ) : filtered.length === 0 ? (
          <div className="md-outline-empty">{t('outlineNoMatches')}</div>
        ) : virtualized ? (
          <nav className="md-outline-list md-outline-list-virtual" ref={navRef}>
            <div
              className="md-outline-virtual"
              style={{ height: filtered.length * OUTLINE_ROW_HEIGHT }}
            >
              {visibleItems.map((item, offset) => renderItem(item, startIndex + offset))}
            </div>
          </nav>
        ) : (
          <nav className="md-outline-list" ref={navRef}>
            {visibleItems.map((item, index) => renderItem(item, index))}
          </nav>
        )}
      </aside>
      <div
        className={`md-outline-resizer${dragging ? ' dragging' : ''}`}
        role="separator"
        aria-orientation="vertical"
        aria-label={t('outlineResize')}
        aria-valuemin={OUTLINE_MIN_WIDTH}
        aria-valuemax={OUTLINE_MAX_WIDTH}
        aria-valuenow={current}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        onKeyDown={onResizerKeyDown}
      />
    </>
  )
})
