/**
 * Shiki token colors for code blocks, rendered as inline decorations.
 *
 * The document is never modified: highlighting runs asynchronously, results
 * are cached per (code, language, theme), and a meta-only transaction
 * (no history, `uiOnly`) asks the plugin to rebuild its decorations. Between
 * an edit and the next highlight result the previous decorations are mapped
 * through the edit, so typing does not flash back to plain text.
 *
 * Large documents highlight only a viewport window of code blocks: the
 * visible range is found with binary search over DOM rects (O(log n) layout
 * reads), the decoration set only holds blocks in that window, and scrolling
 * moves the window without touching offscreen blocks.
 */
import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { AttrStep } from '@tiptap/pm/transform'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { EditorView } from '@tiptap/pm/view'
import {
  getCachedHighlight,
  highlightCode,
  resolveCodeTheme,
  resolveLanguage,
  watchCodeTheme,
} from './shikiHighlighter'
import type { CodeTheme } from './shikiHighlighter'

interface BlockWindow {
  readonly from: number
  readonly to: number
}

interface ShikiState {
  readonly theme: CodeTheme
  readonly decorations: DecorationSet
  readonly hasUncached: boolean
  readonly workSeq: number
  readonly window: BlockWindow | null
}

type ShikiMeta =
  | { theme: CodeTheme }
  | { refresh: true }
  | { window: BlockWindow | null }
  | {
      refreshBlocks: ReadonlyArray<{ pos: number; node: PMNode }>
      remaining?: boolean
    }

export const shikiPluginKey = new PluginKey<ShikiState>('shikiHighlight')

/** Retry interval while an IME composition is open. */
const COMPOSITION_RETRY_MS = 150
/** Code block count above which highlighting is limited to the viewport window. */
const VIEWPORT_WINDOW_THRESHOLD = 24
/** Extra vertical distance above and below the viewport that stays highlighted. */
const VIEWPORT_OVERSCAN_PX = 1400
/** Minimum scroll delta before the viewport window is recomputed. */
const SCROLL_HYSTERESIS_PX = 350
/** Blocks kept on each side of the measured range to avoid edge churn. */
const WINDOW_PADDING_BLOCKS = 2
/** Retries while a not-yet-mounted editor has not acquired layout yet. */
const LAYOUT_RETRY_LIMIT = 3
const LAYOUT_RETRY_DELAY_MS = 16
/** Bounded backoff for transient highlight failures (chunk load / tokenize). */
const HIGHLIGHT_RETRY_DELAYS_MS = [400, 1200] as const

interface Block {
  readonly node: PMNode
  readonly pos: number
}

function isCodeBlock(node: PMNode): boolean {
  return node.type.spec.code === true && node.isTextblock
}

function collectBlocks(doc: PMNode, from = 0, to = doc.content.size): Block[] {
  const blocks: Block[] = []
  doc.nodesBetween(from, to, (node, pos) => {
    if (isCodeBlock(node)) {
      blocks.push({ node, pos })
      return false
    }
    // inline content of other textblocks cannot hold a code block
    return !node.isTextblock
  })
  return blocks
}

function blockDecorations(block: Block, theme: CodeTheme): Decoration[] | null {
  const spans = getCachedHighlight(block.node.textContent, block.node.attrs.language, theme)
  if (spans === undefined) return null
  if (spans === null) return []
  const start = block.pos + 1
  const limit = block.pos + block.node.nodeSize - 1
  const decorations: Decoration[] = []
  for (const span of spans) {
    const from = start + span.from
    const to = Math.min(limit, start + span.to)
    if (from >= start && from < to) {
      decorations.push(Decoration.inline(from, to, { style: span.style, 'data-shiki': '1' }))
    }
  }
  return decorations
}

function sameWindow(a: BlockWindow | null, b: BlockWindow | null): boolean {
  if (a === b) return true
  if (a === null || b === null) return false
  return a.from === b.from && a.to === b.to
}

/**
 * Whether a document-changing transaction replaced or deleted across the whole
 * active window (e.g. a full-document `setContent`). Such a change invalidates
 * the window positions and must start from an unwindowed reset.
 */
function transactionInvalidatesWindow(tr: Transaction, blockWindow: BlockWindow): boolean {
  if (tr.mapping.mapResult(blockWindow.from, -1).deletedAcross) return true
  let from = blockWindow.from
  let to = blockWindow.to
  const oldSize = tr.before.content.size
  for (let index = 0; index < tr.steps.length; index++) {
    const step = tr.steps[index]!
    const map = tr.mapping.maps[index]!
    const span = step as unknown as { from?: number; to?: number }
    if (typeof span.from === 'number' && typeof span.to === 'number' && span.to > span.from) {
      if (index === 0 && span.from <= 0 && span.to >= oldSize) return true
      if (span.from <= from && span.to >= to) return true
    }
    from = map.map(from, -1)
    to = map.map(to, 1)
  }
  return false
}

