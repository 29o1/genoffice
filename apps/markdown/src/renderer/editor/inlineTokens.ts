import type { JSONContent } from '@tiptap/core'
import { delimiterFlanking } from './cjkEmphasis'

/**
 * `@tiptap/markdown` merges everything between an inline opening tag and its
 * closing tag into one HTML string, so markdown inside `<span>`...`</span>`
 * is never parsed, and it decodes only four entities. Tags with no schema
 * counterpart are dropped before that pass (GitHub strips them too), leaving
 * their content as ordinary inline tokens; text tokens are decoded up front.
 */

export interface InlineToken {
  type: string
  raw?: string
  text?: string
  tokens?: InlineToken[]
}

type InlineParser = { parseInlineTokens(tokens: InlineToken[]): JSONContent[] }

const FORMATTING_TAGS = new Set([
  'a',
  'b',
  'br',
  'code',
  'del',
  'em',
  'i',
  'img',
  's',
  'strike',
  'strong',
])
/** CommonMark tag names; marked also accepts `_`, which GitHub shows as literal text */
const TAG_NAME_RE = /^<\/?([a-zA-Z][a-zA-Z0-9-]*)(?=[\s/>])/

function isInertTag(raw: string): boolean {
  const match = TAG_NAME_RE.exec(raw)
  return match !== null && !FORMATTING_TAGS.has(match[1]!.toLowerCase())
}

