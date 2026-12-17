import type { Editor } from '@tiptap/core'
import type { OutlineItem } from './editor/outline'

/**
 * Shared editor-canvas navigation helpers: heading DOM resolution, smooth
 * scrolling with reduced-motion respect, outline scroll-spy math, and
 * Read-mode focus handling.
 */

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

export function scrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? 'auto' : 'smooth'
}

/** Scroll `scroller` to `top` with the shared motion preference. */
export function scrollElementTop(scroller: HTMLElement | null, top: number): void {
  if (!scroller) return
  const target = Math.max(0, top)
  if (typeof scroller.scrollTo === 'function') {
    scroller.scrollTo({ top: target, behavior: scrollBehavior() })
  } else {
    scroller.scrollTop = target
  }
}

/**
 * DOM element of the heading node starting at `pos`. Read mode needs
 * `nodeDOM(pos)`: `domAtPos` at a top-level boundary returns the editor root
 * itself (`.doc-editor`), which scrolls to the top of the document.
 */
export function headingElementAt(editor: Editor, pos: number): HTMLElement | null {
  const dom = editor.view.nodeDOM(pos)
  if (dom instanceof HTMLElement) return dom
  const { node, offset } = editor.view.domAtPos(pos)
  if (node instanceof HTMLElement) {
    if (!node.classList.contains('doc-editor')) return node
    const child = node.childNodes[offset]
    if (child instanceof HTMLElement) return child
  }
  if (node.parentElement && !node.parentElement.classList.contains('doc-editor')) {
    return node.parentElement
  }
  return null
}

export function scrollHeadingElement(
  scroller: HTMLElement | null,
  element: HTMLElement | null,
  offset = 24,
): boolean {
  if (!scroller || !element) return false
  const scrollerRect = scroller.getBoundingClientRect()
  const headingRect = element.getBoundingClientRect()
  const top = headingRect.top - scrollerRect.top + scroller.scrollTop - offset
  scrollElementTop(scroller, top)
  return true
}

export function scrollHeadingIntoView(
  scroller: HTMLElement | null,
  editor: Editor,
  pos: number,
  offset = 24,
): boolean {
  return scrollHeadingElement(scroller, headingElementAt(editor, pos), offset)
}

/** last outline heading whose top has crossed `threshold` px below the scroller top */
export function computeActiveOutlinePos(
  scroller: HTMLElement | null,
  editor: Editor,
  items: OutlineItem[],
  threshold = 96,
): number | null {
  if (!scroller || items.length === 0) return null
  const scrollerTop = scroller.getBoundingClientRect().top
  let active: number | null = null
  for (const item of items) {
    const element = headingElementAt(editor, item.pos)
    if (!element) continue
    const relativeTop = element.getBoundingClientRect().top - scrollerTop
    if (relativeTop <= threshold) active = item.pos
    else break
  }
  return active
}

const INTERACTIVE_SELECTOR =
  'a,button,input,textarea,select,summary,label,[contenteditable="true"],[role="button"],[role="link"],[role="menuitem"],[role="menuitemradio"]'

export function isInteractiveScrollTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return Boolean(target.closest(INTERACTIVE_SELECTOR))
}

/** focus the reading scroller unless the press landed on an interactive control */
export function focusReadScroller(scroller: HTMLElement | null, target?: EventTarget | null): void {
  if (!scroller) return
  if (target && isInteractiveScrollTarget(target)) return
  scroller.focus({ preventScroll: true })
}