function blockInWindow(block: Block, blockWindow: BlockWindow | null): boolean {
  if (blockWindow === null) return true
  return block.pos < blockWindow.to && block.pos + block.node.nodeSize > blockWindow.from
}

function blocksInWindow(
  blocks: readonly Block[],
  blockWindow: BlockWindow | null,
): readonly Block[] {
  if (blockWindow === null) return blocks
  return blocks.filter((block) => blockInWindow(block, blockWindow))
}

/** Code blocks overlapping `blockWindow`, collected from a bounded doc range. */
function blocksForWindow(doc: PMNode, blockWindow: BlockWindow | null): readonly Block[] {
  if (blockWindow === null) return collectBlocks(doc)
  const size = doc.content.size
  const from = Math.max(0, Math.min(size, blockWindow.from))
  const to = Math.max(from, Math.min(size, blockWindow.to))
  if (from === to) return []
  return collectBlocks(doc, from, to).filter((block) => blockInWindow(block, blockWindow))
}

function insideBlocks(from: number, to: number, blocks: readonly Block[]): boolean {
  if (from >= to) return false
  let lo = 0
  let hi = blocks.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    const block = blocks[mid]!
    const start = block.pos + 1
    const end = block.pos + block.node.nodeSize - 1
    if (from < start) hi = mid - 1
    else if (from > end) lo = mid + 1
    else return to <= end
  }
  return false
}

/**
 * Rebuilds the full DecorationSet from scratch, keeping mapped decorations
 * only for current code blocks that are still waiting on an async highlight.
 */
function rebuildDecorations(
  prev: DecorationSet,
  doc: PMNode,
  blocks: readonly Block[],
  theme: CodeTheme,
): { decorations: DecorationSet; hasUncached: boolean } {
  if (blocks.length === 0) return { decorations: DecorationSet.empty, hasUncached: false }
  const next: Decoration[] = []
  let hasUncached = false
  for (const block of blocks) {
    if (!resolveLanguage(block.node.attrs.language)) continue
    const fresh = blockDecorations(block, theme)
    if (fresh !== null) {
      next.push(...fresh)
      continue
    }
    hasUncached = true
    const start = block.pos + 1
    const end = block.pos + block.node.nodeSize - 1
    for (const deco of prev.find(start, end)) {
      if (deco.from >= start && deco.to <= end && deco.from < deco.to) next.push(deco)
    }
  }
  return {
    decorations: next.length ? DecorationSet.create(doc, next) : DecorationSet.empty,
    hasUncached,
  }
}

/**
 * Rebuilds the decorations of `blocks` from the cache. A block without a
 * cached result keeps whatever (mapped) decorations it already had, unless
 * it no longer resolves to a highlightable language.
 */
function refreshBlocks(
  set: DecorationSet,
  doc: PMNode,
  blocks: ReadonlyArray<{ pos: number; node: PMNode }>,
  theme: CodeTheme,
): { decorations: DecorationSet; hasUncached: boolean } {
  let next = set
  let hasUncached = false
  for (const block of blocks) {
    const end = block.pos + block.node.nodeSize
    const fresh = resolveLanguage(block.node.attrs.language) ? blockDecorations(block, theme) : []
    if (fresh === null) {
      hasUncached = true
      continue
    }
    const stale = next.find(block.pos, end)
    if (stale.length) next = next.remove(stale)
    if (fresh.length) next = next.add(doc, fresh)
  }
  return { decorations: next, hasUncached }
}

interface TouchedRange {
  readonly from: number
  readonly to: number
}

/** Post-transaction document ranges touched by content steps. */
function touchedRanges(tr: Transaction): TouchedRange[] {
  const size = tr.doc.content.size
  const ranges: TouchedRange[] = []
  tr.steps.forEach((step, index) => {
    if (step instanceof AttrStep) return
    const rest = tr.mapping.slice(index + 1)
    const own = tr.mapping.maps[index]!
    const span = step as unknown as { from?: number; to?: number }
    if (typeof span.from === 'number' && typeof span.to === 'number') {
      // Use the full step span: ReplaceAroundStep's map only reports the
      // wrapper boundary chunks, while the whole block changed type.
      const from = Math.max(0, rest.map(own.map(span.from, -1), -1))
      const to = Math.min(size, rest.map(own.map(span.to, 1), 1))
      if (to >= from) ranges.push({ from, to })
      return
    }
    own.forEach((_oldFrom, _oldTo, newFrom, newTo) => {
      const from = Math.max(0, rest.map(newFrom, -1))
      const to = Math.min(size, rest.map(newTo, 1))
      if (to >= from) ranges.push({ from, to })
    })
  })
  return ranges
}

