import { contextBridge, ipcRenderer } from 'electron'

type RuntimePortListener = (port: MessagePort) => void

let cachedPort: MessagePort | null = null
const portListeners = new Set<RuntimePortListener>()

ipcRenderer.on('erj-code:runtime-port', (event) => {
  const [port] = event.ports
  if (!port) return
  cachedPort = port
  for (const listener of portListeners) {
    listener(port)
  }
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
  connectRuntimePort: async (listener: RuntimePortListener): Promise<void> => {
    portListeners.add(listener)
    if (cachedPort) {
      listener(cachedPort)
      return
    }
    await ipcRenderer.invoke('erj-code:request-runtime-port')
  },
}

export type ErjCodeAPI = typeof erjCodeAPI

contextBridge.exposeInMainWorld('erjCodeAPI', erjCodeAPI)
