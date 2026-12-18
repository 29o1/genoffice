import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { NodeView } from '@tiptap/pm/view'
import { installPopoverDismiss } from '@genoffice/ui'
import { t } from '../i18n/locale'
import {
  DIAGRAM_LANGUAGES,
  diagramLanguage,
  getCachedDiagram,
  renderDiagram,
  setDiagramForceRenderHook,
  splitInfoString,
} from './diagrams'
import type { DiagramLanguage, DiagramResult } from './diagrams'
import { VIEW_DIAGRAM_EVENT } from './diagramSvg'
import type { DiagramInspectRequest } from './diagramSvg'

const LANGUAGES = [
  'bash',
  'c',
  'cpp',
  'csharp',
  'css',
  'dart',
  'diff',
  'dockerfile',
  'elixir',
  'go',
  'graphql',
  'haskell',
  'html',
  'ini',
  'java',
  'javascript',
  'json',
  'jsonc',
  'jsx',
  'kotlin',
  'latex',
  'lua',
  'makefile',
  'markdown',
  'objectivec',
  'perl',
  'php',
  'powershell',
  'python',
  'r',
  'ruby',
  'rust',
  'scala',
  'scss',
  'sql',
  'swift',
  'toml',
  'tsx',
  'typescript',
  'vue',
  'xml',
  'yaml',
  'zig',
  ...DIAGRAM_LANGUAGES,
].sort()

/** `plaintext` first, then every sorted language plus an unlisted current label */
function languageOptions(current: string): string[] {
  const sorted = [...LANGUAGES]
  if (current && current !== 'plaintext' && !sorted.includes(current)) {
    sorted.push(current)
    sorted.sort()
  }
  return ['plaintext', ...sorted]
}

const RERENDER_DEBOUNCE_MS = 300
const COPIED_FEEDBACK_MS = 1500
const FOLD_LINE_THRESHOLD = 40
/** editable-mode flip: above this view count, remaining views update in rAF batches */
const EDITABLE_SYNC_LIMIT = 32
const EDITABLE_BATCH_SIZE = 48
const DIAGRAM_ROOT_MARGIN = '400px 0px'
const DIAGRAM_MIN_ZOOM = 0.5
const DIAGRAM_MAX_ZOOM = 3
const DIAGRAM_ZOOM_STEP = 0.25
const SVG_NS = 'http://www.w3.org/2000/svg'

function countLines(text: string): number {
  if (text === '') return 0
  let lines = 1
  let at = text.indexOf('\n')
  while (at >= 0) {
    lines++
    at = text.indexOf('\n', at + 1)
  }
  return lines
}

function svgNode(tag: string, attrs: Record<string, string>): SVGElement {
  const node = document.createElementNS(SVG_NS, tag)
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value)
  return node
}

function createCopyIcon(): SVGSVGElement {
  const svg = svgNode('svg', {
    class: 'md-codeblock-icon',
    viewBox: '0 0 16 16',
    'aria-hidden': 'true',
  })
  svg.appendChild(svgNode('rect', { x: '5.5', y: '5.5', width: '8', height: '8', rx: '1.6' }))
  svg.appendChild(
    svgNode('path', {
      d: 'M10.5 3.5v-.4A1.6 1.6 0 0 0 8.9 1.5H3.1A1.6 1.6 0 0 0 1.5 3.1v5.8a1.6 1.6 0 0 0 1.6 1.6h.4',
    }),
  )
  return svg as SVGSVGElement
}

function createCheckIcon(): SVGSVGElement {
  const svg = svgNode('svg', {
    class: 'md-codeblock-icon',
    viewBox: '0 0 16 16',
    'aria-hidden': 'true',
  })
  svg.appendChild(svgNode('path', { d: 'M3 8.5l3.2 3.2L13 4.8' }))
  return svg as SVGSVGElement
}

function createZoomOutIcon(): SVGSVGElement {
  const svg = svgNode('svg', {
    class: 'md-codeblock-icon',
    viewBox: '0 0 16 16',
    'aria-hidden': 'true',
  })
  svg.appendChild(svgNode('path', { d: 'M3.5 8h9' }))
  return svg as SVGSVGElement
}

function createZoomInIcon(): SVGSVGElement {
  const svg = svgNode('svg', {
    class: 'md-codeblock-icon',
    viewBox: '0 0 16 16',
    'aria-hidden': 'true',
  })
  svg.appendChild(svgNode('path', { d: 'M8 3.5v9M3.5 8h9' }))
  return svg as SVGSVGElement
}

function createExpandIcon(): SVGSVGElement {
  const svg = svgNode('svg', {
    class: 'md-codeblock-icon',
    viewBox: '0 0 16 16',
    'aria-hidden': 'true',
  })
  svg.appendChild(
    svgNode('path', {
      d: 'M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5l-4.2 4.2M2.5 13.5l4.2-4.2',
    }),
  )
  return svg as SVGSVGElement
}

function createEditCodeIcon(): SVGSVGElement {
  const svg = svgNode('svg', {
    class: 'md-codeblock-icon',
    viewBox: '0 0 16 16',
    'aria-hidden': 'true',
  })
  svg.appendChild(svgNode('path', { d: 'M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5M9 3 7 13' }))
  return svg as SVGSVGElement
}

interface LanguageMenuController {
  readonly owner: CodeBlockNodeView
  readonly menu: HTMLElement
  handleKey(event: KeyboardEvent): boolean
  close(): void
}

let activeLanguageMenu: LanguageMenuController | null = null

function closeActiveLanguageMenu(): void {
  activeLanguageMenu?.close()
}

// ── shared per-editor hub: one transaction + one selection listener ──

interface CodeBlockViewHandle {
  setEditorEditable(editable: boolean): void
  onSelectionUpdate(): void
  wantsSelectionUpdate(): boolean
}

