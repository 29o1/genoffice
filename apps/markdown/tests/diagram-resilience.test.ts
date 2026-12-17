import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mermaid } from 'mermaid'
import {
  getCachedMermaid,
  loadMermaid,
  renderMermaid,
  resetMermaidCacheForTests,
} from '../src/renderer/editor/mermaid'
import {
  getCachedWavedrom,
  renderWavedrom,
  resetWavedromCacheForTests,
} from '../src/renderer/editor/wavedrom'

beforeEach(() => {
  resetMermaidCacheForTests()
  resetWavedromCacheForTests()
})

describe('diagram resilience (cache recovery, LRU bound, concurrency serialization)', () => {
  it('clears poisoned mermaid loader promise after a transient import failure', async () => {
    let attempts = 0
    const fakeMermaid = {
      initialize: vi.fn(),
      render: vi.fn(async (_id: string, src: string) => ({ svg: `<svg>${src}</svg>` })),
    } as unknown as Mermaid

    const loader = async () => {
      attempts++
      if (attempts === 1) throw new Error('transient chunk failure')
      return { default: fakeMermaid }
    }

    await expect(loadMermaid(loader)).rejects.toThrow('transient chunk failure')
    const recovered = await loadMermaid(loader)
    expect(recovered).toBe(fakeMermaid)
    expect(attempts).toBe(2)
  })

  it('caches successful mermaid renders and enforces the bounded LRU cap', async () => {
    const render = vi.fn(async (_id: string, src: string) => ({
      svg: `<svg data-src="${src}"/>`,
    }))
    const fakeMermaid = { initialize: vi.fn(), render } as unknown as Mermaid
    const load = async () => fakeMermaid

    const first = await renderMermaid('graph TD; A-->B', { load })
    expect(first).toEqual({ ok: true, svg: '<svg data-src="graph TD; A-->B"/>' })
    expect(getCachedMermaid('graph TD; A-->B')).toEqual(first)

    // Second render hits the cache without calling mermaid.render again.
    const second = await renderMermaid('graph TD; A-->B', { load })
    expect(second).toEqual(first)
    expect(render).toHaveBeenCalledTimes(1)

    // Fill past 64 entries so the oldest entry is evicted.
    for (let i = 0; i < 65; i++) {
      await renderMermaid(`graph TD; N${i}-->M${i}`, { load })
    }
    expect(getCachedMermaid('graph TD; A-->B')).toBeUndefined()
    expect(getCachedMermaid('graph TD; N64-->M64')).toBeDefined()
  })

  it('serializes concurrent mermaid.render calls to prevent DOM collisions', async () => {
    let active = 0
    let maxActive = 0
    const fakeMermaid = {
      initialize: vi.fn(),
      render: vi.fn(async (_id: string, src: string) => {
        active++
        maxActive = Math.max(maxActive, active)
        await new Promise((r) => setTimeout(r, 10))
        active--
        return { svg: `<svg>${src}</svg>` }
      }),
    } as unknown as Mermaid
    const load = async () => fakeMermaid

    const results = await Promise.all([
      renderMermaid('graph LR; A-->1', { load }),
      renderMermaid('graph LR; A-->2', { load }),
      renderMermaid('graph LR; A-->3', { load }),
    ])
    expect(results.every((r) => r.ok)).toBe(true)
    expect(maxActive).toBe(1)
  })

  it('does not cache failed diagram renders', async () => {
    const fakeMermaid = {
      initialize: vi.fn(),
      render: vi.fn(async () => {
        throw new Error('syntax error')
      }),
    } as unknown as Mermaid
    const res = await renderMermaid('bad syntax', { load: async () => fakeMermaid })
    expect(res.ok).toBe(false)
    expect(getCachedMermaid('bad syntax')).toBeUndefined()
  })

  it('exposes clean wavedrom cache reset semantics', async () => {
    expect(getCachedWavedrom('{ signal: [] }')).toBeUndefined()
    const bad = await renderWavedrom('not wavejson')
    expect(bad.ok).toBe(false)
    expect(getCachedWavedrom('not wavejson')).toBeUndefined()
  })
})
