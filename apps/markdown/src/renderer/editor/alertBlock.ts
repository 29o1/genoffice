import { Node, mergeAttributes } from '@tiptap/core'
import type {
  Editor,
  JSONContent,
  MarkdownLexerConfiguration,
  MarkdownRendererHelpers,
  MarkdownToken,
} from '@tiptap/core'
import { NodeRange, type Node as PmNode } from '@tiptap/pm/model'
import { NodeSelection, type Selection } from '@tiptap/pm/state'
import { liftTarget } from '@tiptap/pm/transform'
import type { NodeView } from '@tiptap/pm/view'
import { installPopoverDismiss } from '@genoffice/ui'
import { t, type StringKey } from '../i18n/locale'

/**
 * GitHub alerts: a blockquote whose first line is exactly `[!NOTE]`, `[!TIP]`,
 * `[!IMPORTANT]`, `[!WARNING]` or `[!CAUTION]` (tag matched case-insensitively).
 *
 * The node is a dedicated `alertBlock` (attr `type`) holding ordinary blocks.
 * Parsing goes through a linear block tokenizer that runs ahead of marked's
 * stock blockquote rule and scans only the lines belonging to the quote
 * (including lazy continuation lines, stopping before blank lines or
 * interrupting blocks), leaving trailing blank lines to marked's space
 * tokenizer so the source map's raw tiling matches stock blockquotes. Anything
 * else — a tag on a later line, text after the tag, an unknown `[!FOO]` —
 * declines so the stock blockquote rule handles it.
 *
 * Serialization is canonical: `> [!TYPE]` in upper case, then the body with
 * `> ` prefixes and a bare `>` on blank lines.
 */

export const ALERT_TYPES = ['note', 'tip', 'important', 'warning', 'caution'] as const
export type AlertType = (typeof ALERT_TYPES)[number]

const ALERT_LABEL_KEYS: Record<AlertType, StringKey> = {
  note: 'alertNote',
  tip: 'alertTip',
  important: 'alertImportant',
  warning: 'alertWarning',
  caution: 'alertCaution',
}

/** coerce any attribute value to a known type; unknown values fall back to note */
export function normalizeAlertType(value: unknown): AlertType {
  const lower = String(value ?? '').toLowerCase()
  return (ALERT_TYPES as readonly string[]).includes(lower) ? (lower as AlertType) : 'note'
}

/** localized header label for an alert type */
export function alertTitle(type: unknown): string {
  return t(ALERT_LABEL_KEYS[normalizeAlertType(type)])
}

const TAG_SOURCE = '\\[!(note|tip|important|warning|caution)\\][ \\t]*'
/** the opening line of an alert (first line alone, no trailing newline) */
const OPEN_LINE_RE = new RegExp(`^ {0,3}>[ \\t]?${TAG_SOURCE}$`, 'i')
/** an alert opening line after a newline, for marked's paragraph-cutting probe */
const OPEN_AFTER_BREAK_RE = new RegExp(`\\n {0,3}>[ \\t]?${TAG_SOURCE}\\r?(?=\\n|$)`, 'i')
/** a blockquote marker at the start of a line (same strip marked uses) */
const QUOTE_PREFIX_RE = /^ {0,3}>[ \t]?/
const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})([^\n]*)$/
/** non-quoted lines that end a blockquote's lazy continuation in CommonMark */
const INTERRUPT_RE =
  /^ {0,3}(?:(?:-[\t ]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})[ \t]*$|^ {0,3}#{1,6}(?:\s|$)|^ {0,3}(?:`{3,}|~{3,})|^ {0,3}(?:[*+-]|1[.)])[ \t]|^ {0,3}<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|meta|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?: +|\n|\/?>|$)|^ {0,3}<(?:script|pre|style|textarea|!--)|^ {0,3}\[\^([^\][\s]+)\]:/i