class CodeBlockEditorHub {
  readonly views = new Set<CodeBlockViewHandle>()
  private lastEditable: boolean
  private disposed = false
  private editableGeneration = 0
  private editableFrame: number | null = null
  private readonly onTransaction = (): void => {
    if (this.disposed) return
    const next = this.editor.isEditable !== false
    if (next === this.lastEditable) return
    this.lastEditable = next
    // Close synchronously before rAF batches so read mode never leaves a menu
    // floating over a stale editable chrome state.
    closeActiveLanguageMenu()
    this.applyEditable(next)
  }
  private readonly onSelectionUpdate = (): void => {
    if (this.disposed) return
    for (const view of this.views) {
      if (view.wantsSelectionUpdate()) view.onSelectionUpdate()
    }
  }

  constructor(private readonly editor: Editor) {
    this.lastEditable = editor.isEditable !== false
    if (typeof editor.on === 'function') {
      editor.on('transaction', this.onTransaction)
      editor.on('selectionUpdate', this.onSelectionUpdate)
    }
  }

  register(view: CodeBlockViewHandle): void {
    this.views.add(view)
  }

  unregister(view: CodeBlockViewHandle): void {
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
   * Flip every view's chrome for a read/edit switch. Large documents get the
   * first sync limit immediately — CSS already hides carets and blocks
   * pointer-events on frame 0 — and the rest in rAF batches so one frame does
   * not synchronously rewrite thousands of block headers.
   */
  private applyEditable(editable: boolean): void {
    this.cancelEditableBatch()
    if (this.views.size <= EDITABLE_SYNC_LIMIT || typeof requestAnimationFrame === 'undefined') {
      for (const view of this.views) view.setEditorEditable(editable)
      return
    }
    const pending = this.views.values()
    for (let i = 0; i < EDITABLE_SYNC_LIMIT; i++) {
      const next = pending.next()
      if (next.done) return
      next.value.setEditorEditable(editable)
    }
    const generation = this.editableGeneration
    const flush = (): void => {
      this.editableFrame = null
      let applied = 0
      while (applied < EDITABLE_BATCH_SIZE) {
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
      this.editor.off('selectionUpdate', this.onSelectionUpdate)
    }
    if (hubs.get(this.editor) === this) hubs.delete(this.editor)
  }
}

const hubs = new WeakMap<Editor, CodeBlockEditorHub>()

function hubFor(editor: Editor): CodeBlockEditorHub {
  let hub = hubs.get(editor)
  if (!hub) {
    hub = new CodeBlockEditorHub(editor)
    hubs.set(editor, hub)
  }
  return hub
}

// ── shared lang observer: localized labels refresh only on locale changes ──

const activeCodeBlockViews = new Set<{ refreshLabels(): void }>()
let codeLangObserver: MutationObserver | null = null

function retainCodeBlockLocale(view: { refreshLabels(): void }): void {
  activeCodeBlockViews.add(view)
  if (
    codeLangObserver === null &&
    typeof MutationObserver !== 'undefined' &&
    typeof document !== 'undefined' &&
    document.documentElement
  ) {
    codeLangObserver = new MutationObserver(() => {
      for (const active of activeCodeBlockViews) active.refreshLabels()
    })
    codeLangObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['lang'],
    })
  }
}

function releaseCodeBlockLocale(view: { refreshLabels(): void }): void {
  activeCodeBlockViews.delete(view)
  if (activeCodeBlockViews.size === 0 && codeLangObserver !== null) {
    codeLangObserver.disconnect()
    codeLangObserver = null
  }
}

// ── shared diagram viewport observer and force-render registry ──

const intersectionTargets = new Map<Element, CodeBlockNodeView>()
let sharedIntersectionObserver: IntersectionObserver | null = null

function hasIntersectionObserver(): boolean {
  return typeof IntersectionObserver !== 'undefined'
}

function observeForIntersection(view: CodeBlockNodeView): void {
  if (intersectionTargets.has(view.dom)) return
  if (!hasIntersectionObserver()) return
  if (!sharedIntersectionObserver) {
    sharedIntersectionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting && !((entry.intersectionRatio ?? 0) > 0)) continue
          const target = intersectionTargets.get(entry.target)
          if (target) target.onDiagramIntersect()
        }
      },
      { rootMargin: DIAGRAM_ROOT_MARGIN },
    )
  }
  intersectionTargets.set(view.dom, view)
  sharedIntersectionObserver.observe(view.dom)
}

function unobserveIntersection(view: CodeBlockNodeView): void {
  if (!intersectionTargets.delete(view.dom)) return
  sharedIntersectionObserver?.unobserve(view.dom)
  if (intersectionTargets.size === 0 && sharedIntersectionObserver) {
    sharedIntersectionObserver.disconnect()
    sharedIntersectionObserver = null
  }
}

const liveDiagramViews = new Set<CodeBlockNodeView>()

setDiagramForceRenderHook(async (editorRoot: HTMLElement): Promise<void> => {
  const pending = [...liveDiagramViews].filter((view) => view.needsDiagramForceRender(editorRoot))
  await Promise.all(pending.map((view) => view.forceRenderDiagram()))
})

interface DiagramRenderJob {
  readonly key: string
  readonly lang: DiagramLanguage
  readonly source: string
  readonly promise: Promise<void>
  readonly resolve: () => void
  start: () => void
  timer: number | null
  started: boolean
}

export class CodeBlockNodeView implements NodeView, CodeBlockViewHandle {
  readonly dom: HTMLElement
  readonly contentDOM: HTMLElement
  private readonly editor: Editor
  private readonly getPos: () => number | undefined
  private readonly bar: HTMLElement
  private readonly pre: HTMLPreElement
  private readonly copyBtn: HTMLButtonElement
  private readonly copyLabel: HTMLSpanElement
  private readonly hub: CodeBlockEditorHub
  private node: PmNode
  private destroyed = false
  private editable: boolean

  // language header
  private langEl: HTMLElement | null = null
  private langMode: 'editable' | 'read' | null = null
  private langRenderedName = ''
  private langRenderedInfo = ''
  private authored = ''
  private languageName = 'plaintext'
  private meta = ''
  private fullInfo = 'plaintext'
  private diagramLang: DiagramLanguage | null = null
  private source = ''

  // copy feedback
  private copied = false
  private copyIcon: SVGSVGElement
  private copyTimer: number | null = null

