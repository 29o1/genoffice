import { describe, expect, it, vi } from 'vitest'
import { gotoTabTarget, parseOpenPage } from '../src/main/control-handlers'

describe('tab goto helper', () => {
  const fakeWebContents = (replies: unknown[]) => {
    const executeJavaScript = vi.fn(async () => replies.shift())
    return {
      wc: { isDestroyed: () => false, isLoading: () => false, executeJavaScript } as never,
      executeJavaScript,
    }
  }

  it('validates optional open-path page targets and relays gotoTabTarget to PDF tabs', async () => {
    expect(parseOpenPage(undefined)).toBeUndefined()
    expect(parseOpenPage({ page: 0 })).toBeUndefined()
    expect(parseOpenPage({ page: -3 })).toBeUndefined()
    expect(parseOpenPage({ page: 2.5 })).toBeUndefined()
    expect(parseOpenPage({ page: '3' })).toBeUndefined()
    expect(parseOpenPage({ page: 4 })).toBe(4)

    const { wc, executeJavaScript } = fakeWebContents([
      { status: 'not_ready' },
      { status: 'ok', result: { page: 4 } },
    ])
    const reply = await gotoTabTarget(wc, { kind: 'page', page: 4 }, 2000)
    expect(reply).toEqual({ ok: true, result: { page: 4 } })
    expect(executeJavaScript).toHaveBeenCalledTimes(2)
    expect(executeJavaScript.mock.calls[0]?.[0]).toContain(
      JSON.stringify({ cmd: 'goto', target: { kind: 'page', page: 4 } }),
    )

    const destroyedExec = vi.fn()
    const destroyedWc = {
      isDestroyed: () => true,
      isLoading: () => false,
      executeJavaScript: destroyedExec,
    } as unknown as Parameters<typeof gotoTabTarget>[0]
    const closed = await gotoTabTarget(destroyedWc, { kind: 'page', page: 2 }, 2000)
    expect(closed).toMatchObject({ ok: false, error: { reason: 'app_unavailable' } })
    expect(destroyedExec).not.toHaveBeenCalled()
  })
})