/** stripped quote lines whose block cannot be lazily continued without `>` */
const NON_LAZY_LINE_RE =
  /^ {0,3}(?:#{1,6}(?:\s|$)|(?:-[\t ]*){3,}[ \t]*$|(?:_[ \t]*){3,}[ \t]*$|(?:\*[ \t]*){3,}[ \t]*$)/

export interface AlertBlockToken {
  type: 'alertBlock'
  raw: string
  alertType: AlertType
  tokens: MarkdownToken[]
}

/**
 * One alert at the start of `src`, or undefined to let the stock rules run.
 * `blockTokens` is the active lexer's block lexer, called once on the stripped
 * body below the tag line so inline lexing and reference links stay on the
 * same lexer as the rest of the document.
 */
export function tokenizeAlertBlock(
  src: string,
  blockTokens: (src: string) => MarkdownToken[],
): AlertBlockToken | undefined {
  const firstBreak = src.indexOf('\n')
  const firstLineRaw = firstBreak < 0 ? src : src.slice(0, firstBreak)
  const firstHasCr = firstLineRaw.endsWith('\r')
  const firstLine = firstHasCr ? firstLineRaw.slice(0, -1) : firstLineRaw
  const open = OPEN_LINE_RE.exec(firstLine)
  if (!open) return undefined

  const bodyLines: string[] = []
  let keptEnd = firstBreak < 0 ? src.length : firstHasCr ? firstBreak - 1 : firstBreak
  let pos = firstBreak < 0 ? src.length : firstBreak
  let fence: { char: string; len: number } | null = null
  let canLazy: boolean = true

  while (pos < src.length) {
    const lineStart = pos + 1
    // a single trailing newline at EOF belongs to this block (matches marked's blockquote)
    if (lineStart === src.length) {
      keptEnd = src.length
      break
    }
    const lineEnd = src.indexOf('\n', lineStart)
    const end = lineEnd < 0 ? src.length : lineEnd
    const rawLine = src.slice(lineStart, end)
    const hasCr = rawLine.endsWith('\r')
    const line = hasCr ? rawLine.slice(0, -1) : rawLine
    const lineBodyEnd = hasCr ? end - 1 : end

    if (QUOTE_PREFIX_RE.test(line)) {
      const stripped = line.replace(QUOTE_PREFIX_RE, '')
      bodyLines.push(stripped)
      // Nested blockquotes inside the alert hide fences behind extra markers
      // (`> > ``` `); inspect the content with every leading quote marker removed.
      const inner = stripped.replace(/^(?: {0,3}>[ \t]?)+/, '')
      if (fence) {
        const close = new RegExp(`^ {0,3}${fence.char}{${fence.len},}[ \\t]*$`)
        if (close.test(inner)) fence = null
        canLazy = false
      } else {
        const opened = FENCE_OPEN_RE.exec(inner)
        if (opened && (opened[1]![0] === '~' || !opened[2]!.includes('`'))) {
          fence = { char: opened[1]![0]!, len: opened[1]!.length }
          canLazy = false
        } else {
          // The first body line right after the tag starts a fresh block context,
          // so a 4-column indent (including space+tab) opens an indented code block
          // and disables lazy continuation.
          const indentedCode: boolean =
            (bodyLines.length === 1 || !canLazy) && /^(?: {0,3}\t| {4})/.test(inner)
          canLazy = !/^[ \t]*$/.test(inner) && !indentedCode && !NON_LAZY_LINE_RE.test(inner)
        }
      }
      keptEnd = lineBodyEnd
      pos = end
      continue
    }

    // a blank line ends the alert and stays outside `raw` for marked's space tokenizer
    if (/^[ \t]*$/.test(line)) break

    // an interrupting block (or any non-`>` line after a fence/blank/heading) ends the
    // alert after the preceding newline so the next block starts cleanly at lineStart
    if (!canLazy || fence || INTERRUPT_RE.test(line)) {
      keptEnd = lineStart
      break
    }

    // lazy continuation of the open paragraph inside the alert
    bodyLines.push(line)
    keptEnd = lineBodyEnd
    pos = end
  }

  // blank lines between the tag and the body carry nothing
  const body = bodyLines.join('\n').replace(/^(?:[ \t]*\n)+/, '')
  return {
    type: 'alertBlock',
    raw: src.slice(0, keptEnd),
    alertType: normalizeAlertType(open[1]),
    tokens: body.trim() === '' ? [] : blockTokens(body.endsWith('\n') ? body : `${body}\n`),
  }
}

/**
 * Offset of the first alert opening line after a newline. marked probes the
 * source minus its first character, so position 0 is never reported. Only the
 * current paragraph window before the first blank line is inspected so a
 * large document of ordinary prose never scans to EOF.
 */
export function alertBlockStart(src: string): number {
  const blank = /\r?\n[ \t]*\r?\n/.exec(src)
  const windowSrc = blank ? src.slice(0, blank.index) : src
  const match = OPEN_AFTER_BREAK_RE.exec(windowSrc)
  return match ? match.index + 1 : -1
}

/** blockquote-style body: `> ` on text lines, a bare `>` on blank ones, blocks blank-separated */
function renderQuoted(children: JSONContent[], h: MarkdownRendererHelpers): string {
  const parts = children.map((child, index) =>
    (h.renderChild?.(child, index) ?? h.renderChildren([child]))
      .split('\n')
      .map((line) => (line === '' ? '>' : `> ${line}`))
      .join('\n'),
  )
  return parts.join('\n>\n')
}

export function renderAlertMarkdown(node: JSONContent, h: MarkdownRendererHelpers): string {
  const head = `> [!${normalizeAlertType(node.attrs?.type).toUpperCase()}]`
  const body = renderQuoted(node.content ?? [], h)
  // an empty alert is the tag line alone
  return /^[>\s]*$/.test(body) ? head : `${head}\n${body}`
}

/**
 * An ordinary blockquote whose first line reads like a tag would come back as
 * an alert; escaping the bracket keeps it a quote. Applied to the stock
 * blockquote renderer from onBeforeCreate below.
 */
export function escapeQuotedTag(markdown: string): string {
  return markdown.replace(
    new RegExp(`^(> ?)(${TAG_SOURCE})(?=\\r?\\n|$)`, 'i'),
    (_all, marker: string, tag: string) => `${marker}\\${tag}`,
  )
}

// ── icons (GitHub Octicons, 16px) ──

const ICON_PATHS: Record<AlertType, string> = {
  note: 'M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z',
  tip: 'M8 1.5c-2.363 0-4 1.69-4 3.75 0 .984.424 1.625.984 2.304l.214.253c.223.264.47.556.673.848.284.411.537.896.621 1.49a.75.75 0 0 1-1.484.211c-.04-.282-.163-.547-.37-.847a8.456 8.456 0 0 0-.542-.68c-.084-.1-.173-.205-.268-.32C3.201 7.75 2.5 6.766 2.5 5.25 2.5 2.31 4.863 0 8 0s5.5 2.31 5.5 5.25c0 1.516-.701 2.5-1.328 3.259-.095.115-.184.22-.268.319-.207.245-.383.453-.541.681-.208.3-.33.565-.37.847a.751.751 0 0 1-1.485-.212c.084-.593.337-1.078.621-1.489.203-.292.45-.584.673-.848.075-.088.147-.173.213-.253.561-.679.985-1.32.985-2.304 0-2.06-1.637-3.75-4-3.75ZM5.75 12h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1 0-1.5ZM6 15.25a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5h-2.5a.75.75 0 0 1-.75-.75Z',
  important:
    'M0 1.75C0 .784.784 0 1.75 0h12.5C15.216 0 16 .784 16 1.75v9.5A1.75 1.75 0 0 1 14.25 13H8.06l-2.573 2.573A1.458 1.458 0 0 1 3 14.543V13H1.75A1.75 1.75 0 0 1 0 11.25Zm1.75-.25a.25.25 0 0 0-.25.25v9.5c0 .138.112.25.25.25h2a.75.75 0 0 1 .75.75v2.19l2.72-2.72a.749.749 0 0 1 .53-.22h6.5a.25.25 0 0 0 .25-.25v-9.5a.25.25 0 0 0-.25-.25Zm7 2.25v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 9a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z',
  warning:
    'M6.457 1.047c.659-1.234 2.427-1.234 3.086 0l6.082 11.378A1.75 1.75 0 0 1 14.082 15H1.918a1.75 1.75 0 0 1-1.543-2.575Zm1.763.707a.25.25 0 0 0-.44 0L1.698 13.132a.25.25 0 0 0 .22.368h12.164a.25.25 0 0 0 .22-.368Zm.53 3.996v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 11a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z',
  caution:
    'M4.47.22A.749.749 0 0 1 5 0h6c.199 0 .389.079.53.22l4.25 4.25c.141.14.22.331.22.53v6a.749.749 0 0 1-.22.53l-4.25 4.25A.749.749 0 0 1 11 16H5a.749.749 0 0 1-.53-.22L.22 11.53A.749.749 0 0 1 0 11V5c0-.199.079-.389.22-.53Zm.84 1.28L1.5 5.31v5.38l3.81 3.81h5.38l3.81-3.81V5.31L10.69 1.5ZM8 4a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 8 4Zm0 8a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z',
}

const CARET_PATH =
  'M3.22 5.22a.75.75 0 0 1 1.06 0L8 8.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L3.22 6.28a.75.75 0 0 1 0-1.06Z'

const SVG_NS = 'http://www.w3.org/2000/svg'

let alertMenuSeq = 0

function svgPath(d: string, className: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('width', '16')
  svg.setAttribute('height', '16')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('class', className)
  const path = document.createElementNS(SVG_NS, 'path')
  path.setAttribute('d', d)
  svg.appendChild(path)
  return svg
}

function alertIcon(type: AlertType): SVGSVGElement {
  return svgPath(ICON_PATHS[type], 'md-alert-icon')
}

// ── node view ──

interface AlertViewHandle {
  setEditorEditable(editable: boolean): void
  refreshLocale(): void
}

/** editable-mode flip: above this view count, remaining views update in rAF batches */
const ALERT_EDITABLE_SYNC_LIMIT = 32
const ALERT_EDITABLE_BATCH_SIZE = 48

/** alert views with an open type switcher; editability flips close them synchronously */
const openAlertMenus = new Set<AlertBlockView>()

function closeOpenAlertMenus(): void {
  for (const view of [...openAlertMenus]) view.closeMenu()
}

/** One shared transaction listener per editor for every alert view in it. */
class AlertEditableHub {
  private readonly views = new Set<AlertViewHandle>()
  private lastEditable: boolean
  private disposed = false
  private editableGeneration = 0
  private editableFrame: number | null = null
  private readonly onTransaction = (): void => {
    if (this.disposed) return
    const next = this.editor.isEditable !== false
    if (next === this.lastEditable) return
    this.lastEditable = next
    if (!next) closeOpenAlertMenus()
    this.applyEditable(next)
  }

  constructor(private readonly editor: Editor) {
    this.lastEditable = editor.isEditable !== false
    if (typeof editor.on === 'function') editor.on('transaction', this.onTransaction)
  }

  register(view: AlertViewHandle): void {
    this.views.add(view)
  }

  unregister(view: AlertViewHandle): void {
    if (!this.views.delete(view)) return
    if (this.views.size === 0) this.dispose()
  }

  private cancelEditableBatch(): void {
    this.editableGeneration++
    if (this.editableFrame === null) return
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.editableFrame)
    this.editableFrame = null
  }

  /**
   * Flip every alert view's badge for a read/edit switch. Large documents get
   * the first sync limit immediately so frame 0 is consistent and the rest in
   * rAF batches, avoiding one synchronous rewrite of hundreds of badges.
   */
  private applyEditable(editable: boolean): void {
    this.cancelEditableBatch()
    if (
      this.views.size <= ALERT_EDITABLE_SYNC_LIMIT ||
      typeof requestAnimationFrame === 'undefined'
    ) {
      for (const view of this.views) view.setEditorEditable(editable)
      return
    }
    const pending = this.views.values()
    for (let i = 0; i < ALERT_EDITABLE_SYNC_LIMIT; i++) {
      const next = pending.next()
      if (next.done) return
      next.value.setEditorEditable(editable)
    }
    const generation = this.editableGeneration
    const flush = (): void => {
      this.editableFrame = null
      let applied = 0
      while (applied < ALERT_EDITABLE_BATCH_SIZE) {
        if (this.disposed || generation !== this.editableGeneration) return
        const next = pending.next()
        if (next.done) return
        if (!this.views.has(next.value)) continue
        next.value.setEditorEditable(editable)
        applied++
      }
      if (this.disposed || generation !== this.editableGeneration) return
      this.editableFrame = requestAnimationFrame(flush)
    }
    this.editableFrame = requestAnimationFrame(flush)
  }

  private dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.cancelEditableBatch()
    if (typeof this.editor.off === 'function') {
      this.editor.off('transaction', this.onTransaction)
    }
    if (alertHubs.get(this.editor) === this) alertHubs.delete(this.editor)
  }
}

