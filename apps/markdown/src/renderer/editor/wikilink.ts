import { Mark, Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { Selection, Transaction } from '@tiptap/pm/state'
import { AddMarkStep, AttrStep, RemoveMarkStep } from '@tiptap/pm/transform'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { EditorView } from '@tiptap/pm/view'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { WikiLinkResolved } from '../../shared/ipc'
import { collectWikiEmbedTargets, embedWidth, isImagePath, wikiEmbedSpans } from './wikiEmbed'
import { resolveImageSrc } from './localImage'

/**
 * `[[wiki links]]` in two layers. The mark makes the document text the link:
 * the literal as written is what is stored, what the save writes and what gets
 * resolved, and the resolver's decorations only style it. `WikiAliasDisplay`
 * adds the view's second reading of the same literals — as in Obsidian, an
 * aliased link shows only its display text, with the syntax around it taken
 * out of the flow by decorations that never touch the text underneath.
 */

/**
 * `[[target]]`, `[[target|alias]]`, `[[target#heading]]`, `[[target#^blockid]]`.
 * The target may hold anything but a bracket, pipe or newline; the alias runs
 * to the closing brackets. `[[]]` carries no name and is not a link.
 */
export const WIKI_LINK_RE = /^\[\[([^[\]|\n]+?)(?:\|([^[\]\n]+))?\]\]/

/**
 * Index of the first unescaped `[[`. The stock link tokenizer opens on a
 * single `[`, so both candidates start at the same offset and marked breaks
 * that tie by extension order — pointing `start` at the first bracket is what
 * puts a wiki link in the running at all.
 */
export function wikilinkStart(src: string): number {
  for (let at = 0; ;) {
    const idx = src.indexOf('[[', at)
    if (idx < 0) return -1
    if (idx > 0 && src[idx - 1] === '\\') {
      // `\[` is an escaped literal
      at = idx + 1
      continue
    }
    return idx
  }
}

/**
 * A `[[...]]` literal and the text it covers.
 *
 * The literal is read from the text, not from the mark's attributes: the text
 * IS the link (that is what `parseMarkdown` puts there), so it is what an edit
 * changes, what the save writes and what has to be resolved. Attributes are
 * written once while parsing and keep answering for the pre-edit target.
 */
interface WikiSpan {
  /** the link as written, brackets included: `[[Note|Alias]]` */
  raw: string
  /** document positions the literal covers */
  from: number
  to: number
}

/** the `[[...]]` literals in `text`, in order; one run can spell several */
function wikiLiterals(text: string): { start: number; end: number; raw: string }[] {
  const out: { start: number; end: number; raw: string }[] = []
  for (let at = 0; at < text.length;) {
    const idx = text.indexOf('[[', at)
    if (idx < 0) break
    const match = WIKI_LINK_RE.exec(text.slice(idx))
    if (!match) {
      at = idx + 2
      continue
    }
    out.push({ start: idx, end: idx + match[0].length, raw: match[0] })
    at = idx + match[0].length
  }
  return out
}

const isWikiText = (node: PmNode | null | undefined): boolean =>
  !!node?.isText && node.marks.some((mark) => mark.type.name === 'wikiLink')

/**
 * Every link in the document, with the positions it covers.
 *
 * The siblings under one mark are gathered before the run is read, because a
 * literal can be spread over several text nodes — an inline mark inside the
 * brackets (`[[Note *x*]]`) splits it, and an edit can leave the mark wider
 * than the link (`[[Note]]X`) or wider than any link at all (`[[Note` after the
 * closing brackets are deleted). What makes a link is the brackets, not the
 * extent of the mark.
 */
function wikiSpans(doc: PmNode): WikiSpan[] {
  const spans: WikiSpan[] = []
  const walked = new Set<PmNode>()
  doc.descendants((node, pos, parent, index) => {
    if (!parent || !isWikiText(node) || walked.has(node)) return
    const kids: PmNode[] = []
    parent.forEach((child) => kids.push(child))
    let first = index
    while (first > 0 && isWikiText(kids[first - 1])) first--
    let runStart = pos
    for (let i = index; i > first; i--) runStart -= kids[i]!.nodeSize
    let text = ''
    for (let i = first; i < kids.length && isWikiText(kids[i]); i++) {
      walked.add(kids[i]!)
      text += kids[i]!.text ?? ''
    }
    for (const link of wikiLiterals(text)) {
      // a literal split by an inline mark covers several nodes; one the edit
      // extended past its brackets covers part of a single node
      let cursor = runStart
      for (let i = first; i < kids.length; i++) {
        const end = cursor + kids[i]!.nodeSize
        const from = Math.max(cursor, runStart + link.start)
        const to = Math.min(end, runStart + link.end)
        if (to > from) spans.push({ raw: link.raw, from, to })
        cursor = end
        if (cursor >= runStart + link.end) break
      }
    }
  })
  return spans
}

/**
 * Wiki spans inside one textblock, with the same literal mapping as
 * `wikiSpans` but without walking document-wide inline descendants.
 */
function textblockWikiSpans(block: PmNode, blockPos: number): WikiSpan[] {
  const spans: WikiSpan[] = []
  const children: PmNode[] = []
  const starts: number[] = []
  let cursor = blockPos + 1
  block.forEach((child) => {
    children.push(child)
    starts.push(cursor)
    cursor += child.nodeSize
  })
  for (let i = 0; i < children.length;) {
    if (!isWikiText(children[i])) {
      i++
      continue
    }
    let end = i + 1
    while (end < children.length && isWikiText(children[end])) end++
    const runStart = starts[i]!
    let text = ''
    for (let j = i; j < end; j++) text += children[j]!.text ?? ''
    for (const link of wikiLiterals(text)) {
      let pos = runStart
      for (let j = i; j < end; j++) {
        const nodeEnd = pos + children[j]!.nodeSize
        const from = Math.max(pos, runStart + link.start)
        const to = Math.min(nodeEnd, runStart + link.end)
        if (to > from) spans.push({ raw: link.raw, from, to })
        pos = nodeEnd
        if (pos >= runStart + link.end) break
      }
    }
    i = end
  }
  return spans
}

/** the file part of a link as written: `[[Note|Alias]]` -> `Note`, `[[Note#H]]` -> `Note#H` */
export function wikiTargetOf(raw: string): string {
  // an embed's inner `Note#Heading|200` arrives without brackets; its hint is
  // not part of the file name either
  const inner = WIKI_LINK_RE.exec(raw)?.[1] ?? raw.split('|')[0]!
  return inner.trim()
}

/** every distinct wiki link in the document as written, in document order */
export function collectWikiTargets(doc: PmNode): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const span of wikiSpans(doc)) {
    if (seen.has(span.raw)) continue
    seen.add(span.raw)
    out.push(span.raw)
  }
  return out
}

