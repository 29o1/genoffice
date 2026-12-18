import { ipcMain, webContents } from 'electron'

/**
 * Shell-main half of the renderer command bridge for live Docs tabs
 * (currently used by "Insert whiteboard into Docs").
 *
 * Waits for a docs tab's renderer to announce readiness (`docs:mcp-ready`),
 * sends a command over `docs:mcp-command`, and resolves the matching
 * `docs:mcp-result`.
 */

const READY_TIMEOUT_MS = 24_000
const COMMAND_TIMEOUT_MS = 120_000

interface PendingCommand {
  wcId: number
  resolve: (result: unknown) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

interface ReadyWaiter {
  resolve: () => void
  reject: (error: Error) => void
}

const readyIds = new Set<number>()
const readyWaiters = new Map<number, ReadyWaiter[]>()
/** tabs whose 'destroyed' hook is attached (once per webContents id) */
const watchedIds = new Set<number>()
const pending = new Map<string, PendingCommand>()
let requestSeq = 0
let installed = false

function takeWaiters(wcId: number): ReadyWaiter[] {
  const waiters = readyWaiters.get(wcId) ?? []
  readyWaiters.delete(wcId)
  return waiters
}

function markReady(wcId: number): void {
  readyIds.add(wcId)
  for (const waiter of takeWaiters(wcId)) waiter.resolve()
}

/** a closed tab can never become ready: fail its waiters instead of letting them time out */
function watchDestroyed(wcId: number): void {
  if (watchedIds.has(wcId)) return
  const wc = webContents.fromId(wcId)
  if (!wc || wc.isDestroyed()) return
  watchedIds.add(wcId)
  wc.once('destroyed', () => {
    watchedIds.delete(wcId)
    readyIds.delete(wcId)
    const closed = new Error('the document tab was closed')
    for (const waiter of takeWaiters(wcId)) waiter.reject(closed)
    for (const [requestId, entry] of pending) {
      if (entry.wcId !== wcId) continue
      pending.delete(requestId)
      clearTimeout(entry.timer)
      entry.reject(closed)
    }
  })
}

function waitForReady(wcId: number): Promise<void> {
  if (readyIds.has(wcId)) return Promise.resolve()
  const wc = webContents.fromId(wcId)
  if (!wc || wc.isDestroyed()) return Promise.reject(new Error('the document tab was closed'))
  watchDestroyed(wcId)
  return new Promise((resolve, reject) => {
    const waiters = readyWaiters.get(wcId) ?? []
    const timer = setTimeout(() => {
      const list = readyWaiters.get(wcId)
      if (list) {
        const at = list.indexOf(waiter)
        if (at >= 0) list.splice(at, 1)
        if (list.length === 0) readyWaiters.delete(wcId)
      }
      reject(new Error(`the document did not become ready within ${READY_TIMEOUT_MS}ms`))
    }, READY_TIMEOUT_MS)
    const waiter: ReadyWaiter = {
      resolve: () => {
        clearTimeout(timer)
        resolve()
      },
      reject: (error) => {
        clearTimeout(timer)
        reject(error)
      },
    }
    waiters.push(waiter)
    readyWaiters.set(wcId, waiters)
  })
}

/** Register the renderer reply channels. Safe to call more than once. */
export function installDocsBridge(): void {
  if (installed) return
  installed = true
  ipcMain.on('docs:mcp-ready', (event) => {
    const wcId = event.sender.id
    markReady(wcId)
    watchDestroyed(wcId)
  })
  ipcMain.on('docs:mcp-result', (event, result: unknown) => {
    const payload = result as {
      requestId?: unknown
      ok?: unknown
      result?: unknown
      error?: unknown
    }
    if (!payload || typeof payload.requestId !== 'string') return
    const entry = pending.get(payload.requestId)
    if (!entry) return
    if (entry.wcId !== event.sender.id) return
    pending.delete(payload.requestId)
    clearTimeout(entry.timer)
    if (payload.ok === true) entry.resolve(payload.result)
    else
      entry.reject(new Error(typeof payload.error === 'string' ? payload.error : 'command failed'))
  })
}

export interface DocsCommandBridgeDeps {
  /** open a fresh blank docs tab; returns its webContents id */
  openBlankTab: () => number
  /** close a blank tab whose renderer never became ready */
  abandonBlankTab?: (wcId: number) => void
}

export interface DocsCommandBridge {
  openBlankTab(): Promise<number>
  runCommand(
    wcId: number,
    command: 'insert_picture_at_selection',
    payload: unknown,
  ): Promise<unknown>
}

export function createDocsCommandBridge(deps: DocsCommandBridgeDeps): DocsCommandBridge {
  return {
    openBlankTab: async () => {
      const wcId = deps.openBlankTab()
      try {
        await waitForReady(wcId)
      } catch (error) {
        deps.abandonBlankTab?.(wcId)
        throw error
      }
      return wcId
    },
    runCommand: async (wcId, command, payload) => {
      const wc = webContents.fromId(wcId)
      if (!wc || wc.isDestroyed()) throw new Error('the target document is no longer open')
      await waitForReady(wcId)
      const requestId = `cmd-${++requestSeq}`
      const result = new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(requestId)
          reject(new Error(`the document command timed out after ${COMMAND_TIMEOUT_MS}ms`))
        }, COMMAND_TIMEOUT_MS)
        pending.set(requestId, { wcId, resolve, reject, timer })
      })
      wc.send('docs:mcp-command', { requestId, command, payload })
      return result
    },
  }
}
