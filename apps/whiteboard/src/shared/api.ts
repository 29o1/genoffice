import type { Lang } from '@genoffice/i18n'
import type { Board, Shape } from './board'
import type { ExternalOpsRequest, ExternalOpsResult } from './external-ops'
import type { VisioNote } from './visio'

export type Theme = 'light' | 'dark' | 'system'
export type InsertTarget = 'docs' | 'slides'
/** The app-wide auto save setting; `updatedAt` is 0 until it has ever been set. */
export interface AutoSaveDefault {
  on: boolean
  updatedAt: number
}
export interface Snapshot {
  board: Board
  dirty: boolean
  path?: string
  // what a Visio import simplified, reported once
  importNotes?: VisioNote[]
  language: Lang
  theme: Theme
  insertTargets?: boolean
  // objects copied on some board are waiting to be pasted
  copied?: boolean
}
/** Objects copied on a board: `picked` are the ids that were selected, `own` that it was this board. */
export interface CopiedObjects {
  shapes: Shape[]
  picked: string[]
  own: boolean
}
export interface WhiteboardApi {
  load(): Promise<Snapshot>
  update(board: Board, revision: number): void
  save(asCopy?: boolean): Promise<boolean>
  // to the board's own file, without a word; false only when it could not be written
  autoSave(): Promise<boolean>
  getAutoSaveDefault(): Promise<AutoSaveDefault>
  onAutoSaveDefaultChanged(listener: (value: AutoSaveDefault) => void): () => void
  exportPdf(svg: string, width: number, height: number): Promise<Uint8Array<ArrayBuffer>>
  // the board as the main process last received it, as a Visio drawing
  // `only` keeps the drawing to those objects
  exportVisio(only?: string[]): Promise<Uint8Array<ArrayBuffer>>
  insertPicture(target: InsertTarget, dataUrl: string, width: number, height: number): Promise<void>
  // a PNG onto the system clipboard
  copyPicture(dataUrl: string, width: number, height: number): Promise<void>
  // in the system's browser or mail program; only an address an object on the board carries
  openLink(link: string): void
  // kept by the app, so another board can paste them
  copyObjects(shapes: Shape[], picked: string[]): void
  copiedObjects(): Promise<CopiedObjects | undefined>
  onCopied(listener: () => void): () => void
  onSaved(listener: (revision: number) => void): () => void
  // the board's file, each time it gets one or another: after a save, and when it is renamed
  onPath(listener: (path: string) => void): () => void
  // a press on the shell's tab strip, which this page never sees: open menus close on it
  onChromePressed(handler: () => void): () => void
  onSaveRequested(listener: (asCopy: boolean) => void): () => void
  // operations from outside the editor (an MCP client); the answer goes back with the request id
  onApplyOps(listener: (request: ExternalOpsRequest) => void): () => void
  opsApplied(id: string, result: ExternalOpsResult): void
  onTheme(listener: (theme: Theme) => void): () => void
  onLanguage(listener: (lang: Lang) => void): () => void
}

export const WHITEBOARD_CHANNELS = {
  load: 'whiteboard:load',
  update: 'whiteboard:update',
  save: 'whiteboard:save',
  autoSave: 'whiteboard:auto-save',
  exportPdf: 'whiteboard:export-pdf',
  exportVisio: 'whiteboard:export-visio',
  insertPicture: 'whiteboard:insert-picture',
  copyPicture: 'whiteboard:copy-picture',
  openLink: 'whiteboard:open-link',
  copyObjects: 'whiteboard:copy-objects',
  copiedObjects: 'whiteboard:copied-objects',
  copied: 'whiteboard:copied',
  saved: 'whiteboard:saved',
  path: 'whiteboard:path',
  chromePressed: 'app:chrome-pressed',
  requestSave: 'whiteboard:request-save',
  applyOps: 'whiteboard:apply-ops',
  opsApplied: 'whiteboard:ops-applied',
  theme: 'app:theme-changed',
  language: 'app:language-changed',
  autoSaveDefault: 'app:get-auto-save-default',
  autoSaveDefaultChanged: 'app:auto-save-default-changed',
} as const
