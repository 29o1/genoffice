import { useEffect, useRef, useState } from 'react'
import { NodeViewContent, NodeViewWrapper } from '@tiptap/react'
import type { NodeViewProps } from '@tiptap/react'
import { Dropdown } from '@genoffice/ui'
import { t } from '../i18n/locale'
import {
  DIAGRAM_LANGUAGES,
  diagramLanguage,
  getCachedDiagram,
  renderDiagram,
  splitInfoString,
} from './diagrams'
import type { DiagramLanguage, DiagramResult } from './diagrams'

const LANGUAGES = [
  'plaintext',
  ...[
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
  ].sort(),
]

const RERENDER_DEBOUNCE_MS = 300
const COPIED_FEEDBACK_MS = 1500

function CopyIcon() {
  return (
    <svg className="md-codeblock-icon" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.6" />
      <path d="M10.5 3.5v-.4A1.6 1.6 0 0 0 8.9 1.5H3.1A1.6 1.6 0 0 0 1.5 3.1v5.8a1.6 1.6 0 0 0 1.6 1.6h.4" />
    </svg>
  )
}

function CheckIcon() {
  return (
    <svg className="md-codeblock-icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3 8.5l3.2 3.2L13 4.8" />
    </svg>
  )
}

/** Tracks `editor.isEditable`, which flips (Read mode) without a node update. */
function useEditable(editor: NodeViewProps['editor']): boolean {
  const [editable, setEditable] = useState(() => editor.isEditable !== false)
  useEffect(() => {
    const sync = () => setEditable(editor.isEditable !== false)
    sync()
    // minimal mocks in tests carry no event emitter
    if (typeof editor.on !== 'function') return
    editor.on('update', sync)
    editor.on('transaction', sync)
    return () => {
      editor.off('update', sync)
      editor.off('transaction', sync)
    }
  }, [editor])
  return editable
}

export function CodeBlockView({ node, updateAttributes, editor, getPos }: NodeViewProps) {
  const [copied, setCopied] = useState(false)
  const copyTimerRef = useRef<number | null>(null)
  const mountedRef = useRef(true)
  const editable = useEditable(editor)
  const authored = String(node.attrs.language ?? '').trim()
  const { name, meta } = splitInfoString(authored)
  const languageName = name || 'plaintext'
  const fullInfo = authored || languageName
  const diagramLang = diagramLanguage(authored)
  const source = node.textContent

  const [rendered, setRendered] = useState<{
    language: DiagramLanguage
    result: DiagramResult
  } | null>(() => {
    if (!diagramLang || !source.trim()) return null
    const cached = getCachedDiagram(diagramLang, source)
    return cached ? { language: diagramLang, result: cached } : null
  })
  // a result for another language is stale the moment the fence is relabelled
  const diagram = rendered && rendered.language === diagramLang ? rendered.result : null
  const hasDiagramRef = useRef(false)
  hasDiagramRef.current = diagram !== null
  const [caretInside, setCaretInside] = useState(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (!diagramLang || typeof getPos !== 'function' || typeof editor.on !== 'function') return
    const update = () => {
      const pos = getPos()
      if (pos === undefined) return
      // size from the live document: the `node` prop lags one render behind a paste/IME commit
      const current = editor.state.doc.nodeAt(pos)
      if (!current) return
      const { from, to } = editor.state.selection
      setCaretInside(from >= pos && to <= pos + current.nodeSize)
    }
    update()
    editor.on('selectionUpdate', update)
    return () => {
      editor.off('selectionUpdate', update)
    }
  }, [editor, getPos, diagramLang])

  useEffect(() => {
    if (!diagramLang || !source.trim()) {
      setRendered(null)
      return
    }
    const cached = getCachedDiagram(diagramLang, source)
    if (cached) {
      setRendered({ language: diagramLang, result: cached })
      return
    }
    let cancelled = false
    // first paint right away, then debounce while the user types
    const delay = hasDiagramRef.current ? RERENDER_DEBOUNCE_MS : 0
    const timer = window.setTimeout(() => {
      void renderDiagram(diagramLang, source).then((result) => {
        if (!cancelled) setRendered({ language: diagramLang, result })
      })
    }, delay)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [diagramLang, source])

  const copy = () => {
    void navigator.clipboard
      .writeText(node.textContent)
      .then(() => {
        if (!mountedRef.current) return
        if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
        setCopied(true)
        copyTimerRef.current = window.setTimeout(() => {
          copyTimerRef.current = null
          setCopied(false)
        }, COPIED_FEEDBACK_MS)
      })
      .catch(() => {})
  }

  const editSource = () => {
    if (typeof getPos !== 'function' || !editor.isEditable) return
    const pos = getPos()
    if (pos === undefined) return
    editor
      .chain()
      .focus()
      .setTextSelection(pos + node.nodeSize - 1)
      .run()
  }

  const hasPicture = diagram?.ok === true
  const showSource = !hasPicture || (editable && caretInside)
  const error = diagram && !diagram.ok && source.trim() ? diagram.error : null

  // keep an unlisted fence label (```toml, ```ts) visible instead of showing "plaintext"
  const extra = LANGUAGES.includes(languageName) ? [] : [languageName]
  const options = ['plaintext', ...[...LANGUAGES.slice(1), ...extra].sort()]

  const className = [
    'md-codeblock',
    diagramLang && 'md-diagram',
    !showSource && 'md-diagram-collapsed',
  ]
    .filter(Boolean)
    .join(' ')

  const copyLabel = copied ? t('codeCopied') : t('codeCopy')

  return (
    <NodeViewWrapper className={className} data-diagram={hasPicture ? 'rendered' : undefined}>
      <div className="md-codeblock-bar" contentEditable={false}>
        {editable ? (
          <Dropdown
            className="md-codeblock-lang"
            value={languageName}
            ariaLabel={t('codeLanguage')}
            tip={fullInfo}
            searchPlaceholder={t('codeLanguageSearch')}
            options={options.map((lang) => ({ value: lang, label: lang }))}
            onPick={(lang) => {
              const next = lang === 'plaintext' && !meta ? null : `${lang}${meta ? ` ${meta}` : ''}`
              updateAttributes({ language: next })
            }}
          />
        ) : (
          <span className="md-codeblock-lang-pill" title={fullInfo}>
            {languageName}
          </span>
        )}
        <button
          type="button"
          className="md-codeblock-copy"
          data-copied={copied ? 'true' : undefined}
          onClick={copy}
          title={copyLabel}
          aria-label={copyLabel}
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
          <span className="md-codeblock-copy-label" aria-live="polite">
            {copyLabel}
          </span>
        </button>
      </div>
      <pre>
        <NodeViewContent<'code'> as="code" />
      </pre>
      {error && (
        <div className="md-diagram-error" contentEditable={false}>
          {t('mermaidError')}: {error}
        </div>
      )}
      {diagram?.ok && (
        <div
          className="md-diagram-preview"
          contentEditable={false}
          onClick={editable ? editSource : undefined}
          onKeyDown={
            editable
              ? (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    editSource()
                  }
                }
              : undefined
          }
          role={editable ? 'button' : undefined}
          tabIndex={editable ? 0 : undefined}
          dangerouslySetInnerHTML={{ __html: diagram.svg }}
        />
      )}
    </NodeViewWrapper>
  )
}