/** Code blocks touched by the transaction, in post-transaction positions. */
function changedBlocks(tr: Transaction): Block[] {
  const seen = new Set<number>()
  const blocks: Block[] = []
  const addRange = (from: number, to: number) => {
    for (const block of collectBlocks(tr.doc, from, Math.max(from, to))) {
      if (seen.has(block.pos)) continue
      seen.add(block.pos)
      blocks.push(block)
    }
  }
  tr.steps.forEach((step, index) => {
    const rest = tr.mapping.slice(index + 1)
    if (step instanceof AttrStep) {
      const pos = rest.map(step.pos, -1)
      const node = tr.doc.nodeAt(pos)
      if (node && isCodeBlock(node) && !seen.has(pos)) {
        seen.add(pos)
        blocks.push({ node, pos })
      }
      return
    }
    tr.mapping.maps[index]!.forEach((_oldFrom, _oldTo, newFrom, newTo) => {
      const from = Math.max(0, rest.map(newFrom, -1))
      const to = Math.min(tr.doc.content.size, rest.map(newTo, 1))
      addRange(from, to)
    })
  })
  return blocks
}

function isMeasurableRect(rect: DOMRect): boolean {
  return rect.width !== 0 || rect.height !== 0 || rect.top !== 0 || rect.left !== 0
}

function documentHasLayout(): boolean {
  if (typeof document === 'undefined') return false
  const root = document.documentElement
  if (!root) return false
  try {
    return root.getBoundingClientRect().height > 0
  } catch {
    return false
  }
}

/**
 * Scroll container bounds in viewport coordinates, or null when there is no
 * layout (headless DOM / collapsed panel). jsdom reports zero rects, so large
 * documents there keep the eager full-document path.
 */
function viewportBounds(view: EditorView): { top: number; bottom: number } | null {
  if (typeof window === 'undefined') return null
  const scroller = findScrollContainer(view.dom)
  if (scroller) {
    const rect = scroller.getBoundingClientRect()
    if (!(rect.height > 0)) return null
    return { top: rect.top, bottom: rect.bottom }
  }
  const height = window.innerHeight || document.documentElement?.clientHeight || 0
  if (!(height > 0)) return null
  return { top: 0, bottom: height }
}

function blockViewportRect(view: EditorView, block: Block): DOMRect | null {
  try {
    const dom = view.nodeDOM(block.pos)
    if (typeof Element !== 'undefined' && dom instanceof Element) {
      return dom.getBoundingClientRect()
    }
  } catch {
    // The node may not be mounted yet.
  }
  return null
}

function findScrollContainer(dom: HTMLElement): HTMLElement | null {
  try {
    return (dom.closest?.('.editor-scroll') as HTMLElement | null) ?? null
  } catch {
    return null
  }
}

/**
 * Visible block window in document positions. Two binary searches over the
 * sorted code blocks measure O(log n) DOM rects instead of every block.
 * Returns null for small documents and non-layout environments (jsdom), where
 * every block is highlighted eagerly with `window = null`.
 */
function computeBlockWindow(view: EditorView, blocks: readonly Block[]): BlockWindow | null {
  if (blocks.length <= VIEWPORT_WINDOW_THRESHOLD) return null
  const viewport = viewportBounds(view)
  if (!viewport) return null
  let hasLayout = false
  const rectAt = (index: number): DOMRect | null => {
    const rect = blockViewportRect(view, blocks[index]!)
    if (rect && isMeasurableRect(rect)) hasLayout = true
    return rect
  }

  const firstTarget = viewport.top - VIEWPORT_OVERSCAN_PX
  let firstIdx = blocks.length
  let lo = 0
  let hi = blocks.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    const rect = rectAt(mid)
    if (!rect) return null
    if (rect.bottom >= firstTarget) {
      firstIdx = mid
      hi = mid - 1
    } else {
      lo = mid + 1
    }
  }

  const lastTarget = viewport.bottom + VIEWPORT_OVERSCAN_PX
  let lastIdx = -1
  lo = 0
  hi = blocks.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    const rect = rectAt(mid)
    if (!rect) return null
    if (rect.top <= lastTarget) {
      lastIdx = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  if (!hasLayout) return null

  const fromIdx = Math.max(0, Math.min(blocks.length - 1, firstIdx - WINDOW_PADDING_BLOCKS))
  const toIdx = Math.max(fromIdx, Math.min(blocks.length - 1, lastIdx + WINDOW_PADDING_BLOCKS))
  const firstBlock = blocks[fromIdx]!
  const lastBlock = blocks[toIdx]!
  return { from: firstBlock.pos, to: lastBlock.pos + lastBlock.node.nodeSize }
}

