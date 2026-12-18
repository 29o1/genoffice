import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

type PdfjsModule = typeof import('pdfjs-dist/legacy/build/pdf.mjs')

interface PdfjsRuntimePaths {
  pdfModulePath: string
  workerModulePath: string
  standardFontDataUrl?: string
}

// Locate the single canonical pdf.js runtime: in packaged Electron builds it
// lives in Resources/modules/pdf/renderer/pdfjs/ alongside standard_fonts; in
// dev/test/CLI environments fall back to node_modules/pdfjs-dist.
function resolvePdfjsRuntimePaths(): PdfjsRuntimePaths {
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  if (resourcesPath) {
    const packagedDir = join(resourcesPath, 'modules', 'pdf', 'renderer', 'pdfjs')
    const pdfModulePath = join(packagedDir, 'pdf.min.mjs')
    const workerModulePath = join(packagedDir, 'pdf.worker.min.mjs')
    if (existsSync(pdfModulePath) && existsSync(workerModulePath)) {
      const fontsDir = join(packagedDir, 'standard_fonts')
      return {
        pdfModulePath,
        workerModulePath,
        standardFontDataUrl: existsSync(fontsDir) ? `${fontsDir}/` : undefined,
      }
    }
  }
  const require = createRequire(import.meta.url)
  const pdfModulePath = require.resolve('pdfjs-dist/legacy/build/pdf.min.mjs')
  const workerModulePath = require.resolve('pdfjs-dist/legacy/build/pdf.worker.min.mjs')
  const fontsDir = join(dirname(pdfModulePath), '..', '..', 'standard_fonts')
  return {
    pdfModulePath,
    workerModulePath,
    standardFontDataUrl: existsSync(fontsDir) ? `${fontsDir}/` : undefined,
  }
}

// Dynamic ESM import with a runtime file:// URL so app.asar never bundles
// duplicate copies of pdf.worker.mjs (2.34 MB) or pdf.mjs (1.01 MB).
function runtimeImport(filePath: string): Promise<unknown> {
  return import(/* @vite-ignore */ pathToFileURL(filePath).href)
}

/**
 * pdfjs's Node compat layer borrows DOMMatrix from the optional dep @napi-rs/canvas,
 * and pdf.mjs calls `new DOMMatrix()` at module top level — in the packaged build
 * (no node_modules inside asar) the require fails, so the import throws
 * "DOMMatrix is not defined" and PDF attachment parsing breaks entirely (not
 * reproducible in dev since the dep happens to be present). Text extraction only
 * needs a tiny subset of 2D affine matrices, so ship a pure-JS fallback that
 * doesn't depend on packaging layout.
 */