const alertHubs = new WeakMap<Editor, AlertEditableHub>()

function alertHubFor(editor: Editor): AlertEditableHub {
  let hub = alertHubs.get(editor)
  if (!hub) {
    hub = new AlertEditableHub(editor)
    alertHubs.set(editor, hub)
  }
  return hub
}

// One shared lang observer for all live alerts; the callback refreshes every
// view's localized labels once per mutation burst.
const activeAlertViews = new Set<AlertViewHandle>()
let alertLangObserver: MutationObserver | null = null
let alertLangFrame: number | null = null

function scheduleAlertLangFrame(): void {
  const run = () => {
    alertLangFrame = null
    for (const view of activeAlertViews) view.refreshLocale()
  }
  if (typeof window.requestAnimationFrame === 'function') {
    alertLangFrame = window.requestAnimationFrame(run)
  } else {
    alertLangFrame = window.setTimeout(run, 0)
  }
}

function cancelAlertLangFrame(): void {
  if (alertLangFrame === null) return
  if (typeof window.cancelAnimationFrame === 'function') {
    window.cancelAnimationFrame(alertLangFrame)
  } else {
    window.clearTimeout(alertLangFrame)
  }
  alertLangFrame = null
}

function retainAlertLocale(view: AlertViewHandle): void {
  activeAlertViews.add(view)
  if (
    alertLangObserver === null &&
    typeof MutationObserver !== 'undefined' &&
    typeof document !== 'undefined' &&
    document.documentElement
  ) {
    alertLangObserver = new MutationObserver(() => {
      cancelAlertLangFrame()
      scheduleAlertLangFrame()
    })
    alertLangObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['lang'],
    })
  }
}

