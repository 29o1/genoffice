import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent, RefObject } from 'react'
import {
  SPLIT_DEFAULT_RATIO,
  SPLIT_MAX_RATIO,
  SPLIT_MIN_RATIO,
  SPLIT_RATIO_STEP,
  clampSplitRatio,
} from '../splitView'

interface Props {
  ratio: number
  onRatioChange: (ratio: number) => void
  onDragChange?: (dragging: boolean) => void
  containerRef?: RefObject<HTMLElement | null>
  label: string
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

/** Draggable vertical divider between the source pane and the preview canvas. */
export function SplitResizer({ ratio, onRatioChange, onDragChange, containerRef, label }: Props) {
  const [dragging, setDragging] = useState(false)
  const drag = useRef<{ startX: number; startRatio: number; width: number } | null>(null)

  useEffect(
    () => () => {
      if (drag.current) onDragChange?.(false)
    },
    [onDragChange],
  )

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const width = containerRef?.current?.getBoundingClientRect().width ?? 0
    if (width <= 0) return
    drag.current = { startX: event.clientX, startRatio: ratio, width }
    event.currentTarget.setPointerCapture?.(event.pointerId)
    setDragging(true)
    onDragChange?.(true)
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current
    if (!current) return
    const dir = directionOf(containerRef?.current)
    const next = current.startRatio + (dir * (event.clientX - current.startX)) / current.width
    onRatioChange(clampSplitRatio(next))
  }

  const finish = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    drag.current = null
    const target = event.currentTarget
    if (!target.hasPointerCapture || target.hasPointerCapture(event.pointerId)) {
      target.releasePointerCapture?.(event.pointerId)
    }
    setDragging(false)
    onDragChange?.(false)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const dir = directionOf(containerRef?.current)
    let next: number | null = null
    if (event.key === 'ArrowLeft') next = ratio - dir * SPLIT_RATIO_STEP
    else if (event.key === 'ArrowRight') next = ratio + dir * SPLIT_RATIO_STEP
    else if (event.key === 'Home') next = SPLIT_MIN_RATIO
    else if (event.key === 'End') next = SPLIT_MAX_RATIO
    if (next === null) return
    event.preventDefault()
    onRatioChange(clampSplitRatio(next))
  }

  return (
    <div
      className={`md-split-resizer${dragging ? ' dragging' : ''}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={Math.round(SPLIT_MIN_RATIO * 100)}
      aria-valuemax={Math.round(SPLIT_MAX_RATIO * 100)}
      aria-valuenow={Math.round(ratio * 100)}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
      onKeyDown={onKeyDown}
      onDoubleClick={() => onRatioChange(SPLIT_DEFAULT_RATIO)}
    />
  )
}
