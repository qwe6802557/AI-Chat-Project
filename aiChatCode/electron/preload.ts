import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type { ErjCodeDeepLinkPayload } from './deep-link.parser'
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

ipcRenderer.on('erj-code:runtime-status', (_event, payload) => {
  window.postMessage({ type: 'erj-code:runtime-status', payload }, '*')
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
  selectAttachmentFiles: (): Promise<string[]> =>
    ipcRenderer.invoke('erj-code:select-attachment-files'),
  getPathForFile: (file: File): string => {
    try {
      return webUtils.getPathForFile(file) || ''
    } catch {
      return ''
    }
  },
  openLocalFile: (filePath: string): Promise<{ opened: boolean; error?: string }> =>
    ipcRenderer.invoke('erj-code:open-local-file', filePath),
  saveArtifactAs: (payload: {
    sourcePath: string
    defaultFileName: string
  }): Promise<{ saved: boolean; filePath?: string; error?: string }> =>
    ipcRenderer.invoke('erj-code:save-artifact-as', payload),
  saveCredentials: (token: string): Promise<boolean> =>
    ipcRenderer.invoke('erj-code:save-credentials', token),
  loadCredentials: (): Promise<string | null> =>
    ipcRenderer.invoke('erj-code:load-credentials'),
  clearCredentials: (): Promise<boolean> =>
    ipcRenderer.invoke('erj-code:clear-credentials'),
  saveByokApiKey: (
    apiKey: string,
  ): Promise<{ persisted: boolean; encrypted: boolean }> =>
    ipcRenderer.invoke('erj-code:save-byok-key', apiKey),
  loadByokApiKey: (): Promise<string | null> =>
    ipcRenderer.invoke('erj-code:load-byok-key'),
  clearByokApiKey: (): Promise<boolean> =>
    ipcRenderer.invoke('erj-code:clear-byok-key'),
  requestRuntimePort: (): Promise<boolean> =>
    ipcRenderer.invoke('erj-code:request-runtime-port'),
  getAppVersion: (): Promise<string> =>
    ipcRenderer.invoke('erj-code:get-app-version'),
  getZoomFactor: (): Promise<number> =>
    ipcRenderer.invoke('erj-code:get-zoom-factor'),
  setZoomFactor: (factor: number): Promise<number> =>
    ipcRenderer.invoke('erj-code:set-zoom-factor', factor),
  windowMinimize: (): Promise<void> =>
    ipcRenderer.invoke('erj-code:window-minimize'),
  windowToggleMaximize: (): Promise<boolean> =>
    ipcRenderer.invoke('erj-code:window-toggle-maximize'),
  windowClose: (): Promise<void> =>
    ipcRenderer.invoke('erj-code:window-close'),
  windowIsMaximized: (): Promise<boolean> =>
    ipcRenderer.invoke('erj-code:window-is-maximized'),
  setWindowTheme: (theme: 'light' | 'dark'): Promise<void> =>
    ipcRenderer.invoke('erj-code:set-window-theme', theme),
  writeRichClipboard: (payload: {
    text?: string
    html?: string
    imageDataUrl?: string
  }): Promise<boolean> =>
    ipcRenderer.invoke('erj-code:write-rich-clipboard', payload),
  onWindowMaximizedChange: (
    listener: (maximized: boolean) => void,
  ): (() => void) => {
    const handler = (_ipcEvent: IpcRendererEvent, maximized: boolean) => {
      listener(maximized)
    }
    ipcRenderer.on('erj-code:window-maximized-changed', handler)
    return () => {
      ipcRenderer.off('erj-code:window-maximized-changed', handler)
    }
  },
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
  consumePendingDeepLink: (): Promise<ErjCodeDeepLinkPayload | null> =>
    ipcRenderer.invoke('erj-code:consume-deep-link'),
  onDeepLinkTask: (
    listener: (payload: ErjCodeDeepLinkPayload) => void,
  ): (() => void) => {
    const handler = (_ipcEvent: IpcRendererEvent, payload: ErjCodeDeepLinkPayload) => {
      listener(payload)
    }
    ipcRenderer.on('erj-code:deep-link-task', handler)
    return () => {
      ipcRenderer.off('erj-code:deep-link-task', handler)
    }
  },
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