/**
 * Where a `#fragment` lands in a note: inside the heading it names, or null
 * when the note has no such heading. A `#^block` ref resolves to the block
 * whose last line ends with the `^blockid` marker as Obsidian writes it — the
 * marker is plain text at the line end, so ids authored by other tools land
 * without this schema carrying them.
 */
export function wikiFragmentPosition(doc: PmNode, fragment: string): number | null {
  const want = fragment.trim().replace(/\s+/g, ' ').toLowerCase()
  if (!want) return null
  if (want.startsWith('^')) return blockRefPosition(doc, want.slice(1))
  let found: number | null = null
  doc.descendants((node, pos) => {
    if (found !== null || node.type.name !== 'heading') return
    if (node.textContent.replace(/\s+/g, ' ').trim().toLowerCase() === want) found = pos + 1
  })
  return found
}

/** The textblock whose text ends with `^blockid`, as Obsidian writes it.
 *  `descendants`, not `forEach`: a list item's marker sits inside the item's
 *  paragraph, and resolving to the list would land the reader on the wrong
 *  line. Case-insensitive because the fragment was lower-cased above. A marker
 *  alone on its line is Obsidian's form for a table or code block, and names
 *  the block before it rather than the line it stands on. */
function blockRefPosition(doc: PmNode, id: string): number | null {
  let found: number | null = null
  const re = new RegExp(`(?:^|\\s)\\^${escapeRegex(id)}\\s*$`, 'i')
  const lone = new RegExp(`^\\s*\\^${escapeRegex(id)}\\s*$`, 'i')
  doc.descendants((node, pos) => {
    if (found !== null) return false
    if (!node.isTextblock || !re.test(node.textContent)) return true
    const $pos = doc.resolve(pos)
    if (lone.test(node.textContent) && $pos.index() > 0) {
      found = pos - $pos.parent.child($pos.index() - 1).nodeSize + 1
    } else {
      found = pos + 1
    }
    return false
  })
  return found
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?${}()|[\]\\]/g, '\\$&')
}