type ScrollHost = HTMLElement | Window

function scrollTopOf(target: ScrollHost): number {
  if (typeof window === 'undefined') return 0
  if (target !== window) return (target as HTMLElement).scrollTop
  const scrolling = (document.scrollingElement ?? document.documentElement) as HTMLElement | null
  return window.scrollY || scrolling?.scrollTop || 0
}

function nearScrollEdge(target: ScrollHost, scrollTop: number): boolean {
  if (typeof window === 'undefined') return true
  if (target !== window) {
    const el = target as HTMLElement
    const max = Math.max(0, el.scrollHeight - el.clientHeight)
    return scrollTop <= 1 || scrollTop >= max - 1
  }
  const doc = (document.scrollingElement ?? document.documentElement) as HTMLElement | null
  const max = Math.max(0, (doc?.scrollHeight ?? 0) - window.innerHeight)
  return scrollTop <= 1 || scrollTop >= max - 1
}

function requestFrame(callback: () => void): number {
  if (typeof requestAnimationFrame === 'function') {
    return requestAnimationFrame(() => callback())
  }
  return setTimeout(callback, 16) as unknown as number
}

function cancelFrame(id: number): void {
  if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id)
  else clearTimeout(id as unknown as ReturnType<typeof setTimeout>)
}

class ShikiView {
  private timer: ReturnType<typeof setTimeout> | null = null
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private pendingTheme: CodeTheme | null = null
  private pendingWindow: BlockWindow | null | undefined = undefined
  private pendingRefresh = false
  private destroyed = false
  private running = false
  private rerun = false
  private layoutRetries = 0
  private windowDisabled = false
  private scrollTarget: ScrollHost | null = null
  private resizeObserver: ResizeObserver | null = null
  private resizeListening = false
  private scrollFrame: number | null = null
  private windowFrame: number | null = null
  private lastWindowScrollTop = 0
  private retryDoc: PMNode | null = null
  private retryTheme: CodeTheme | null = null
  private retryCount = 0
  private blocksDoc: PMNode | null = null
  private blocksCache: Block[] = []
  private readonly unwatch: () => void

  constructor(private readonly view: EditorView) {
    this.unwatch = watchCodeTheme((theme) => this.dispatch({ theme }))
    const state = shikiPluginKey.getState(view.state)
    if (state && (state.hasUncached || state.decorations !== DecorationSet.empty)) {
      this.schedule()
    }
  }

  update(view: EditorView, prev: EditorState): void {
    if (this.destroyed) return
    const next = shikiPluginKey.getState(view.state)
    const before = shikiPluginKey.getState(prev)
    if (before?.window && !next?.window) {
      // An explicit doc-preserving window disable stays off only while the doc
      // still exceeds the window threshold; shrinking below it clears naturally.
      if (
        view.state.doc === prev.doc &&
        this.blocksFor(view.state.doc).length > VIEWPORT_WINDOW_THRESHOLD
      ) {
        this.windowDisabled = true
      }
    } else if (next?.window) {
      this.windowDisabled = false
    }
    if (view.state.doc !== prev.doc && next?.window) {
      this.scheduleWindowRecompute()
    }
    const listenerHostDetached =
      this.scrollTarget !== null &&
      typeof Element !== 'undefined' &&
      this.scrollTarget instanceof Element &&
      !this.scrollTarget.isConnected
    if (
      (next && next.window !== null) ||
      !this.scrollTarget ||
      listenerHostDetached ||
      (this.scrollTarget === window && findScrollContainer(view.dom) !== null)
    ) {
      this.attachScrollListener()
    }
    if (!next?.hasUncached) return
    if (
      next.theme !== before?.theme ||
      next.workSeq !== before?.workSeq ||
      next.hasUncached !== before?.hasUncached
    ) {
      this.schedule()
    }
  }

