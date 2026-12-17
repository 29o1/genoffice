/**
 * Shiki token colors for code blocks, rendered as inline decorations.
 *
 * The document is never modified: highlighting runs asynchronously, results
 * are cached per (code, language, theme), and a meta-only transaction
 * (no history, `uiOnly`) asks the plugin to rebuild its decorations. Between
 * an edit and the next highlight result the previous decorations are mapped
 * through the edit, so typing does not flash back to plain text.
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

interface ShikiState {
  readonly theme: CodeTheme
  readonly decorations: DecorationSet
  readonly hasUncached: boolean
  readonly workSeq: number
}

type ShikiMeta = { theme: CodeTheme } | { refresh: true }

export const shikiPluginKey = new PluginKey<ShikiState>('shikiHighlight')

/** Debounce between a doc change and the highlight pass (typing bursts). */
const HIGHLIGHT_DELAY_MS = 40
/** Retry interval while an IME composition is open. */
const COMPOSITION_RETRY_MS = 150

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

/** Drop decorations that mapped outside any current codeBlock (e.g. codeBlock -> paragraph). */
function pruneOutsideBlocks(set: DecorationSet, blocks: readonly Block[]): DecorationSet {
  if (set === DecorationSet.empty) return set
  if (blocks.length === 0) return DecorationSet.empty
  const stale = set.find().filter((deco) => !insideBlocks(deco.from, deco.to, blocks))
  return stale.length ? set.remove(stale) : set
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
  blocks: readonly Block[],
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

class ShikiView {
  private timer: ReturnType<typeof setTimeout> | null = null
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private pendingTheme: CodeTheme | null = null
  private pendingRefresh = false
  private destroyed = false
  private readonly unwatch: () => void

  constructor(private readonly view: EditorView) {
    this.unwatch = watchCodeTheme((theme) => this.dispatch({ theme }))
    if (shikiPluginKey.getState(view.state)?.hasUncached) this.schedule()
  }

  update(view: EditorView, prev: EditorState): void {
    const next = shikiPluginKey.getState(view.state)
    const before = shikiPluginKey.getState(prev)
    if (!next?.hasUncached) return
    if (next.theme !== before?.theme || next.workSeq !== before?.workSeq) {
      this.schedule()
    }
  }

  destroy(): void {
    this.destroyed = true
    this.unwatch()
    if (this.timer !== null) clearTimeout(this.timer)
    if (this.retryTimer !== null) clearTimeout(this.retryTimer)
    this.timer = null
    this.retryTimer = null
  }

  private schedule(delay = HIGHLIGHT_DELAY_MS): void {
    if (this.destroyed) return
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      void this.run()
    }, delay)
  }

  private async run(): Promise<void> {
    if (this.destroyed) return
    const state = shikiPluginKey.getState(this.view.state)
    if (!state) return
    const { theme } = state
    const jobs: Array<Promise<unknown>> = []
    for (const { node } of collectBlocks(this.view.state.doc)) {
      const code = node.textContent
      const language = node.attrs.language
      if (getCachedHighlight(code, language, theme) === undefined) {
        jobs.push(highlightCode(code, language, theme))
      }
    }
    if (!jobs.length) return
    // highlightCode never rejects; allSettled is belt and braces
    await Promise.allSettled(jobs)
    this.dispatch({ refresh: true })
  }

  private dispatch(meta: ShikiMeta): void {
    if (this.destroyed || this.view.isDestroyed) return
    // swapping decorations mid-composition can break the IME session
    if (this.view.composing) {
      if ('theme' in meta) this.pendingTheme = meta.theme
      else this.pendingRefresh = true
      if (this.retryTimer === null) {
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null
          // re-resolve so a delayed retry never lands a stale theme over a newer one
          const nextMeta: ShikiMeta | null =
            this.pendingTheme !== null
              ? { theme: resolveCodeTheme() }
              : this.pendingRefresh
                ? { refresh: true }
                : null
          this.pendingTheme = null
          this.pendingRefresh = false
          if (nextMeta) this.dispatch(nextMeta)
        }, COMPOSITION_RETRY_MS)
      }
      return
    }
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer)
      this.retryTimer = null
    }
    this.pendingTheme = null
    this.pendingRefresh = false
    const tr = this.view.state.tr
      .setMeta(shikiPluginKey, meta)
      .setMeta('addToHistory', false)
      .setMeta('uiOnly', true)
    this.view.dispatch(tr)
  }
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
        }
      },
      apply(tr, value) {
        const meta = tr.getMeta(shikiPluginKey) as ShikiMeta | undefined
        let { theme, decorations, hasUncached, workSeq } = value
        if (tr.docChanged) decorations = decorations.map(tr.mapping, tr.doc)
        if (meta && 'theme' in meta && meta.theme !== theme) theme = meta.theme
        if (meta) {
          // theme switch or fresh highlight results: rebuild from empty so nothing outside
          // a current code block can survive
          const rebuilt = rebuildDecorations(decorations, tr.doc, collectBlocks(tr.doc), theme)
          decorations = rebuilt.decorations
          hasUncached = rebuilt.hasUncached
          if (theme !== value.theme && hasUncached) workSeq++
        } else if (tr.docChanged) {
          const blocks = collectBlocks(tr.doc)
          decorations = pruneOutsideBlocks(decorations, blocks)
          if (blocks.length === 0) {
            hasUncached = false
          } else {
            const changed = changedBlocks(tr)
            if (changed.length > 0) {
              const refreshed = refreshBlocks(decorations, tr.doc, changed, theme)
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
          workSeq === value.workSeq
          ? value
          : { theme, decorations, hasUncached, workSeq }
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