export interface WikiLinkOptions {
  /** absolute path of the open document; '' while it is untitled */
  getDocumentPath(): string
  /** a link whose target was found was activated */
  onOpen(path: string, fragment: string): void
  /**
   * a link whose target was not found was activated, with the target as
   * written — the literal (brackets included) for a link, the inner text for
   * an embed, which is flagged so a caller can decline to create from it
   */
  onUnresolved(target: string, embed: boolean): void
  /** seam for tests; defaults to the real IPC */
  resolve(fromPath: string, targets: string[]): Promise<Record<string, WikiLinkResolved>>
}

interface WikiState {
  decorations: DecorationSet
  answers: Record<string, WikiLinkResolved>
}

const EMPTY: WikiState = { decorations: DecorationSet.empty, answers: {} }

const key = new PluginKey<WikiState>('wikiLinkResolve')

/**
 * The text under a wiki mark. The serializer asks for the opening and closing
 * wrapper by rendering the mark against a placeholder node — a plain object
 * carrying `content`, not a real ProseMirror node — so both shapes are read.
 */
function markedText(node: any): string {
  return node.textContent ?? node.content?.[0]?.text ?? ''
}

/** whether an inserted slice recursively carries a wikiEmbed atom node */
function contentHasWikiEmbed(content: unknown): boolean {
  if (!content || typeof content !== 'object') return false
  const candidate = content as {
    type?: { name?: string }
    descendants?: (f: (node: PmNode) => boolean | void) => void
    forEach?: (f: (node: PmNode) => void) => void
  }
  if (candidate.type?.name === 'wikiEmbed') return true
  if (typeof candidate.descendants === 'function') {
    let found = false
    candidate.descendants((node) => {
      if (found) return false
      if (node.type.name === 'wikiEmbed') {
        found = true
        return false
      }
      return true
    })
    return found
  }
  if (typeof candidate.forEach === 'function') {
    let found = false
    candidate.forEach((node) => {
      if (found) return
      if (contentHasWikiEmbed(node)) found = true
    })
    return found
  }
  return false
}

/** whether one textblock contains wiki syntax that a join/delete could expose */
function textblockMayHaveWikiSyntax(block: PmNode): boolean {
  if (block.textContent.includes('[[')) return true
  let found = false
  block.descendants((node) => {
    if (found) return false
    if (node.type.name === 'wikiEmbed') {
      found = true
      return false
    }
    return true
  })
  return found
}

/** whether any textblock touching a post-step range may spell wiki syntax */
function rangeMayHaveWikiSyntax(doc: PmNode, from: number, to: number): boolean {
  const size = doc.content.size
  const start = Math.max(0, Math.min(size, from))
  const end = Math.max(start, Math.min(size, to))
  let found = false
  const inspect = (block: PmNode): void => {
    if (!found && textblockMayHaveWikiSyntax(block)) found = true
  }
  if (end > start) {
    doc.nodesBetween(start, end, (node) => {
      if (found) return false
      if (node.isTextblock) {
        inspect(node)
        return false
      }
      return true
    })
  } else {
    const $pos = doc.resolve(start)
    for (let depth = $pos.depth; depth > 0; depth--) {
      const node = $pos.node(depth)
      if (node.isTextblock) {
        inspect(node)
        break
      }
    }
  }
  return found
}