  // folding
  private lineCount = 0
  private isLong = false
  private folded = false
  private userExpanded = false
  private foldCaretInside: boolean | null = null
  private foldBtn: HTMLButtonElement | null = null
  private foldFooter: HTMLButtonElement | null = null

  // diagrams
  private rendered: { language: DiagramLanguage; source: string; result: DiagramResult } | null =
    null
  private diagramCaretInside = false
  private diagramPending = false
  private diagramIntersected = true
  private diagramZoom = 1
  private previewEl: HTMLElement | null = null
  private previewStageEl: HTMLElement | null = null
  private previewSvg = ''
  private diagramControlsEl: HTMLElement | null = null
  private diagramZoomOutBtn: HTMLButtonElement | null = null
  private diagramZoomResetBtn: HTMLButtonElement | null = null
  private diagramZoomInBtn: HTMLButtonElement | null = null
  private diagramInspectBtn: HTMLButtonElement | null = null
  private diagramEditBtn: HTMLButtonElement | null = null
  private errorEl: HTMLElement | null = null
  private renderJob: DiagramRenderJob | null = null
  private diagramGeneration = 0

  private readonly onPreClick = (): void => {
    if (this.isLong && this.folded) this.expandFoldByUser()
  }
  private readonly onPreviewClick = (event: Event): void => {
    const target = event.target as Element | null
    if (target?.closest('.md-codeblock-bar')) return
    event.preventDefault()
    this.openDiagramViewer()
  }
  private readonly onPreviewKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    this.openDiagramViewer()
  }

  constructor(node: PmNode, editor: Editor, getPos: () => number | undefined) {
    this.node = node
    this.editor = editor
    this.getPos = getPos
    this.editable = editor.isEditable !== false

    this.dom = document.createElement('div')
    this.dom.className = 'md-codeblock'
    this.bar = document.createElement('div')
    this.bar.className = 'md-codeblock-bar'
    this.bar.contentEditable = 'false'

    this.copyBtn = document.createElement('button')
    this.copyBtn.type = 'button'
    this.copyBtn.className = 'md-codeblock-copy'
    this.copyLabel = document.createElement('span')
    this.copyLabel.className = 'md-codeblock-copy-label'
    this.copyLabel.setAttribute('aria-live', 'polite')
    this.copyIcon = createCopyIcon()
    this.copyBtn.append(this.copyIcon, this.copyLabel)
    this.copyBtn.addEventListener('click', () => this.copyCode())
    this.bar.appendChild(this.copyBtn)

    this.pre = document.createElement('pre')
    const code = document.createElement('code')
    this.pre.appendChild(code)
    this.contentDOM = code
    this.pre.addEventListener('click', this.onPreClick)

    this.dom.append(this.bar, this.pre)
    this.updateContentState(node)
    this.isLong = this.diagramLang === null && this.lineCount > FOLD_LINE_THRESHOLD
    this.folded = this.isLong
    this.syncLanguageControl()
    this.syncCopyButton()
    this.syncFoldUi()
    this.diagramCaretInside = this.diagramLang ? this.readCaretInside() : false
    this.initDiagram()

    this.hub = hubFor(editor)
    this.hub.register(this)
    retainCodeBlockLocale(this)
    if (this.diagramLang) liveDiagramViews.add(this)
  }

  /** Parse the live node into the view's cached language/source fields. */
  private updateContentState(node: PmNode): void {
    this.node = node
    this.authored = String(node.attrs.language ?? '').trim()
    const parsed = splitInfoString(this.authored)
    this.meta = parsed.meta
    this.languageName = parsed.name || 'plaintext'
    this.fullInfo = this.authored || this.languageName
    this.diagramLang = diagramLanguage(this.authored)
    this.source = node.textContent
    this.lineCount = countLines(this.source)
  }

  // ── lifecycle ──

  update(node: PmNode): boolean {
    if (node.type !== this.node.type) return false
    const previousDiagramLang = this.diagramLang
    const previousSource = this.source
    const wasLong = this.isLong
    this.updateContentState(node)
    this.syncLanguageControl()

    // fold state when line count / block kind changes
    const nextIsLong = this.diagramLang === null && this.lineCount > FOLD_LINE_THRESHOLD
    if (!nextIsLong) {
      this.isLong = false
      this.folded = false
      this.userExpanded = false
      this.foldCaretInside = null
    } else if (!wasLong) {
      this.isLong = true
      this.folded = this.userExpanded !== true && this.foldCaretInside !== true
    } else {
      this.isLong = true
    }
    this.syncFoldUi()
    if (this.isLong && this.folded) this.syncFoldCaret()
    this.updateDiagramOnNodeChange(previousDiagramLang, previousSource)
    return true
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    if (this.copyTimer !== null) {
      window.clearTimeout(this.copyTimer)
      this.copyTimer = null
    }
    this.cancelRenderJob()
    this.diagramGeneration++
    if (activeLanguageMenu?.owner === this) closeActiveLanguageMenu()
    unobserveIntersection(this)
    liveDiagramViews.delete(this)
    this.pre.removeEventListener('click', this.onPreClick)
    if (this.previewEl) {
      this.previewEl.removeEventListener('click', this.onPreviewClick)
      this.previewEl.removeEventListener('keydown', this.onPreviewKeyDown)
    }
    this.hub.unregister(this)
    releaseCodeBlockLocale(this)
  }

  setEditorEditable(editable: boolean): void {
    if (this.destroyed || editable === this.editable) return
    this.editable = editable
    if (!editable && activeLanguageMenu?.owner === this) closeActiveLanguageMenu()
    this.syncLanguageControl()
    this.syncDiagramDom()
  }

  wantsSelectionUpdate(): boolean {
    return this.diagramLang !== null || this.isLong
  }

  onSelectionUpdate(): void {
    if (this.destroyed) return
    if (this.diagramLang !== null) {
      const inside = this.readCaretInside()
      if (inside !== this.diagramCaretInside) {
        this.diagramCaretInside = inside
        this.syncDiagramDom()
      }
    }
    if (this.isLong) this.syncFoldCaret()
  }

  ignoreMutation(mutation: { type: string; target: Node }): boolean {
    return !this.contentDOM.contains(mutation.target)
  }

  stopEvent(event: Event): boolean {
    const target = event.target as Element | null
    if (!target || typeof target.closest !== 'function') return false
    const chrome = target.closest(
      '.md-codeblock-bar, .md-diagram-preview, .md-diagram-error, .md-codeblock-fold-footer',
    )
    return chrome !== null && this.dom.contains(chrome)
  }

  // ── language header ──

  private syncLanguageControl(): void {
    const mode = this.editable ? 'editable' : 'read'
    if (
      this.langEl &&
      this.langMode === mode &&
      this.langRenderedName === this.languageName &&
      this.langRenderedInfo === this.fullInfo
    ) {
      return
    }
    const next = mode === 'editable' ? this.createEditableLanguageControl() : this.createReadPill()
    if (this.langEl?.parentNode === this.bar) this.bar.replaceChild(next, this.langEl)
    else this.bar.insertBefore(next, this.bar.firstChild)
    this.langEl = next
    this.langMode = mode
    this.langRenderedName = this.languageName
    this.langRenderedInfo = this.fullInfo
  }

  private createEditableLanguageControl(): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'md-codeblock-lang gs-dd'
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'gs-dd-btn'
    button.setAttribute('aria-label', t('codeLanguage'))
    button.setAttribute('data-tip', this.fullInfo)
    button.setAttribute('aria-haspopup', 'listbox')
    button.setAttribute('aria-expanded', 'false')
    const label = document.createElement('span')
    label.className = 'gs-dd-label'
    label.textContent = this.languageName
    const caret = document.createElement('span')
    caret.className = 'gs-dd-caret'
    caret.setAttribute('aria-hidden', 'true')
    const caretGlyph = svgNode('svg', {
      width: '11',
      height: '11',
      viewBox: '0 0 24 24',
      fill: 'none',
    })
    caretGlyph.appendChild(
      svgNode('path', {
        d: 'M5.5 9.25 12 15.75l6.5-6.5',
        stroke: 'currentColor',
        'stroke-width': '2.6',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    )
    caret.appendChild(caretGlyph)
    button.append(label, caret)
    button.addEventListener('click', (event) => {
      event.preventDefault()
      this.toggleLanguageMenu()
    })
    button.addEventListener('keydown', (event) => {
      if (activeLanguageMenu?.owner === this && activeLanguageMenu.handleKey(event)) {
        event.preventDefault()
        return
      }
      if (event.key !== 'ArrowDown' && event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      if (this.editor.isEditable === false) return
      if (activeLanguageMenu?.owner === this) return
      this.openLanguageMenu()
    })
    wrap.appendChild(button)
    return wrap
  }

  private createReadPill(): HTMLElement {
    const pill = document.createElement('span')
    pill.className = 'md-codeblock-lang-pill'
    pill.title = this.fullInfo
    pill.textContent = this.languageName
    return pill
  }

  private languageTrigger(): HTMLButtonElement | null {
    if (!this.langEl) return null
    return this.langEl.querySelector<HTMLButtonElement>('.gs-dd-btn')
  }

  private toggleLanguageMenu(): void {
    if (this.editor.isEditable === false) return
    if (activeLanguageMenu?.owner === this) closeActiveLanguageMenu()
    else this.openLanguageMenu()
  }

  private openLanguageMenu(): void {
    if (this.editor.isEditable === false || this.destroyed) return
    const trigger = this.languageTrigger()
    if (!trigger) return
    closeActiveLanguageMenu()

    const menu = document.createElement('div')
    menu.className = 'gs-dd-menu'
    menu.setAttribute('role', 'listbox')
    const search = document.createElement('input')
    search.type = 'text'
    search.className = 'gs-dd-search'
    search.placeholder = t('codeLanguageSearch')
    search.setAttribute('aria-label', t('codeLanguageSearch'))
    search.spellcheck = false
    const list = document.createElement('div')
    list.className = 'gs-dd-list'

    const options = languageOptions(this.languageName)
    const items: HTMLButtonElement[] = []
    for (const lang of options) {
      const item = document.createElement('button')
      item.type = 'button'
      item.className = `gs-dd-item${lang === this.languageName ? ' selected' : ''}`
      item.dataset.value = lang
      item.setAttribute('role', 'option')
      item.setAttribute('aria-selected', String(lang === this.languageName))
      item.tabIndex = -1
      item.textContent = lang
      item.addEventListener('mousedown', (event) => event.preventDefault())
      item.addEventListener('click', (event) => {
        event.preventDefault()
        this.pickLanguage(lang)
      })
      items.push(item)
      list.appendChild(item)
    }
    menu.append(search, list)
    document.body.appendChild(menu)

    let visible: HTMLButtonElement[] = items
    let active = Math.max(
      0,
      items.findIndex((item) => item.dataset.value === this.languageName),
    )
    const renderActive = (): void => {
      for (const item of items) item.classList.toggle('active', visible[active] === item)
    }
    const applyFilter = (): void => {
      const query = search.value.trim().toLowerCase()
      visible = items.filter((item) => {
        const value = item.dataset.value ?? ''
        const match = query === '' || value.toLowerCase().includes(query)
        item.hidden = !match
        return match
      })
      const selected = visible.findIndex((item) => item.dataset.value === this.languageName)
      active = selected >= 0 ? selected : 0
      renderActive()
    }
    const move = (step: 1 | -1): void => {
      if (visible.length === 0) return
      active = (active + step + visible.length) % visible.length
      renderActive()
      visible[active]?.scrollIntoView?.({ block: 'nearest' })
    }
    const close = (): void => {
      offDismiss?.()
      offDismiss = null
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
      menu.remove()
      if (activeLanguageMenu === controller) activeLanguageMenu = null
      if (trigger.isConnected) trigger.setAttribute('aria-expanded', 'false')
    }
    const onScroll = (event: Event): void => {
      const target = event.target
      if (target instanceof Node && menu.contains(target)) return
      close()
    }
    const onResize = (): void => {
      close()
    }
    const handleKey = (event: KeyboardEvent): boolean => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        controller.close()
        return true
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        event.stopPropagation()
        move(1)
        return true
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        event.stopPropagation()
        move(-1)
        return true
      }
      if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault()
        event.stopPropagation()
        if (visible.length > 0) {
          active = event.key === 'Home' ? 0 : visible.length - 1
          renderActive()
        }
        return true
      }
      if (event.key === 'Enter' || (event.key === ' ' && event.target !== search)) {
        if (event.target === search && visible.length === 0) return false
        event.preventDefault()
        event.stopPropagation()
        const item = visible[active] ?? visible[0]
        if (item?.dataset.value) this.pickLanguage(item.dataset.value)
        return true
      }
      return false
    }
    const controller: LanguageMenuController = { owner: this, menu, handleKey, close }
    let offDismiss: (() => void) | null = null
    menu.addEventListener('keydown', (event) => {
      handleKey(event)
    })

    search.addEventListener('input', applyFilter)

    const rect = trigger.getBoundingClientRect()
    const height = menu.offsetHeight
    const width = menu.offsetWidth
    const spaceBelow = rect.bottom + 2 + height <= window.innerHeight - 8
    const spaceAbove = rect.top - height - 2 >= 8
    const top = spaceBelow || !spaceAbove ? rect.bottom + 2 : Math.max(8, rect.top - height - 2)
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
    menu.style.position = 'fixed'
    menu.style.top = `${Math.round(top)}px`
    menu.style.left = `${Math.round(left)}px`
    trigger.setAttribute('aria-expanded', 'true')
    activeLanguageMenu = controller
    offDismiss = installPopoverDismiss(close, {
      inside: () => [trigger, menu],
      escape: true,
    })
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    search.focus()
    renderActive()
  }

  private pickLanguage(lang: string): void {
    if (this.editor.isEditable === false) {
      closeActiveLanguageMenu()
      return
    }
    closeActiveLanguageMenu()
    const suffix = this.meta ? ` ${this.meta}` : ''
    const next = lang === 'plaintext' && !this.meta ? null : `${lang}${suffix}`
    const current = (this.node.attrs.language ?? null) as string | null
    if (next === current) return
    const pos = this.getPos()
    if (typeof pos !== 'number') return
    const view = this.editor.view
    if (!view) return
    const tr = this.editor.state.tr.setNodeMarkup(pos, undefined, {
      ...this.node.attrs,
      language: next,
    })
    view.dispatch(tr)
  }

  // ── copy button ──

  private syncCopyButton(): void {
    const label = this.copied ? t('codeCopied') : t('codeCopy')
    if (this.copied) this.copyBtn.setAttribute('data-copied', 'true')
    else this.copyBtn.removeAttribute('data-copied')
    this.copyBtn.title = label
    this.copyBtn.setAttribute('aria-label', label)
    this.copyLabel.textContent = label
    const icon = this.copied ? createCheckIcon() : createCopyIcon()
    this.copyBtn.replaceChild(icon, this.copyIcon)
    this.copyIcon = icon
  }

  private copyCode(): void {
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard
    if (!clipboard || typeof clipboard.writeText !== 'function') return
    const text = this.node.textContent
    void clipboard
      .writeText(text)
      .then(() => {
        if (this.destroyed) return
        if (this.copyTimer !== null) window.clearTimeout(this.copyTimer)
        this.copied = true
        this.syncCopyButton()
        this.copyTimer = window.setTimeout(() => {
          this.copyTimer = null
          if (this.destroyed) return
          this.copied = false
          this.syncCopyButton()
        }, COPIED_FEEDBACK_MS)
      })
      .catch(() => {})
  }

  // ── folding ──

  private syncFoldCaret(): void {
    if (!this.isLong) return
    const inside = this.readCaretInside()
    const was = this.foldCaretInside
    this.foldCaretInside = inside
    if (inside && was !== true) {
      if (this.folded) {
        this.folded = false
        this.syncFoldUi()
      }
    } else if (!inside && was === true) {
      if (!this.userExpanded && !this.folded) {
        this.folded = true
        this.syncFoldUi()
      }
    }
  }

  private toggleFoldByUser(): void {
    if (!this.isLong) return
    if (this.folded) {
      this.folded = false
      this.userExpanded = true
    } else {
      this.folded = true
      this.userExpanded = false
    }
    this.syncFoldUi()
  }

  private expandFoldByUser(): void {
    if (!this.isLong || !this.folded) return
    this.folded = false
    this.userExpanded = true
    this.syncFoldUi()
  }

  private syncFoldUi(): void {
    const active = this.isLong
    this.dom.classList.toggle('md-codeblock-folded', active && this.folded)
    if (!active) {
      if (this.foldBtn) {
        this.foldBtn.remove()
        this.foldBtn = null
      }
      if (this.foldFooter) {
        this.foldFooter.remove()
        this.foldFooter = null
      }
      return
    }
    if (!this.foldBtn) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'md-codeblock-fold-btn'
      button.contentEditable = 'false'
      button.addEventListener('mousedown', (event) => event.preventDefault())
      button.addEventListener('click', (event) => {
        event.preventDefault()
        this.toggleFoldByUser()
      })
      this.bar.insertBefore(button, this.copyBtn)
      this.foldBtn = button
    }
    const foldLabel = this.folded ? t('codeLines', { n: this.lineCount }) : t('codeCollapse')
    this.foldBtn.textContent = foldLabel
    this.foldBtn.title = foldLabel
    this.foldBtn.setAttribute('aria-label', foldLabel)
    if (this.folded) {
      if (!this.foldFooter) {
        const footer = document.createElement('button')
        footer.type = 'button'
        footer.className = 'md-codeblock-fold-footer'
        footer.contentEditable = 'false'
        footer.addEventListener('click', (event) => {
          event.preventDefault()
          this.expandFoldByUser()
        })
        this.dom.appendChild(footer)
        this.foldFooter = footer
      }
      const expandLabel = t('codeExpand', { n: this.lineCount })
      this.foldFooter.textContent = expandLabel
      this.foldFooter.setAttribute('aria-label', expandLabel)
      this.foldFooter.title = expandLabel
    } else if (this.foldFooter) {
      this.foldFooter.remove()
      this.foldFooter = null
    }
  }

  // ── diagrams ──

  private currentDiagram(): DiagramResult | null {
    if (!this.diagramLang || !this.source.trim()) return null
    const rendered = this.rendered
    if (rendered && rendered.language === this.diagramLang && rendered.source === this.source) {
      return rendered.result
    }
    // keep showing the previous picture for the same language while a source
    // edit debounces, matching the old node view's no-flash behavior
    if (rendered && rendered.language === this.diagramLang) return rendered.result
    return null
  }

  private initDiagram(): void {
    if (this.diagramLang) liveDiagramViews.add(this)
    if (!this.diagramLang || !this.source.trim()) {
      this.rendered = null
      this.diagramPending = false
      this.unobserveDiagram()
      this.syncDiagramDom()
      return
    }
    const cached = getCachedDiagram(this.diagramLang, this.source)
    this.diagramIntersected = !hasIntersectionObserver()
    if (cached) {
      this.rendered = { language: this.diagramLang, source: this.source, result: cached }
      this.diagramPending = false
      this.unobserveDiagram()
      this.syncDiagramDom()
      return
    }
    if (!this.diagramIntersected) {
      this.diagramPending = true
      observeForIntersection(this)
      this.syncDiagramDom()
      return
    }
    this.diagramPending = false
    this.syncDiagramDom()
    const delay =
      this.rendered && this.rendered.language === this.diagramLang ? RERENDER_DEBOUNCE_MS : 0
    this.ensureRenderJob(this.diagramLang, this.source, delay)
  }

  private updateDiagramOnNodeChange(
    previousLang: DiagramLanguage | null,
    previousSource: string,
  ): void {
    const previousWasDiagram = previousLang !== null
    if (this.diagramLang) liveDiagramViews.add(this)
    else liveDiagramViews.delete(this)

    if (this.diagramLang === null) {
      if (previousWasDiagram || this.rendered) {
        this.cancelRenderJob()
        this.diagramGeneration++
        this.unobserveDiagram()
        this.diagramPending = false
        this.rendered = null
        this.syncDiagramDom()
      }
      return
    }
    if (this.diagramLang !== previousLang) {
      this.cancelRenderJob()
      this.diagramGeneration++
      this.unobserveDiagram()
      if (!previousWasDiagram) this.diagramIntersected = !hasIntersectionObserver()
      this.diagramPending = false
      if (this.source.trim() === '') {
        this.rendered = null
        this.syncDiagramDom()
        return
      }
      const cached = getCachedDiagram(this.diagramLang, this.source)
      if (cached) {
        this.rendered = { language: this.diagramLang, source: this.source, result: cached }
        this.syncDiagramDom()
        return
      }
      if (!this.diagramIntersected) {
        this.diagramPending = true
        observeForIntersection(this)
        this.syncDiagramDom()
        return
      }
      this.diagramPending = false
      this.syncDiagramDom()
      const delay =
        this.rendered && this.rendered.language === this.diagramLang ? RERENDER_DEBOUNCE_MS : 0
      this.ensureRenderJob(this.diagramLang, this.source, delay)
      return
    }
    if (this.source === previousSource) {
      this.syncDiagramDom()
      return
    }
    // same language, source edited
    this.cancelRenderJob()
    this.diagramGeneration++
    if (this.source.trim() === '') {
      this.unobserveDiagram()
      this.diagramPending = false
      this.rendered = null
      this.syncDiagramDom()
      return
    }
    const cached = getCachedDiagram(this.diagramLang, this.source)
    if (cached) {
      this.unobserveDiagram()
      this.diagramPending = false
      this.rendered = { language: this.diagramLang, source: this.source, result: cached }
      this.syncDiagramDom()
      return
    }
    if (!this.diagramIntersected && hasIntersectionObserver()) {
      this.diagramPending = true
      observeForIntersection(this)
      this.syncDiagramDom()
      return
    }
    this.diagramPending = false
    this.syncDiagramDom()
    const delay =
      this.rendered && this.rendered.language === this.diagramLang ? RERENDER_DEBOUNCE_MS : 0
    this.ensureRenderJob(this.diagramLang, this.source, delay)
  }

  private unobserveDiagram(): void {
    unobserveIntersection(this)
  }

  private cancelRenderJob(): void {
    const job = this.renderJob
    if (!job) return
    this.renderJob = null
    if (job.timer !== null) window.clearTimeout(job.timer)
    job.resolve()
  }

  private ensureRenderJob(lang: DiagramLanguage, source: string, delay: number): void {
    const key = `${lang}\u0000${source}`
    if (this.renderJob?.key === key) return
    this.cancelRenderJob()
    const token = ++this.diagramGeneration
    let resolveJob!: () => void
    const promise = new Promise<void>((resolve) => {
      resolveJob = resolve
    })
    const job: DiagramRenderJob = {
      key,
      lang,
      source,
      promise,
      resolve: resolveJob,
      start: () => {},
      timer: null,
      started: false,
    }
    job.start = () => {
      if (job.started) return
      job.started = true
      job.timer = null
      void renderDiagram(lang, source).then((result) => {
        if (
          !this.destroyed &&
          token === this.diagramGeneration &&
          this.diagramLang === lang &&
          this.source === source
        ) {
          this.rendered = { language: lang, source, result }
          this.diagramPending = false
          this.syncDiagramDom()
        }
        if (this.renderJob === job) this.renderJob = null
        job.resolve()
      })
    }
    this.renderJob = job
    if (delay > 0) job.timer = window.setTimeout(job.start, delay)
    else job.start()
  }

  onDiagramIntersect(): void {
    if (this.destroyed || !this.diagramLang || !this.source.trim()) return
    this.diagramIntersected = true
    this.unobserveDiagram()
    if (!this.diagramPending) return
    this.diagramPending = false
    const cached = getCachedDiagram(this.diagramLang, this.source)
    if (cached) {
      this.cancelRenderJob()
      this.diagramGeneration++
      this.rendered = { language: this.diagramLang, source: this.source, result: cached }
      this.syncDiagramDom()
      return
    }
    this.syncDiagramDom()
    const delay =
      this.rendered && this.rendered.language === this.diagramLang ? RERENDER_DEBOUNCE_MS : 0
    this.ensureRenderJob(this.diagramLang, this.source, delay)
  }

  needsDiagramForceRender(editorRoot: HTMLElement): boolean {
    if (this.destroyed || !this.diagramLang || !this.source.trim()) return false
    if (!editorRoot.contains(this.dom)) return false
    const rendered = this.rendered
    if (rendered && rendered.language === this.diagramLang && rendered.source === this.source) {
      return false
    }
    return true
  }

  async forceRenderDiagram(): Promise<void> {
    if (this.destroyed || !this.diagramLang || !this.source.trim()) return
    const lang = this.diagramLang
    const source = this.source
    const cached = getCachedDiagram(lang, source)
    if (cached) {
      this.cancelRenderJob()
      this.diagramGeneration++
      this.rendered = { language: lang, source, result: cached }
      this.diagramPending = false
      this.unobserveDiagram()
      this.syncDiagramDom()
      return
    }
    const key = `${lang}\u0000${source}`
    this.diagramIntersected = true
    this.unobserveDiagram()
    this.diagramPending = false
    this.syncDiagramDom()
    if (this.renderJob?.key === key) {
      if (!this.renderJob.started && this.renderJob.timer !== null) {
        window.clearTimeout(this.renderJob.timer)
        this.renderJob.timer = null
        this.renderJob.start()
      }
      await this.renderJob.promise
      return
    }
    this.ensureRenderJob(lang, source, 0)
    const job = this.renderJob
    if (job) await job.promise
  }

  private syncDiagramDom(): void {
    const diagram = this.currentDiagram()
    const hasPicture = diagram?.ok === true
    this.dom.classList.toggle('md-diagram', this.diagramLang !== null)
    this.dom.classList.toggle(
      'md-diagram-collapsed',
      hasPicture && !(this.editable && this.diagramCaretInside),
    )
    this.dom.classList.toggle('md-diagram-pending', this.diagramPending)
    if (hasPicture) this.dom.setAttribute('data-diagram', 'rendered')
    else this.dom.removeAttribute('data-diagram')

    if (hasPicture) {
      if (!this.previewEl) {
        const preview = document.createElement('div')
        preview.className = 'md-diagram-preview'
        preview.contentEditable = 'false'
        preview.addEventListener('click', this.onPreviewClick)
        preview.addEventListener('keydown', this.onPreviewKeyDown)
        const stage = document.createElement('div')
        stage.className = 'md-diagram-stage'
        preview.appendChild(stage)
        if (this.foldFooter) this.dom.insertBefore(preview, this.foldFooter)
        else this.dom.appendChild(preview)
        this.previewEl = preview
        this.previewStageEl = stage
      }
      if (this.previewSvg !== diagram.svg && this.previewStageEl) {
        this.previewStageEl.innerHTML = diagram.svg
        this.previewSvg = diagram.svg
      }
      this.previewEl.setAttribute('role', 'button')
      this.previewEl.setAttribute('tabindex', '0')
      this.previewEl.setAttribute('aria-label', t('diagramInspect'))
      this.syncDiagramControls(true)
      this.syncDiagramZoomUi()
    } else {
      if (this.previewEl) {
        this.previewEl.removeEventListener('click', this.onPreviewClick)
        this.previewEl.removeEventListener('keydown', this.onPreviewKeyDown)
        this.previewEl.remove()
        this.previewEl = null
        this.previewStageEl = null
        this.previewSvg = ''
      }
      if (this.diagramLang === null) this.diagramZoom = 1
      this.dom.classList.remove('md-diagram-zoomed')
      this.syncDiagramControls(false)
    }

    const showError = diagram !== null && !diagram.ok && this.source.trim() !== ''
    if (showError) {
      if (!this.errorEl) {
        const error = document.createElement('div')
        error.className = 'md-diagram-error'
        error.contentEditable = 'false'
        this.dom.insertBefore(error, this.pre.nextSibling)
        this.errorEl = error
      }
      this.errorEl.textContent = `${t('mermaidError')}: ${diagram.error}`
    } else if (this.errorEl) {
      this.errorEl.remove()
      this.errorEl = null
    }
  }

  private readCaretInside(): boolean {
    try {
      const pos = this.getPos()
      if (typeof pos !== 'number' || !this.editor?.state) return false
      const current = this.editor.state.doc.nodeAt(pos)
      if (!current) return false
      const { from, to } = this.editor.state.selection
      return from >= pos && to <= pos + current.nodeSize
    } catch {
      return false
    }
  }

  private syncDiagramControls(show: boolean): void {
    if (!show) {
      if (this.diagramControlsEl) {
        this.diagramControlsEl.remove()
        this.diagramControlsEl = null
        this.diagramZoomOutBtn = null
        this.diagramZoomResetBtn = null
        this.diagramZoomInBtn = null
        this.diagramInspectBtn = null
        this.diagramEditBtn = null
      }
      return
    }
    if (!this.diagramControlsEl) {
      const group = document.createElement('div')
      group.className = 'md-diagram-actions'
      group.contentEditable = 'false'

      const zoomOut = document.createElement('button')
      zoomOut.type = 'button'
      zoomOut.className = 'md-diagram-btn md-diagram-zoom-out'
      zoomOut.appendChild(createZoomOutIcon())
      zoomOut.addEventListener('mousedown', (event) => event.preventDefault())
      zoomOut.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        this.setDiagramZoom(this.diagramZoom - DIAGRAM_ZOOM_STEP)
      })

      const zoomReset = document.createElement('button')
      zoomReset.type = 'button'
      zoomReset.className = 'md-diagram-btn md-diagram-zoom-value'
      zoomReset.addEventListener('mousedown', (event) => event.preventDefault())
      zoomReset.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        this.setDiagramZoom(1)
      })

      const zoomIn = document.createElement('button')
      zoomIn.type = 'button'
      zoomIn.className = 'md-diagram-btn md-diagram-zoom-in'
      zoomIn.appendChild(createZoomInIcon())
      zoomIn.addEventListener('mousedown', (event) => event.preventDefault())
      zoomIn.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        this.setDiagramZoom(this.diagramZoom + DIAGRAM_ZOOM_STEP)
      })

      const inspect = document.createElement('button')
      inspect.type = 'button'
      inspect.className = 'md-diagram-btn md-diagram-inspect-btn'
      inspect.appendChild(createExpandIcon())
      inspect.addEventListener('mousedown', (event) => event.preventDefault())
      inspect.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        this.openDiagramViewer()
      })

      const edit = document.createElement('button')
      edit.type = 'button'
      edit.className = 'md-diagram-btn md-diagram-edit-btn'
      edit.appendChild(createEditCodeIcon())
      edit.addEventListener('mousedown', (event) => event.preventDefault())
      edit.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        this.editSource()
      })

      group.append(zoomOut, zoomReset, zoomIn, inspect, edit)
      const anchor = this.foldBtn ?? this.copyBtn
      this.bar.insertBefore(group, anchor)
      this.diagramControlsEl = group
      this.diagramZoomOutBtn = zoomOut
      this.diagramZoomResetBtn = zoomReset
      this.diagramZoomInBtn = zoomIn
      this.diagramInspectBtn = inspect
      this.diagramEditBtn = edit
      this.syncDiagramControlLabels()
    }
    if (this.diagramEditBtn) {
      this.diagramEditBtn.hidden = !(this.editable && !this.diagramCaretInside)
    }
  }

  private syncDiagramControlLabels(): void {
    if (this.previewEl) this.previewEl.setAttribute('aria-label', t('diagramInspect'))
    if (this.diagramZoomOutBtn) {
      this.diagramZoomOutBtn.title = t('zoomOut')
      this.diagramZoomOutBtn.setAttribute('aria-label', t('zoomOut'))
    }
    if (this.diagramZoomResetBtn) {
      this.diagramZoomResetBtn.title = t('diagramResetZoom')
      this.diagramZoomResetBtn.setAttribute('aria-label', t('diagramResetZoom'))
    }
    if (this.diagramZoomInBtn) {
      this.diagramZoomInBtn.title = t('zoomIn')
      this.diagramZoomInBtn.setAttribute('aria-label', t('zoomIn'))
    }
    if (this.diagramInspectBtn) {
      this.diagramInspectBtn.title = t('diagramInspect')
      this.diagramInspectBtn.setAttribute('aria-label', t('diagramInspect'))
    }
    if (this.diagramEditBtn) {
      this.diagramEditBtn.title = t('diagramEditSource')
      this.diagramEditBtn.setAttribute('aria-label', t('diagramEditSource'))
    }
  }

  private setDiagramZoom(next: number): void {
    const rounded = Math.round(next * 100) / 100
    const clamped = Math.min(DIAGRAM_MAX_ZOOM, Math.max(DIAGRAM_MIN_ZOOM, rounded))
    if (clamped === this.diagramZoom) return
    this.diagramZoom = clamped
    this.syncDiagramZoomUi()
  }

  private syncDiagramZoomUi(): void {
    const zoomed = this.diagramZoom !== 1
    this.dom.classList.toggle('md-diagram-zoomed', zoomed)
    if (this.previewEl) this.previewEl.classList.toggle('md-diagram-zoomed', zoomed)
    if (this.previewStageEl) {
      this.previewStageEl.style.width = zoomed ? `${Math.round(this.diagramZoom * 100)}%` : ''
    }
    if (this.diagramZoomResetBtn) {
      this.diagramZoomResetBtn.textContent = `${Math.round(this.diagramZoom * 100)}%`
      this.diagramZoomResetBtn.classList.toggle('active', zoomed)
    }
    if (this.diagramZoomOutBtn)
      this.diagramZoomOutBtn.disabled = this.diagramZoom <= DIAGRAM_MIN_ZOOM
    if (this.diagramZoomInBtn) this.diagramZoomInBtn.disabled = this.diagramZoom >= DIAGRAM_MAX_ZOOM
  }

  private openDiagramViewer(): void {
    const diagram = this.currentDiagram()
    if (!diagram?.ok || !this.diagramLang) return
    const detail: DiagramInspectRequest = {
      language: this.diagramLang,
      svg: diagram.svg,
      source: this.source,
      editable: this.editable,
      onEditSource: this.editable ? () => this.editSource() : undefined,
    }
    window.dispatchEvent(new CustomEvent<DiagramInspectRequest>(VIEW_DIAGRAM_EVENT, { detail }))
  }

  private editSource(): void {
    if (this.destroyed || this.editor.isEditable === false) return
    const pos = this.getPos()
    if (typeof pos !== 'number') return
    const end = pos + this.node.nodeSize - 1
    this.editor.chain().focus().setTextSelection(end).run()
  }

  refreshLabels(): void {
    if (this.destroyed) return
    const label = this.copied ? t('codeCopied') : t('codeCopy')
    this.copyBtn.title = label
    this.copyBtn.setAttribute('aria-label', label)
    this.copyLabel.textContent = label
    const trigger = this.languageTrigger()
    trigger?.setAttribute('aria-label', t('codeLanguage'))
    this.syncDiagramControlLabels()
    if (this.foldBtn) {
      const foldLabel = this.folded ? t('codeLines', { n: this.lineCount }) : t('codeCollapse')
      this.foldBtn.textContent = foldLabel
      this.foldBtn.title = foldLabel
      this.foldBtn.setAttribute('aria-label', foldLabel)
    }
    if (this.foldFooter) {
      const expandLabel = t('codeExpand', { n: this.lineCount })
      this.foldFooter.textContent = expandLabel
      this.foldFooter.setAttribute('aria-label', expandLabel)
      this.foldFooter.title = expandLabel
    }
    const diagram = this.currentDiagram()
    if (this.errorEl && diagram && !diagram.ok) {
      this.errorEl.textContent = `${t('mermaidError')}: ${diagram.error}`
    }
  }
}

export interface CodeBlockNodeViewProps {
  readonly node: PmNode
  readonly editor: Editor
  readonly getPos: () => number | undefined
}

/** Tiptap NodeViewRenderer factory for the native code block node view. */
export function createCodeBlockNodeView(props: CodeBlockNodeViewProps): CodeBlockNodeView {
  return new CodeBlockNodeView(props.node, props.editor, props.getPos)
}
