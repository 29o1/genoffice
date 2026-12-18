// @vitest-environment jsdom
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { EditorContent } from '@tiptap/react'
import { buildExtensions } from '../src/renderer/editor/extensions'
import {
  VIEW_DIAGRAM_EVENT,
  diagramSvgToDataUrl,
  extractSvgIntrinsicSize,
  prepareSvgForLightbox,
  scopeSvgIds,
  type DiagramInspectRequest,
} from '../src/renderer/editor/diagramSvg'
import { DiagramViewer } from '../src/renderer/components/DiagramViewer'
import { buildPrintHtml } from '../src/renderer/export/printHtml'

const SAMPLE_MERMAID_SVG = [
  '<svg id="md-mermaid-1" width="100%" style="max-width: 1200px; background: transparent;" viewBox="-20 -10 1200 720">',
  '<style>#md-mermaid-1{font-family:sans-serif;}#md-mermaid-1 .actor{fill:#ececff;stroke:#9370db;}#md-mermaid-1_box{fill:#ffffff;}</style>',
  '<defs><marker id="md-mermaid-1_arrow" viewBox="0 0 10 10"><path d="M0,0 L10,5 L0,10 z"/></marker>',
  '<g id="md-mermaid-1_box"><rect width="40" height="20"/></g></defs>',
  '<line x1="0" y1="0" x2="100" y2="0" marker-end="url(#md-mermaid-1_arrow)"/>',
  '<use xlink:href="#md-mermaid-1_box" href="#md-mermaid-1_box"/>',
  '<text>Process Pool / Cold Start</text>',
  '</svg>',
].join('')

const cleanups: Array<() => void> = []

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
  sessionStorage.clear()
})

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 15))
  }
  throw new Error('waitFor timed out')
}

describe('diagramSvg helpers', () => {
  it('isolates SVG IDs, markers, hrefs, and CSS selectors without altering hex colors', () => {
    const out = scopeSvgIds(SAMPLE_MERMAID_SVG, 'lb-')
    expect(out).toContain('id="lb-md-mermaid-1"')
    expect(out).toContain('id="lb-md-mermaid-1_arrow"')
    expect(out).toContain('id="lb-md-mermaid-1_box"')
    expect(out).toContain('marker-end="url(#lb-md-mermaid-1_arrow)"')
    expect(out).toContain('xlink:href="#lb-md-mermaid-1_box"')
    expect(out).toContain('href="#lb-md-mermaid-1_box"')
    expect(out).toContain('#lb-md-mermaid-1{font-family:sans-serif;}')
    expect(out).toContain('#lb-md-mermaid-1 .actor{fill:#ececff;stroke:#9370db;}')
    expect(out).toContain('#lb-md-mermaid-1_box{fill:#ffffff;}')
  })

  it('prepares lightbox SVG with pinned intrinsic dimensions and strips root max-width', () => {
    const prepared = prepareSvgForLightbox(SAMPLE_MERMAID_SVG, 'view-')
    expect(prepared.width).toBe(1200)
    expect(prepared.height).toBe(720)
    expect(prepared.svg).toContain('width="1200" height="720"')
    expect(prepared.svg).not.toContain('max-width:')
    expect(prepared.svg).toContain('id="view-md-mermaid-1"')
  })

  it('falls back to numeric root width/height when viewBox is absent', () => {
    expect(extractSvgIntrinsicSize('<svg width="640" height="360"></svg>')).toEqual({
      width: 640,
      height: 360,
    })
    expect(extractSvgIntrinsicSize('<svg width="100%" height="auto"></svg>')).toBeNull()
  })

  it('encodes UTF-8 SVG content cleanly into a base64 data URI', () => {
    const url = diagramSvgToDataUrl('<svg viewBox="0 0 100 50"><text>架构图</text></svg>')
    expect(url.startsWith('data:image/svg+xml;base64,')).toBe(true)
    const decoded = new TextDecoder().decode(
      Uint8Array.from(atob(url.slice('data:image/svg+xml;base64,'.length)), (c) => c.charCodeAt(0)),
    )
    expect(decoded).toContain('xmlns="http://www.w3.org/2000/svg"')
    expect(decoded).toContain('width="100" height="50"')
    expect(decoded).toContain('架构图')
  })
})