/** whether a doc change inserted text containing `[`, could have joined brackets, or added a wiki mark */
function docChangeMayAddWikiSyntax(tr: Transaction): boolean {
  const size = tr.doc.content.size
  for (let index = 0; index < tr.steps.length; index++) {
    const step = tr.steps[index]!
    if (step instanceof AttrStep) continue
    if (step instanceof AddMarkStep || step instanceof RemoveMarkStep) {
      const mark = (step as unknown as { mark?: { type?: { name?: string } } }).mark
      if (mark?.type?.name === 'wikiLink') return true
      continue
    }
    const slice = step as unknown as {
      slice?: { content?: { textContent?: string } }
      from?: number
      to?: number
    }
    // An embed is an atom node whose literal is not in textContent; any step
    // inserting one (setContent, suggester completion, undo/redo) must resolve.
    if (contentHasWikiEmbed(slice.slice?.content)) return true
    const insertedText = slice.slice?.content?.textContent
    if (
      typeof insertedText === 'string' &&
      (insertedText.includes('[') || insertedText.includes(']'))
    ) {
      return true
    }
    // Deleting between two existing brackets or joining split blocks can form
    // `[[` without inserting one. Expand to the touched textblock(s) so a join
    // at a far end of a literal is still seen.
    if (typeof slice.from === 'number' && typeof slice.to === 'number' && slice.to > slice.from) {
      const rest = tr.mapping.slice(index + 1)
      const ancestor = tr.mapping.maps[index]!
      let joined = false
      ancestor.forEach((_oldFrom, _oldTo, newFrom, newTo) => {
        if (joined) return
        const from = Math.max(0, Math.min(size, rest.map(newFrom, -1)))
        const to = Math.max(from, Math.min(size, rest.map(newTo, 1)))
        if (rangeMayHaveWikiSyntax(tr.doc, from, to)) joined = true
      })
      if (joined) return true
    }
  }
  return false
}

/**
 * Resolution lives in plugin state, not on the mark: a mark attribute is
 * document state, so writing the answer there would turn every resolution
 * into a document edit — and the block source map must not see those.
 */
