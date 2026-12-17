import {
  captureMarkdownSource,
  roundTripMarkdownEnabled,
  serializeMarkdown,
  type MarkdownSourceSnapshot,
} from './markdown/roundtripSerializer'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, MouseEvent as ReactMouseEvent } from 'react'
import { ImageViewer, useAutoSavePref, IS_MAC_PLATFORM, isCommandKey } from '@genoffice/ui'
import {
  pollUntilReady,
  runHeadlessRendererExport,
} from '@genoffice/electron-utils/headless-export'
import { EditorContent, useEditor } from '@tiptap/react'
import { FindPanel, type FindFocusRequest, type FindPanelStrings } from '@genoffice/ui'
import { getText, getTextSerializersFromSchema } from '@tiptap/core'
import type { Editor } from '@tiptap/core'
import type { Node as PmNode, Schema } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { exportImages } from './export/imageExport'
import type { StringKey } from './i18n/locale'
import { countWords } from '../../../docs/src/renderer/word-count'
import { t as translate, useI18n } from './i18n/locale'
import {
  buildFrontmatterRaw,
  frontmatterInner,
  parseDocText,
  stripLegacyFencedDivs,
  type DocEnvelope,
} from './markdown/docText'
import { buildSourceMap, spliceMarkdown, type SourceMap } from './markdown/sourceSplice'
import { applySourceText } from './markdown/sourceView'
import { isSourceMode, textModeForPath, type TextMode } from '../shared/text-mode'
import { renameAction } from '../shared/rename-mode'
import { readSourceText, writeSourceText, type SourceTextFormat } from '../shared/source-text'
import { PlainTextEditor, type PlainTextEditorHandle } from './source/PlainTextEditor'
import { buildExtensions } from './editor/extensions'
import { tiptapFindTarget } from './editor/findTarget'
import { collectOutline, type OutlineItem } from './editor/outline'
import {
  focusReadScroller,
  headingElementAt,
  scrollHeadingElement,
  scrollHeadingIntoView,
} from './editorScroll'
import { clampSplitRatio, persistSplitRatio, readSplitRatio } from './splitView'
import { createScrollSync } from './splitScroll'
import { SplitResizer } from './components/SplitResizer'
import { buildSlashItems } from './editor/slashCommand'
import type { SlashController, SlashMenuState } from './editor/slashCommand'
import { linkFragmentPosition } from './editor/linkFollow'
import { wikiTargetOf } from './editor/wikilink'
import type { WikiSuggestController, WikiSuggestState } from './editor/wikiSuggest'
import { invalidateWikiHeads } from './editor/wikiSuggest'
import { dirOf, setImageBaseDir, VIEW_IMAGE_EVENT } from './editor/localImage'
import { Ribbon } from './components/Ribbon'
import { deriveAutoFileName } from './auto-file-name'
import type { MarkdownTheme } from '../shared/markdown-theme'
import { pageSizeInches, pageViewWidthPx, type MarkdownPageSize } from '../shared/markdown-page'
import { ImageHostDialog } from './components/ImageHostDialog'
import { OutlinePane } from './components/OutlinePane'
import { HeadingPalette } from './components/HeadingPalette'
import { SourcePane } from './components/SourcePane'
import { SlashMenu, type SlashMenuHandle } from './components/SlashMenu'
import { WikiSuggestMenu, type WikiSuggestMenuHandle } from './components/WikiSuggestMenu'
import { BacklinksPane } from './components/BacklinksPane'
import { TagsPane } from './components/TagsPane'
import { GraphView } from './components/GraphView'
import { ToastHost } from './components/toast'
import { showToast } from './components/toast-bus'
import { TableMenu } from './components/TableMenu'
import { FrontmatterPanel } from './components/FrontmatterPanel'
import { DOCX_MAX_IMAGE_PX, exportDocxBytes } from './export/docxExport'
import { decodeImageDataUrl, toDocxImage } from './export/exportImage'
import { buildPrintHtml } from './export/printHtml'
import { diagramSvgToPng, forceRenderAllDiagrams, renderDiagram } from './editor/diagrams'
import type { DiagramLanguage } from './editor/diagrams'
import type { ExportFormat, SaveMode } from '../shared/ipc'
import { uiOp } from './editor/ops'
import {
  VIEW_MODE_STORAGE_KEY,
  paneTransition,
  parseViewMode,
  selectMode,
  viewFlags,
  viewModeForShortcut,
  type ViewMode,
} from './viewMode'

type LoadStatus = 'loading' | 'ready' | 'error'
type SaveState = 'idle' | 'saving' | 'saved' | 'failed'

const MIN_ZOOM = 50
const MAX_ZOOM = 200
const ZOOM_STEP = 10
const SOURCE_APPLY_DEBOUNCE_MS = 150
const SPLIT_SYNC_DEBOUNCE_MS = 180
const LARGE_DOC_SPLIT_SYNC_DEBOUNCE_MS = 450
const LARGE_DOC_BLOCK_THRESHOLD = 250
const LARGE_DOC_SOURCE_MAP_DELAY_MS = 3000
const DOC_STATS_DEBOUNCE_MS = 120
const SOURCE_MAP_IDLE_MS = 1200
const SELECTION_STATS_DEBOUNCE_MS = 100
const SELECTION_STATS_CHAR_CAP = 200_000
const READING_WIDTH_STORAGE_KEY = 'mdapp.readingWidth'
const LINK_UNFOLLOWED_KEY = {
  unsaved: 'linkNeedsSave',
  fragment: 'linkFragmentMissing',
  missing: 'wikiLinkUnresolved',
  refused: 'linkNotOpened',
} as const

const EMPTY_ENVELOPE: DocEnvelope = {
  frontmatter: '',
  body: '',
  eol: '\n',
  trailingNewline: true,
  bom: false,
}

type ReadingWidth = 'comfortable' | 'wide' | 'full'
type SourceMapIdleHandle =
  { kind: 'idle'; id: number } | { kind: 'timeout'; id: ReturnType<typeof setTimeout> }

const READING_WIDTH_ORDER: readonly ReadingWidth[] = ['comfortable', 'wide', 'full']
/** CSS width for each preset; null keeps the stylesheet default for comfortable. */
const READING_WIDTH_CSS: Record<ReadingWidth, string | null> = {
  comfortable: null,
  wide: '1040px',
  full: '100%',
}
const READING_WIDTH_LABEL: Record<ReadingWidth, StringKey> = {
  comfortable: 'readingWidthComfortable',
  wide: 'readingWidthWide',
  full: 'readingWidthFull',
}

function readReadingWidth(): ReadingWidth {
  const stored = localStorage.getItem(READING_WIDTH_STORAGE_KEY)
  return stored === 'wide' || stored === 'full' ? stored : 'comfortable'
}

/** Count Unicode code points without allocating an intermediate array. */
function countCodePoints(text: string): number {
  let count = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) i++
    }
    count++
  }
  return count
}

export function statsOf(text: string): { words: number; chars: number } {
  return { words: countWords(text), chars: countCodePoints(text) }
}

const BLOCK_STATS = new WeakMap<PmNode, { words: number; chars: number }>()
const TEXT_SERIALIZER_CACHE = new WeakMap<Schema, ReturnType<typeof getTextSerializersFromSchema>>()
const BLOCK_SEPARATOR = '\n\n'

function textSerializersFor(schema: Schema): ReturnType<typeof getTextSerializersFromSchema> {
  let serializers = TEXT_SERIALIZER_CACHE.get(schema)
  if (!serializers) {
    serializers = getTextSerializersFromSchema(schema)
    TEXT_SERIALIZER_CACHE.set(schema, serializers)
  }
  return serializers
}

/**
 * Incremental document statistics: untouched top-level blocks hit the WeakMap.
 * Each block's text comes from Tiptap's `getText`, and the separator count
 * mirrors `getTextBetween` — a later top-level block adds one before itself,
 * and a container's first direct block adds one because its document position
 * is already past the document start.
 */
export function statsOfDoc(doc: PmNode, schema: Schema): { words: number; chars: number } {
  const textSerializers = textSerializersFor(schema)
  let words = 0
  let chars = 0
  let childPos = 0
  for (let i = 0; i < doc.childCount; i++) {
    const child = doc.child(i)
    const pos = childPos
    childPos += child.nodeSize
    const serializer = textSerializers[child.type.name]
    if (serializer) {
      if (child.isBlock && pos > 0) chars += BLOCK_SEPARATOR.length
      const text = serializer({
        node: child,
        pos,
        parent: doc,
        index: i,
        range: { from: 0, to: doc.content.size },
      })
      const block = statsOf(text)
      words += block.words
      chars += block.chars
      continue
    }
    let block = BLOCK_STATS.get(child)
    if (!block) {
      const text = getText(child, { blockSeparator: BLOCK_SEPARATOR, textSerializers })
      block = statsOf(text)
      BLOCK_STATS.set(child, block)
    }
    words += block.words
    chars += block.chars
    let separators = 0
    if (child.isBlock && pos > 0) separators += 1
    if (child.firstChild?.isBlock) separators += 1
    chars += separators * BLOCK_SEPARATOR.length
  }
  return { words, chars }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

function imageSourcesFromEditor(editor: Editor): string[] {
  const sources: string[] = []
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'image' && typeof node.attrs.src === 'string') {
      sources.push(node.attrs.src)
    }
  })
  return sources
}

function applyImageRewrites(
  editor: Editor,
  rewrites: ReadonlyArray<{ from: string; to: string }>,
): void {
  const bySource = new Map(rewrites.map(({ from, to }) => [from, to]))
  if (bySource.size === 0) return
  let transaction = editor.state.tr
  let changed = false
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name !== 'image') return
    const replacement = bySource.get(String(node.attrs.src ?? ''))
    if (!replacement || replacement === node.attrs.src) return
    transaction = transaction.setNodeMarkup(pos, undefined, { ...node.attrs, src: replacement })
    changed = true
  })
  if (!changed) return
  transaction.setMeta('addToHistory', false).setMeta('uiOnly', true)
  editor.view.dispatch(transaction)
}

/** Measure a document image via the DOM (the editor already displays it) */
export { deriveAutoFileName } from './auto-file-name'

const MemoEditorContent = memo(EditorContent)

