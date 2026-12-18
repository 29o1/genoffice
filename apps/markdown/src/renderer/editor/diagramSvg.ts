import {
  DIAGRAM_MAX_WIDTH_PX,
  diagramSvgToPng,
  parseSvgViewBox,
  pinSvgIntrinsicSize,
} from './diagrams'
import type { DiagramLanguage } from './diagrams'

/** Renderer-local event dispatched when a user opens a rendered diagram in the full-screen viewer. */
export const VIEW_DIAGRAM_EVENT = 'markdown-view-diagram'

export interface DiagramInspectRequest {
  readonly language: DiagramLanguage
  readonly svg: string
  readonly source: string
  readonly editable: boolean
  readonly onEditSource?: () => void
}

export interface PreparedLightboxSvg {
  readonly svg: string
  readonly width: number
  readonly height: number
}

const FALLBACK_SVG_WIDTH = 800
const FALLBACK_SVG_HEIGHT = 600
const ID_ATTR_RE = /\bid\s*=\s*(?:"([^"]+)"|'([^']+)')/g
const HEX_COLOR_RE = /^(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function parseRootNumericDim(svg: string, attr: 'width' | 'height'): number | null {
  const rootMatch = /<svg\b[^>]*>/i.exec(svg)
  if (!rootMatch) return null
  const re = new RegExp(`\\b${attr}\\s*=\\s*(?:"([^"]+)"|'([^']+)')`, 'i')
  const match = re.exec(rootMatch[0])
  const raw = (match?.[1] ?? match?.[2] ?? '').trim()
  if (!raw || raw.endsWith('%')) return null
  const num = Number.parseFloat(raw)
  return Number.isFinite(num) && num > 0 ? Math.ceil(num) : null
}

/** Extract positive finite intrinsic dimensions from viewBox or numeric root width/height. */
export function extractSvgIntrinsicSize(svg: string): { width: number; height: number } | null {
  const fromViewBox = parseSvgViewBox(svg)
  if (fromViewBox) return fromViewBox
  const width = parseRootNumericDim(svg, 'width')
  const height = parseRootNumericDim(svg, 'height')
  if (width && height) return { width, height }
  return null
}

/**
 * Namespace all internal SVG IDs and references (`url(#id)`, `href="#id"`,
 * `<style>` selectors) so a cloned inline SVG inside the lightbox never
 * collides with the document's live SVG markers, clipPaths, or scoped styles.
 */
export function scopeSvgIds(svg: string, prefix: string): string {
  if (!svg || !prefix) return svg
  const ids = new Set<string>()
  for (const match of svg.matchAll(ID_ATTR_RE)) {
    const id = match[1] ?? match[2]
    if (id) ids.add(id)
  }
  if (ids.size === 0) return svg

  // Longest IDs first so prefix-overlapping IDs (e.g. `foo` and `foo-bar`) never split cleanly.
  const sorted = [...ids].sort((a, b) => b.length - a.length)
  const idPattern = sorted.map(escapeRegExp).join('|')
  const styleSelectorIds = sorted.filter((id) => !HEX_COLOR_RE.test(id))
  const styleIdPattern = styleSelectorIds.map(escapeRegExp).join('|')

  // Rewrite `id="..."` attributes.
  let out = svg.replace(
    ID_ATTR_RE,
    (full, doubleQuoted: string | undefined, singleQuoted: string | undefined) => {
      const id = doubleQuoted ?? singleQuoted
      if (!id || !ids.has(id)) return full
      const quote = doubleQuoted !== undefined ? '"' : "'"
      return `id=${quote}${prefix}${id}${quote}`
    },
  )

  // Rewrite `url(#id)`, `url("#id")`, and `url('#id')` references.
  const urlRefRe = new RegExp(`url\\((["']?)#(${idPattern})\\1\\)`, 'g')
  out = out.replace(
    urlRefRe,
    (_full, quote: string, id: string) => `url(${quote}#${prefix}${id}${quote})`,
  )

  // Rewrite `href="#id"` and `xlink:href="#id"` references.
  const hrefRefRe = new RegExp(`(\\b(?:xlink:)?href\\s*=\\s*)(["'])#(${idPattern})\\2`, 'g')
  out = out.replace(hrefRefRe, (_full, attrPrefix: string, quote: string, id: string) => {
    return `${attrPrefix}${quote}#${prefix}${id}${quote}`
  })

  // Rewrite `#id` selectors inside `<style>` blocks without touching hex color property values.
  if (styleIdPattern) {
    const selectorIdRe = new RegExp(`#(${styleIdPattern})(?![A-Za-z0-9_-])`, 'g')
    out = out.replace(
      /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi,
      (_full, open: string, css: string, close: string) => {
        const rewritten = css.replace(
          /([^{}]+)(\{[^}]*\})/g,
          (_rule, selector: string, body: string) => {
            const scopedSelector = selector.replace(
              selectorIdRe,
              (_m, id: string) => `#${prefix}${id}`,
            )
            const scopedBody = body.replace(
              urlRefRe,
              (_m, quote: string, id: string) => `url(${quote}#${prefix}${id}${quote})`,
            )
            return `${scopedSelector}${scopedBody}`
          },
        )
        return `${open}${rewritten}${close}`
      },
    )
  }

  return out
}

function stripRootMaxWidth(svg: string): string {
  return svg.replace(/<svg\b[^>]*>/i, (tag) =>
    tag.replace(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i, (_full, dq?: string, sq?: string) => {
      const quote = dq !== undefined ? '"' : "'"
      const raw = dq ?? sq ?? ''
      const cleaned = raw
        .split(';')
        .map((part) => part.trim())
        .filter((part) => part && !/^(?:max-width|width|height)\s*:/i.test(part))
        .join('; ')
      return cleaned ? `style=${quote}${cleaned}${quote}` : ''
    }),
  )
}

/**
 * Prepare a rendered diagram SVG for crisp vector rendering inside the
 * full-screen lightbox: isolates duplicate IDs, removes inline max-width caps,
 * and pins explicit intrinsic dimensions.
 */
export function prepareSvgForLightbox(svg: string, prefix = 'md-diagview-'): PreparedLightboxSvg {
  const size = extractSvgIntrinsicSize(svg) ?? {
    width: FALLBACK_SVG_WIDTH,
    height: FALLBACK_SVG_HEIGHT,
  }
  const scoped = scopeSvgIds(svg, prefix)
  const unCapped = stripRootMaxWidth(scoped)
  const pinned = pinSvgIntrinsicSize(unCapped, size.width, size.height)
  return {
    svg: pinned,
    width: size.width,
    height: size.height,
  }
}

/** Encode a rendered diagram SVG into a standalone `data:image/svg+xml;base64,...` URI. */
export function diagramSvgToDataUrl(svg: string): string {
  const size = extractSvgIntrinsicSize(svg)
  let normalized = size ? pinSvgIntrinsicSize(svg, size.width, size.height) : svg
  if (!/\bxmlns\s*=/.test(normalized.slice(0, 300))) {
    normalized = normalized.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"')
  }
  const bytes = new TextEncoder().encode(normalized)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return `data:image/svg+xml;base64,${btoa(binary)}`
}

/** Rasterize a rendered diagram SVG into a HiDPI `data:image/png;base64,...` URI. */
export async function diagramSvgToPngDataUrl(svg: string): Promise<string | null> {
  const png = await diagramSvgToPng(svg, DIAGRAM_MAX_WIDTH_PX)
  if (!png) return null
  return `data:image/png;base64,${png.base64}`
}
