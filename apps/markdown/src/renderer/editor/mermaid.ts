import type { Mermaid } from 'mermaid'
import type { DiagramResult } from './diagrams'

export const MERMAID_LANGUAGE = 'mermaid'

export const MERMAID_TEMPLATE = [
  '```mermaid',
  'flowchart LR',
  '    A[Start] --> B{Decision}',
  '    B -->|Yes| C[Done]',
  '    B -->|No| A',
  '```',
].join('\n')

let loading: Promise<Mermaid> | null = null

/** Bounded LRU cache of successful Mermaid SVGs so remounts and view toggles stay flicker-free. */
const MAX_MERMAID_CACHE = 64
const svgCache = new Map<string, DiagramResult>()

export function getCachedMermaid(source: string): DiagramResult | undefined {
  const hit = svgCache.get(source)
  if (!hit) return undefined
  svgCache.delete(source)
  svgCache.set(source, hit)
  return hit
}

function setCachedMermaid(source: string, result: DiagramResult): void {
  if (!result.ok) return
  if (svgCache.has(source)) svgCache.delete(source)
  else if (svgCache.size >= MAX_MERMAID_CACHE) {
    const oldest = svgCache.keys().next().value
    if (oldest !== undefined) svgCache.delete(oldest)
  }
  svgCache.set(source, result)
}

/** Test hook: reset cached SVGs and lazy loader state. */
export function resetMermaidCacheForTests(): void {
  svgCache.clear()
  loading = null
}

/** Loaded on first use so documents without diagrams never pay for the bundle */
export function loadMermaid(
  loader: () => Promise<{ default: Mermaid }> = () => import('mermaid'),
): Promise<Mermaid> {
  if (!loading) {
    loading = loader()
      .then(({ default: mermaid }) => {
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          // diagrams are document content: one fixed theme in both UI themes
          theme: 'default',
          // SVG text labels instead of <foreignObject> so the diagram can be drawn
          // onto a canvas (docx export) without tainting it
          htmlLabels: false,
          flowchart: { htmlLabels: false },
          suppressErrorRendering: true,
        })
        return mermaid
      })
      .catch((err) => {
        // Never poison the singleton cache on a transient dynamic-import failure.
        loading = null
        throw err
      })
  }
  return loading
}

let renderSeq = 0
/** Serializes mermaid.render calls so concurrent diagrams never collide on Mermaid's scratch DOM. */
let renderTail: Promise<void> = Promise.resolve()

function enqueueMermaidRender<T>(task: () => Promise<T>): Promise<T> {
  const run = renderTail.then(task, task)
  renderTail = run.then(
    () => undefined,
    () => undefined,
  )
  return run
}

export async function renderMermaid(
  source: string,
  deps?: { load?: () => Promise<Mermaid> },
): Promise<DiagramResult> {
  const cached = getCachedMermaid(source)
  if (cached) return cached
  return enqueueMermaidRender(async () => {
    const hitAfterWait = getCachedMermaid(source)
    if (hitAfterWait) return hitAfterWait
    let mermaid: Mermaid
    try {
      mermaid = await (deps?.load ?? loadMermaid)()
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
    try {
      const { svg } = await mermaid.render(`md-mermaid-${++renderSeq}`, source)
      const result: DiagramResult = { ok: true, svg }
      setCachedMermaid(source, result)
      return result
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })
}
