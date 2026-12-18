import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  FocusEvent as ReactFocusEvent,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactElement,
  ReactNode,
} from 'react'
import { useI18n } from '../i18n/locale'
import { showToast } from './toast-bus'
import type { DiagramLanguage } from '../editor/diagrams'
import {
  diagramSvgToDataUrl,
  diagramSvgToPngDataUrl,
  prepareSvgForLightbox,
} from '../editor/diagramSvg'

export interface DiagramViewerProps {
  readonly language: DiagramLanguage
  readonly svg: string
  readonly source: string
  readonly editable: boolean
  readonly onEditSource?: () => void
  readonly onClose: () => void
}

type ViewPreset = 'fit' | 'width' | 'actual' | 'free'

interface ViewTransform {
  readonly scale: number
  readonly x: number
  readonly y: number
}

const MIN_SCALE = 0.15
const MAX_SCALE = 8
const ZOOM_STEP = 1.25
const FIT_MAX_INITIAL_SCALE = 2
const CARD_PADDING_PX = 24
const STAGE_PAD_X = 48
const STAGE_PAD_TOP = 76
const STAGE_PAD_BOTTOM = 56
const PAN_STEP_PX = 64
const PAN_FAST_STEP_PX = 160
const DRAG_THRESHOLD_PX = 3
const COPIED_FEEDBACK_MS = 1500
const FOCUSABLE = 'a[href], button, input, textarea, select, [tabindex]:not([tabindex="-1"])'
const DARK_CANVAS_STORAGE_KEY = 'genoffice.markdown.diagramViewer.darkCanvas'

let viewerInstanceSeq = 0

function clampScale(value: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, value))
}