export const WikiLinkResolve = Extension.create<WikiLinkOptions>({
  name: 'wikiLinkResolve',

  addOptions() {
    return {
      getDocumentPath: () => '',
      onOpen: () => {},
      onUnresolved: () => {},
      resolve: (fromPath, targets) => window.markdownApi.resolveWikiLinks({ fromPath, targets }),
    }
  },

  addProseMirrorPlugins() {
    const options = this.options
    let timer: ReturnType<typeof setTimeout> | undefined
    let generation = 0
    /** what the last resolution asked for; a pause that asks the same thing again is not a new question */
    let asked = ''
    /** whether the latest document change could have introduced wiki syntax */
    let lastChangeAddedBracket = true
    /** whether the last resolver call failed, so the next edit must retry */
    let lastFailed = false
    // embed targets the browser refused to load. The resolver walks the vault
    // root and the md-asset handler serves under that same root, so a picture
    // anywhere in the vault should load; a refusal remains possible (symlink
    // escape, deleted file), and remembering it keeps the empty box from
    // coming back on every repaint; the card is the honest rendering of that
    // embed.
    const blockedPictures = new Set<string>()

    /** `repaint` re-answers an unchanged document: a refused picture has to be
     *  re-decided, and the "same question" guard would otherwise skip it */
    const resolveNow = async (view: EditorView, repaint = false) => {
      // one batch answers links and embeds: an embed is the same lookup with
      // the `!` folded away, and both halves pay for a single traversal
      const raws = [
        ...collectWikiTargets(view.state.doc),
        ...collectWikiEmbedTargets(view.state.doc),
      ]
      if (raws.length === 0) {
        asked = ''
        lastFailed = false
        if (view.isDestroyed) return
        const current = key.getState(view.state) ?? EMPTY
        if (
          current.decorations === DecorationSet.empty &&
          Object.keys(current.answers).length === 0
        ) {
          return
        }
        view.dispatch(view.state.tr.setMeta(key, { decorations: DecorationSet.empty, answers: {} }))
        return
      }
      const fromPath = options.getDocumentPath()
      const question = `${fromPath}\u0000${raws.join('\u0000')}`
      // the walk it triggers can read twenty thousand entries; typing prose
      // around an unresolved link changes no target, so it asks nothing
      if (!repaint && question === asked) return
      const mine = ++generation
      // the resolver takes file names; the answers are keyed back by the literal
      const targets = [...new Set(raws.map(wikiTargetOf))]
      let resolved: Record<string, WikiLinkResolved>
      try {
        resolved = await options.resolve(fromPath, targets)
      } catch {
        if (mine === generation) lastFailed = true
        return // an unavailable resolver must not break editing
      }
      // a later keystroke started a newer resolution; its answer is the current one
      if (mine !== generation || view.isDestroyed) return
      asked = question
      lastFailed = false
      const answers: Record<string, WikiLinkResolved> = {}
      for (const raw of raws) {
        const answer = resolved[wikiTargetOf(raw)]
        if (answer) answers[raw] = answer
      }

      const linkDecorations = wikiSpans(view.state.doc).map((span) =>
        Decoration.inline(span.from, span.to, {
          class: answers[span.raw]?.found ? 'wiki-link-resolved' : 'wiki-link-unresolved',
          'data-wiki-target': span.raw,
        }),
      )
      // embed targets whose <img> the md-asset protocol refused (see below)
      const blocked = blockedPictures
      const embedDecorations: Decoration[] = []
      for (const span of wikiEmbedSpans(view.state.doc)) {
        const answer = answers[span.inner]
        const found = answer?.found === true
        // a resolved picture swaps the literal for the image itself, so the
        // node also carries the class that hides its own text
        // the md-asset handler serves under the vault root the resolver walks;
        // a picture that still fails (symlink escape, deleted file) 403s,
        // which would show an empty box. `blocked` holds the ones the browser
        // refused, so the embed falls back to its card instead.
        const picture = found && isImagePath(answer!.path) && !blocked.has(span.inner)
        embedDecorations.push(
          Decoration.node(span.from, span.to, {
            class: `${found ? 'wiki-embed-resolved' : 'wiki-embed-unresolved'}${
              picture ? ' wiki-embed-image' : ''
            }`,
            'data-wiki-target': span.inner,
            'data-wiki-embed': '1',
          }),
        )
        if (picture) {
          const width = embedWidth(`![[${span.inner}]]`)
          const target = span.inner
          embedDecorations.push(
            Decoration.widget(
              span.to,
              () => {
                const img = document.createElement('img')
                img.className = 'wiki-embed-img'
                img.loading = 'lazy'
                img.decoding = 'async'
                img.src = resolveImageSrc(answer!.path)
                img.alt = span.inner
                if (width !== null) img.style.width = `${width}px`
                // the handler refused this file: drop the picture and let the
                // node render its card, rather than leave an empty box
                img.addEventListener('error', () => {
                  if (blockedPictures.has(target)) return
                  blockedPictures.add(target)
                  void resolveNow(view, true)
                })
                return img
              },
              { side: 10 },
            ),
          )
        }
      }
      view.dispatch(
        view.state.tr.setMeta(key, {
          decorations: DecorationSet.create(view.state.doc, [
            ...linkDecorations,
            ...embedDecorations,
          ]),
          answers,
        }),
      )
    }

    const schedule = (view: EditorView) => {
      if (timer) clearTimeout(timer)
      // one traversal per burst of typing, not one per keystroke
      timer = setTimeout(() => void resolveNow(view), 150)
    }

    return [
      new Plugin<WikiState>({
        key,
        state: {
          init: () => EMPTY,
          apply: (tr, old) => {
            const meta = tr.getMeta(key) as WikiState | undefined
            if (meta) return meta
            if (tr.docChanged) lastChangeAddedBracket = docChangeMayAddWikiSyntax(tr)
            if (!tr.docChanged || old.decorations === DecorationSet.empty) return old
            return { ...old, decorations: old.decorations.map(tr.mapping, tr.doc) }
          },
        },
        props: {
          decorations: (state) => (key.getState(state) ?? EMPTY).decorations,
          handleClick: (view, _pos, event) => {
            const el = (event.target as HTMLElement | null)?.closest<HTMLElement>(
              '[data-wiki-target]',
            )
            if (!el) return false
            // a link's text stays editable, so the modifier is what leaves the
            // document (as with `openOnClick: false` elsewhere); an embed has no
            // text to edit, so a plain click is what opens it
            const embed = el.getAttribute('data-wiki-embed') === '1'
            if (!embed && !event.metaKey && !event.ctrlKey) return false
            const raw = el.getAttribute('data-wiki-target') ?? ''
            const answer = (key.getState(view.state) ?? EMPTY).answers[raw]
            if (answer?.found) options.onOpen(answer.path, answer.fragment)
            else options.onUnresolved(raw, embed)
            return true
          },
        },
        view: (view) => {
          // Initial mount always resolves once so content loaded before the
          // view existed is never missed.
          schedule(view)
          return {
            update: (v, prevState) => {
              if (v.state.doc === prevState.doc) return
              const current = key.getState(v.state) ?? EMPTY
              const emptyState =
                current.decorations === DecorationSet.empty &&
                Object.keys(current.answers).length === 0
              if (asked === '' && emptyState && !lastChangeAddedBracket && !lastFailed) return
              schedule(v)
            },
            destroy: () => {
              if (timer) clearTimeout(timer)
            },
          }
        },
      }),
    ]
  },
})