function releaseAlertLocale(view: AlertViewHandle): void {
  activeAlertViews.delete(view)
  if (activeAlertViews.size > 0) return
  cancelAlertLangFrame()
  alertLangObserver?.disconnect()
  alertLangObserver = null
}

/**
 * Header (icon + localized title) outside the editable content; the badge
 * opens a five-way type switcher while the editor is editable. Read mode is a
 * `setEditable(false)` plus an empty transaction, which never reaches
 * `update()`, so editability is followed through the shared per-editor hub.
 */
class AlertBlockView implements NodeView, AlertViewHandle {
  dom: HTMLElement
  contentDOM: HTMLElement
  private node: PmNode
  private readonly editor: Editor
  private readonly getPos: () => number | undefined
  private readonly badge: HTMLButtonElement
  private readonly menu: HTMLElement
  private readonly hub: AlertEditableHub
  private renderedType: AlertType | null = null
  private lastEditable: boolean | null = null
  private offDismiss: (() => void) | null = null
  private destroyed = false

  constructor(node: PmNode, editor: Editor, getPos: () => number | undefined) {
    this.node = node
    this.editor = editor
    this.getPos = getPos

    this.dom = document.createElement('div')
    const header = document.createElement('div')
    header.className = 'md-alert-header'
    header.contentEditable = 'false'

    this.badge = document.createElement('button')
    this.badge.type = 'button'
    this.badge.className = 'md-alert-badge'
    this.badge.setAttribute('aria-haspopup', 'menu')
    this.badge.setAttribute('aria-expanded', 'false')
    this.badge.addEventListener('mousedown', (event) => event.preventDefault())
    this.badge.addEventListener('click', (event) => {
      event.preventDefault()
      if (this.editor.isEditable === false) {
        this.closeMenu()
        return
      }
      if (this.menu.hidden) this.openMenu()
      else this.closeMenu()
    })

    this.menu = document.createElement('div')
    this.menu.className = 'md-alert-menu'
    this.menu.id = `md-alert-options-${++alertMenuSeq}`
    this.menu.setAttribute('role', 'menu')
    this.menu.hidden = true
    this.badge.setAttribute('aria-controls', this.menu.id)
    this.menu.addEventListener('keydown', (event) => this.onMenuKeyDown(event))
    for (const type of ALERT_TYPES) {
      const item = document.createElement('button')
      item.type = 'button'
      item.className = `md-alert-menu-item md-alert-${type}`
      item.dataset.alertType = type
      item.setAttribute('role', 'menuitemradio')
      item.tabIndex = -1
      const label = document.createElement('span')
      label.className = 'md-alert-menu-label'
      item.append(alertIcon(type), label)
      item.addEventListener('mousedown', (event) => event.preventDefault())
      item.addEventListener('click', (event) => {
        event.preventDefault()
        if (this.editor.isEditable === false) {
          this.closeMenu()
          return
        }
        this.setType(type)
        this.closeMenu()
      })
      this.menu.appendChild(item)
    }

    header.append(this.badge, this.menu)
    this.contentDOM = document.createElement('div')
    this.contentDOM.className = 'md-alert-body'
    this.dom.append(header, this.contentDOM)

    this.hub = alertHubFor(editor)
    this.hub.register(this)
    retainAlertLocale(this)
    this.render()
    this.syncEditable()
  }

