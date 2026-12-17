import { contextBridge, ipcRenderer } from 'electron'
import { WHITEBOARD_CHANNELS as ipc, type WhiteboardApi } from '../shared/api'

function subscribe<T>(channel: string, listener: (value: T) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, value: T) => listener(value)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api: WhiteboardApi = {
  load: () => ipcRenderer.invoke(ipc.load),
  update: (board, revision) => ipcRenderer.send(ipc.update, board, revision),
  save: (asCopy) => ipcRenderer.invoke(ipc.save, asCopy),
  autoSave: () => ipcRenderer.invoke(ipc.autoSave),
  getAutoSaveDefault: () => ipcRenderer.invoke(ipc.autoSaveDefault),
  onAutoSaveDefaultChanged: (listener) => subscribe(ipc.autoSaveDefaultChanged, listener),
  exportPdf: (svg, width, height) => ipcRenderer.invoke(ipc.exportPdf, svg, width, height),
  exportVisio: (only) => ipcRenderer.invoke(ipc.exportVisio, only),
  insertPicture: (target, dataUrl, width, height) =>
    ipcRenderer.invoke(ipc.insertPicture, target, dataUrl, width, height),
  copyPicture: (dataUrl, width, height) =>
    ipcRenderer.invoke(ipc.copyPicture, dataUrl, width, height),
  openLink: (link) => ipcRenderer.send(ipc.openLink, link),
  copyObjects: (shapes, picked) => ipcRenderer.send(ipc.copyObjects, shapes, picked),
  copiedObjects: () => ipcRenderer.invoke(ipc.copiedObjects),
  onCopied: (listener) => subscribe(ipc.copied, listener),
  onSaved: (listener) => subscribe(ipc.saved, listener),
  onPath: (listener) => subscribe(ipc.path, listener),
  onChromePressed: (handler) => subscribe(ipc.chromePressed, () => handler()),
  onSaveRequested: (listener) => subscribe(ipc.requestSave, listener),
  onApplyOps: (listener) => subscribe(ipc.applyOps, listener),
  opsApplied: (id, result) => ipcRenderer.send(ipc.opsApplied, id, result),
  onTheme: (listener) => subscribe(ipc.theme, listener),
  onLanguage: (listener) => subscribe(ipc.language, listener),
}

contextBridge.exposeInMainWorld('whiteboard', api)