export const WikiLink = Mark.create({
  name: 'wikiLink',
  // above Link (1000): a wiki link must open before a markdown link claims the
  // same bracket, and ProseMirror derives mark ranks from this order
  priority: 1100,

  markdownTokenizer: {
    name: 'wikiLink',
    level: 'inline',
    start: wikilinkStart,
    tokenize: (src: string) => {
      const match = WIKI_LINK_RE.exec(src)
      if (!match) return undefined
      // the literal is the token; there is nothing else to carry, because the
      // text it becomes is the link (see `wikiSpans`)
      return { type: 'wikiLink', raw: match[0] }
    },
  },

  parseMarkdown: (token: Record<string, unknown>, helpers: any) =>
    helpers.applyMark('wikiLink', helpers.parseInline([{ type: 'text', text: String(token.raw) }])),

  /**
   * The marked text verbatim. A mark is serialized as an opening and a closing
   * wrapper around the text it covers, both taken from this renderMarkdown
   * against a placeholder; the literal never appears in that placeholder, so
   * the wrapper is empty and the text is written out as it stands — which is
   * what makes an edit inside or after a link survive the save.
   */
  renderMarkdown: (node: any) => markedText(node),

  renderHTML() {
    // no target here: what a link points at is an answer from the resolver,
    // and it arrives as a decoration once the target set is resolved
    return ['a', { class: 'wiki-link' }, 0]
  },
})

interface WikiAliasState {
  /** hidden ranges per aliased link */
  links: HiddenLink[]
  decorations: DecorationSet
  /** indices into `links` the selection currently touches (shown as syntax) */
  touched: readonly number[]
}

interface HiddenLink {
  from: number
  to: number
  hidden: [number, number][]
}

const aliasEmpty: WikiAliasState = { links: [], decorations: DecorationSet.empty, touched: [] }

