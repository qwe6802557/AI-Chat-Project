import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  DesktopUpdateDownloadPayload,
  DesktopUpdateDownloadResult,
  DesktopUpdateProgressEvent,
} from './updater/desktop-updater.service'

// contextIsolation: true 下必须通过 window.postMessage 转移列表传递 MessagePort，才能保留完整原型方法
ipcRenderer.on('erj-code:runtime-port', (event) => {
  const [port] = event.ports
  if (!port) return
  window.postMessage({ type: 'erj-code:runtime-port' }, '*', [port])
})

/**
 * 暴露给渲染进程的强类型安全桥接 API（不暴露任何原始 Node 能力）
 */
const erjCodeAPI = {
  platform: process.platform,
  versions: {
    node: process.versions.node,
    chrome: process.versions.chrome,
    electron: process.versions.electron,
  },
  selectWorkspaceDirectory: (): Promise<string | null> =>
    ipcRenderer.invoke('erj-code:select-workspace'),
  saveCredentials: (token: string): Promise<boolean> =>
    ipcRenderer.invoke('erj-code:save-credentials', token),
  loadCredentials: (): Promise<string | null> =>
    ipcRenderer.invoke('erj-code:load-credentials'),
  clearCredentials: (): Promise<boolean> =>
    ipcRenderer.invoke('erj-code:clear-credentials'),
  requestRuntimePort: (): Promise<boolean> =>
    ipcRenderer.invoke('erj-code:request-runtime-port'),
  getAppVersion: (): Promise<string> =>
    ipcRenderer.invoke('erj-code:get-app-version'),
  getZoomFactor: (): Promise<number> =>
    ipcRenderer.invoke('erj-code:get-zoom-factor'),
  setZoomFactor: (factor: number): Promise<number> =>
    ipcRenderer.invoke('erj-code:set-zoom-factor', factor),
  downloadUpdate: (
    payload: DesktopUpdateDownloadPayload,
  ): Promise<DesktopUpdateDownloadResult> =>
    ipcRenderer.invoke('erj-code:update-download', payload),
  cancelUpdateDownload: (): Promise<boolean> =>
    ipcRenderer.invoke('erj-code:update-cancel'),
  installDownloadedUpdate: (filePath: string): Promise<boolean> =>
    ipcRenderer.invoke('erj-code:update-install', filePath),
  openExternalUrl: (url: string): Promise<boolean> =>
    ipcRenderer.invoke('erj-code:open-external', url),
  saveMarkdownFile: (payload: {
    defaultFileName: string
    content: string
  }): Promise<{ saved: boolean; filePath?: string }> =>
    ipcRenderer.invoke('erj-code:save-markdown-file', payload),
  revealInFolder: (dirPath: string): Promise<{ opened: boolean; error?: string }> =>
    ipcRenderer.invoke('erj-code:reveal-in-folder', dirPath),
  onUpdateProgress: (
    listener: (event: DesktopUpdateProgressEvent) => void,
  ): (() => void) => {
    const handler = (_ipcEvent: IpcRendererEvent, payload: DesktopUpdateProgressEvent) => {
      listener(payload)
    }
    ipcRenderer.on('erj-code:update-progress', handler)
    return () => {
      ipcRenderer.off('erj-code:update-progress', handler)
    }
  },
}

export type ErjCodeAPI = typeof erjCodeAPI

contextBridge.exposeInMainWorld('erjCodeAPI', erjCodeAPI)