  private render(): void {
    const type = normalizeAlertType(this.node.attrs.type)
    this.renderedType = type
    // Keep view-managed classes (ProseMirror-selectednode) intact on re-render.
    for (const alertType of ALERT_TYPES) this.dom.classList.remove(`md-alert-${alertType}`)
    this.dom.classList.add('md-alert', `md-alert-${type}`)
    this.dom.dataset.alertType = type
    const title = document.createElement('span')
    title.className = 'md-alert-title'
    title.textContent = alertTitle(type)
    this.badge.replaceChildren(alertIcon(type), title, svgPath(CARET_PATH, 'md-alert-caret'))
    for (const item of this.menu.querySelectorAll<HTMLElement>('.md-alert-menu-item')) {
      const itemType = item.dataset.alertType
      item.setAttribute('aria-checked', String(itemType === type))
      item.tabIndex = itemType === type ? 0 : -1
      const label = item.querySelector('.md-alert-menu-label')
      if (label) label.textContent = alertTitle(itemType)
    }
  }

  setEditorEditable(editable: boolean): void {
    if (this.destroyed || editable === this.lastEditable) return
    this.lastEditable = editable
    this.badge.disabled = !editable
    this.badge.title = editable ? t('alertTypeTitle') : ''
    if (!editable) this.closeMenu()
  }