/** exported for tests: the alias display pass owns this slice of plugin state */
export const wikiAliasDisplayKey = new PluginKey<WikiAliasState>('wikiAliasDisplay')

/**
 * The syntax an aliased link hides: the `[[target|` prefix through the pipe,
 * and the closing `]]`. A literal split across several text nodes (an inline
 * mark inside the brackets) is left visible — no segment spans the whole
 * literal, so hiding part of one segment could clip text the next one carries.
 */
function hiddenLinksInSpans(spans: readonly WikiSpan[]): HiddenLink[] {
  const out: HiddenLink[] = []
  for (const span of spans) {
    // positions come from the literal match, so a mark the edit grew past its
    // brackets contributes nothing
    if (span.to - span.from !== span.raw.length) continue
    const pipe = span.raw.indexOf('|')
    if (pipe < 0) continue
    // `[[Note|]]` never matches the link regex, so a matched pipe always has
    // alias text after it
    out.push({
      from: span.from,
      to: span.to,
      hidden: [
        [span.from, span.from + pipe + 1],
        [span.to - 2, span.to],
      ],
    })
  }
  return out
}

/** one textblock's aliased links, scanning only that block */
function hiddenLinksInBlock(block: PmNode, blockPos: number): HiddenLink[] {
  return hiddenLinksInSpans(textblockWikiSpans(block, blockPos))
}

function hiddenLinks(doc: PmNode): HiddenLink[] {
  const out: HiddenLink[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    out.push(...hiddenLinksInBlock(node, pos))
    return false
  })
  return out
}

interface AliasTextblock {
  readonly pos: number
  readonly node: PmNode
}

/** Post-transaction textblocks touched by content or mark steps. */
function aliasTouchedTextblocks(tr: Transaction): AliasTextblock[] {
  const size = tr.doc.content.size
  const blocks = new Map<number, PmNode>()
  const addRange = (from: number, to: number) => {
    const start = Math.max(0, Math.min(size, from))
    const end = Math.max(start, Math.min(size, to))
    if (end > start) {
      tr.doc.nodesBetween(start, end, (node, pos) => {
        if (node.isTextblock) {
          blocks.set(pos, node)
          return false
        }
        return true
      })
      return
    }
    const $pos = tr.doc.resolve(start)
    for (let depth = $pos.depth; depth > 0; depth--) {
      const node = $pos.node(depth)
      if (node.isTextblock) {
        blocks.set($pos.before(depth), node)
        break
      }
    }
  }
  tr.steps.forEach((step, index) => {
    if (step instanceof AttrStep) return
    const rest = tr.mapping.slice(index + 1)
    const ancestor = tr.mapping.maps[index]!
    let ranged = false
    ancestor.forEach((_oldFrom, _oldTo, newFrom, newTo) => {
      ranged = true
      addRange(Math.max(0, rest.map(newFrom, -1)), Math.min(size, rest.map(newTo, 1)))
    })
    if (!ranged && (step instanceof AddMarkStep || step instanceof RemoveMarkStep)) {
      addRange(rest.map(ancestor.map(step.from, -1), -1), rest.map(ancestor.map(step.to, 1), 1))
    }
  })
  return [...blocks.entries()].sort((a, b) => a[0] - b[0]).map(([pos, node]) => ({ pos, node }))
}

function mapHiddenLink(link: HiddenLink, mapping: Transaction['mapping']): HiddenLink | null {
  const from = mapping.map(link.from, 1)
  const to = mapping.map(link.to, -1)
  if (to <= from || to - from !== link.to - link.from) return null
  const hidden: [number, number][] = []
  for (const [hiddenFrom, hiddenTo] of link.hidden) {
    const nextFrom = mapping.map(hiddenFrom, 1)
    const nextTo = mapping.map(hiddenTo, -1)
    if (nextTo <= nextFrom) return null
    hidden.push([nextFrom, nextTo])
  }
  return { from, to, hidden }
}