  destroy(): void {
    this.destroyed = true
    this.unwatch()
    this.detachScrollListener()
    if (this.scrollFrame !== null) {
      cancelFrame(this.scrollFrame)
      this.scrollFrame = null
    }
    if (this.windowFrame !== null) {
      cancelFrame(this.windowFrame)
      this.windowFrame = null
    }
    if (this.timer !== null) clearTimeout(this.timer)
    if (this.retryTimer !== null) clearTimeout(this.retryTimer)
    this.timer = null
    this.retryTimer = null
    this.retryDoc = null
    this.retryTheme = null
    this.retryCount = 0
    this.blocksDoc = null
    this.blocksCache = []
  }

  private blocksFor(doc: PMNode): readonly Block[] {
    if (this.blocksDoc === doc) return this.blocksCache
    this.blocksDoc = doc
    this.blocksCache = collectBlocks(doc)
    return this.blocksCache
  }

  private attachScrollListener(): void {
    if (this.destroyed || typeof window === 'undefined') return
    const host = findScrollContainer(this.view.dom)
    const target: ScrollHost = host ?? window
    const detached =
      this.scrollTarget !== null &&
      typeof Element !== 'undefined' &&
      this.scrollTarget instanceof Element &&
      !this.scrollTarget.isConnected
    if (this.scrollTarget === target && !detached) return
    this.detachScrollListener()
    this.scrollTarget = target
    this.lastWindowScrollTop = scrollTopOf(target)
    target.addEventListener('scroll', this.onScroll, { passive: true })
    if (typeof ResizeObserver !== 'undefined' && host) {
      this.resizeObserver = new ResizeObserver(() => this.scheduleWindowRecompute())
      this.resizeObserver.observe(host)
      const docPage = host.querySelector('.doc-page')
      if (docPage) this.resizeObserver.observe(docPage)
    }
    if (!this.resizeListening) {
      window.addEventListener('resize', this.onResize, { passive: true })
      this.resizeListening = true
    }
  }

  private detachScrollListener(): void {
    if (this.resizeObserver !== null) {
      this.resizeObserver.disconnect()
      this.resizeObserver = null
    }
    if (this.resizeListening && typeof window !== 'undefined') {
      window.removeEventListener('resize', this.onResize)
      this.resizeListening = false
    }
    if (this.scrollTarget === null) return
    this.scrollTarget.removeEventListener('scroll', this.onScroll)
    this.scrollTarget = null
  }

  private readonly onResize = (): void => {
    if (this.destroyed) return
    this.scheduleWindowRecompute()
  }

  private readonly onScroll = (): void => {
    if (this.destroyed || this.scrollFrame !== null) return
    this.scrollFrame = requestFrame(() => {
      this.scrollFrame = null
      this.handleScroll()
    })
  }

  private handleScroll(): void {
    if (this.destroyed || this.view.isDestroyed) return
    const state = shikiPluginKey.getState(this.view.state)
    const target = this.scrollTarget
    if (!state || target === null) return
    const blocks = this.blocksFor(this.view.state.doc)
    if (
      state.window === null &&
      (this.windowDisabled || blocks.length <= VIEWPORT_WINDOW_THRESHOLD)
    ) {
      return
    }
    const scrollTop = scrollTopOf(target)
    const delta = Math.abs(scrollTop - this.lastWindowScrollTop)
    if (
      state.window !== null &&
      delta < SCROLL_HYSTERESIS_PX &&
      !nearScrollEdge(target, scrollTop)
    ) {
      return
    }
    this.lastWindowScrollTop = scrollTop
    const computed = computeBlockWindow(this.view, blocks)
    if (computed === null) {
      if (state.window !== null && blocks.length <= VIEWPORT_WINDOW_THRESHOLD) {
        this.dispatch({ window: null })
        if (shikiPluginKey.getState(this.view.state)?.hasUncached) this.schedule()
      }
      return
    }
    if (
      state.window !== null &&
      computed.from === state.window.from &&
      computed.to === state.window.to
    ) {
      return
    }
    this.dispatch({ window: computed })
    if (shikiPluginKey.getState(this.view.state)?.hasUncached) this.schedule()
  }

  /** Coalesce layout-driven window checks into one rAF (no scroll needed). */
  private scheduleWindowRecompute(): void {
    if (this.destroyed || this.windowFrame !== null) return
    let fired = false
    const frame = requestFrame(() => {
      fired = true
      this.windowFrame = null
      this.recomputeWindow()
    })
    if (!fired) this.windowFrame = frame
  }