  private syncEditable(): void {
    this.setEditorEditable(this.editor.isEditable !== false)
  }

  refreshLocale(): void {
    if (this.destroyed) return
    this.render()
    this.lastEditable = null
    this.syncEditable()
  }

  private menuItems(): HTMLButtonElement[] {
    return [...this.menu.querySelectorAll<HTMLButtonElement>('.md-alert-menu-item')]
  }

  private focusMenuItem(index: number): void {
    const items = this.menuItems()
    const item = items[index]
    if (!item) return
    items.forEach((candidate, candidateIndex) => {
      candidate.tabIndex = candidateIndex === index ? 0 : -1
    })
    item.focus()
  }

  private onMenuKeyDown(event: KeyboardEvent): void {
    if (this.editor.isEditable === false) {
      this.closeMenu()
      return
    }
    if (
      event.key !== 'ArrowDown' &&
      event.key !== 'ArrowUp' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    ) {
      return
    }
    const items = this.menuItems()
    if (items.length === 0) return
    event.preventDefault()
    event.stopPropagation()
    const activeIndex = items.indexOf(document.activeElement as HTMLButtonElement)
    let next = activeIndex < 0 ? 0 : activeIndex
    if (event.key === 'ArrowDown') next = (next + 1) % items.length
    else if (event.key === 'ArrowUp') next = (next - 1 + items.length) % items.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = items.length - 1
    this.focusMenuItem(next)
  }