const ENTITY_RE = /&(?:#(\d{1,8})|#[xX]([0-9a-fA-F]{1,8})|([a-zA-Z][a-zA-Z0-9]{1,31}));/g
const NAMED_CACHE_LIMIT = 2000
const namedCache = new Map<string, string>()
let entityParser: DOMParser | null = null

function fromCodePoint(code: number): string {
  if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '�'
  return String.fromCodePoint(code)
}

/** the browser knows the full HTML5 entity table; unknown names stay as typed */
function decodeNamed(entity: string): string {
  let text = namedCache.get(entity)
  if (text === undefined) {
    text = entity
    if (typeof DOMParser !== 'undefined') {
      entityParser ??= new DOMParser()
      const body = entityParser.parseFromString(entity, 'text/html').body
      text = body?.textContent ?? entity
    }
    namedCache.set(entity, text)
    while (namedCache.size > NAMED_CACHE_LIMIT) namedCache.delete(namedCache.keys().next().value!)
  }
  return text
}

export function decodeEntities(text: string): string {
  if (!text.includes('&')) return text
  return text.replace(ENTITY_RE, (entity, dec: string | undefined, hex: string | undefined) => {
    if (dec !== undefined) return fromCodePoint(parseInt(dec, 10))
    if (hex !== undefined) return fromCodePoint(parseInt(hex, 16))
    return decodeNamed(entity)
  })
}

/** the upstream pass still decodes these four; keep a decoded `&` in front of them literal */
const UPSTREAM_DECODED_RE = /&(?=(?:lt|gt|quot|amp);)/g

function prepareTokens(tokens: InlineToken[]): InlineToken[] {
  const out: InlineToken[] = []
  for (const token of tokens) {
    if (token.type === 'html' && isInertTag(token.raw ?? token.text ?? '')) continue
    if (token.type === 'text' && !token.tokens && token.text?.includes('&')) {
      const text = decodeEntities(token.text).replace(UPSTREAM_DECODED_RE, '&amp;')
      out.push({ ...token, text })
      continue
    }
    out.push(token)
  }
  return out
}

/** the newline after `<br>` is a soft break the browser collapses; the editor would show it */
function dropNewlineAfterHardBreak(nodes: JSONContent[]): JSONContent[] {
  for (let i = 0; i + 1 < nodes.length; i++) {
    const next = nodes[i + 1]!
    if (nodes[i]!.type !== 'hardBreak' || next.type !== 'text' || !next.text?.startsWith('\n')) {
      continue
    }
    const text = next.text.slice(1)
    if (text) nodes[i + 1] = { ...next, text }
    else nodes.splice(i + 1, 1)
  }
  return nodes
}

/**
 * `==highlight==` runs become synthetic tokens the Highlight mark parses back
 * (marked ships no `==` tokenizer), matching Obsidian's rule: the run's
 * content cannot contain `=` or a newline. Two shapes need handling:
 *
 *  - a complete run inside one text token (`==a== b ==c==`), split there —
 *    code spans and nested token arrays are left alone the same way the
 *    entity pass treats them;
 *  - a run spanning sibling tokens (`==**bold**==`: marked cuts the `**`
 *    into its own token), scanned open→close across the stream.
 *
 * The pass runs after the entity pass: the parent's text is already decoded,
 * and re-running it on the inner tokens would decode twice.
 */
const HIGHLIGHT_SAME_RE = /==([^=\n]+)==/g
/**
 * the last `==` of a text token, the run's opener; what precedes it stays
 * outside. Like `**`, it must be left-flanking: followed by non-space or
 * by the next token, so `a == **b** == c` keeps its comparison operators
 */
const HIGHLIGHT_OPEN_RE = /^((?:[^=]|=(?!=))*?)==(?!\s)([^=\n]*)$/
/** the first `==` of a text token, the run's closer; right-flanking, what follows stays outside */
const HIGHLIGHT_CLOSE_RE = /^([^=\n]*)(?<!\s)==(?!=)/

/** complete runs inside single text tokens; other tokens pass through */
function highlightSameTokenRuns(tokens: InlineToken[]): InlineToken[] {
  const out: InlineToken[] = []
  for (const token of tokens) {
    if (token.type !== 'text' || token.tokens || !token.text?.includes('==')) {
      out.push(token)
      continue
    }
    let last = 0
    for (const m of token.text.matchAll(HIGHLIGHT_SAME_RE)) {
      const index = m.index ?? 0
      if (index > last) out.push({ type: 'text', text: token.text.slice(last, index) })
      out.push({ type: 'highlight', tokens: [{ type: 'text', text: m[1]! }] })
      last = index + m[0].length
    }
    if (last === 0) {
      out.push(token)
      continue
    }
    if (last < token.text.length) out.push({ type: 'text', text: token.text.slice(last) })
  }
  return out
}

const plainText = (token: InlineToken): string | null =>
  token.type === 'text' && !token.tokens && token.text !== undefined && !token.text.includes('\n')
    ? token.text
    : null

/**
 * runs opened in one text token and closed in a later one (delimiters around
 * sibling tokens: `==hello **bold**==`, `see ==**x**== here`). The same-token
 * pass ran first, so any `==` left in a text token is unpaired within it.
 */
function highlightTokenStreams(input: InlineToken[]): InlineToken[] {
  const tokens = [...input]
  const out: InlineToken[] = []
  // Precompute the next closer for every index once: a text token with an
  // unpaired opener used to rescan the whole tail, making a stream of them
  // quadratic. Consumed closers only move `i` forward, so this table stays
  // valid for every remaining lookup.
  const closeMatches: Array<RegExpExecArray | null> = new Array(tokens.length)
  const nextClose: number[] = new Array(tokens.length + 1)
  nextClose[tokens.length] = -1
  for (let j = tokens.length - 1; j >= 0; j--) {
    const t = plainText(tokens[j]!)
    const m = t === null ? null : HIGHLIGHT_CLOSE_RE.exec(t)
    closeMatches[j] = m
    nextClose[j] = m ? j : nextClose[j + 1]!
  }
  let i = 0
  while (i < tokens.length) {
    const token = tokens[i]!
    const text = plainText(token)
    const open = text === null ? null : HIGHLIGHT_OPEN_RE.exec(text)
    if (!open) {
      out.push(token)
      i += 1
      continue
    }
    const close = nextClose[i + 1]!
    const closeMatch = close >= 0 ? closeMatches[close]! : null
    if (close < 0 || !closeMatch) {
      out.push(token)
      i += 1
      continue
    }
    const before = open[1]!
    const innerHead = open[2]!
    const innerTail = closeMatch[1]!
    const after = tokens[close]!.text!.slice(closeMatch[0].length)
    if (before) out.push({ type: 'text', text: before })
    const inner: InlineToken[] = []
    if (innerHead) inner.push({ type: 'text', text: innerHead })
    inner.push(...tokens.slice(i + 1, close))
    if (innerTail) inner.push({ type: 'text', text: innerTail })
    out.push({ type: 'highlight', tokens: inner })
    if (after) tokens[close] = { ...tokens[close]!, text: after }
    i = after ? close : close + 1
  }
  return out
}

// ── CJK-aware emphasis ──
//
// CommonMark refuses to open/close `*`/`_` runs next to CJK/fullwidth
// punctuation, and refuses intraword `_` runs. Marked then leaves the literal
// delimiters in a text token. This pass re-reads delimiter runs from text
// tokens only (escape tokens stay untouched, so `\\*` remains literal) and
// emits real strong/em tokens for the upstream parser to turn into marks.

interface EmphasisRun {
  kind: 'run'
  raw: string
  char: '*' | '_'
  len: number
  canOpen: boolean
  canClose: boolean
}

interface EmphasisText {
  kind: 'text'
  text: string
}

interface EmphasisTokenItem {
  kind: 'token'
  token: InlineToken
}

type EmphasisItem = EmphasisRun | EmphasisText | EmphasisTokenItem

const MARK_TOKEN_TYPES = new Set(['strong', 'em'])

function hasMarkToken(tokens: InlineToken[], marks: ReadonlySet<string>): boolean {
  return tokens.some(
    (token) => marks.has(token.type) || (token.tokens ? hasMarkToken(token.tokens, marks) : false),
  )
}

function plainTextOfTokens(tokens: InlineToken[]): string {
  return tokens
    .map((token) => {
      if (token.text !== undefined) return token.text
      if (token.tokens) return plainTextOfTokens(token.tokens)
      return token.raw ?? ''
    })
    .join('')
}

function wrapEmphasis(
  char: '*' | '_',
  len: number,
  inner: InlineToken[],
  openRaw: string,
  closeRaw: string,
): InlineToken | null {
  if (len !== 1 && len !== 2 && len !== 3) return null
  const rawInner = inner.map((token) => token.raw ?? token.text ?? '').join('')
  const text = plainTextOfTokens(inner)
  if (len === 1) {
    if (hasMarkToken(inner, new Set(['em']))) return null
    return { type: 'em', raw: `${openRaw}${rawInner}${closeRaw}`, text, tokens: inner }
  }
  if (len === 2) {
    if (hasMarkToken(inner, new Set(['strong']))) return null
    return { type: 'strong', raw: `${openRaw}${rawInner}${closeRaw}`, text, tokens: inner }
  }
  if (hasMarkToken(inner, MARK_TOKEN_TYPES)) return null
  const strong: InlineToken = {
    type: 'strong',
    raw: `**${rawInner}**`,
    text,
    tokens: inner,
  }
  return {
    type: 'em',
    raw: `${openRaw}${rawInner}${closeRaw}`,
    text,
    tokens: [strong],
  }
}

function textToEmphasisItems(text: string): EmphasisItem[] {
  const items: EmphasisItem[] = []
  let cursor = 0
  for (let i = 0; i < text.length;) {
    const ch = text[i]!
    if (ch !== '*' && ch !== '_') {
      i += 1
      continue
    }
    let end = i + 1
    while (end < text.length && text[end] === ch) end += 1
    if (i > cursor) items.push({ kind: 'text', text: text.slice(cursor, i) })
    const raw = text.slice(i, end)
    const prev = i > 0 ? text[i - 1]! : null
    const next = end < text.length ? text[end]! : null
    const { canOpen, canClose } = delimiterFlanking(prev, next, ch as '*' | '_')
    items.push({ kind: 'run', raw, char: ch as '*' | '_', len: raw.length, canOpen, canClose })
    cursor = end
    i = end
  }
  if (cursor < text.length) items.push({ kind: 'text', text: text.slice(cursor) })
  return items
}

function flattenableText(token: InlineToken): string | null {
  if (token.type === 'text' && !token.tokens && token.text !== undefined) return token.text
  if (
    (token.type === 'strong' || token.type === 'em') &&
    typeof token.raw === 'string' &&
    token.tokens?.length === 1
  ) {
    const child = token.tokens[0]!
    if (child.type === 'text' && !child.tokens && child.text !== undefined) return token.raw
  }
  return null
}

function cjkEmphasisPass(tokens: InlineToken[]): InlineToken[] {
  // A wiki link's raw literal is passed back through inline parsing as one
  // text token; its `*`/`_` characters are part of the link target, not emphasis.
  if (
    tokens.length === 1 &&
    tokens[0]!.type === 'text' &&
    !tokens[0]!.tokens &&
    /^!?\[\[[\s\S]*\]\]$/.test(tokens[0]!.text ?? '')
  ) {
    return tokens
  }
  const items: EmphasisItem[] = []
  let pendingText = ''
  const flushText = () => {
    if (!pendingText) return
    items.push(...textToEmphasisItems(pendingText))
    pendingText = ''
  }
  for (const token of tokens) {
    const flat = flattenableText(token)
    if (flat !== null) {
      pendingText += flat
      continue
    }
    flushText()
    items.push({ kind: 'token', token })
  }
  flushText()
  const root: InlineToken[] = []
  const stack: Array<{ opener: EmphasisRun; tokens: InlineToken[] }> = []
  const current = (): InlineToken[] => (stack.length > 0 ? stack[stack.length - 1]!.tokens : root)
  for (const item of items) {
    if (item.kind === 'text') {
      if (item.text) current().push({ type: 'text', text: item.text })
      continue
    }
    if (item.kind === 'token') {
      current().push(item.token)
      continue
    }
    const top = stack[stack.length - 1]
    if (item.canClose && top && top.opener.char === item.char && top.opener.len === item.len) {
      const frame = stack.pop()!
      const wrapped = wrapEmphasis(item.char, item.len, frame.tokens, frame.opener.raw, item.raw)
      if (wrapped) {
        current().push(wrapped)
      } else {
        // keep the delimiters literal when wrapping would duplicate a mark
        const parent = current()
        parent.push({ type: 'text', text: frame.opener.raw })
        parent.push(...frame.tokens)
        parent.push({ type: 'text', text: item.raw })
      }
      continue
    }
    if (item.canOpen) {
      stack.push({ opener: item, tokens: [] })
      continue
    }
    current().push({ type: 'text', text: item.raw })
  }
  while (stack.length > 0) {
    const frame = stack.pop()!
    const parent = current()
    parent.push({ type: 'text', text: frame.opener.raw })
    parent.push(...frame.tokens)
  }
  return root
}

function dedupeMarks(nodes: JSONContent[]): JSONContent[] {
  return nodes.map((node) => {
    let next = node
    if (Array.isArray(node.marks) && node.marks.length > 1) {
      const seen = new Set<string>()
      const marks = node.marks.filter((mark) => {
        const type = typeof mark === 'string' ? mark : String(mark.type)
        const attrs = typeof mark === 'string' ? null : (mark.attrs ?? null)
        const key = `${type}:${JSON.stringify(attrs)}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      if (marks.length !== node.marks.length) next = { ...node, marks }
    }
    if (node.content) {
      const content = dedupeMarks(node.content)
      if (content !== node.content) next = { ...next, content }
    }
    return next
  })
}

/** whether any plain text token can take part in a `==highlight==` run */
function hasHighlightCandidate(tokens: readonly InlineToken[]): boolean {
  for (const token of tokens) {
    if (token.type === 'text' && !token.tokens && token.text?.includes('==')) return true
  }
  return false
}

/** whether any token still carries a `*` or `_` emphasis delimiter */
function hasEmphasisCandidate(tokens: readonly InlineToken[]): boolean {
  for (const token of tokens) {
    if (token.text !== undefined && (token.text.includes('*') || token.text.includes('_'))) {
      return true
    }
    if (typeof token.raw === 'string' && (token.raw.includes('*') || token.raw.includes('_'))) {
      return true
    }
    if (token.tokens && hasEmphasisCandidate(token.tokens)) return true
  }
  return false
}

/** whether any node in the parsed tree has more than one mark to dedupe */
function hasMultipleMarks(nodes: readonly JSONContent[]): boolean {
  for (const node of nodes) {
    if (Array.isArray(node.marks) && node.marks.length > 1) return true
    if (node.content && hasMultipleMarks(node.content)) return true
  }
  return false
}

export function patchInlineParsing(manager: unknown): void {
  const parser = manager as InlineParser
  const upstream = parser.parseInlineTokens.bind(parser)
  parser.parseInlineTokens = (tokens) => {
    const prepared = prepareTokens(tokens)
    const highlighted = hasHighlightCandidate(prepared)
      ? highlightTokenStreams(highlightSameTokenRuns(prepared))
      : prepared
    const emphasized = hasEmphasisCandidate(highlighted)
      ? cjkEmphasisPass(highlighted)
      : highlighted
    const parsed = upstream(emphasized)
    const deduped = hasMultipleMarks(parsed) ? dedupeMarks(parsed) : parsed
    return dropNewlineAfterHardBreak(deduped)
  }
}