describe('DiagramViewer lightbox', () => {
  it('supports zoom controls, fit-width/1:1 presets, dark canvas toggle, keyboard navigation, and Esc close', () => {
    const onClose = vi.fn()
    const onEditSource = vi.fn()
    const trigger = document.createElement('button')
    document.body.appendChild(trigger)
    trigger.focus()

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    cleanups.push(() => {
      act(() => root.unmount())
      host.remove()
      trigger.remove()
    })

    act(() => {
      root.render(
        createElement(DiagramViewer, {
          language: 'mermaid',
          svg: SAMPLE_MERMAID_SVG,
          source: 'sequenceDiagram\nA->>B: hi',
          editable: true,
          onEditSource,
          onClose,
        }),
      )
    })

    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')
    expect(dialog).not.toBeNull()
    expect(host.querySelector('.md-diagview-svg svg')).not.toBeNull()
    expect(host.querySelector('.md-diagview-svg svg')?.id).not.toBe('md-mermaid-1')

    const zoomReadout = () =>
      Number.parseInt(host.querySelector('.md-diagview-zoom')?.textContent ?? '0', 10)
    const initialZoom = zoomReadout()
    expect(initialZoom).toBeGreaterThan(0)

    // Keyboard '+' zooms in and '-' zooms back out
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true }))
    })
    const zoomedIn = zoomReadout()
    expect(zoomedIn).toBeGreaterThan(initialZoom)

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '0', bubbles: true }))
    })
    expect(zoomReadout()).toBe(100)

    // Toggle dark canvas mode
    const darkToggle = host.querySelector<HTMLButtonElement>('button[aria-pressed]')!
    expect(darkToggle.getAttribute('aria-pressed')).toBe('false')
    act(() => {
      darkToggle.click()
    })
    expect(darkToggle.getAttribute('aria-pressed')).toBe('true')
    expect(host.querySelector('.md-diagview-card--dark')).not.toBeNull()

    // 'e' closes and invokes onEditSource when editable
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onEditSource).toHaveBeenCalledTimes(1)

    // Escape closes as well
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})

describe('CodeBlockNodeView inline diagram zoom & inspect trigger', () => {
  it('supports inline zoom, print cleanup, and click-to-inspect in both Edit and Read modes', async () => {
    const editor = new Editor({
      extensions: buildExtensions({}),
      content: '```wavedrom\n{ "signal": [{ "name": "clk", "wave": "p.." }] }\n```\n',
      contentType: 'markdown',
      editable: true,
    })
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const received: DiagramInspectRequest[] = []
    const onInspect = (event: Event) =>
      received.push((event as CustomEvent<DiagramInspectRequest>).detail)
    window.addEventListener(VIEW_DIAGRAM_EVENT, onInspect)
    cleanups.push(() => {
      window.removeEventListener(VIEW_DIAGRAM_EVENT, onInspect)
      act(() => root.unmount())
      editor.destroy()
      container.remove()
    })

    await act(async () => {
      root.render(createElement(EditorContent, { editor }))
      await Promise.resolve()
    })

    await waitFor(() => container.querySelector('.md-diagram-preview svg') !== null)

    const zoomInBtn = container.querySelector<HTMLButtonElement>('.md-diagram-zoom-in')!
    const zoomResetBtn = container.querySelector<HTMLButtonElement>('.md-diagram-zoom-value')!
    const stage = container.querySelector<HTMLElement>('.md-diagram-stage')!
    expect(zoomResetBtn.textContent).toBe('100%')

    act(() => {
      zoomInBtn.click()
      zoomInBtn.click()
    })
    expect(zoomResetBtn.textContent).toBe('150%')
    expect(stage.style.width).toBe('150%')
    expect(container.querySelector('.md-codeblock')?.classList.contains('md-diagram-zoomed')).toBe(
      true,
    )

    // Printing strips inline zoom state so exported sheets stay cleanly fitted
    const printed = buildPrintHtml(container, 'Test')
    expect(printed).not.toContain('md-diagram-zoomed')
    expect(printed).not.toContain('width: 150%')

    act(() => {
      zoomResetBtn.click()
    })
    expect(zoomResetBtn.textContent).toBe('100%')
    expect(stage.style.width).toBe('')

    // Clicking the diagram preview dispatches VIEW_DIAGRAM_EVENT in Edit mode
    const preview = container.querySelector<HTMLElement>('.md-diagram-preview')!
    act(() => {
      preview.click()
    })
    expect(received).toHaveLength(1)
    expect(received[0]!.language).toBe('wavedrom')
    expect(received[0]!.editable).toBe(true)
    expect(typeof received[0]!.onEditSource).toBe('function')

    // Switch to Read mode: clicking still opens the viewer with editable=false
    act(() => {
      editor.setEditable(false, false)
      editor.view.dispatch(editor.state.tr.setMeta('uiOnly', true).setMeta('addToHistory', false))
    })
    await waitFor(
      () => container.querySelector<HTMLButtonElement>('.md-diagram-edit-btn')?.hidden === true,
    )
    act(() => {
      preview.click()
    })
    expect(received).toHaveLength(2)
    expect(received[1]!.editable).toBe(false)
    expect(received[1]!.onEditSource).toBeUndefined()
  })
})