function installDomMatrixPolyfill(): void {
  const g = globalThis as { DOMMatrix?: unknown }
  if (g.DOMMatrix) return
  class DOMMatrixPolyfill {
    a = 1
    b = 0
    c = 0
    d = 1
    e = 0
    f = 0
    constructor(init?: number[] | DOMMatrixPolyfill) {
      if (Array.isArray(init) && init.length >= 6) {
        ;[this.a, this.b, this.c, this.d, this.e, this.f] = init as [
          number,
          number,
          number,
          number,
          number,
          number,
        ]
      } else if (init && typeof init === 'object') {
        const m = init as DOMMatrixPolyfill
        this.a = m.a
        this.b = m.b
        this.c = m.c
        this.d = m.d
        this.e = m.e
        this.f = m.f
      }
    }
    get is2D(): boolean {
      return true
    }
    get isIdentity(): boolean {
      return (
        this.a === 1 && this.b === 0 && this.c === 0 && this.d === 1 && this.e === 0 && this.f === 0
      )
    }
    /** this × other (DOM spec semantics: result applied to a point = this(other(p))) */
    #product(o: DOMMatrixPolyfill): [number, number, number, number, number, number] {
      return [
        this.a * o.a + this.c * o.b,
        this.b * o.a + this.d * o.b,
        this.a * o.c + this.c * o.d,
        this.b * o.c + this.d * o.d,
        this.a * o.e + this.c * o.f + this.e,
        this.b * o.e + this.d * o.f + this.f,
      ]
    }
    #assign(v: [number, number, number, number, number, number]): this {
      ;[this.a, this.b, this.c, this.d, this.e, this.f] = v
      return this
    }
    multiply(o: DOMMatrixPolyfill): DOMMatrixPolyfill {
      return new DOMMatrixPolyfill(this.#product(o))
    }
    multiplySelf(o: DOMMatrixPolyfill): this {
      return this.#assign(this.#product(o))
    }
    preMultiplySelf(o: DOMMatrixPolyfill): this {
      return this.#assign(o.#product(this))
    }
    translate(tx = 0, ty = 0): DOMMatrixPolyfill {
      return this.multiply(new DOMMatrixPolyfill([1, 0, 0, 1, tx, ty]))
    }
    translateSelf(tx = 0, ty = 0): this {
      return this.multiplySelf(new DOMMatrixPolyfill([1, 0, 0, 1, tx, ty]))
    }
    scale(sx = 1, sy?: number): DOMMatrixPolyfill {
      return this.multiply(new DOMMatrixPolyfill([sx, 0, 0, sy ?? sx, 0, 0]))
    }
    scaleSelf(sx = 1, sy?: number): this {
      return this.multiplySelf(new DOMMatrixPolyfill([sx, 0, 0, sy ?? sx, 0, 0]))
    }
    invertSelf(): this {
      const { a, b, c, d, e, f } = this
      const det = a * d - b * c
      if (!det || !Number.isFinite(det)) return this.#assign([NaN, NaN, NaN, NaN, NaN, NaN])
      return this.#assign([
        d / det,
        -b / det,
        -c / det,
        a / det,
        (c * f - d * e) / det,
        (b * e - a * f) / det,
      ])
    }
    inverse(): DOMMatrixPolyfill {
      return new DOMMatrixPolyfill(this).invertSelf()
    }
    transformPoint(p: { x?: number; y?: number } = {}): {
      x: number
      y: number
      z: number
      w: number
    } {
      const x = p.x ?? 0
      const y = p.y ?? 0
      return {
        x: this.a * x + this.c * y + this.e,
        y: this.b * x + this.d * y + this.f,
        z: 0,
        w: 1,
      }
    }
  }
  g.DOMMatrix = DOMMatrixPolyfill
}

export interface PdfToTextOptions {
  /** Prefix each page with a 1-based `[Page N]` heading so downstream citations can locate pages */
  pageMarkers?: boolean
}

/** extract text from a pdf with pdfjs-dist (pure JS, no native deps), one section per page */
export async function pdfToText(bytes: Uint8Array, opts: PdfToTextOptions = {}): Promise<string> {
  installDomMatrixPolyfill()
  const paths = resolvePdfjsRuntimePaths()
  // Explicitly import the worker module (its top level registers globalThis.pdfjsWorker,
  // which the fake worker prefers) — otherwise pdfjs looks up pdf.worker.mjs by path at
  // runtime and fails with "Setting up fake worker failed".
  await runtimeImport(paths.workerModulePath)
  const { getDocument } = (await runtimeImport(paths.pdfModulePath)) as PdfjsModule
  const fontUrl = paths.standardFontDataUrl
  // pdfjs-dist 6.x removed PDFDocumentProxy.destroy(); cleanup goes through the loading task
  const loadingTask = getDocument({
    // pdfjs transfers the given buffer, so pass a copy
    data: new Uint8Array(bytes),
    useSystemFonts: true,
    ...(fontUrl ? { standardFontDataUrl: fontUrl } : {}),
    verbosity: 0,
  })
  const doc = await loadingTask.promise
  try {
    const pages: string[] = []
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      const content = await page.getTextContent()
      let text = ''
      let prev: { endX: number; y: number; size: number } | undefined
      for (const item of content.items) {
        if (!('str' in item)) continue
        const [a, b, , , x, y] = item.transform
        const size = item.height || Math.hypot(a, b) || 1
        if (prev && item.str.trim()) {
          const sameLine = Math.abs(y - prev.y) <= Math.min(size, prev.size) * 0.5
          if (!sameLine) {
            if (!text.endsWith('\n')) text += '\n'
          } else if (
            Math.abs(x - prev.endX) > size * 0.25 &&
            !/\s$/.test(text) &&
            !/^\s/.test(item.str)
          )
            text += ' '
        }
        text += item.str
        if (item.hasEOL) text += '\n'
        if (item.str.trim()) prev = { endX: x + item.width, y, size }
      }
      const trimmed = text.trim()
      pages.push(opts.pageMarkers ? (trimmed ? `[Page ${i}]\n${trimmed}` : `[Page ${i}]`) : trimmed)
      page.cleanup()
    }
    return pages.join('\n\n')
  } finally {
    await loadingTask.destroy()
  }
}