export default function App() {
  const { lang, t } = useI18n()
  const [status, setStatus] = useState<LoadStatus>('loading')
  const [filePath, setFilePath] = useState<string | null>(null)
  // a .txt/.json has no block document behind it: it is edited as source so
  // that saving cannot reinterpret it as markdown
  const [textMode, setTextMode] = useState<TextMode>('markdown')
  const sourceRef = useRef<PlainTextEditorHandle | null>(null)
  const sourceTextRef = useRef('')
  const sourceFormatRef = useRef<SourceTextFormat>({ bom: false, eol: '\n', trailingNewline: true })
  const sourceMode = isSourceMode(textMode)
  // bumped on every CodeMirror doc change so the ribbon's undo/redo state re-renders
  const [sourceRev, setSourceRev] = useState(0)

  const [dirty, setDirty] = useState(false)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const exportingImagesRef = useRef(false)
  const [imageExportStatus, setImageExportStatus] = useState<{
    key: StringKey
    params?: Record<string, string | number>
  } | null>(null)
  const [slashState, setSlashState] = useState<SlashMenuState | null>(null)
  const [wikiSuggestState, setWikiSuggestState] = useState<WikiSuggestState | null>(null)
  const [fmOpen, setFmOpen] = useState(false)
  const [fmText, setFmText] = useState('')
  const [autoSave, setAutoSave] = useAutoSavePref('mdapp.autoSave', window.markdownApi)
  const [showFind, setShowFind] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const paletteOpenRef = useRef(false)
  paletteOpenRef.current = paletteOpen
  const [findFocus, setFindFocus] = useState<FindFocusRequest>({ field: 'find', nonce: 0 })
  const [outlineOpen, setOutlineOpen] = useState(false)
  const [outlineWidth, setOutlineWidth] = useState(
    () => Number(localStorage.getItem('mdapp.outlineWidth')) || undefined,
  )
  const [largeDoc, setLargeDoc] = useState(false)
  const [splitRatio, setSplitRatio] = useState(() => readSplitRatio())
  const [backlinksOpen, setBacklinksOpen] = useState(false)
  const [tagsOpen, setTagsOpen] = useState(false)
  const [graphOpen, setGraphOpen] = useState(false)
  const [sourceViewOpen, setSourceViewOpen] = useState(false)
  // Rich / Split / Read; the source view above toggles on top of it
  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    parseViewMode(localStorage.getItem(VIEW_MODE_STORAGE_KEY)),
  )
  const viewModeRef = useRef(viewMode)
  viewModeRef.current = viewMode
  const view = viewFlags({ mode: viewMode, source: sourceViewOpen })
  const readOnly = !view.editable
  const splitActive = !sourceViewOpen && viewMode === 'split'
  const [editorEditable, setEditorEditable] = useState(true)
  const [sourceText, setSourceText] = useState('')
  const sourceViewOpenRef = useRef(false)
  // the raw pane is on screen: the source view, or the left half of Split
  const paneVisibleRef = useRef(false)
  const pendingSourceRef = useRef<string | null>(null)
  const sourceComposingRef = useRef(false)
  const sourceFocusCaretRef = useRef<{ start: number; end: number; value: string } | null>(null)
  const sourceApplyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const splitSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastSyncedRef = useRef<{ doc: PmNode; fm: string } | null>(null)
  const syncSourceFromEditorRef = useRef<() => void>(() => {})
  const [spellcheck, setSpellcheck] = useState(
    () => localStorage.getItem('mdapp.spellcheck') !== '0',
  )
  // paper theme (markdown-themes.css scopes the palette on data-markdown-theme)
  const [mdTheme, setMdTheme] = useState<MarkdownTheme>('default')
  useEffect(() => {
    window.markdownApi
      .getMarkdownTheme?.()
      .then(setMdTheme)
      .catch(() => {})
  }, [])
  const pickMarkdownTheme = (theme: MarkdownTheme): void => {
    setMdTheme(theme)
    // the boot path sets this once; live picks re-scope it here
    if (theme === 'default') document.documentElement.removeAttribute('data-markdown-theme')
    else document.documentElement.setAttribute('data-markdown-theme', theme)
    window.markdownApi.setMarkdownTheme(theme).catch(() => {})
  }
  // page geometry (genoffice#2950): the view shows the picked sheet, the PDF exports on it
  const [mdPageSize, setMdPageSize] = useState<MarkdownPageSize>('auto')
  useEffect(() => {
    window.markdownApi
      .getMarkdownPageSize?.()
      .then(setMdPageSize)
      .catch(() => {})
  }, [])
  const pickMarkdownPageSize = (size: MarkdownPageSize): void => {
    setMdPageSize(size)
    window.markdownApi.setMarkdownPageSize(size).catch(() => {})
  }
  const mdPageWidthPx = pageViewWidthPx(mdPageSize)
  const [readingWidth, setReadingWidth] = useState<ReadingWidth>(() => readReadingWidth())
  const [viewImage, setViewImage] = useState<string | null>(null)
  useEffect(() => {
    const onEvent = (e: Event) => setViewImage((e as CustomEvent<{ src: string }>).detail.src)
    window.addEventListener(VIEW_IMAGE_EVENT, onEvent)
    const off = window.markdownApi.onViewImage((src) => setViewImage(src))
    return () => {
      window.removeEventListener(VIEW_IMAGE_EVENT, onEvent)
      off()
    }
  }, [])
  const [outlineItems, setOutlineItems] = useState<OutlineItem[]>([])
  const [zoom, setZoom] = useState(100)

  const statusRef = useRef<LoadStatus>('loading')
  const textModeRef = useRef<TextMode>('markdown')
  textModeRef.current = textMode
  const dirtyRef = useRef(false)
  const savingRef = useRef(false)
  const [roundTripEnabled] = useState(roundTripMarkdownEnabled)
  const originalSourceRef = useRef<MarkdownSourceSnapshot | undefined>(undefined)
  const envelopeRef = useRef<DocEnvelope>(EMPTY_ENVELOPE)
  const editorRef = useRef<Editor | null>(null)
  // blocks of the text on disk paired with the editor's nodes; null until a
  // file is loaded or saved, and whenever the pairing could not be established
  const sourceMapRef = useRef<SourceMap | null>(null)
  const pendingSourceMapRef = useRef<{ doc: PmNode; body: string } | null>(null)
  const sourceMapIdleRef = useRef<SourceMapIdleHandle | null>(null)

  const cancelSourceMapIdle = useCallback(() => {
    const handle = sourceMapIdleRef.current
    if (!handle) return
    sourceMapIdleRef.current = null
    if (handle.kind === 'idle') window.cancelIdleCallback(handle.id)
    else clearTimeout(handle.id)
  }, [])

  /** Resolve the lazily scheduled source map before any lossless splice read. */
  const materializeSourceMap = useCallback(
    (current: Editor): SourceMap | null => {
      const pending = pendingSourceMapRef.current
      if (!pending) return sourceMapRef.current
      pendingSourceMapRef.current = null
      cancelSourceMapIdle()
      sourceMapRef.current = buildSourceMap(current, pending.doc, pending.body)
      lastSyncedRef.current = null
      return sourceMapRef.current
    },
    [cancelSourceMapIdle],
  )

  /** Queue the idle source-map build; large docs wait longer so typing stays smooth. */
  const scheduleSourceMapIdle = useCallback(() => {
    cancelSourceMapIdle()
    const materialize = () => {
      sourceMapIdleRef.current = null
      const pending = pendingSourceMapRef.current
      const current = editorRef.current
      if (!pending || !current || statusRef.current !== 'ready') return
      pendingSourceMapRef.current = null
      sourceMapRef.current = buildSourceMap(current, pending.doc, pending.body)
    }
    const startIdle = () => {
      if (typeof window.requestIdleCallback === 'function') {
        const id = window.requestIdleCallback(materialize, { timeout: SOURCE_MAP_IDLE_MS })
        sourceMapIdleRef.current = { kind: 'idle', id }
      } else {
        const id = setTimeout(materialize, SOURCE_MAP_IDLE_MS)
        sourceMapIdleRef.current = { kind: 'timeout', id }
      }
    }
    const pending = pendingSourceMapRef.current
    if (pending && pending.doc.childCount > LARGE_DOC_BLOCK_THRESHOLD) {
      const id = setTimeout(() => {
        sourceMapIdleRef.current = null
        startIdle()
      }, LARGE_DOC_SOURCE_MAP_DELAY_MS)
      sourceMapIdleRef.current = { kind: 'timeout', id }
    } else {
      startIdle()
    }
  }, [cancelSourceMapIdle])

  /** Defer the lexer-heavy source map build so opening and saving return immediately. */
  const scheduleSourceMap = useCallback(
    (doc: PmNode, body: string) => {
      cancelSourceMapIdle()
      sourceMapRef.current = null
      pendingSourceMapRef.current = { doc, body }
      lastSyncedRef.current = null
      scheduleSourceMapIdle()
    },
    [cancelSourceMapIdle, scheduleSourceMapIdle],
  )

  /** Restart the large-doc idle delay whenever the user edits so typing keeps priority. */
  const deferPendingLargeDocSourceMap = useCallback(() => {
    const pending = pendingSourceMapRef.current
    if (!pending || pending.doc.childCount <= LARGE_DOC_BLOCK_THRESHOLD) return
    scheduleSourceMapIdle()
  }, [scheduleSourceMapIdle])

  /** the body a save writes: unchanged blocks verbatim from disk, edited runs re-serialized */
  const bodyMarkdown = (current: Editor): string => {
    const map = materializeSourceMap(current)
    return map ? spliceMarkdown(current, current.state.doc, map) : current.getMarkdown()
  }
  const filePathRef = useRef<string | null>(null)
  /** text last read from or written to disk; a watcher tick that reads the same text is a touch, not an edit */
  const diskTextRef = useRef<string | null>(null)
  const overwriteRef = useRef(false)
  const [diskNotice, setDiskNoticeState] = useState<'changed' | 'conflict' | null>(null)
  const diskNoticeRef = useRef<'changed' | 'conflict' | null>(null)
  const setDiskNotice = (next: 'changed' | 'conflict' | null) => {
    diskNoticeRef.current = next
    setDiskNoticeState(next)
  }
  const slashMenuRef = useRef<SlashMenuHandle>(null)
  const wikiSuggestMenuRef = useRef<WikiSuggestMenuHandle>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const pendingJumpPosRef = useRef<number | null>(null)
  const progressBarRef = useRef<HTMLDivElement>(null)
  const splitBodyRef = useRef<HTMLDivElement>(null)
  const sourceTextareaRef = useRef<HTMLTextAreaElement>(null)
  const splitDraggingRef = useRef(false)
  const splitActiveRef = useRef(false)
  splitActiveRef.current = splitActive
  const largeDocRef = useRef(false)
  const scrollSyncRef = useRef<ReturnType<typeof createScrollSync> | null>(null)
  if (!scrollSyncRef.current) {
    scrollSyncRef.current = createScrollSync({
      isPaused: () =>
        splitDraggingRef.current || pendingSourceRef.current !== null || !splitActiveRef.current,
    })
  }

  const zoomOut = useCallback(
    () => setZoom((value) => Math.max(MIN_ZOOM, Math.round(value) - ZOOM_STEP)),
    [],
  )
  const cycleReadingWidth = useCallback(() => {
    setReadingWidth((previous) => {
      const next =
        READING_WIDTH_ORDER[
          (READING_WIDTH_ORDER.indexOf(previous) + 1) % READING_WIDTH_ORDER.length
        ]!
      localStorage.setItem(READING_WIDTH_STORAGE_KEY, next)
      return next
    })
  }, [])
  const zoomIn = useCallback(
    () => setZoom((value) => Math.min(MAX_ZOOM, Math.round(value) + ZOOM_STEP)),
    [],
  )
  const updateSplitRatio = useCallback((ratio: number) => {
    const next = clampSplitRatio(ratio)
    setSplitRatio(next)
    persistSplitRatio(next)
  }, [])
  const onSplitDragChange = useCallback((dragging: boolean) => {
    splitDraggingRef.current = dragging
  }, [])
  const onCanvasScroll = useCallback(() => {
    scrollSyncRef.current?.fromCanvas(scrollRef.current, sourceTextareaRef.current)
  }, [])
  const onSourceScroll = useCallback((element: HTMLTextAreaElement) => {
    scrollSyncRef.current?.fromSource(element, scrollRef.current)
  }, [])
  const onEditorMouseDown = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if (!readOnly) return
      focusReadScroller(event.currentTarget, event.target)
    },
    [readOnly],
  )

  const markDirty = useCallback(() => {
    if (statusRef.current !== 'ready' || dirtyRef.current) return
    dirtyRef.current = true
    setDirty(true)
    setSaveState('idle')
    window.markdownApi.setDirty(true)
  }, [])

  const [imageHostOpen, setImageHostOpen] = useState(false)

  const insertImage = useCallback(() => {
    void (async () => {
      const relPath = await window.markdownApi.pickImage()
      const current = editorRef.current
      if (relPath && current) uiOp(current, { op: 'insertImage', after: 'selection', src: relPath })
    })()
  }, [])

  /**
   * Land on the heading a wiki link pointed at. The fragment waited in main
   * for this path — the shell activates an open tab without waking anything —
   * so it is taken here, once the note is actually on screen.
   */
  const jumpToWikiFragment = useCallback((path: string): void => {
    const current = editorRef.current
    if (!current) return
    // The browser test harness stubs markdownApi without the Electron-only
    // wiki channels; a missing API here means nothing to jump to, not a
    // failed load.
    if (typeof window.markdownApi.takeWikiFragment !== 'function') return
    void window.markdownApi.takeWikiFragment(path).then((fragment) => {
      if (!fragment || filePathRef.current !== path) return
      const pos = linkFragmentPosition(current.state.doc, fragment)
      if (pos === null) return
      const selection = TextSelection.near(current.state.doc.resolve(pos))
      current.view.dispatch(current.state.tr.setSelection(selection).scrollIntoView())
      current.view.focus()
    })
  }, [])

  /**
   * Close an unresolved `[[link]]` the Obsidian way: create the note it names
   * and open it. Main decides where the file lands (beside this document, or
   * under the vault root when the target carries a directory) and never
   * overwrites; the answer carries the `#fragment`, so opening rides the same
   * path every resolved link takes and no document text has to change.
   */
  const createWikiNoteAndOpen = useCallback(
    (target: string): void => {
      // The browser test harness stubs markdownApi without the Electron-only
      // wiki channels; a missing API leaves the link as written.
      if (typeof window.markdownApi.createWikiNote !== 'function') return
      void window.markdownApi.createWikiNote({ target }).then((result) => {
        if (!result.ok) {
          showToast(translate('wikiLinkUnresolved', { target }), 'error')
          return
        }
        void window.markdownApi.rememberWikiFragment(result.path, result.fragment)
        void window.markdownApi.openSourcePath(result.path)
        // a link into the note already on screen opens no tab; jump here
        if (filePathRef.current === result.path) jumpToWikiFragment(result.path)
      })
    },
    [jumpToWikiFragment],
  )

  const extensions = useMemo(() => {
    const controller: SlashController = {
      onOpen: setSlashState,
      onUpdate: setSlashState,
      onKeyDown: (event) => slashMenuRef.current?.handleKey(event) ?? false,
      onClose: () => setSlashState(null),
    }
    const wikiSuggestController: WikiSuggestController = {
      onOpen: setWikiSuggestState,
      onUpdate: setWikiSuggestState,
      onKeyDown: (event) => wikiSuggestMenuRef.current?.handleKey(event) ?? false,
      onClose: () => setWikiSuggestState(null),
    }
    return buildExtensions({
      slashController: controller,
      slashItems: () =>
        buildSlashItems({ insertImage: filePathRef.current ? insertImage : undefined }),
      wikiSuggestController,
      wikiLink: {
        getDocumentPath: () => filePathRef.current ?? '',
        onOpen: (path, fragment) => {
          void window.markdownApi.rememberWikiFragment(path, fragment)
          const opening = window.markdownApi.openSourcePath(path)
          // a link into the note already on screen opens no tab; jump here
          if (filePathRef.current === path) jumpToWikiFragment(path)
          return opening
        },
        // the module-level `t`, not the hook's: this memo holds the closure for
        // the life of the editor, and the hook's `t` is a new function each render
        onUnresolved: (target, embed) => {
          // an embed of a missing file usually names a picture, which an empty
          // note cannot stand in for; only a link creates its note
          if (embed) {
            showToast(translate('wikiLinkUnresolved', { target }), 'error')
            return
          }
          createWikiNoteAndOpen(wikiTargetOf(target))
        },
      },
      onLinkUnfollowed: (reason, href) =>
        showToast(translate(LINK_UNFOLLOWED_KEY[reason], { href, target: href }), 'error'),
      blockLink: {
        getDocumentPath: () => filePathRef.current ?? '',
        onCopied: (link) => showToast(translate('blockLinkCopied', { link })),
        onNothing: () => showToast(translate('blockLinkNone'), 'error'),
      },
    })
  }, [createWikiNoteAndOpen, insertImage, jumpToWikiFragment])

  // status-bar text statistics: Word's CJK counting rule (asian chars count
  // one by one, non-asian words by whitespace) shared with the docs status bar
  const [docStats, setDocStats] = useState<{ words: number; chars: number } | null>(null)
  const docStatsRef = useRef<{ words: number; chars: number } | null>(null)
  const outlineRef = useRef<OutlineItem[]>([])
  const docStatsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const selectionStatsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [selectionStats, setSelectionStats] = useState<{
    words: number
    chars: number
  } | null>(null)

  const applyOutline = useCallback((items: OutlineItem[]) => {
    const previous = outlineRef.current
    if (
      previous.length === items.length &&
      previous.every(
        (item, index) =>
          item.level === items[index]!.level &&
          item.text === items[index]!.text &&
          item.pos === items[index]!.pos,
      )
    ) {
      return
    }
    outlineRef.current = items
    setOutlineItems(items)
  }, [])

  const applyDocStats = useCallback((next: { words: number; chars: number }) => {
    const previous = docStatsRef.current
    if (previous && previous.words === next.words && previous.chars === next.chars) return
    docStatsRef.current = next
    setDocStats(next)
  }, [])

  const scheduleSplitSync = useCallback(() => {
    if (!paneVisibleRef.current || pendingSourceRef.current !== null) return
    if (splitSyncTimerRef.current) clearTimeout(splitSyncTimerRef.current)
    const delay = largeDocRef.current ? LARGE_DOC_SPLIT_SYNC_DEBOUNCE_MS : SPLIT_SYNC_DEBOUNCE_MS
    splitSyncTimerRef.current = setTimeout(() => {
      splitSyncTimerRef.current = null
      syncSourceFromEditorRef.current()
    }, delay)
  }, [])

  const editor = useEditor({
    extensions,
    content: '',
    autofocus: true,
    editorProps: { attributes: { class: 'doc-editor', spellcheck: String(spellcheck) } },
    // uiOnly transactions (toggle fold state) never reach the file — not dirty
    onUpdate: ({ editor: updated, transaction }) => {
      if (transaction.getMeta('uiOnly')) return
      markDirty()
      const nextLargeDoc = updated.state.doc.childCount > LARGE_DOC_BLOCK_THRESHOLD
      if (largeDocRef.current !== nextLargeDoc) {
        largeDocRef.current = nextLargeDoc
        setLargeDoc(nextLargeDoc)
      }
      deferPendingLargeDocSourceMap()
      scheduleSplitSync()
      if (docStatsTimerRef.current) clearTimeout(docStatsTimerRef.current)
      docStatsTimerRef.current = setTimeout(() => {
        docStatsTimerRef.current = null
        if (textModeRef.current !== 'markdown' || statusRef.current !== 'ready') return
        const current = editorRef.current ?? updated
        applyOutline(collectOutline(current))
        applyDocStats(statsOfDoc(current.state.doc, current.schema))
      }, DOC_STATS_DEBOUNCE_MS)
    },
  })
  editorRef.current = editor
  filePathRef.current = filePath

  // selection stats: debounced on selection changes, cleared as soon as the caret collapses
  useEffect(() => {
    if (!editor) return
    const clearTimer = () => {
      if (selectionStatsTimerRef.current) {
        clearTimeout(selectionStatsTimerRef.current)
        selectionStatsTimerRef.current = null
      }
    }
    const onSelectionUpdate = () => {
      clearTimer()
      const { from, to, empty } = editor.state.selection
      if (empty || to <= from) {
        setSelectionStats((previous) => (previous === null ? previous : null))
        return
      }
      selectionStatsTimerRef.current = setTimeout(() => {
        selectionStatsTimerRef.current = null
        if (editor.isDestroyed) return
        const selection = editor.state.selection
        if (selection.empty || selection.to <= selection.from) {
          setSelectionStats(null)
          return
        }
        let text = editor.state.doc.textBetween(selection.from, selection.to, '\n\n')
        if (text.length > SELECTION_STATS_CHAR_CAP) text = text.slice(0, SELECTION_STATS_CHAR_CAP)
        const next = statsOf(text)
        setSelectionStats((previous) =>
          previous && previous.words === next.words && previous.chars === next.chars
            ? previous
            : next,
        )
      }, SELECTION_STATS_DEBOUNCE_MS)
    }
    editor.on('selectionUpdate', onSelectionUpdate)
    return () => {
      editor.off('selectionUpdate', onSelectionUpdate)
      clearTimer()
    }
  }, [editor])

  // reading progress hairline: passive rAF scroll listener writing one custom property
  useEffect(() => {
    if (sourceMode || !view.canvasVisible) return
    const scroller = scrollRef.current
    const bar = progressBarRef.current
    if (!scroller || !bar) return
    let frame: number | null = null
    const update = () => {
      frame = null
      const max = scroller.scrollHeight - scroller.clientHeight
      const ratio = max > 0 ? Math.min(1, Math.max(0, scroller.scrollTop / max)) : 0
      bar.style.setProperty('--md-progress', String(ratio))
    }
    const onScroll = () => {
      if (frame !== null) return
      frame = window.requestAnimationFrame(update)
    }
    const observer =
      typeof ResizeObserver === 'function' ? new ResizeObserver(() => onScroll()) : null
    if (observer) {
      observer.observe(scroller)
      const page = scroller.querySelector<HTMLElement>('.doc-page')
      if (page) observer.observe(page)
    }
    scroller.addEventListener('scroll', onScroll, { passive: true })
    // Measure on the next frame so opening never forces a synchronous full-document layout.
    frame = window.requestAnimationFrame(update)
    return () => {
      scroller.removeEventListener('scroll', onScroll)
      observer?.disconnect()
      if (frame !== null) window.cancelAnimationFrame(frame)
    }
  }, [sourceMode, status, view.canvasVisible, viewMode, readingWidth, zoom, mdPageSize, largeDoc])

  useEffect(() => {
    localStorage.setItem('mdapp.spellcheck', spellcheck ? '1' : '0')
    editor?.setOptions({
      editorProps: { attributes: { class: 'doc-editor', spellcheck: String(spellcheck) } },
    })
  }, [editor, spellcheck])

  useEffect(() => {
    if (outlineWidth) localStorage.setItem('mdapp.outlineWidth', String(outlineWidth))
  }, [outlineWidth])

  // source files have no block document, so large-doc containment never applies
  useEffect(() => {
    if (!sourceMode) return
    largeDocRef.current = false
    setLargeDoc(false)
  }, [sourceMode])

  useEffect(() => () => scrollSyncRef.current?.dispose(), [])
  const baseTiptapTarget = useMemo(() => (editor ? tiptapFindTarget(editor) : null), [editor])
  const tiptapTarget = useMemo(() => {
    if (!baseTiptapTarget || !editor) return null
    const editableNow = !readOnly && editorEditable
    return {
      get editable() {
        return editableNow && editor.isEditable
      },
      search: baseTiptapTarget.search,
      activate: baseTiptapTarget.activate,
      replaceOne: (index: number, replacement: string) => {
        if (readOnly) return
        baseTiptapTarget.replaceOne(index, replacement)
      },
      replaceAll: (replacement: string) => {
        if (readOnly) return
        baseTiptapTarget.replaceAll(replacement)
      },
      clear: baseTiptapTarget.clear,
      onDocChanged: baseTiptapTarget.onDocChanged,
    }
  }, [baseTiptapTarget, editor, readOnly, editorEditable])
  // source mode searches the buffer the user is actually looking at
  const findTarget = sourceMode ? (sourceRef.current?.findTarget() ?? null) : tiptapTarget

  useEffect(() => {
    setImageBaseDir(filePath ? dirOf(filePath) : null)
  }, [filePath])

  /**
   * Read `path` and put it on the surface its extension calls for. Shared by
   * the initial load and by a rename that crossed surfaces, so a file cannot
   * end up on one surface because of the path it happened to be renamed to.
   */
  const loadFromPath = useCallback(
    (path: string, raw: string) => {
      diskTextRef.current = raw
      overwriteRef.current = false
      setDiskNotice(null)
      if (docStatsTimerRef.current) {
        clearTimeout(docStatsTimerRef.current)
        docStatsTimerRef.current = null
      }
      if (selectionStatsTimerRef.current) {
        clearTimeout(selectionStatsTimerRef.current)
        selectionStatsTimerRef.current = null
      }
      setSelectionStats(null)
      const mode = textModeForPath(path)
      setTextMode(mode)
      if (sourceApplyTimerRef.current) clearTimeout(sourceApplyTimerRef.current)
      sourceApplyTimerRef.current = null
      if (splitSyncTimerRef.current) clearTimeout(splitSyncTimerRef.current)
      splitSyncTimerRef.current = null
      pendingSourceRef.current = null
      lastSyncedRef.current = null
      setSourceViewOpen(false)
      if (isSourceMode(mode)) {
        // source files keep their own bytes; the block editor never sees them
        const { text, format } = readSourceText(raw)
        sourceTextRef.current = text
        sourceFormatRef.current = format
        sourceMapRef.current = null
        pendingSourceMapRef.current = null
        cancelSourceMapIdle()
        largeDocRef.current = false
        setLargeDoc(false)
        applyDocStats(statsOf(text))
        setFilePath(path)
        setFmText('')
        setFmOpen(false)
        applyOutline([])
        return
      }
      const envelope = parseDocText(raw)
      envelopeRef.current = envelope
      setImageBaseDir(dirOf(path))
      // the initial load must not be undoable — Cmd+Z right after opening
      // would otherwise blank the document (and Cmd+S overwrite the file)
      const body = stripLegacyFencedDivs(envelope.body)
      editor
        ?.chain()
        .setMeta('addToHistory', false)
        .setContent(body, { contentType: 'markdown', emitUpdate: false })
        .setTextSelection(1)
        .run()
      if (editor) {
        const nextLargeDoc = editor.state.doc.childCount > LARGE_DOC_BLOCK_THRESHOLD
        largeDocRef.current = nextLargeDoc
        setLargeDoc(nextLargeDoc)
        scheduleSourceMap(editor.state.doc, body)
        applyOutline(collectOutline(editor))
        applyDocStats(statsOfDoc(editor.state.doc, editor.schema))
        originalSourceRef.current = roundTripEnabled
          ? captureMarkdownSource(raw, envelope, editor.state.doc)
          : undefined
      } else {
        sourceMapRef.current = null
        pendingSourceMapRef.current = null
        cancelSourceMapIdle()
        largeDocRef.current = false
        setLargeDoc(false)
      }
      setFilePath(path)
      const inner = frontmatterInner(envelope.frontmatter)
      setFmText(inner)
      setFmOpen(inner !== '')
    },
    [applyDocStats, applyOutline, cancelSourceMapIdle, editor, roundTripEnabled, scheduleSourceMap],
  )

  useEffect(() => {
    if (!editor) return
    let cancelled = false
    void (async () => {
      try {
        const path = await window.markdownApi.consumePending()
        if (cancelled) return
        if (path) {
          const raw = await window.markdownApi.readFile(path)
          if (cancelled) return
          loadFromPath(path, raw)
          jumpToWikiFragment(path)
        } else {
          envelopeRef.current = { ...EMPTY_ENVELOPE }
        }
        statusRef.current = 'ready'
        setStatus('ready')
      } catch (err) {
        console.error('[markdown] load failed:', err)
        if (!cancelled) {
          statusRef.current = 'error'
          setStatus('error')
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [editor, roundTripEnabled, loadFromPath, jumpToWikiFragment])

  const onFrontmatterChange = useCallback(
    (inner: string) => {
      setFmText(inner)
      envelopeRef.current.frontmatter = buildFrontmatterRaw(inner)
      markDirty()
      syncSourceFromEditorRef.current()
    },
    [markDirty],
  )

  /**
   * Write a source-mode file. The text goes to disk exactly as the editor
   * holds it, with the file's own BOM and line endings restored — no markdown
   * serialization, no image extraction, no trailing-newline fixups.
   */
  const doSaveSource = useCallback(async (mode: SaveMode): Promise<boolean> => {
    if (statusRef.current !== 'ready' || savingRef.current) return false
    if (diskNoticeRef.current && !overwriteRef.current) {
      // the user has not chosen between the two versions yet; autosave must not pick for them
      setDiskNotice('conflict')
      return false
    }
    savingRef.current = true
    setSaveState('saving')
    const textAtSave = sourceTextRef.current
    try {
      const written = writeSourceText(textAtSave, sourceFormatRef.current)
      const result = await window.markdownApi.save({
        text: written,
        imageSources: [],
        mode,
        overwrite: overwriteRef.current,
      })
      if (result.ok && 'path' in result) {
        diskTextRef.current = written
        overwriteRef.current = false
        setDiskNotice(null)
        // an edit that landed mid-write is still unsaved
        const unchanged = sourceTextRef.current === textAtSave
        setFilePath(result.path)
        if (unchanged) {
          dirtyRef.current = false
          setDirty(false)
          window.markdownApi.setDirty(false)
          setSaveState('saved')
        } else {
          dirtyRef.current = true
          setDirty(true)
          window.markdownApi.setDirty(true)
          setSaveState('idle')
        }
        return true
      }
      if (!result.ok && result.conflict) setDiskNotice('conflict')
      setSaveState(result.ok ? 'idle' : 'failed')
      return false
    } catch (err) {
      console.error('[markdown] save failed:', err)
      setSaveState('failed')
      return false
    } finally {
      savingRef.current = false
    }
  }, [])

  /** The exact text a save would write right now; null before the document is ready. */
  const currentFileText = useCallback((): string | null => {
    const current = editorRef.current
    if (!current || statusRef.current !== 'ready') return null
    return serializeMarkdown(
      envelopeRef.current,
      current.state.doc,
      () => bodyMarkdown(current),
      originalSourceRef.current,
    )
  }, [])

  /** Push the pane's pending text into the editor now (the keystroke path is debounced). */
  const flushSource = useCallback(() => {
    if (sourceApplyTimerRef.current) clearTimeout(sourceApplyTimerRef.current)
    sourceApplyTimerRef.current = null
    const text = pendingSourceRef.current
    if (text === null) return
    pendingSourceRef.current = null
    const current = editorRef.current
    if (!current || statusRef.current !== 'ready') return
    const hadFrontmatter = envelopeRef.current.frontmatter !== ''
    const applied = applySourceText(current, text)
    envelopeRef.current = applied.envelope
    sourceMapRef.current = applied.sourceMap
    pendingSourceMapRef.current = null
    cancelSourceMapIdle()
    lastSyncedRef.current = null
    const inner = frontmatterInner(applied.envelope.frontmatter)
    setFmText(inner)
    // surface a frontmatter block that just appeared, but leave a panel the
    // user closed on purpose closed
    if (inner && !hadFrontmatter) setFmOpen(true)
  }, [cancelSourceMapIdle])

  /** Sync the source pane from the editor now; returns whether the pane is current. */
  const flushEditorToSource = useCallback((): boolean => {
    if (splitSyncTimerRef.current) {
      clearTimeout(splitSyncTimerRef.current)
      splitSyncTimerRef.current = null
    }
    if (!paneVisibleRef.current || pendingSourceRef.current !== null) return false
    const current = editorRef.current
    if (!current || statusRef.current !== 'ready') return false
    const fm = envelopeRef.current.frontmatter
    const last = lastSyncedRef.current
    if (last && last.doc === current.state.doc && last.fm === fm) return true
    const text = currentFileText()
    if (text === null) return false
    lastSyncedRef.current = { doc: current.state.doc, fm }
    setSourceText((prev) => (prev === text ? prev : text))
    return true
  }, [currentFileText])

  const openSource = useCallback(() => {
    if (sourceMode) return
    // flush any pending Split keystroke before re-reading the document
    flushSource()
    const wasPaneVisible = paneVisibleRef.current
    paneVisibleRef.current = true
    if (!flushEditorToSource()) {
      paneVisibleRef.current = wasPaneVisible
      return
    }
    // the Find panel drives a selection in the canvas the user can no longer see
    setShowFind(false)
    setSourceViewOpen(true)
  }, [flushEditorToSource, flushSource, sourceMode])

  const closeSource = useCallback(() => {
    flushSource()
    setSourceViewOpen(false)
  }, [flushSource])

  const toggleSource = useCallback(() => {
    if (sourceMode) return
    if (sourceViewOpenRef.current) closeSource()
    else openSource()
  }, [closeSource, openSource, sourceMode])

  // A keystroke is re-parsed into the editor rather than saved, so save,
  // autosave and the outline keep reading one document. The
  // re-parse is debounced; the pane itself updates immediately.
  const onSourceChange = useCallback(
    (text: string) => {
      sourceFocusCaretRef.current = null
      setSourceText(text)
      pendingSourceRef.current = text
      applyDocStats(statsOf(text))
      markDirty()
      if (sourceApplyTimerRef.current) clearTimeout(sourceApplyTimerRef.current)
      sourceApplyTimerRef.current = setTimeout(flushSource, SOURCE_APPLY_DEBOUNCE_MS)
    },
    [applyDocStats, flushSource, markDirty],
  )

  const onSourceFocusChange = useCallback(() => {
    const textarea = sourceTextareaRef.current
    const focused = textarea !== null && document.activeElement === textarea
    if (!focused) sourceFocusCaretRef.current = null
    if (focused && sourceComposingRef.current) return
    if (focused && textarea) {
      sourceFocusCaretRef.current = {
        start: textarea.selectionStart,
        end: textarea.selectionEnd,
        value: textarea.value,
      }
    }
    flushSource()
    if (!sourceComposingRef.current) flushEditorToSource()
  }, [flushEditorToSource, flushSource])

  // Track IME composition on the raw source textarea so focus-driven value
  // syncs never replace text mid-composition.
  useEffect(() => {
    const isSourceTextarea = (target: EventTarget | null) =>
      target instanceof Element && target.classList.contains('source-textarea')
    const onCompositionStart = (event: CompositionEvent) => {
      if (isSourceTextarea(event.target)) sourceComposingRef.current = true
    }
    const onCompositionEnd = (event: CompositionEvent) => {
      if (isSourceTextarea(event.target)) sourceComposingRef.current = false
    }
    document.addEventListener('compositionstart', onCompositionStart, true)
    document.addEventListener('compositionend', onCompositionEnd, true)
    return () => {
      document.removeEventListener('compositionstart', onCompositionStart, true)
      document.removeEventListener('compositionend', onCompositionEnd, true)
    }
  }, [])

  // Restore the caret saved when focusing the pane triggered a controlled
  // value sync, so clicking into the textarea does not jump to the end.
  useLayoutEffect(() => {
    const saved = sourceFocusCaretRef.current
    if (!saved) return
    sourceFocusCaretRef.current = null
    const textarea = sourceTextareaRef.current
    if (!textarea || document.activeElement !== textarea || sourceComposingRef.current) return
    if (textarea.value === saved.value) return
    const max = textarea.value.length
    textarea.setSelectionRange(Math.min(saved.start, max), Math.min(saved.end, max))
  }, [sourceText])

  // A programmatic edit, an external reload or (in Split) typing in the canvas
  // must show up in the pane; while the textarea is focused the user's own
  // half-typed text wins.
  syncSourceFromEditorRef.current = () => {
    if (splitSyncTimerRef.current) {
      clearTimeout(splitSyncTimerRef.current)
      splitSyncTimerRef.current = null
    }
    if (!paneVisibleRef.current || pendingSourceRef.current !== null) return
    if (document.activeElement?.classList.contains('source-textarea')) return
    const current = editorRef.current
    if (!current || statusRef.current !== 'ready') return
    const fm = envelopeRef.current.frontmatter
    const last = lastSyncedRef.current
    if (last && last.doc === current.state.doc && last.fm === fm) return
    const text = currentFileText()
    if (text === null) return
    lastSyncedRef.current = { doc: current.state.doc, fm }
    setSourceText((prev) => (prev === text ? prev : text))
  }

  useEffect(() => {
    sourceViewOpenRef.current = sourceViewOpen
  }, [sourceViewOpen])

  useEffect(() => {
    paneVisibleRef.current = view.paneVisible
  }, [view.paneVisible])

  /** Rich / Split / Read: seeds the pane entering Split, flushes it leaving. */
  const pickViewMode = useCallback(
    (mode: ViewMode) => {
      if (sourceMode) return
      const prev = { mode: viewModeRef.current, source: sourceViewOpenRef.current }
      const next = selectMode(prev, mode)
      if (next === prev) return
      const change = paneTransition(prev, next)
      if (change === 'close') paneVisibleRef.current = false
      if (change === 'close' || prev.source) flushSource()
      if (viewFlags(next).paneVisible) {
        paneVisibleRef.current = true
        flushEditorToSource()
      }
      setSourceViewOpen(false)
      setViewMode(mode)
      localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode)
    },
    [flushEditorToSource, flushSource, sourceMode],
  )

  // a document opened (or loaded) while Split is up seeds its pane
  useEffect(() => {
    if (!view.paneVisible || status !== 'ready' || pendingSourceRef.current !== null) return
    flushEditorToSource()
  }, [status, filePath, view.paneVisible, flushEditorToSource])

  // Read mode: the canvas stops taking edits; the empty uiOnly transaction lets
  // node views that select on `isEditable` re-render without dirtying the file
  useEffect(() => {
    if (!editor || editor.isDestroyed) return
    const editable = !readOnly
    if (editor.isEditable !== editable) {
      editor.setEditable(editable, false)
      editor.view.dispatch(editor.state.tr.setMeta('uiOnly', true).setMeta('addToHistory', false))
    }
    setEditorEditable(editor.isEditable)
  }, [editor, readOnly])

  // Read mode scrolls with Space/PageDown/arrows: put keyboard focus on the
  // reading pane when the mode is entered.
  useEffect(() => {
    if (!readOnly) return
    focusReadScroller(scrollRef.current)
  }, [readOnly, viewMode, sourceViewOpen])

  useEffect(
    () => () => {
      clearTimeout(sourceApplyTimerRef.current ?? undefined)
      if (splitSyncTimerRef.current) clearTimeout(splitSyncTimerRef.current)
      if (docStatsTimerRef.current) clearTimeout(docStatsTimerRef.current)
      if (selectionStatsTimerRef.current) clearTimeout(selectionStatsTimerRef.current)
      pendingSourceMapRef.current = null
      cancelSourceMapIdle()
    },
    [cancelSourceMapIdle],
  )

  /** Serialize and write to disk; false when canceled/failed (caller keeps the tab open) */
  const doSave = useCallback(
    async (mode: SaveMode, suggestedName?: string, proposedName?: string): Promise<boolean> => {
      if (sourceMode) return doSaveSource(mode)
      flushSource()
      const current = editorRef.current
      if (!current || statusRef.current !== 'ready' || savingRef.current) return false
      if (diskNoticeRef.current && !overwriteRef.current) {
        setDiskNotice('conflict')
        return false
      }
      savingRef.current = true
      setSaveState('saving')
      try {
        // edits landing while the write is in flight (fast typing, MCP writes)
        // must keep the document dirty — compare doc identity after the await
        const docAtSave = current.state.doc
        const fmAtSave = envelopeRef.current.frontmatter
        const sourceAtSave = originalSourceRef.current
        let body: string | undefined
        const text = serializeMarkdown(
          envelopeRef.current,
          current.state.doc,
          () => (body = bodyMarkdown(current)),
          sourceAtSave,
        )
        const imageSources = imageSourcesFromEditor(current)
        // A never-saved document is offered a name derived from its own
        // content: its first heading, else its first words.
        const defaultName =
          proposedName ||
          (!filePathRef.current && !suggestedName
            ? deriveAutoFileName(current) || undefined
            : undefined)
        const result = await window.markdownApi.save({
          text,
          imageSources,
          mode,
          suggestedName,
          overwrite: overwriteRef.current,
          ...(defaultName ? { defaultName } : {}),
        })
        if (result.ok && 'path' in result) {
          diskTextRef.current = result.writtenText ?? text
          overwriteRef.current = false
          setDiskNotice(null)
          // what this note offers `[[...#` has just changed on disk
          invalidateWikiHeads()
          const unchanged =
            editorRef.current?.state.doc === docAtSave &&
            envelopeRef.current.frontmatter === fmAtSave &&
            pendingSourceRef.current === null
          // Save As can rewrite sources absent from the visual projection (e.g. HTML).
          // Never reuse a snapshot containing paths from the previous location.
          if (result.imageRewrites?.length) originalSourceRef.current = undefined
          if (result.imageRewrites?.length && editorRef.current) {
            applyImageRewrites(editorRef.current, result.imageRewrites)
          }
          // the next save splices against what is now on disk: after image
          // rewrites that is writtenText paired with the rewritten document
          if (result.writtenText === undefined) {
            scheduleSourceMap(docAtSave, body ?? stripLegacyFencedDivs(parseDocText(text).body))
          } else if (unchanged && editorRef.current) {
            scheduleSourceMap(
              editorRef.current.state.doc,
              stripLegacyFencedDivs(parseDocText(result.writtenText).body),
            )
          } else {
            cancelSourceMapIdle()
            pendingSourceMapRef.current = null
            sourceMapRef.current = null
            lastSyncedRef.current = null
          }
          if (
            unchanged &&
            sourceAtSave?.source === text &&
            result.writtenText !== undefined &&
            editorRef.current
          ) {
            originalSourceRef.current = captureMarkdownSource(
              result.writtenText,
              envelopeRef.current,
              editorRef.current.state.doc,
            )
          }
          setImageBaseDir(dirOf(result.path))
          setFilePath(result.path)
          if (unchanged) {
            dirtyRef.current = false
            setDirty(false)
            window.markdownApi.setDirty(false)
            setSaveState('saved')
          } else {
            // the main process cleared its dirty flag on write — re-assert it
            dirtyRef.current = true
            setDirty(true)
            window.markdownApi.setDirty(true)
            setSaveState('idle')
          }
          return true
        }
        if (!result.ok && result.conflict) setDiskNotice('conflict')
        setSaveState(result.ok ? 'idle' : 'failed')
        return false
      } catch (err) {
        console.error('[markdown] save failed:', err)
        setSaveState('failed')
        return false
      } finally {
        savingRef.current = false
      }
    },
    [cancelSourceMapIdle, doSaveSource, flushSource, scheduleSourceMap, sourceMode],
  )

  /** another program wrote the file: swap the text in, keep caret and scroll, leave undo history alone */
  const reloadFromDisk = useCallback(
    (path: string, raw: string) => {
      const current = editorRef.current
      const caret = current?.state.selection.from ?? 1
      const scrollTop = scrollRef.current?.scrollTop ?? 0
      // loadFromPath replaces the content; with the status parked the resulting update is not an edit
      statusRef.current = 'loading'
      try {
        loadFromPath(path, raw)
        if (isSourceMode(textModeForPath(path))) sourceRef.current?.setDoc(readSourceText(raw).text)
      } finally {
        statusRef.current = 'ready'
      }
      // an open pane (source view or Split) must reflect the reloaded text even if focused
      if (!isSourceMode(textModeForPath(path)) && paneVisibleRef.current) {
        flushEditorToSource()
      } else {
        syncSourceFromEditorRef.current()
      }
      if (current && !isSourceMode(textModeForPath(path))) {
        current
          .chain()
          .setMeta('addToHistory', false)
          .setMeta('uiOnly', true)
          .setTextSelection(Math.min(caret, current.state.doc.content.size))
          .run()
      }
      requestAnimationFrame(() => {
        if (scrollRef.current) scrollRef.current.scrollTop = scrollTop
      })
      dirtyRef.current = false
      setDirty(false)
      window.markdownApi.setDirty(false)
      setSaveState('idle')
    },
    [flushEditorToSource, loadFromPath],
  )

  const reloadNow = useCallback(async () => {
    const path = filePathRef.current
    if (!path) return
    try {
      window.markdownApi.ackFileChangedOnDisk()
      reloadFromDisk(path, await window.markdownApi.readFile(path))
    } catch (err) {
      console.error('[markdown] reload from disk failed:', err)
    }
  }, [reloadFromDisk])

  const keepMine = useCallback(() => {
    overwriteRef.current = true
    setDiskNotice(null)
    window.markdownApi.ackFileChangedOnDisk()
  }, [])

  const overwriteNow = useCallback(() => {
    overwriteRef.current = true
    setDiskNotice(null)
    void doSave('save')
  }, [doSave])

  /** `outPath` (headless export only) skips the save dialog; resolves true when a file was written. */
  const runExport = useCallback(
    async (format: ExportFormat, outPath?: string) => {
      // a source file has no rendered document to export
      if (sourceMode) return false
      flushSource()
      const current = editorRef.current
      if (!current || statusRef.current !== 'ready') return false
      const suggestedName =
        (filePathRef.current
          ? filePathRef.current.replace(/^.*[/\\]/, '').replace(/\.(md|markdown)$/i, '')
          : deriveAutoFileName(current)) || 'Untitled'
      if (format === 'png') {
        if (exportingImagesRef.current) return false
        exportingImagesRef.current = true
        setImageExportStatus({ key: 'appExportingImages' })
        try {
          await document.fonts.ready
          await Promise.all(
            [
              ...current.view.dom.querySelectorAll<HTMLImageElement>(
                'img[src]:not(.ProseMirror-separator)',
              ),
            ].map((image) => image.decode().catch(() => {})),
          )
          await forceRenderAllDiagrams(current.view.dom)
          const result = await exportImages(
            buildPrintHtml(current.view.dom, suggestedName),
            suggestedName,
            (count) => setImageExportStatus({ key: 'appExportImagesProgress', params: { count } }),
          )
          if (!result.ok) throw new Error(result.error)
          if ('canceled' in result) {
            setImageExportStatus(null)
            return false
          }
          setImageExportStatus({
            key: 'appExportImagesDone',
            params: { count: result.count ?? 0, dir: result.path },
          })
          return true
        } catch (err) {
          setImageExportStatus({
            key: 'appExportImagesFailed',
            params: { error: err instanceof Error ? err.message : String(err) },
          })
          return false
        } finally {
          exportingImagesRef.current = false
        }
      }
      try {
        if (format === 'pdf') {
          await forceRenderAllDiagrams(current.view.dom)
          const html = buildPrintHtml(current.view.dom, suggestedName)
          const sheet = pageSizeInches(mdPageSize)
          const result = await window.markdownApi.exportPdf({
            html,
            suggestedName,
            ...(outPath ? { outPath } : {}),
            ...(sheet ? { pageSize: sheet } : {}),
          })
          if (!result.ok) console.error('[markdown] pdf export failed:', result.error)
          return result.ok && !('canceled' in result)
        }
        const loadImage = async (src: string) => {
          const data = decodeImageDataUrl(src) ?? (await window.markdownApi.readImage(src))
          return data ? toDocxImage(data, DOCX_MAX_IMAGE_PX) : null
        }
        const rasterizeDiagram = async (source: string, language: DiagramLanguage) => {
          const result = await renderDiagram(language, source)
          return result.ok ? diagramSvgToPng(result.svg, DOCX_MAX_IMAGE_PX) : null
        }
        const bytes = await exportDocxBytes(current.getJSON(), loadImage, rasterizeDiagram)
        const result = await window.markdownApi.exportDocx({
          base64: bytesToBase64(bytes),
          suggestedName,
          mode: format === 'docs' ? 'openInDocs' : 'dialog',
        })
        if (!result.ok) console.error('[markdown] docx export failed:', result.error)
        return result.ok && !('canceled' in result)
      } catch (err) {
        console.error('[markdown] export failed:', err)
        return false
      }
    },
    [sourceMode, mdPageSize, flushSource],
  )

  // Headless export mode (--headless-export): this renderer lives in a hidden
  // window whose only job is to run the File menu's PDF export against a path
  // the CLI chose, then report back so the main process can quit.
  const headlessExportStartedRef = useRef(false)
  useEffect(() => {
    if (headlessExportStartedRef.current) return
    headlessExportStartedRef.current = true
    void (async () => {
      const outPath = await window.markdownApi.consumeHeadlessExport()
      if (!outPath) return
      const report = await runHeadlessRendererExport(
        outPath,
        () =>
          pollUntilReady(() => {
            if (statusRef.current === 'error') throw new Error('the input document did not open')
            return statusRef.current === 'ready'
          }, 'no document opened'),
        (target) => runExport('pdf', target),
      )
      window.markdownApi.headlessExportDone(report)
    })()
  }, [runExport])

  /**
   * Print through the same self-contained HTML the PDF export uses, loaded into a
   * hidden same-session iframe (md-asset:// images keep resolving) — printing the
   * live page would drag the ribbon/panels along, and Electron has no built-in
   * preview to crop them out.
   */
  const sourceHistory = useMemo(
    () => ({
      canUndo: sourceRef.current?.canUndo() ?? false,
      canRedo: sourceRef.current?.canRedo() ?? false,
      undo: () => {
        sourceRef.current?.undo()
        sourceRef.current?.focus()
      },
      redo: () => {
        sourceRef.current?.redo()
        sourceRef.current?.focus()
      },
    }),
    // sourceRev is the change signal; the ref itself is stable
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sourceRev, sourceMode],
  )

  const printingRef = useRef(false)
  const printDoc = useCallback(async () => {
    if (!sourceMode) flushSource()
    const current = editorRef.current
    if (!current || statusRef.current !== 'ready' || printingRef.current) return
    printingRef.current = true
    const title =
      (filePathRef.current
        ? filePathRef.current.replace(/^.*[/\\]/, '').replace(/\.(md|markdown|txt|json)$/i, '')
        : deriveAutoFileName(current)) || 'Untitled'
    let printRoot: HTMLElement = current.view.dom
    if (sourceMode) {
      printRoot = document.createElement('div')
      const pre = document.createElement('pre')
      pre.textContent = sourceTextRef.current
      printRoot.appendChild(pre)
    }
    const frame = document.createElement('iframe')
    frame.style.position = 'fixed'
    frame.style.right = '100%'
    frame.style.bottom = '100%'
    frame.style.width = '0'
    frame.style.height = '0'
    frame.style.border = '0'
    try {
      if (!sourceMode) await forceRenderAllDiagrams(current.view.dom)
      await new Promise<void>((resolve) => {
        frame.onload = () => resolve()
        frame.srcdoc = buildPrintHtml(printRoot, title)
        document.body.appendChild(frame)
      })
      const fdoc = frame.contentDocument
      const fwin = frame.contentWindow
      if (!fdoc || !fwin) return
      // the export path passes printToPDF margins instead; the dialog needs @page
      const pageStyle = fdoc.createElement('style')
      pageStyle.textContent = '@page { margin: 0.6in; }'
      fdoc.head.appendChild(pageStyle)
      await Promise.all([...fdoc.images].map((img) => img.decode().catch(() => {})))
      // resolve on afterprint so the frame survives until the dialog closes (cancel included)
      await new Promise<void>((resolve) => {
        fwin.addEventListener('afterprint', () => resolve())
        fwin.print()
      })
    } catch (err) {
      console.error('[markdown] print failed:', err)
    } finally {
      frame.remove()
      printingRef.current = false
    }
  }, [sourceMode, flushSource])

  useEffect(() => {
    const offExport = window.markdownApi.onExportRequest((format) => void runExport(format))
    const offPrint = window.markdownApi.onPrintRequest(() => void printDoc())
    return () => {
      offExport()
      offPrint()
    }
  }, [runExport, printDoc])

  const openFind = useCallback((replace: boolean) => {
    if (statusRef.current !== 'ready' || sourceViewOpenRef.current) return
    setShowFind(true)
    setFindFocus((f) => ({ field: replace ? 'replace' : 'find', nonce: f.nonce + 1 }))
  }, [])

  useEffect(() => {
    const offSave = window.markdownApi.onSaveRequest((mode) => {
      void (async () => {
        // same as the close-save path: wait out an in-flight autosave instead of
        // answering false, or an MCP save-and-close during a blur autosave fails
        while (savingRef.current) {
          await new Promise((resolve) => setTimeout(resolve, 50))
        }
        window.markdownApi.sendSaveRequestAck(await doSave(mode))
      })()
    })
    // MCP read of this open document: hand back the same serialization a save
    // would write, so unsaved edits are included. Staying silent while the
    // editor is still loading keeps the main process retrying its request
    // instead of failing on a document that is merely not ready yet.
    const offReadText = window.markdownApi.onReadTextRequest(() => {
      flushSource()
      const current = editorRef.current
      if (!current || statusRef.current !== 'ready') return
      try {
        const text = serializeMarkdown(
          envelopeRef.current,
          current.state.doc,
          () => bodyMarkdown(current),
          originalSourceRef.current,
        )
        window.markdownApi.sendReadTextResult({ text })
      } catch (err) {
        window.markdownApi.sendReadTextResult({
          error: err instanceof Error ? err.message : String(err),
        })
      }
    })
    const offClose = window.markdownApi.onCloseSaveRequest(() => {
      void (async () => {
        // A close-save arriving during an in-flight autosave must wait for it
        // instead of failing (the old immediate `false` from `savingRef` made
        // "Save and close" silently give up during a blur autosave — the same
        // bug the docs app fixed with its save serializer).
        while (savingRef.current) {
          await new Promise((resolve) => setTimeout(resolve, 50))
        }
        // Apply a pending Split/Source keystroke before deciding it is clean.
        flushSource()
        // The in-flight save may have already persisted everything.
        if (!dirtyRef.current) {
          window.markdownApi.sendCloseSaveResult(true)
          return
        }
        const ok = await doSave('save')
        window.markdownApi.sendCloseSaveResult(ok)
      })()
    })
    const offDisk = window.markdownApi.onFileChangedOnDisk((changedPath) => {
      // the watcher keeps refusing saves until the change is acknowledged; a
      // change parked behind the bar stays unacknowledged until the user decides
      let awaitingUser = false
      void (async () => {
        try {
          if (changedPath !== filePathRef.current || statusRef.current !== 'ready') return
          const raw = await window.markdownApi.readFile(changedPath)
          if (changedPath !== filePathRef.current || raw === diskTextRef.current) return
          const dirtyNow = dirtyRef.current || savingRef.current
          if (dirtyNow) {
            diskTextRef.current = raw
            setDiskNotice('changed')
            awaitingUser = true
            return
          }
          reloadFromDisk(changedPath, raw)
        } catch (err) {
          console.error('[markdown] reload after external change failed:', err)
        } finally {
          if (!awaitingUser) window.markdownApi.ackFileChangedOnDisk()
        }
      })()
    })
    const offRenamed = window.markdownApi.onFileRenamed((newPath) => {
      // A rename that changes the extension changes what the file is, so the
      // open document has to follow it onto the matching surface. Reloading
      // throws away unsaved edits, so a dirty document is refused instead —
      // the file on disk is untouched and the tab stays open.
      const action = renameAction(filePathRef.current, newPath, dirtyRef.current)
      if (action === 'keep') {
        setFilePath(newPath)
        return
      }
      if (action === 'block-dirty') {
        showToast(t('renameNeedsSave'), 'error')
        return
      }
      void (async () => {
        try {
          const raw = await window.markdownApi.readFile(newPath)
          // loadFromPath replaces the content with addToHistory off, so the
          // old surface's undo stack cannot walk back into a document that
          // has a different shape now
          loadFromPath(newPath, raw)
        } catch (err) {
          console.error('[markdown] reload after rename failed:', err)
        }
      })()
    })
    const onKeyDown = (event: KeyboardEvent) => {
      const shortcutMode = viewModeForShortcut({
        code: event.code,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        commandKey: isCommandKey(event),
      })
      if (shortcutMode) {
        event.preventDefault()
        pickViewMode(shortcutMode)
        return
      }
      const key = event.key.toLowerCase()
      if (
        key === 'o' &&
        event.shiftKey &&
        isCommandKey(event) &&
        !event.altKey &&
        !sourceMode &&
        statusRef.current === 'ready'
      ) {
        event.preventDefault()
        if (!paletteOpenRef.current) {
          const current = editorRef.current
          if (current) applyOutline(collectOutline(current))
          setPaletteOpen(true)
        } else {
          setPaletteOpen(false)
        }
        return
      }
      // ⌘ on the Mac, Ctrl elsewhere; on the Mac, Word's ⌃H Replace is the one
      // Control chord (⌘H is the system Hide role)
      const macReplace = IS_MAC_PLATFORM && event.ctrlKey && !event.metaKey && key === 'h'
      if (event.altKey || !(isCommandKey(event) || macReplace)) return
      if (key === 's') {
        event.preventDefault()
        void doSave(event.shiftKey ? 'saveAs' : 'save')
      } else if (key === 'p' && !event.shiftKey) {
        event.preventDefault()
        void printDoc()
      } else if (key === 'f' && !event.shiftKey) {
        event.preventDefault()
        openFind(false)
      } else if (key === 'h' && !event.shiftKey) {
        // Word's replace shortcut: Ctrl+H on Windows/Linux, Control+H on macOS —
        // its ⌘H belongs to the system Hide role, so the menu keeps that key
        event.preventDefault()
        openFind(true)
      } else if (key === 'e' && !event.shiftKey) {
        // Obsidian's edit/preview toggle: the source view
        event.preventDefault()
        toggleSource()
      } else if (key === '=' || key === '+') {
        event.preventDefault()
        zoomIn()
      } else if (key === '-' || key === '_') {
        event.preventDefault()
        zoomOut()
      } else if (key === '0') {
        event.preventDefault()
        setZoom(100)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      offSave()
      offReadText()
      offClose()
      offDisk()
      offRenamed()
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [
    applyOutline,
    doSave,
    flushSource,
    printDoc,
    zoomIn,
    zoomOut,
    openFind,
    toggleSource,
    pickViewMode,
    loadFromPath,
    reloadFromDisk,
    sourceMode,
    t,
  ])

  // Chromium reports trackpad pinch as ctrl+wheel. Also support Cmd/Ctrl+scroll
  // while the pointer is over the document canvas.
  useEffect(() => {
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      if (!(event.target as HTMLElement | null)?.closest?.('.editor-scroll')) return
      event.preventDefault()
      setZoom((value) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value - event.deltaY * 0.6)))
    }
    window.addEventListener('wheel', onWheel, { passive: false })
    return () => window.removeEventListener('wheel', onWheel)
  }, [])

  // autosave: every 30s and on window blur, silently persist pending changes
  // (same policy as the docs app; untitled documents are skipped — the first
  // save must go through the explicit save path that names the file)
  useEffect(() => {
    if (!autoSave || !filePath) return
    const tick = () => {
      if (!dirtyRef.current) return
      if (editorRef.current?.view.composing) return // don't interrupt IME input
      void doSave('save')
    }
    const id = window.setInterval(tick, 30_000)
    window.addEventListener('blur', tick)
    return () => {
      window.clearInterval(id)
      window.removeEventListener('blur', tick)
    }
  }, [autoSave, filePath, doSave])

  /** outline click: move the cursor into the heading (or scroll to it in Read mode) */
  const jumpToOutline = useCallback(
    (pos: number): void => {
      if (!view.canvasVisible) return
      const current = editorRef.current
      if (!current) return
      const doc = current.state.doc
      if (pos < 0 || pos > doc.content.size) return
      if (doc.nodeAt(pos)?.type.name !== 'heading') {
        applyOutline(collectOutline(current))
        return
      }
      if (!current.isEditable) {
        const dom = current.view.nodeDOM(pos)
        const el = dom instanceof HTMLElement ? dom : headingElementAt(current, pos)
        scrollHeadingElement(scrollRef.current, el)
        focusReadScroller(scrollRef.current)
        return
      }
      const selection = TextSelection.near(doc.resolve(pos))
      current.view.dispatch(current.state.tr.setSelection(selection))
      current.view.focus()
      scrollHeadingIntoView(scrollRef.current, current, pos)
    },
    [applyOutline, view.canvasVisible],
  )

  // A palette jump requested from the source view waits until the canvas is
  // visible and laid out again, then lands on the heading.
  useEffect(() => {
    if (!view.canvasVisible) return
    const pos = pendingJumpPosRef.current
    if (pos === null) return
    pendingJumpPosRef.current = null
    const frame = window.requestAnimationFrame(() => jumpToOutline(pos))
    return () => window.cancelAnimationFrame(frame)
  }, [sourceViewOpen, view.canvasVisible, jumpToOutline])

  const fileName = filePath ? filePath.replace(/^.*[/\\]/, '') : null
  const statusText =
    saveState === 'saving'
      ? t('saving')
      : saveState === 'failed'
        ? t('saveFailed')
        : dirty
          ? t('unsaved')
          : saveState === 'saved'
            ? t('savedOk')
            : ''

  const readingWidthCss = mdPageSize === 'auto' ? READING_WIDTH_CSS[readingWidth] : null

  const findStrings: FindPanelStrings = {
    findPlaceholder: t('findPlaceholder'),
    replacePlaceholder: t('replacePlaceholder'),
    matchCase: t('matchCase'),
    wholeWord: t('wholeWord'),
    noResults: t('noResults'),
    prevMatch: t('prevMatch'),
    nextMatch: t('nextMatch'),
    closeEsc: t('closeEsc'),
    replace: t('replace'),
    replaceAll: t('replaceAll'),
  }

  if (status === 'error') {
    return (
      <div className="app">
        <div className="center-note">{t('loadError')}</div>
      </div>
    )
  }

  return (
    <div className="app">
      <Ribbon
        editor={editor}
        disabled={status !== 'ready'}
        dirty={dirty}
        onSave={() => void doSave('save')}
        onSaveAs={() => void doSave('saveAs')}
        onFind={() => openFind(false)}
        autoSave={autoSave}
        onToggleAutoSave={setAutoSave}
        imageEnabled={Boolean(filePath)}
        mdTheme={mdTheme}
        onMarkdownTheme={pickMarkdownTheme}
        mdPageSize={mdPageSize}
        onMarkdownPageSize={pickMarkdownPageSize}
        onInsertImage={insertImage}
        onImageHost={() => setImageHostOpen(true)}
        frontmatterOpen={fmOpen}
        onToggleFrontmatter={() => setFmOpen((v) => !v)}
        sourceViewOpen={sourceViewOpen}
        onToggleSource={toggleSource}
        viewMode={viewMode}
        onViewMode={pickViewMode}
        outlineOpen={outlineOpen}
        onToggleOutline={() => setOutlineOpen((v) => !v)}
        hasOutline={outlineItems.length > 0}
        backlinksOpen={backlinksOpen}
        tagsOpen={tagsOpen}
        onToggleBacklinks={() => setBacklinksOpen((v) => !v)}
        onToggleTags={() => setTagsOpen((v) => !v)}
        onOpenGraph={() => setGraphOpen(true)}
        onCopyBlockLink={() => editor?.commands.copyBlockLink()}
        spellcheck={spellcheck}
        onToggleSpellcheck={() => setSpellcheck((v) => !v)}
        sourceMode={sourceMode}
        sourceHistory={sourceMode ? sourceHistory : undefined}
      />
      {status === 'loading' && <div className="center-note">{t('loading')}</div>}
      <div className="app-main" style={status === 'ready' ? undefined : { display: 'none' }}>
        {outlineOpen && !sourceMode && view.canvasVisible && (
          <OutlinePane
            items={outlineItems}
            onJump={jumpToOutline}
            width={outlineWidth}
            onResize={setOutlineWidth}
            editor={editor}
            scrollRef={scrollRef}
            layoutKey={`${viewMode}:${zoom}:${readingWidth}:${mdPageSize}`}
          />
        )}
        {backlinksOpen && !sourceMode && (
          <BacklinksPane
            path={filePath}
            onOpen={(path) => void window.markdownApi.openSourcePath(path)}
          />
        )}
        {tagsOpen && !sourceMode && (
          <TagsPane onOpen={(path) => void window.markdownApi.openSourcePath(path)} />
        )}
        <div className="app-content">
          {!sourceMode && view.canvasVisible && (
            <div className="md-read-progress" ref={progressBarRef} aria-hidden="true" />
          )}
          {diskNotice && (
            <div className="disk-notice" role="status">
              <span>{t(diskNotice === 'changed' ? 'diskChangedMsg' : 'diskConflictMsg')}</span>
              <button type="button" onClick={() => void reloadNow()}>
                {t('diskReload')}
              </button>
              <button type="button" onClick={diskNotice === 'changed' ? keepMine : overwriteNow}>
                {t(diskNotice === 'changed' ? 'diskKeepMine' : 'diskOverwrite')}
              </button>
            </div>
          )}
          {showFind && findTarget && (
            <FindPanel
              target={findTarget}
              strings={findStrings}
              onClose={() => setShowFind(false)}
              focusRequest={findFocus}
            />
          )}
          {/* Two different things, three branches. A .txt/.json has no block
              document behind it at all, so its source text replaces the canvas
              outright. The markdown source view is a different case: there the
              editor still owns a live ProseMirror view, and unmounting
              EditorContent tears it down, so the canvas stays mounted and only
              hidden while SourcePane sits beside it. */}
          {sourceMode ? (
            <div className="source-editor">
              <PlainTextEditor
                ref={sourceRef}
                initialText={sourceTextRef.current}
                mode={textMode === 'json' ? 'json' : 'plain'}
                spellcheck={spellcheck}
                onChange={(text) => {
                  sourceTextRef.current = text
                  setSourceRev((n) => n + 1)
                  markDirty()
                }}
              />
            </div>
          ) : (
            <div
              ref={splitBodyRef}
              className={[
                'md-view-body',
                !sourceViewOpen && `md-view-${viewMode}`,
                sourceViewOpen && 'md-view-source',
              ]
                .filter(Boolean)
                .join(' ')}
              style={
                splitActive
                  ? ({ '--md-split-ratio': String(splitRatio) } as CSSProperties)
                  : undefined
              }
            >
              <div
                className={[
                  'editor-scroll',
                  !view.canvasVisible && 'source-off',
                  readOnly && 'view-read',
                ]
                  .filter(Boolean)
                  .join(' ')}
                ref={scrollRef}
                tabIndex={readOnly ? 0 : undefined}
                onMouseDown={onEditorMouseDown}
                onScroll={onCanvasScroll}
              >
                <div
                  className={largeDoc ? 'doc-page doc-large' : 'doc-page'}
                  style={{
                    zoom: zoom / 100,
                    ...(mdPageWidthPx
                      ? { '--md-page-width': `${mdPageWidthPx}px` }
                      : readingWidthCss
                        ? { '--md-page-width': readingWidthCss }
                        : {}),
                  }}
                >
                  {fmOpen && (
                    <FrontmatterPanel
                      value={fmText}
                      onChange={onFrontmatterChange}
                      readOnly={readOnly}
                    />
                  )}
                  <MemoEditorContent editor={editor} />
                </div>
              </div>
              {splitActive && (
                <SplitResizer
                  ratio={splitRatio}
                  onRatioChange={updateSplitRatio}
                  onDragChange={onSplitDragChange}
                  containerRef={splitBodyRef}
                  label={t('splitResize')}
                />
              )}
              {view.paneVisible && (
                <SourcePane
                  value={sourceText}
                  onChange={onSourceChange}
                  onFocusChange={onSourceFocusChange}
                  autoFocus={view.paneAutoFocus}
                  onScroll={onSourceScroll}
                  textareaRef={sourceTextareaRef}
                />
              )}
            </div>
          )}
          <footer className="status-bar">
            <div className="status-left">
              {imageExportStatus && (
                <span className="status-item status-export" role="status">
                  {t(imageExportStatus.key, imageExportStatus.params)}
                </span>
              )}
              {fileName && <span className="status-item status-file">{fileName}</span>}
              {fileName && docStats && (
                <span className="status-item status-stats">
                  {t('statusWords', { n: docStats.words })} ·{' '}
                  {t('statusChars', {
                    n: docStats.chars,
                  })}
                  {docStats.words > 0 && (
                    <>
                      {' '}
                      · {t('statusReadTime', { n: Math.max(1, Math.ceil(docStats.words / 220)) })}
                    </>
                  )}
                  {selectionStats && (
                    <>
                      {' '}
                      · {t('statusSelected', { w: selectionStats.words, c: selectionStats.chars })}
                    </>
                  )}
                </span>
              )}
            </div>
            <div className="status-right">
              {!sourceMode && mdPageSize === 'auto' && (
                <button
                  type="button"
                  className="status-width-btn"
                  aria-label={`${t('readingWidthTitle')}: ${t(READING_WIDTH_LABEL[readingWidth])}`}
                  data-tip={`${t('readingWidthTitle')} · ${t(READING_WIDTH_LABEL[readingWidth])}`}
                  onClick={cycleReadingWidth}
                >
                  {t(READING_WIDTH_LABEL[readingWidth])}
                </button>
              )}
              {statusText && (
                <span className={`status-save status-${saveState}`}>{statusText}</span>
              )}
              <button
                type="button"
                className="zoom-btn"
                aria-label={t('zoomOut')}
                onClick={zoomOut}
                disabled={zoom <= MIN_ZOOM}
              >
                −
              </button>
              <input
                className="zoom-slider"
                type="range"
                min={MIN_ZOOM}
                max={MAX_ZOOM}
                step={ZOOM_STEP}
                value={Math.round(zoom)}
                aria-label={t('zoom')}
                onChange={(event) => setZoom(Number(event.target.value))}
              />
              <button
                type="button"
                className="zoom-btn"
                aria-label={t('zoomIn')}
                onClick={zoomIn}
                disabled={zoom >= MAX_ZOOM}
              >
                +
              </button>
              <span className="zoom-value">{Math.round(zoom)}%</span>
            </div>
          </footer>
        </div>
      </div>
      {!sourceMode && !readOnly && (
        <SlashMenu ref={slashMenuRef} state={slashState} onDismiss={() => setSlashState(null)} />
      )}
      {!sourceMode && !readOnly && (
        <WikiSuggestMenu
          ref={wikiSuggestMenuRef}
          state={wikiSuggestState}
          onDismiss={() => setWikiSuggestState(null)}
        />
      )}
      <HeadingPalette
        open={paletteOpen}
        items={outlineItems}
        onJump={(pos) => {
          setPaletteOpen(false)
          if (sourceViewOpenRef.current) {
            pendingJumpPosRef.current = pos
            closeSource()
            return
          }
          jumpToOutline(pos)
        }}
        onClose={() => setPaletteOpen(false)}
      />
      <ToastHost />
      {graphOpen && (
        <GraphView
          current={filePath}
          onClose={() => setGraphOpen(false)}
          onOpen={(path) => {
            setGraphOpen(false)
            void window.markdownApi.openSourcePath(path)
          }}
        />
      )}
      {imageHostOpen && (
        <ImageHostDialog onClose={() => setImageHostOpen(false)} onSaved={() => {}} />
      )}
      {viewImage && (
        <ImageViewer
          src={viewImage}
          lang={lang}
          labels={{
            zoomIn: t('zoomIn'),
            zoomOut: t('zoomOut'),
            actualSize: t('imageActualSize'),
            fitToWindow: t('imageFitWindow'),
            save: t('saveImageAs'),
            close: t('closeEsc'),
          }}
          onClose={() => setViewImage(null)}
          onSave={() => void window.markdownApi.saveImageAs(viewImage)}
        />
      )}
      {!sourceMode && !readOnly && view.canvasVisible && (
        <TableMenu editor={editor} scrollRef={scrollRef} zoom={zoom} />
      )}
    </div>
  )
}
