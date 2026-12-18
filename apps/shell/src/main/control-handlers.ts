import type { WebContents } from 'electron'

export type TabGotoTarget = { kind: 'page'; page: number }

export interface TabGotoError {
  reason: string
  message: string
  detail?: Record<string, unknown>
}

export type TabGotoReply =
  { ok: true; result: Record<string, unknown> } | { ok: false; error: TabGotoError }

type RendererControlReply =
  | { status: 'not_ready' }
  | { status: 'ok'; result: Record<string, unknown> }
  | { status: 'error'; error: TabGotoError }

function fail(reason: string, message: string): TabGotoReply {
  return { ok: false, error: { reason, message } }
}

/** Validate an optional `{ page?: number }` payload coming across renderer IPC. */
export function parseOpenPage(opts: unknown): number | undefined {
  if (!opts || typeof opts !== 'object') return undefined
  const raw = (opts as { page?: unknown }).page
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 1) return undefined
  return raw
}

/**
 * Ask an open editor view to jump to a target (e.g. a 1-based PDF page)
 * via its `window.__genofficeControl` hook.
 */
export async function gotoTabTarget(
  wc: WebContents,
  target: TabGotoTarget,
  readyTimeoutMs = 20_000,
): Promise<TabGotoReply> {
  const request = { cmd: 'goto' as const, target }
  const deadline = Date.now() + readyTimeoutMs
  for (;;) {
    if (wc.isDestroyed()) {
      return fail('app_unavailable', 'the editor tab was closed before it finished loading')
    }
    const reply = await evaluateControl(wc, request)
    if (reply.status === 'ok') return { ok: true, result: reply.result }
    if (reply.status === 'error') return { ok: false, error: reply.error }
    if (Date.now() > deadline) {
      return fail('app_unavailable', 'the editor did not finish loading the document in time')
    }
    await new Promise((r) => setTimeout(r, 250))
  }
}

async function evaluateControl(
  wc: WebContents,
  request: { cmd: 'goto'; target: TabGotoTarget },
): Promise<RendererControlReply> {
  if (wc.isDestroyed() || wc.isLoading()) return { status: 'not_ready' }
  const script = `(async () => {
    const handler = window.__genofficeControl
    if (typeof handler !== 'function') return { status: 'not_ready' }
    try {
      return await handler(${JSON.stringify(request)})
    } catch (err) {
      return { status: 'error', error: { reason: 'app_unavailable', message: String(err && err.message || err) } }
    }
  })()`
  try {
    const reply = (await wc.executeJavaScript(script, true)) as RendererControlReply | undefined
    return reply && typeof reply === 'object' && 'status' in reply ? reply : { status: 'not_ready' }
  } catch {
    return { status: 'not_ready' }
  }
}