  private openMenu(): void {
    if (this.editor.isEditable === false || !this.menu.hidden) return
    this.menu.hidden = false
    openAlertMenus.add(this)
    this.badge.setAttribute('aria-expanded', 'true')
    this.offDismiss ??= installPopoverDismiss(() => this.closeMenu(), {
      inside: () => [this.badge, this.menu],
      escape: true,
    })
    const items = this.menuItems()
    const checkedIndex = items.findIndex((item) => item.getAttribute('aria-checked') === 'true')
    this.focusMenuItem(checkedIndex >= 0 ? checkedIndex : 0)
  }

  closeMenu(): void {
    openAlertMenus.delete(this)
    if (this.menu.hidden) return
    this.menu.hidden = true
    this.badge.setAttribute('aria-expanded', 'false')
    this.offDismiss?.()
    this.offDismiss = null
  }

  private setType(type: AlertType): void {
    if (this.editor.isEditable === false) return
    const pos = this.getPos()
    if (typeof pos !== 'number') return
    if (normalizeAlertType(this.node.attrs.type) === type) return
    const { tr } = this.editor.state
    tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, type })
    this.editor.view.dispatch(tr)
  }

  update(node: PmNode): boolean {
    if (node.type !== this.node.type) return false
    this.node = node
    if (normalizeAlertType(node.attrs.type) !== this.renderedType) this.render()
    return true
  }

  /** the header is chrome: its clicks and DOM changes are not document edits */
  stopEvent(event: Event): boolean {
    const target = event.target as globalThis.Node | null
    return !!target && !this.contentDOM.contains(target) && this.dom.contains(target)
  }

  ignoreMutation(mutation: { type: string; target: globalThis.Node }): boolean {
    if (mutation.type === 'selection') return false
    return !this.contentDOM.contains(mutation.target)
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.closeMenu()
    this.hub.unregister(this)
    releaseAlertLocale(this)
  }
}

// ── node ──

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    alertBlock: {
      /** wrap the selection in an alert, or retype the alert around it */
      setAlert: (type?: AlertType) => ReturnType
      /** same type around the selection: unwrap; another type: retype; none: wrap */
      toggleAlert: (type?: AlertType) => ReturnType
      /** lift the selection out of the alert around it */
      unsetAlert: () => ReturnType
    }
  }
}

/** innermost alert ancestor around `selection` (or a NodeSelection on one), or null */
function alertContext(selection: Selection): { depth: number; pos: number; node: PmNode } | null {
  const { $from } = selection
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth)
    if (node.type.name === 'alertBlock') return { depth, pos: $from.before(depth), node }
  }
  if (selection instanceof NodeSelection && selection.node.type.name === 'alertBlock') {
    return { depth: $from.depth + 1, pos: selection.from, node: selection.node }
  }
  return null
}

/** GitHub-rendered alert HTML (pasted from a web page): the title paragraph is chrome */
function githubAlertContent(element: HTMLElement): HTMLElement {
  const clone = element.cloneNode(true) as HTMLElement
  clone.querySelector(':scope > .markdown-alert-title')?.remove()
  return clone
}

