import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent, ReactElement } from 'react'
import { useI18n } from '../i18n/locale'
import type { OutlineItem } from '../editor/outline'

export const OUTLINE_MIN_WIDTH = 160
export const OUTLINE_MAX_WIDTH = 480
const OUTLINE_DEFAULT_WIDTH = 232
const OUTLINE_KEY_STEP = 16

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
export function OutlinePane({
  items,
  onJump,
  width,
  onResize,
  activePos,
}: {
  items: OutlineItem[]
  onJump: (pos: number) => void
  width?: number
  onResize: (width: number) => void
  activePos?: number | null
}): ReactElement {
  const { t } = useI18n()
  const [dragging, setDragging] = useState(false)
  const drag = useRef<{ x: number; width: number } | null>(null)
  const asideRef = useRef<HTMLElement>(null)
  const navRef = useRef<HTMLElement>(null)
  const current = clampOutlineWidth(width ?? OUTLINE_DEFAULT_WIDTH)

  useEffect(() => {
    if (activePos === null || activePos === undefined) return
    const active = navRef.current?.querySelector<HTMLElement>('[aria-current="location"]')
    active?.scrollIntoView?.({ block: 'nearest' })
  }, [activePos, items])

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

  return (
    <>
      <aside
        ref={asideRef}
        className="md-outline"
        aria-label={t('outline')}
        style={{ width: current }}
      >
        <div className="md-outline-title">{t('outline')}</div>
        {items.length === 0 ? (
          <div className="md-outline-empty">{t('outlineEmpty')}</div>
        ) : (
          <nav className="md-outline-list" ref={navRef}>
            {items.map((item, index) => {
              const active = activePos !== null && activePos !== undefined && item.pos === activePos
              return (
                <button
                  key={`${item.pos}-${index}`}
                  type="button"
                  className={`md-outline-item${active ? ' active' : ''}`}
                  style={{ paddingLeft: 10 + (item.level - 1) * 14 }}
                  aria-current={active ? 'location' : undefined}
                  data-tip={item.text}
                  title={item.text}
                  onClick={() => onJump(item.pos)}
                >
                  {item.text}
                </button>
              )
            })}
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
}