  private recomputeWindow(): void {
    if (this.destroyed || this.view.isDestroyed) return
    const state = shikiPluginKey.getState(this.view.state)
    if (!state) return
    const blocks = this.blocksFor(this.view.state.doc)
    if (
      state.window === null &&
      (this.windowDisabled || blocks.length <= VIEWPORT_WINDOW_THRESHOLD)
    ) {
      return
    }
    const computed = computeBlockWindow(this.view, blocks)
    if (computed === null) {
      if (state.window !== null && blocks.length <= VIEWPORT_WINDOW_THRESHOLD) {
        this.dispatch({ window: null })
        if (shikiPluginKey.getState(this.view.state)?.hasUncached) this.schedule()
      }
      return
    }
    if (
      state.window !== null &&
      computed.from === state.window.from &&
      computed.to === state.window.to
    ) {
      return
    }
    this.dispatch({ window: computed })
    if (shikiPluginKey.getState(this.view.state)?.hasUncached) this.schedule()
  }

  private schedule(delay = 0): void {
    if (this.destroyed) return
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      if (this.running) {
        this.rerun = true
        return
      }
      void this.run()
    }, delay)
  }

  private scheduleHighlightRetry(): void {
    if (this.destroyed) return
    if (this.retryCount >= HIGHLIGHT_RETRY_DELAYS_MS.length) return
    const delay = HIGHLIGHT_RETRY_DELAYS_MS[this.retryCount]!
    this.retryCount++
    this.schedule(delay)
  }

  private async run(): Promise<void> {
    if (this.destroyed || this.running) return
    this.running = true
    this.rerun = false
    try {
      while (!this.destroyed && !this.view.isDestroyed) {
        let state = shikiPluginKey.getState(this.view.state)
        if (!state) break
        const doc = this.view.state.doc
        const theme = state.theme
        if (this.retryDoc !== doc || this.retryTheme !== theme) {
          this.retryDoc = doc
          this.retryTheme = theme
          this.retryCount = 0
        }
        const blocks = this.blocksFor(doc)
        let blockWindow = state.window

        if (blockWindow === null && !this.windowDisabled) {
          const computed = computeBlockWindow(this.view, blocks)
          if (computed !== null) {
            this.layoutRetries = 0
            this.dispatch({ window: computed })
            const updated = shikiPluginKey.getState(this.view.state)
            if (!updated) break
            state = updated
            blockWindow = updated.window
          } else if (
            blocks.length > VIEWPORT_WINDOW_THRESHOLD &&
            (!this.view.dom.isConnected || this.view.dom.getBoundingClientRect().height === 0) &&
            documentHasLayout() &&
            this.layoutRetries < LAYOUT_RETRY_LIMIT
          ) {
            // The editor may still be detached or hidden (`display: none`) during initial load.
            this.layoutRetries++
            this.schedule(LAYOUT_RETRY_DELAY_MS)
            break
          }
        }
        if (blockWindow !== null || blocks.length > VIEWPORT_WINDOW_THRESHOLD) {
          this.attachScrollListener()
        }
        if (!state.hasUncached) break
        // A full-doc reset clears the set; the unwindowed pass must rebuild
        // every cached block, not only the uncached ones it just highlighted.
        const rebuildFromCache = state.decorations === DecorationSet.empty

        const visible = blocksInWindow(blocks, blockWindow)
        const uncached: Block[] = []
        for (const block of visible) {
          const code = block.node.textContent
          const language = block.node.attrs.language
          if (getCachedHighlight(code, language, theme) === undefined) uncached.push(block)
        }

        if (blockWindow !== null) {
          if (uncached.length === 0) {
            this.retryCount = 0
            this.dispatch({
              refreshBlocks: visible.map(({ pos, node }) => ({ pos, node })),
              remaining: false,
            })
            break
          }
          const settled = await Promise.allSettled(
            uncached.map(({ node }) => highlightCode(node.textContent, node.attrs.language, theme)),
          )
          if (this.destroyed) return
          const current = shikiPluginKey.getState(this.view.state)
          if (!current) break
          if (
            this.view.state.doc !== doc ||
            current.theme !== theme ||
            !sameWindow(blockWindow, current.window)
          ) {
            continue
          }
          const transient = settled.some((result, index) => {
            const block = uncached[index]!
            const failed = result.status === 'rejected' || result.value === null
            return (
              failed &&
              getCachedHighlight(block.node.textContent, block.node.attrs.language, theme) ===
                undefined
            )
          })
          this.dispatch({
            refreshBlocks: visible.map(({ pos, node }) => ({ pos, node })),
            remaining: false,
          })
          if (transient) this.scheduleHighlightRetry()
          else this.retryCount = 0
          break
        }

        if (uncached.length === 0) {
          this.retryCount = 0
          this.dispatch({ refresh: true })
          break
        }
        const settled = await Promise.allSettled(
          uncached.map(({ node }) => highlightCode(node.textContent, node.attrs.language, theme)),
        )
        if (this.destroyed) return
        if (this.view.state.doc !== doc) {
          // Highlights cached during the edit are not reflected in the
          // decorations yet; rebuild from cache before continuing.
          this.dispatch({ refresh: true })
          continue
        }
        if (shikiPluginKey.getState(this.view.state)?.theme !== theme) continue
        const transient = settled.some((result, index) => {
          const block = uncached[index]!
          const failed = result.status === 'rejected' || result.value === null
          return (
            failed &&
            getCachedHighlight(block.node.textContent, block.node.attrs.language, theme) ===
              undefined
          )
        })
        if (rebuildFromCache) {
          this.dispatch({ refresh: true })
        } else {
          this.dispatch({
            refreshBlocks: uncached.map(({ pos, node }) => ({ pos, node })),
            remaining: false,
          })
        }
        if (transient) this.scheduleHighlightRetry()
        else this.retryCount = 0
        break
      }
    } finally {
      this.running = false
      if (this.rerun) {
        this.rerun = false
        if (!this.destroyed && shikiPluginKey.getState(this.view.state)?.hasUncached) {
          this.schedule(0)
        }
      }
    }
  }

  private dispatch(meta: ShikiMeta): void {
    if (this.destroyed || this.view.isDestroyed) return
    // swapping decorations mid-composition can break the IME session
    if (this.view.composing) {
      if ('theme' in meta) this.pendingTheme = meta.theme
      else if ('window' in meta) this.pendingWindow = meta.window
      else this.pendingRefresh = true
      if (this.retryTimer === null) {
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null
          // Flush every queued update in order instead of dropping lower ones.
          // Re-resolve the theme so a delayed retry never lands a stale theme.
          const theme = this.pendingTheme
          const nextWindow = this.pendingWindow
          const refresh = this.pendingRefresh
          this.pendingTheme = null
          this.pendingWindow = undefined
          this.pendingRefresh = false
          if (theme !== null) this.dispatch({ theme: resolveCodeTheme() })
          if (nextWindow !== undefined) this.dispatch({ window: nextWindow })
          if (refresh) this.dispatch({ refresh: true })
        }, COMPOSITION_RETRY_MS)
      }
      return
    }
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer)
      this.retryTimer = null
    }
    this.pendingTheme = null
    this.pendingWindow = undefined
    this.pendingRefresh = false
    const tr = this.view.state.tr
      .setMeta(shikiPluginKey, meta)
      .setMeta('addToHistory', false)
      .setMeta('uiOnly', true)
    this.view.dispatch(tr)
  }
}