export const AlertBlock = Node.create({
  name: 'alertBlock',
  // just below the default: sorted after the Markdown extension, so the
  // manager exists by the time onBeforeCreate below runs (onCreate is deferred
  // to a timer and would miss a synchronous save)
  priority: 99,
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      type: {
        default: 'note',
        parseHTML: (element) => {
          const own = element.getAttribute('data-alert-type')
          if (own) return normalizeAlertType(own)
          const match = /\bmarkdown-alert-(note|tip|important|warning|caution)\b/.exec(
            element.className,
          )
          return normalizeAlertType(match?.[1])
        },
        renderHTML: (attributes) => ({ 'data-alert-type': normalizeAlertType(attributes.type) }),
      },
    }
  },

  parseHTML() {
    return [
      { tag: 'div[data-alert-type]', contentElement: '.md-alert-body' },
      {
        tag: 'div.markdown-alert',
        contentElement: (node) => githubAlertContent(node as HTMLElement),
      },
    ]
  },

  renderHTML({ node, HTMLAttributes }) {
    const type = normalizeAlertType(node.attrs.type)
    return [
      'div',
      mergeAttributes(HTMLAttributes, { class: `md-alert md-alert-${type}` }),
      ['div', { class: 'md-alert-header', contenteditable: 'false' }, alertTitle(type)],
      ['div', { class: 'md-alert-body' }, 0],
    ]
  },

  addNodeView() {
    return ({ node, editor, getPos }) => new AlertBlockView(node, editor, getPos)
  },

  markdownTokenizer: {
    name: 'alertBlock',
    level: 'block',
    start: alertBlockStart,
    tokenize: (src: string, _tokens: MarkdownToken[], lexer: MarkdownLexerConfiguration) =>
      tokenizeAlertBlock(src, (s) => lexer.blockTokens(s)),
  },

  parseMarkdown: (token, h) => {
    const children = h.parseBlockChildren?.(token.tokens ?? []) ?? []
    return h.createNode(
      'alertBlock',
      { type: normalizeAlertType(token.alertType) },
      children.length > 0 ? children : [h.createNode('paragraph')],
    )
  },

  renderMarkdown: (node, h) => renderAlertMarkdown(node, h),

  addCommands() {
    return {
      setAlert:
        (type = 'note') =>
        ({ commands, tr, dispatch }) => {
          const ctx = alertContext(tr.selection)
          if (!ctx) return commands.wrapIn(this.name, { type: normalizeAlertType(type) })
          if (dispatch) {
            tr.setNodeMarkup(ctx.pos, undefined, {
              ...ctx.node.attrs,
              type: normalizeAlertType(type),
            })
          }
          return true
        },
      toggleAlert:
        (type = 'note') =>
        ({ commands, tr }) => {
          const ctx = alertContext(tr.selection)
          if (!ctx) return commands.setAlert(type)
          const current = normalizeAlertType(ctx.node.attrs.type)
          if (current === normalizeAlertType(type)) return commands.unsetAlert()
          return commands.setAlert(type)
        },
      unsetAlert:
        () =>
        ({ tr, dispatch }) => {
          const ctx = alertContext(tr.selection)
          if (!ctx) return false
          const range = new NodeRange(
            tr.doc.resolve(ctx.pos + 1),
            tr.doc.resolve(ctx.pos + ctx.node.nodeSize - 1),
            ctx.depth,
          )
          const target = liftTarget(range)
          if (target === null) return false
          if (dispatch) tr.lift(range, target)
          return true
        },
    }
  },

  onBeforeCreate() {
    // keep a stock blockquote whose first line reads `[!NOTE]` a blockquote on reload
    const manager = this.editor.markdown as unknown as
      | {
          nodeTypeRegistry?: Map<
            string,
            Array<{ renderMarkdown?: (...args: unknown[]) => unknown; alertEscaped?: boolean }>
          >
        }
      | undefined
    for (const spec of manager?.nodeTypeRegistry?.get('blockquote') ?? []) {
      const render = spec.renderMarkdown
      if (!render || spec.alertEscaped) continue
      spec.alertEscaped = true
      spec.renderMarkdown = (...args: unknown[]) => {
        const out = render(...args)
        return typeof out === 'string' ? escapeQuotedTag(out) : out
      }
    }
  },
})
