/**
 * Proportional scroll sync between the split source pane and the editor
 * canvas. A single rAF-released lock ignores the programmatic scroll event
 * that the other pane fires, preventing feedback loops; callers can pause it
 * during splitter drags or while source edits are pending a flush.
 */

export interface ScrollMetrics {
  scrollTop: number
  scrollHeight: number
  clientHeight: number
}

export function scrollFraction(element: ScrollMetrics | null): number | null {
  if (!element) return null
  const max = element.scrollHeight - element.clientHeight
  if (!(max > 0)) return null
  return Math.min(1, Math.max(0, element.scrollTop / max))
}

export function applyScrollFraction(element: ScrollMetrics | null, fraction: number): void {
  if (!element) return
  const max = element.scrollHeight - element.clientHeight
  if (!(max > 0)) return
  element.scrollTop = Math.min(1, Math.max(0, fraction)) * max
}

export interface ScrollSyncOptions {
  isPaused: () => boolean
  raf?: (callback: () => void) => number
  cancelRaf?: (id: number) => void
}

export interface ScrollSyncController {
  fromSource: (source: ScrollMetrics | null, canvas: ScrollMetrics | null) => void
  fromCanvas: (canvas: ScrollMetrics | null, source: ScrollMetrics | null) => void
  dispose: () => void
}

export function createScrollSync(options: ScrollSyncOptions): ScrollSyncController {
  const raf = options.raf ?? ((callback: () => void) => requestAnimationFrame(() => callback()))
  const cancelRaf = options.cancelRaf ?? ((id: number) => cancelAnimationFrame(id))
  let locked = false
  let frame: number | null = null

  const releaseLater = () => {
    if (frame !== null) cancelRaf(frame)
    frame = raf(() => {
      frame = null
      locked = false
    })
  }

  const sync = (from: ScrollMetrics | null, to: ScrollMetrics | null) => {
    if (options.isPaused() || locked) return
    const fraction = scrollFraction(from)
    if (fraction === null) return
    locked = true
    releaseLater()
    applyScrollFraction(to, fraction)
  }

  return {
    fromSource(source, canvas) {
      sync(source, canvas)
    },
    fromCanvas(canvas, source) {
      sync(canvas, source)
    },
    dispose() {
      if (frame !== null) cancelRaf(frame)
      frame = null
      locked = false
    },
  }
}