function readStoredDarkCanvas(): boolean {
  try {
    return sessionStorage.getItem(DARK_CANVAS_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function writeStoredDarkCanvas(dark: boolean): void {
  try {
    sessionStorage.setItem(DARK_CANVAS_STORAGE_KEY, dark ? '1' : '0')
  } catch {
    // ignore storage failures in restricted contexts
  }
}

function Icon({ children }: { readonly children: ReactNode }): ReactElement {
  return (
    <svg
      width={15}
      height={15}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

function trapTab(container: HTMLElement | null, event: ReactKeyboardEvent): void {
  if (!container) return
  const items = [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !el.hasAttribute('disabled') && el.tabIndex >= 0,
  )
  if (items.length === 0) {
    event.preventDefault()
    return
  }
  const first = items[0]!
  const last = items[items.length - 1]!
  const active = document.activeElement as HTMLElement | null
  if (event.shiftKey && (active === first || active === container || !container.contains(active))) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && (active === last || active === container)) {
    event.preventDefault()
    first.focus()
  }
}

/**
 * Full-viewport vector diagram inspector for Mermaid and WaveDrom blocks:
 * crisp inline SVG at any zoom level (15%–800%), zoom-to-cursor wheel/pinch,
 * drag-to-pan, fit-window / fit-width / 1:1 presets, optional inverted dark
 * canvas, copy source, and PNG/SVG export.
 */
export function DiagramViewer({
  language,
  svg,
  source,
  editable,
  onEditSource,
  onClose,
}: DiagramViewerProps): ReactElement {
  const { t } = useI18n()
  const maskRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const svgHostRef = useRef<HTMLDivElement>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)
  const copyTimerRef = useRef<number | null>(null)
  const exportingRef = useRef(false)

  const prefix = useMemo(() => `md-dv-${++viewerInstanceSeq}-`, [])
  const prepared = useMemo(() => prepareSvgForLightbox(svg, prefix), [svg, prefix])
  const cardWidth = prepared.width + CARD_PADDING_PX * 2
  const cardHeight = prepared.height + CARD_PADDING_PX * 2

  const [preset, setPreset] = useState<ViewPreset>('fit')
  const [view, setView] = useState<ViewTransform>({ scale: 1, x: 0, y: 0 })
  const viewRef = useRef<ViewTransform>(view)
  viewRef.current = view
  const [dragging, setDragging] = useState(false)
  const [darkCanvas, setDarkCanvas] = useState<boolean>(readStoredDarkCanvas)
  const [copied, setCopied] = useState(false)
  const [saving, setSaving] = useState(false)

  const dragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    originX: number
    originY: number
    moved: boolean
    captured: boolean
  } | null>(null)
  const lastDragEndAtRef = useRef(0)

  // Inject the prepared vector SVG directly into the host element so React
  // never re-parses the SVG string on zoom/pan state updates.
  useEffect(() => {
    const host = svgHostRef.current
    if (!host) return
    host.innerHTML = prepared.svg
    return () => {
      host.innerHTML = ''
    }
  }, [prepared.svg])

  const getStageMetrics = useCallback(() => {
    const rect = stageRef.current?.getBoundingClientRect()
    const stageW = rect?.width || window.innerWidth
    const stageH = rect?.height || window.innerHeight
    const availW = Math.max(160, stageW - STAGE_PAD_X * 2)
    const availH = Math.max(160, stageH - STAGE_PAD_TOP - STAGE_PAD_BOTTOM)
    const centerYBias = (STAGE_PAD_TOP - STAGE_PAD_BOTTOM) / 2
    return {
      stageW,
      stageH,
      availW,
      availH,
      centerX: (rect?.left ?? 0) + stageW / 2,
      centerY: (rect?.top ?? 0) + stageH / 2,
      centerYBias,
    }
  }, [])

  const computeFit = useCallback((): ViewTransform => {
    const { availW, availH, centerYBias } = getStageMetrics()
    const scale = clampScale(
      Math.min(availW / cardWidth, availH / cardHeight, FIT_MAX_INITIAL_SCALE),
    )
    return { scale, x: 0, y: centerYBias }
  }, [cardWidth, cardHeight, getStageMetrics])

  const computeFitWidth = useCallback((): ViewTransform => {
    const { availW, availH, centerYBias } = getStageMetrics()
    const scale = clampScale(availW / cardWidth)
    const scaledH = cardHeight * scale
    // Tall diagrams align their top edge cleanly below the toolbar so reading starts at the top.
    const y = scaledH > availH ? centerYBias + (scaledH - availH) / 2 : centerYBias
    return { scale, x: 0, y }
  }, [cardWidth, cardHeight, getStageMetrics])

  const computeActual = useCallback((): ViewTransform => {
    const { availH, centerYBias } = getStageMetrics()
    const y = cardHeight > availH ? centerYBias + (cardHeight - availH) / 2 : centerYBias
    return { scale: 1, x: 0, y }
  }, [cardHeight, getStageMetrics])

  const applyPreset = useCallback(
    (next: Exclude<ViewPreset, 'free'>) => {
      setPreset(next)
      const nextView =
        next === 'fit' ? computeFit() : next === 'width' ? computeFitWidth() : computeActual()
      viewRef.current = nextView
      setView(nextView)
    },
    [computeActual, computeFit, computeFitWidth],
  )

  // Initial fit + keep fit/width presets responsive to window resizes.
  useEffect(() => {
    if (preset === 'free' || preset === 'actual') return
    const nextView = preset === 'fit' ? computeFit() : computeFitWidth()
    viewRef.current = nextView
    setView(nextView)
    const onResize = (): void => {
      const resized = preset === 'fit' ? computeFit() : computeFitWidth()
      viewRef.current = resized
      setView(resized)
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [preset, computeFit, computeFitWidth])

  // Zoom around an anchor point (relative to stage center) so the inspected detail stays pinned.
  const zoomAt = useCallback((factor: number, anchorX = 0, anchorY = 0) => {
    setPreset('free')
    setView((prev) => {
      const nextScale = clampScale(prev.scale * factor)
      const ratio = nextScale / prev.scale
      const next: ViewTransform = {
        scale: nextScale,
        x: anchorX - (anchorX - prev.x) * ratio,
        y: anchorY - (anchorY - prev.y) * ratio,
      }
      viewRef.current = next
      return next
    })
  }, [])

  const panBy = useCallback((dx: number, dy: number) => {
    setPreset('free')
    setView((prev) => {
      const next: ViewTransform = { scale: prev.scale, x: prev.x + dx, y: prev.y + dy }
      viewRef.current = next
      return next
    })
  }, [])

  // Focus initial close button on mount and restore prior focus on close.
  useEffect(() => {
    const mask = maskRef.current
    if (!mask) return
    if (document.activeElement instanceof HTMLElement) {
      restoreFocusRef.current = document.activeElement
    }
    const closeBtn = mask.querySelector<HTMLElement>('[data-diagview-close]')
    ;(closeBtn ?? mask).focus()
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
        copyTimerRef.current = null
      }
      const prev = restoreFocusRef.current
      if (prev && prev.isConnected) prev.focus()
    }
  }, [])

  // Native non-passive wheel listener so macOS trackpad pinch and mouse wheel zoom cleanly
  // toward the pointer without triggering browser page zoom or passive-listener warnings.
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault()
      event.stopPropagation()
      let delta = event.deltaY
      if (event.deltaMode === 1) delta *= 16
      else if (event.deltaMode === 2) delta *= window.innerHeight
      if (!Number.isFinite(delta) || delta === 0) return
      const sensitivity = event.ctrlKey ? 0.01 : 0.0022
      const exponent = Math.max(-0.45, Math.min(0.45, -delta * sensitivity))
      const factor = Math.exp(exponent)
      const rect = stage.getBoundingClientRect()
      const anchorX = event.clientX - (rect.left + rect.width / 2)
      const anchorY = event.clientY - (rect.top + rect.height / 2)
      zoomAt(factor, anchorX, anchorY)
    }
    stage.addEventListener('wheel', onWheel, { passive: false })
    return () => stage.removeEventListener('wheel', onWheel)
  }, [zoomAt])

  // Capture-phase keyboard controls so editor shortcuts behind the modal never fire.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === '+' || event.key === '=') {
        zoomAt(ZOOM_STEP)
      } else if (event.key === '-' || event.key === '_') {
        zoomAt(1 / ZOOM_STEP)
      } else if (event.key === '0') {
        applyPreset('actual')
      } else if (event.key === 'f' || event.key === 'F') {
        applyPreset('fit')
      } else if (event.key === 'w' || event.key === 'W') {
        applyPreset('width')
      } else if (event.key === 'ArrowUp') {
        panBy(0, event.shiftKey ? PAN_FAST_STEP_PX : PAN_STEP_PX)
      } else if (event.key === 'ArrowDown') {
        panBy(0, -(event.shiftKey ? PAN_FAST_STEP_PX : PAN_STEP_PX))
      } else if (event.key === 'ArrowLeft') {
        panBy(event.shiftKey ? PAN_FAST_STEP_PX : PAN_STEP_PX, 0)
      } else if (event.key === 'ArrowRight') {
        panBy(-(event.shiftKey ? PAN_FAST_STEP_PX : PAN_STEP_PX), 0)
      } else if ((event.key === 'e' || event.key === 'E') && editable && onEditSource) {
        event.preventDefault()
        event.stopPropagation()
        onClose()
        onEditSource()
        return
      } else {
        return
      }
      event.preventDefault()
      event.stopPropagation()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [applyPreset, editable, onClose, onEditSource, panBy, zoomAt])

  const onStagePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    const target = event.target as HTMLElement | null
    if (target?.closest('.md-diagview-bar, .md-diagview-hint')) return
    const current = viewRef.current
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: current.x,
      originY: current.y,
      moved: false,
      captured: false,
    }
  }

  const onStagePointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (!drag.moved && Math.hypot(dx, dy) <= DRAG_THRESHOLD_PX) return
    if (!drag.moved) {
      drag.moved = true
      setDragging(true)
      try {
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.captured = true
      } catch {
        // ignore synthetic pointer events without an active pointerId
      }
    }
    setPreset('free')
    const next: ViewTransform = {
      scale: viewRef.current.scale,
      x: drag.originX + dx,
      y: drag.originY + dy,
    }
    viewRef.current = next
    setView(next)
  }

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    if (drag.moved) lastDragEndAtRef.current = performance.now()
    const wasCaptured = drag.captured
    dragRef.current = null
    if (wasCaptured) {
      try {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId)
        }
      } catch {
        // ignore
      }
    }
    setDragging(false)
  }

  const onStageClick = (event: React.MouseEvent<HTMLDivElement>): void => {
    if (performance.now() - lastDragEndAtRef.current < 120) return
    if (event.target === stageRef.current) onClose()
  }

  const onCardDoubleClick = (event: React.MouseEvent<HTMLDivElement>): void => {
    event.preventDefault()
    event.stopPropagation()
    const fit = computeFit()
    if (viewRef.current.scale > fit.scale * 1.15) {
      applyPreset('fit')
      return
    }
    const stage = stageRef.current
    const rect = stage?.getBoundingClientRect()
    const anchorX = rect ? event.clientX - (rect.left + rect.width / 2) : 0
    const anchorY = rect ? event.clientY - (rect.top + rect.height / 2) : 0
    const targetScale = clampScale(Math.max(fit.scale * 2, 1.5))
    zoomAt(targetScale / viewRef.current.scale, anchorX, anchorY)
  }

  const toggleDarkCanvas = (): void => {
    setDarkCanvas((prev) => {
      const next = !prev
      writeStoredDarkCanvas(next)
      return next
    })
  }

  const copySource = (): void => {
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard
    if (!clipboard || typeof clipboard.writeText !== 'function') return
    void clipboard
      .writeText(source)
      .then(() => {
        if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
        setCopied(true)
        copyTimerRef.current = window.setTimeout(() => {
          copyTimerRef.current = null
          setCopied(false)
        }, COPIED_FEEDBACK_MS)
      })
      .catch(() => {})
  }

  const savePng = async (): Promise<void> => {
    if (exportingRef.current || typeof window.markdownApi?.saveImageAs !== 'function') return
    exportingRef.current = true
    setSaving(true)
    try {
      const dataUrl = await diagramSvgToPngDataUrl(svg)
      if (!dataUrl) {
        showToast(t('diagramExportFailed'), 'error')
        return
      }
      await window.markdownApi.saveImageAs(dataUrl)
    } catch {
      showToast(t('diagramExportFailed'), 'error')
    } finally {
      exportingRef.current = false
      setSaving(false)
    }
  }

  const saveSvg = async (): Promise<void> => {
    if (exportingRef.current || typeof window.markdownApi?.saveImageAs !== 'function') return
    exportingRef.current = true
    setSaving(true)
    try {
      const dataUrl = diagramSvgToDataUrl(svg)
      await window.markdownApi.saveImageAs(dataUrl)
    } catch {
      showToast(t('diagramExportFailed'), 'error')
    } finally {
      exportingRef.current = false
      setSaving(false)
    }
  }

  const handleMaskKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Tab') trapTab(maskRef.current, event)
  }

  const handleMaskBlur = (event: ReactFocusEvent<HTMLDivElement>): void => {
    const mask = maskRef.current
    if (!mask || event.relatedTarget) return
    mask.focus()
  }

  const canSave = typeof window.markdownApi?.saveImageAs === 'function'
  const zoomPercent = Math.round(view.scale * 100)

  return (
    <div
      className="md-diagview-mask"
      role="dialog"
      aria-modal="true"
      aria-label={t('diagramViewerTitle')}
      tabIndex={-1}
      ref={maskRef}
      onKeyDown={handleMaskKeyDown}
      onBlur={handleMaskBlur}
    >
      <div
        className="md-diagview-bar"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <span className="md-diagview-lang">{language}</span>
        <span className="md-diagview-sep" />
        <button
          type="button"
          className="md-diagview-btn"
          aria-label={t('zoomOut')}
          title={`${t('zoomOut')} (-)`}
          disabled={view.scale <= MIN_SCALE}
          onClick={() => zoomAt(1 / ZOOM_STEP)}
        >
          <Icon>
            <circle cx="7" cy="7" r="4.5" />
            <path d="M10.5 10.5L14 14M5 7h4" />
          </Icon>
        </button>
        <button
          type="button"
          className="md-diagview-zoom"
          aria-label={t('diagramResetZoom')}
          title={t('diagramResetZoom')}
          onClick={() => applyPreset('fit')}
        >
          {zoomPercent}%
        </button>
        <button
          type="button"
          className="md-diagview-btn"
          aria-label={t('zoomIn')}
          title={`${t('zoomIn')} (+)`}
          disabled={view.scale >= MAX_SCALE}
          onClick={() => zoomAt(ZOOM_STEP)}
        >
          <Icon>
            <circle cx="7" cy="7" r="4.5" />
            <path d="M10.5 10.5L14 14M5 7h4M7 5v4" />
          </Icon>
        </button>
        <span className="md-diagview-sep" />
        <button
          type="button"
          className={`md-diagview-btn${preset === 'fit' ? ' active' : ''}`}
          aria-label={t('imageFitWindow')}
          title={`${t('imageFitWindow')} (F)`}
          onClick={() => applyPreset('fit')}
        >
          <Icon>
            <path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" />
          </Icon>
        </button>
        <button
          type="button"
          className={`md-diagview-btn${preset === 'width' ? ' active' : ''}`}
          aria-label={t('diagramFitWidth')}
          title={`${t('diagramFitWidth')} (W)`}
          onClick={() => applyPreset('width')}
        >
          <Icon>
            <path d="M2 4v8M14 4v8M5.5 8h5M7 6.5L5.5 8 7 9.5M9 6.5L10.5 8 9 9.5" />
          </Icon>
        </button>
        <button
          type="button"
          className={`md-diagview-btn${preset === 'actual' || (preset === 'free' && zoomPercent === 100) ? ' active' : ''}`}
          aria-label={t('imageActualSize')}
          title={`${t('imageActualSize')} (0)`}
          onClick={() => applyPreset('actual')}
        >
          <span className="md-diagview-11">1:1</span>
        </button>
        <span className="md-diagview-sep" />
        <button
          type="button"
          className={`md-diagview-btn${darkCanvas ? ' active' : ''}`}
          aria-label={darkCanvas ? t('diagramLightCanvas') : t('diagramDarkCanvas')}
          title={darkCanvas ? t('diagramLightCanvas') : t('diagramDarkCanvas')}
          aria-pressed={darkCanvas}
          onClick={toggleDarkCanvas}
        >
          {darkCanvas ? (
            <Icon>
              <circle cx="8" cy="8" r="3" />
              <path d="M8 2v1.5M8 12.5V14M2 8h1.5M12.5 8H14M3.8 3.8l1 1M11.2 11.2l1 1M12.2 3.8l-1 1M4.8 11.2l-1 1" />
            </Icon>
          ) : (
            <Icon>
              <path d="M12.6 9.8A5.2 5.2 0 0 1 6.2 3.4 5.4 5.4 0 1 0 12.6 9.8Z" />
            </Icon>
          )}
        </button>
        <button
          type="button"
          className={`md-diagview-btn${copied ? ' copied' : ''}`}
          aria-label={copied ? t('codeCopied') : t('codeCopy')}
          title={copied ? t('codeCopied') : t('codeCopy')}
          onClick={copySource}
        >
          {copied ? (
            <Icon>
              <path d="M3 8.5l3.2 3.2L13 4.8" />
            </Icon>
          ) : (
            <Icon>
              <rect x="5.5" y="5.5" width="8" height="8" rx="1.6" />
              <path d="M10.5 3.5v-.4A1.6 1.6 0 0 0 8.9 1.5H3.1A1.6 1.6 0 0 0 1.5 3.1v5.8a1.6 1.6 0 0 0 1.6 1.6h.4" />
            </Icon>
          )}
        </button>
        {canSave && (
          <>
            <button
              type="button"
              className="md-diagview-btn md-diagview-text-btn"
              aria-label={t('diagramSavePng')}
              title={t('diagramSavePng')}
              disabled={saving}
              onClick={() => void savePng()}
            >
              PNG
            </button>
            <button
              type="button"
              className="md-diagview-btn md-diagview-text-btn"
              aria-label={t('diagramSaveSvg')}
              title={t('diagramSaveSvg')}
              disabled={saving}
              onClick={() => void saveSvg()}
            >
              SVG
            </button>
          </>
        )}
        {editable && onEditSource && (
          <button
            type="button"
            className="md-diagview-btn"
            aria-label={t('diagramEditSource')}
            title={`${t('diagramEditSource')} (E)`}
            onClick={() => {
              onClose()
              onEditSource()
            }}
          >
            <Icon>
              <path d="M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5M9 3l-2 10" />
            </Icon>
          </button>
        )}
        <span className="md-diagview-sep" />
        <button
          type="button"
          className="md-diagview-btn"
          aria-label={t('closeEsc')}
          title={t('closeEsc')}
          data-diagview-close="true"
          onClick={onClose}
        >
          <Icon>
            <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
          </Icon>
        </button>
      </div>

      <div
        className={`md-diagview-stage${dragging ? ' dragging' : ''}`}
        ref={stageRef}
        onPointerDown={onStagePointerDown}
        onPointerMove={onStagePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onClick={onStageClick}
      >
        <div
          className={`md-diagview-card${darkCanvas ? ' md-diagview-card--dark' : ''}`}
          ref={cardRef}
          onDoubleClick={onCardDoubleClick}
          style={{
            width: cardWidth,
            height: cardHeight,
            transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`,
          }}
        >
          <div className="md-diagview-svg" ref={svgHostRef} />
        </div>
      </div>

      <div className="md-diagview-hint" aria-hidden="true">
        {t('diagramViewerHint')}
      </div>
    </div>
  )
}