/** True when any step's pre-change span touches a code block (deletion or type conversion). */
function transactionMayRemoveCodeBlock(tr: Transaction): boolean {
  for (let i = 0; i < tr.steps.length; i++) {
    const step = tr.steps[i]!
    if (step instanceof AttrStep) continue
    const beforeDoc = tr.docs[i]
    if (!beforeDoc) continue
    const span = step as unknown as { from?: number; to?: number }
    if (typeof span.from !== 'number' || typeof span.to !== 'number') continue
    const from = Math.max(0, Math.min(span.from, beforeDoc.content.size))
    const to = Math.max(from, Math.min(span.to, beforeDoc.content.size))
    let touchedCode = false
    beforeDoc.nodesBetween(from, to, (node, pos) => {
      if (touchedCode) return false
      if (isCodeBlock(node)) {
        // Editing text strictly inside a code block keeps the block itself intact.
        if (from <= pos || to >= pos + node.nodeSize) touchedCode = true
        return false
      }
      return !node.isTextblock
    })
    if (touchedCode) return true
  }
  return false
}

function shikiPlugin(): Plugin<ShikiState> {
  return new Plugin<ShikiState>({
    key: shikiPluginKey,
    state: {
      init(_config, state) {
        const theme = resolveCodeTheme()
        const rebuilt = rebuildDecorations(
          DecorationSet.empty,
          state.doc,
          collectBlocks(state.doc),
          theme,
        )
        return {
          theme,
          decorations: rebuilt.decorations,
          hasUncached: rebuilt.hasUncached,
          workSeq: 0,
          window: null,
        }
      },
      apply(tr, value) {
        const meta = tr.getMeta(shikiPluginKey) as ShikiMeta | undefined
        let { theme, decorations, hasUncached, workSeq } = value
        let blockWindow = value.window
        if (tr.docChanged) {
          if (blockWindow !== null && transactionInvalidatesWindow(tr, blockWindow)) {
            // A whole-window replace (e.g. `setContent`) invalidates the old
            // window; start unwindowed so the view computes a fresh one.
            blockWindow = null
            decorations = DecorationSet.empty
            hasUncached = collectBlocks(tr.doc).some(
              (block) => resolveLanguage(block.node.attrs.language) !== null,
            )
            workSeq++
          } else {
            decorations = decorations.map(tr.mapping, tr.doc)
            if (blockWindow !== null) {
              const from = tr.mapping.map(blockWindow.from, -1)
              const to = tr.mapping.map(blockWindow.to, 1)
              if (from !== blockWindow.from || to !== blockWindow.to) {
                blockWindow = { from, to }
              }
            }
          }
        }
        if (meta && 'theme' in meta) {
          // A theme switch touches every token; rebuild once from the cache for
          // the active window (or the whole document) and let the view refresh
          // the remaining uncached blocks.
          const themeChanged = meta.theme !== theme
          theme = meta.theme
          const rebuilt = rebuildDecorations(
            decorations,
            tr.doc,
            blocksForWindow(tr.doc, blockWindow),
            theme,
          )
          decorations = rebuilt.decorations
          hasUncached = rebuilt.hasUncached
          if (themeChanged && hasUncached) workSeq++
        } else if (meta && 'window' in meta) {
          if (!sameWindow(blockWindow, meta.window)) {
            blockWindow = meta.window
            const rebuilt = rebuildDecorations(
              decorations,
              tr.doc,
              blocksForWindow(tr.doc, blockWindow),
              theme,
            )
            decorations = rebuilt.decorations
            hasUncached = rebuilt.hasUncached
            if (hasUncached) workSeq++
          }
        } else if (meta && 'refreshBlocks' in meta) {
          const blocks =
            blockWindow === null
              ? meta.refreshBlocks
              : meta.refreshBlocks.filter((block) => blockInWindow(block, blockWindow))
          const refreshed = refreshBlocks(decorations, tr.doc, blocks, theme)
          decorations = refreshed.decorations
          hasUncached = refreshed.hasUncached || meta.remaining === true
        } else if (meta && 'refresh' in meta) {
          const rebuilt = rebuildDecorations(
            decorations,
            tr.doc,
            blocksForWindow(tr.doc, blockWindow),
            theme,
          )
          decorations = rebuilt.decorations
          hasUncached = rebuilt.hasUncached
        } else if (tr.docChanged) {
          // Only inspect the ranges the edit touched: prose typing never scans
          // the whole document or the whole decoration set.
          let shrunkBelowThreshold = false
          if (blockWindow !== null && transactionMayRemoveCodeBlock(tr)) {
            const remaining = collectBlocks(tr.doc)
            if (remaining.length <= VIEWPORT_WINDOW_THRESHOLD) {
              blockWindow = null
              const rebuilt = rebuildDecorations(decorations, tr.doc, remaining, theme)
              decorations = rebuilt.decorations
              hasUncached = rebuilt.hasUncached
              if (hasUncached) workSeq++
              shrunkBelowThreshold = true
            }
          }
          if (!shrunkBelowThreshold) {
            for (const range of touchedRanges(tr)) {
              const blocks = collectBlocks(tr.doc, range.from, range.to)
              const existing = decorations.find(range.from, range.to)
              if (existing.length === 0) continue
              const stale = existing.filter((deco) => !insideBlocks(deco.from, deco.to, blocks))
              if (stale.length) decorations = decorations.remove(stale)
            }
            const changed = changedBlocks(tr)
            const active =
              blockWindow === null
                ? changed
                : changed.filter((block) => blockInWindow(block, blockWindow))
            if (active.length > 0) {
              const refreshed = refreshBlocks(decorations, tr.doc, active, theme)
              decorations = refreshed.decorations
              if (refreshed.hasUncached) {
                hasUncached = true
                workSeq++
              }
            }
          }
        }
        return theme === value.theme &&
          decorations === value.decorations &&
          hasUncached === value.hasUncached &&
          workSeq === value.workSeq &&
          sameWindow(blockWindow, value.window)
          ? value
          : { theme, decorations, hasUncached, workSeq, window: blockWindow }
      },
    },
    props: {
      decorations(state) {
        return shikiPluginKey.getState(state)?.decorations ?? null
      },
    },
    view: (view) => new ShikiView(view),
  })
}

export const ShikiHighlight = Extension.create({
  name: 'shikiHighlight',
  addProseMirrorPlugins() {
    return [shikiPlugin()]
  },
})