/** Indices of links the selection touches, found with a binary search over sorted links. */
function selectionTouchedIndices(
  links: readonly HiddenLink[],
  selection: Selection | null | undefined,
): number[] {
  if (!selection || links.length === 0) return []
  let lo = 0
  let hi = links.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (links[mid]!.to < selection.from) lo = mid + 1
    else hi = mid
  }
  const out: number[] = []
  for (let i = lo; i < links.length; i++) {
    const link = links[i]!
    if (link.from > selection.to) break
    if (selection.from <= link.to && selection.to >= link.from) out.push(i)
  }
  return out
}

function sameIndices(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/**
 * A link the selection touches shows its whole literal, as Obsidian's live
 * preview does: hidden text is otherwise still caret-reachable, and arrow keys
 * or Backspace would edit syntax the user cannot see.
 */
function aliasDecorations(
  doc: PmNode,
  links: readonly HiddenLink[],
  touched: readonly number[],
): DecorationSet {
  if (links.length === 0) return DecorationSet.empty
  const out: Decoration[] = []
  let touchedAt = 0
  for (let i = 0; i < links.length; i++) {
    if (touchedAt < touched.length && touched[touchedAt] === i) {
      touchedAt++
      continue
    }
    for (const [from, to] of links[i]!.hidden) {
      out.push(Decoration.inline(from, to, { class: 'wiki-alias-hidden' }))
    }
  }
  return DecorationSet.create(doc, out)
}

function aliasStateForChange(tr: Transaction, old: WikiAliasState): WikiAliasState {
  const blocks = aliasTouchedTextblocks(tr)
  const ranges = blocks.map(({ pos, node }) => [pos, pos + node.nodeSize] as const)
  const links: HiddenLink[] = []
  for (const link of old.links) {
    const mapped = mapHiddenLink(link, tr.mapping)
    if (!mapped) continue
    const stale = ranges.some(([start, end]) => mapped.from < end && mapped.to > start)
    if (!stale) links.push(mapped)
  }
  for (const { pos, node } of blocks) {
    links.push(...hiddenLinksInBlock(node, pos))
  }
  links.sort((a, b) => a.from - b.from || a.to - b.to)
  const deduped: HiddenLink[] = []
  for (const link of links) {
    const previous = deduped[deduped.length - 1]
    if (previous && previous.from === link.from && previous.to === link.to) continue
    deduped.push(link)
  }
  if (deduped.length === 0 && old.links.length === 0 && old.decorations === DecorationSet.empty) {
    return old
  }
  const touched = selectionTouchedIndices(deduped, tr.selection)
  return {
    links: deduped,
    decorations: aliasDecorations(tr.doc, deduped, touched),
    touched,
  }
}

/**
 * Obsidian shows `[[Note|Alias]]` as `Alias`. This pass hides the syntax of an
 * aliased link in the view only: the document text keeps the whole literal, so
 * the save, the block source map and the resolver all read what was written.
 * It waits on nothing async — what to hide follows from the document and the
 * selection alone.
 */
export const WikiAliasDisplay = Extension.create({
  name: 'wikiAliasDisplay',

  addProseMirrorPlugins() {
    return [
      new Plugin<WikiAliasState>({
        key: wikiAliasDisplayKey,
        state: {
          init: (_config, state) => {
            const links = hiddenLinks(state.doc)
            const touched = selectionTouchedIndices(links, state.selection)
            return { links, decorations: aliasDecorations(state.doc, links, touched), touched }
          },
          apply: (tr, old) => {
            if (tr.docChanged) return aliasStateForChange(tr, old)
            if (!tr.selectionSet) return old
            if (old.links.length === 0) return old
            const touched = selectionTouchedIndices(old.links, tr.selection)
            if (sameIndices(touched, old.touched)) return old
            return {
              ...old,
              decorations: aliasDecorations(tr.doc, old.links, touched),
              touched,
            }
          },
        },
        props: {
          decorations: (state) => (wikiAliasDisplayKey.getState(state) ?? aliasEmpty).decorations,
        },
      }),
    ]
  },
})
