import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  MessageChannelMain,
  nativeImage,
  nativeTheme,
  safeStorage,
  session,
  shell,
  utilityProcess,
  type UtilityProcess,
} from 'electron'
import {
  findErjCodeDeepLinkInArgv,
  parseErjCodeDeepLink,
  type ErjCodeDeepLinkPayload,
} from './deep-link.parser'
import {
  attachSecretCipherHost,
  createSafeStorageCipher,
  EncryptedSecretFileVault,
} from './runtime/security/secret-cipher'
import { EmbeddedBrowserService } from './browser/embedded-browser.service'
import { attachBrowserHost } from './runtime/browser/parent-port-browser.client'
import {
  DesktopUpdaterService,
  type DesktopUpdateDownloadPayload,
} from './updater/desktop-updater.service'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const APP_ROOT = path.join(__dirname, '..')
const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL']
const RENDERER_DIST = path.join(APP_ROOT, 'dist')

const customUserDataDir = process.env['ERJ_CODE_USER_DATA_DIR']?.trim()
if (customUserDataDir) {
  app.setPath('userData', customUserDataDir)
}

const BASE_ZOOM_FACTOR = 1.2
const MIN_LOGICAL_ZOOM = 0.75
const MAX_LOGICAL_ZOOM = 1.5
const LIGHT_CHROME_BG = '#F4F6F9'
const DARK_CHROME_BG = '#111015'

const MAX_RUNTIME_AUTO_RESTARTS = 5
const CRASH_WINDOW_MS = 30_000
const DEEP_LINK_SCHEME = 'erjcode'

let mainWindow: BrowserWindow | null = null
let runtimeProcess: UtilityProcess | null = null
let desktopUpdater: DesktopUpdaterService | null = null
let currentLogicalZoom = 1
let isShuttingDown = false
let runtimeRestartTimer: ReturnType<typeof setTimeout> | null = null
let runtimeCrashTimestamps: number[] = []
let pendingDeepLinkTask: ErjCodeDeepLinkPayload | null = findErjCodeDeepLinkInArgv(process.argv)
let deepLinkRendererReady = false

function focusMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) {
    mainWindow.restore()
  }
  mainWindow.show()
  mainWindow.focus()
}

/**
 * 分发合法的 erjcode:// Deep Link 载荷：窗口未就绪时暂存待消费，已就绪时直接推送
 */
function dispatchDeepLinkPayload(payload: ErjCodeDeepLinkPayload | null): void {
  if (!payload) return
  focusMainWindow()
  if (
    deepLinkRendererReady &&
    mainWindow &&
    !mainWindow.isDestroyed() &&
    !mainWindow.webContents.isLoadingMainFrame()
  ) {
    mainWindow.webContents.send('erj-code:deep-link-task', payload)
    return
  }
  pendingDeepLinkTask = payload
}

function registerProtocolClient(): void {
  if (process.defaultApp && process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME, process.execPath, [
      path.resolve(process.argv[1]),
    ])
    return
  }
  app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME)
}

const hasSingleInstanceLock = app.requestSingleInstanceLock()
if (!hasSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, commandLine) => {
    const incoming = findErjCodeDeepLinkInArgv(commandLine)
    if (incoming) {
      dispatchDeepLinkPayload(incoming)
      return
    }
    focusMainWindow()
  })
}

app.on('open-url', (event, rawUrl) => {
  event.preventDefault()
  const incoming = parseErjCodeDeepLink(rawUrl)
  if (incoming) {
    dispatchDeepLinkPayload(incoming)
  }
})

function clampLogicalZoom(value: number): number {
  return Math.min(MAX_LOGICAL_ZOOM, Math.max(MIN_LOGICAL_ZOOM, Math.round(value * 100) / 100))
}

// 逻辑 100% 映射为物理 1.20× 缩放，避免小屏高密字号过小
function applyLogicalZoom(win: BrowserWindow, logicalZoom: number): number {
  const clamped = clampLogicalZoom(logicalZoom)
  currentLogicalZoom = clamped
  win.webContents.setZoomFactor(Number((clamped * BASE_ZOOM_FACTOR).toFixed(2)))
  return clamped
}

interface StoredCredentials {
  encrypted: boolean
  payload: string
}

function getCredentialsFilePath(): string {
  return path.join(app.getPath('userData'), 'credentials.json')
}

const mainSecretCipher = createSafeStorageCipher(safeStorage)
const embeddedBrowserService = new EmbeddedBrowserService()
let byokSecretVault: EncryptedSecretFileVault | null = null

function getByokSecretVault(): EncryptedSecretFileVault {
  if (!byokSecretVault) {
    byokSecretVault = new EncryptedSecretFileVault(
      path.join(app.getPath('userData'), 'byok-credentials.json'),
      safeStorage,
    )
  }
  return byokSecretVault
}

function getDesktopUpdater(): DesktopUpdaterService {
  if (!desktopUpdater) {
    const updatesDir = path.join(app.getPath('temp'), 'erj-code-updates')
    desktopUpdater = new DesktopUpdaterService(updatesDir, (progress) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('erj-code:update-progress', progress)
      }
    })
  }
  return desktopUpdater
}

async function stopRuntimeProcessGracefully(timeoutMs = 800): Promise<void> {
  isShuttingDown = true
  if (runtimeRestartTimer) {
    clearTimeout(runtimeRestartTimer)
    runtimeRestartTimer = null
  }
  const proc = runtimeProcess
  if (!proc) return

  await new Promise<void>((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      try {
        proc.kill()
      } catch {
        // 忽略已退出的子进程句柄异常
      }
      finish()
    }, timeoutMs)

    proc.once('exit', finish)
    try {
      proc.postMessage({ type: 'shutdown' })
    } catch {
      finish()
    }
  })
}

function ensureRuntimeProcess(): UtilityProcess {
  if (runtimeProcess) return runtimeProcess
  const runtimeEntry = path.join(__dirname, 'runtime.js')
  const proc = utilityProcess.fork(runtimeEntry, [], {
    serviceName: 'erj-code-runtime',
    env: {
      ...process.env,
      ERJ_CODE_USER_DATA: app.getPath('userData'),
    },
  })
  runtimeProcess = proc
  attachSecretCipherHost(proc, mainSecretCipher)
  attachBrowserHost(proc, embeddedBrowserService)
  proc.on('exit', (code) => {
    if (runtimeProcess === proc) {
      runtimeProcess = null
    }
    if (isShuttingDown) return

    const now = Date.now()
    runtimeCrashTimestamps = runtimeCrashTimestamps.filter((ts) => now - ts <= CRASH_WINDOW_MS)
    runtimeCrashTimestamps.push(now)

    const win = mainWindow
    if (!win || win.isDestroyed()) return

    // 短时间内连续崩溃超过阈值则停止自动拉起，避免进程风暴
    if (runtimeCrashTimestamps.length > MAX_RUNTIME_AUTO_RESTARTS) {
      win.webContents.send('erj-code:runtime-status', {
        status: 'crashed',
        code,
        fatal: true,
      })
      return
    }

    win.webContents.send('erj-code:runtime-status', {
      status: 'restarting',
      code,
      fatal: false,
    })
    if (runtimeRestartTimer) clearTimeout(runtimeRestartTimer)
    runtimeRestartTimer = setTimeout(() => {
      runtimeRestartTimer = null
      if (isShuttingDown || !mainWindow || mainWindow.isDestroyed()) return
      attachRuntimePortToWindow(mainWindow)
    }, 150)
  })
  return proc
}

function attachRuntimePortToWindow(win: BrowserWindow): void {
  const runtime = ensureRuntimeProcess()
  const { port1, port2 } = new MessageChannelMain()
  runtime.postMessage({ type: 'attach-renderer-port' }, [port1])
  win.webContents.postMessage('erj-code:runtime-port', null, [port2])
}

function registerIpcHandlers(): void {
  ipcMain.handle('erj-code:select-workspace', async () => {
    const e2eWorkspace = process.env['ERJ_CODE_E2E_WORKSPACE']?.trim()
    if (e2eWorkspace) {
      return e2eWorkspace
    }
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择或新建本地项目工作区',
      properties: ['openDirectory', 'createDirectory'],
    })
    if (result.canceled || result.filePaths.length === 0) {
      return null
    }
    return result.filePaths[0]
  })

  ipcMain.handle('erj-code:select-attachment-files', async (): Promise<string[]> => {
    if (!mainWindow) return []
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择文件或图片',
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name: '支持的文件与图片',
          extensions: [
            'xlsx',
            'xls',
            'csv',
            'tsv',
            'pdf',
            'docx',
            'pptx',
            'txt',
            'md',
            'json',
            'jsonl',
            'yaml',
            'yml',
            'xml',
            'sql',
            'log',
            'ini',
            'env',
            'html',
            'css',
            'js',
            'ts',
            'tsx',
            'jsx',
            'vue',
            'py',
            'java',
            'go',
            'rs',
            'c',
            'cpp',
            'h',
            'sh',
            'ps1',
            'png',
            'jpg',
            'jpeg',
            'webp',
            'gif',
          ],
        },
        { name: '表格与办公文档', extensions: ['xlsx', 'xls', 'csv', 'tsv', 'pdf', 'docx', 'pptx'] },
        { name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    })
    if (result.canceled || result.filePaths.length === 0) {
      return []
    }
    return result.filePaths
  })

  ipcMain.handle('erj-code:request-runtime-port', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (win) {
      attachRuntimePortToWindow(win)
      return true
    }
    return false
  })

  ipcMain.handle('erj-code:consume-deep-link', (): ErjCodeDeepLinkPayload | null => {
    deepLinkRendererReady = true
    const current = pendingDeepLinkTask
    pendingDeepLinkTask = null
    return current
  })

  ipcMain.handle('erj-code:save-credentials', async (_event, token: string) => {
    const filePath = getCredentialsFilePath()
    const canEncrypt = safeStorage.isEncryptionAvailable()
    const record: StoredCredentials = canEncrypt
      ? {
          encrypted: true,
          payload: safeStorage.encryptString(token).toString('base64'),
        }
      : {
          encrypted: false,
          payload: Buffer.from(token, 'utf8').toString('base64'),
        }
    await fs.writeFile(filePath, JSON.stringify(record), 'utf8')
    return true
  })

  ipcMain.handle('erj-code:load-credentials', async () => {
    try {
      const raw = await fs.readFile(getCredentialsFilePath(), 'utf8')
      const parsed = JSON.parse(raw) as StoredCredentials
      const buf = Buffer.from(parsed.payload, 'base64')
      if (parsed.encrypted && safeStorage.isEncryptionAvailable()) {
        return safeStorage.decryptString(buf)
      }
      return parsed.encrypted ? null : buf.toString('utf8')
    } catch {
      return null
    }
  })

  ipcMain.handle('erj-code:clear-credentials', async () => {
    await fs.rm(getCredentialsFilePath(), { force: true })
    return true
  })

  ipcMain.handle('erj-code:save-byok-key', async (_event, apiKey: string) => {
    return getByokSecretVault().save(typeof apiKey === 'string' ? apiKey : '')
  })

  ipcMain.handle('erj-code:load-byok-key', async () => {
    return getByokSecretVault().load()
  })

  ipcMain.handle('erj-code:clear-byok-key', async () => {
    return getByokSecretVault().clear()
  })

  ipcMain.handle('erj-code:get-app-version', () => app.getVersion())

  ipcMain.handle('erj-code:get-zoom-factor', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return 1
    return clampLogicalZoom(win.webContents.getZoomFactor() / BASE_ZOOM_FACTOR)
  })

  ipcMain.handle('erj-code:set-zoom-factor', (event, factor: number) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win || typeof factor !== 'number' || !Number.isFinite(factor)) return 1
    return applyLogicalZoom(win, factor)
  })

  ipcMain.handle('erj-code:window-minimize', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize()
  })

  ipcMain.handle('erj-code:window-toggle-maximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return false
    if (win.isMaximized()) {
      win.unmaximize()
    } else {
      win.maximize()
    }
    return win.isMaximized()
  })

  ipcMain.handle('erj-code:window-close', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close()
  })

  ipcMain.handle('erj-code:window-is-maximized', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    return Boolean(win?.isMaximized())
  })

  ipcMain.handle('erj-code:set-window-theme', (event, theme: 'light' | 'dark') => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win || win.isDestroyed()) return
    win.setBackgroundColor(theme === 'dark' ? DARK_CHROME_BG : LIGHT_CHROME_BG)
  })

  ipcMain.handle(
    'erj-code:write-rich-clipboard',
    (
      _event,
      payload: { text?: string; html?: string; imageDataUrl?: string },
    ): boolean => {
      if (!payload || typeof payload !== 'object') return false
      const data: Electron.Data = {}
      if (typeof payload.text === 'string' && payload.text.length > 0) {
        data.text = payload.text
      }
      if (typeof payload.html === 'string' && payload.html.length > 0) {
        data.html = payload.html
      }
      if (
        typeof payload.imageDataUrl === 'string' &&
        payload.imageDataUrl.startsWith('data:image/')
      ) {
        const img = nativeImage.createFromDataURL(payload.imageDataUrl)
        if (!img.isEmpty()) {
          data.image = img
        }
      }
      if (!data.text && !data.html && !data.image) return false
      clipboard.write(data)
      return true
    },
  )

  ipcMain.handle(
    'erj-code:update-download',
    async (_event, payload: DesktopUpdateDownloadPayload) => {
      return await getDesktopUpdater().downloadUpdate(payload)
    },
  )

  ipcMain.handle('erj-code:update-cancel', () => {
    return getDesktopUpdater().cancelDownload()
  })

  ipcMain.handle('erj-code:update-install', async (_event, filePath: string) => {
    return await getDesktopUpdater().installUpdate(filePath, {
      beforeLaunch: () => stopRuntimeProcessGracefully(800),
      quitApp: () => app.quit(),
    })
  })

  ipcMain.handle('erj-code:open-external', async (_event, rawUrl: string) => {
    if (typeof rawUrl !== 'string' || !/^https?:\/\//i.test(rawUrl.trim())) {
      throw new Error('仅支持打开 HTTP/HTTPS 外部链接')
    }
    await shell.openExternal(rawUrl.trim())
    return true
  })

  ipcMain.handle(
    'erj-code:save-markdown-file',
    async (
      _event,
      payload: { defaultFileName: string; content: string },
    ): Promise<{ saved: boolean; filePath?: string }> => {
      if (!mainWindow || typeof payload?.content !== 'string') {
        return { saved: false }
      }
      const rawName = (payload.defaultFileName || 'session-export.md')
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .trim()
      const safeName = rawName.toLowerCase().endsWith('.md') ? rawName : `${rawName}.md`
      const result = await dialog.showSaveDialog(mainWindow, {
        title: '导出会话为 Markdown',
        defaultPath: path.join(app.getPath('documents'), safeName),
        filters: [{ name: 'Markdown 文档', extensions: ['md'] }],
      })
      if (result.canceled || !result.filePath) {
        return { saved: false }
      }
      await fs.writeFile(result.filePath, payload.content, 'utf8')
      return { saved: true, filePath: result.filePath }
    },
  )

  ipcMain.handle(
    'erj-code:reveal-in-folder',
    async (_event, rawPath: string): Promise<{ opened: boolean; error?: string }> => {
      if (typeof rawPath !== 'string') {
        return { opened: false, error: '无效的项目路径' }
      }
      const clean = rawPath.trim()
      if (!clean || /^ssh:\/\//i.test(clean) || !path.isAbsolute(clean)) {
        return { opened: false, error: '仅支持打开本地磁盘项目目录' }
      }
      const resolved = path.resolve(clean)
      try {
        await fs.stat(resolved)
      } catch {
        return { opened: false, error: '项目目录不存在或已被移动' }
      }
      // 盘符根目录无父目录，改用 openPath 直接打开资源管理器
      if (path.dirname(resolved) === resolved) {
        const errText = await shell.openPath(resolved)
        return errText ? { opened: false, error: errText } : { opened: true }
      }
      shell.showItemInFolder(resolved)
      return { opened: true }
    },
  )

  ipcMain.handle(
    'erj-code:open-local-file',
    async (_event, rawPath: string): Promise<{ opened: boolean; error?: string }> => {
      if (typeof rawPath !== 'string') {
        return { opened: false, error: '无效的文件路径' }
      }
      const clean = rawPath.trim()
      if (!clean || /^ssh:\/\//i.test(clean) || !path.isAbsolute(clean)) {
        return { opened: false, error: '仅支持打开本地磁盘文件' }
      }
      const resolved = path.resolve(clean)
      try {
        await fs.stat(resolved)
      } catch {
        return { opened: false, error: '文件不存在或已被移动' }
      }
      const errText = await shell.openPath(resolved)
      return errText ? { opened: false, error: errText } : { opened: true }
    },
  )

  ipcMain.handle(
    'erj-code:save-artifact-as',
    async (
      _event,
      payload: { sourcePath: string; defaultFileName: string },
    ): Promise<{ saved: boolean; filePath?: string; error?: string }> => {
      if (!mainWindow || typeof payload?.sourcePath !== 'string') {
        return { saved: false, error: '无效的源文件路径' }
      }
      const cleanSource = payload.sourcePath.trim()
      if (!cleanSource || /^ssh:\/\//i.test(cleanSource) || !path.isAbsolute(cleanSource)) {
        return { saved: false, error: '仅支持另存为本地文件' }
      }
      const resolvedSource = path.resolve(cleanSource)
      try {
        await fs.stat(resolvedSource)
      } catch {
        return { saved: false, error: '源文件不存在或已被清理' }
      }
      const rawName = (payload.defaultFileName || path.basename(resolvedSource))
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .trim()
      const ext = path.extname(rawName).replace(/^\./, '').toLowerCase()
      const filters = ext
        ? [
            { name: `${ext.toUpperCase()} 文件`, extensions: [ext] },
            { name: '所有文件', extensions: ['*'] },
          ]
        : [{ name: '所有文件', extensions: ['*'] }]
      const result = await dialog.showSaveDialog(mainWindow, {
        title: '另存为文件',
        defaultPath: path.join(app.getPath('downloads'), rawName),
        filters,
      })
      if (result.canceled || !result.filePath) {
        return { saved: false }
      }
      await fs.copyFile(resolvedSource, result.filePath)
      return { saved: true, filePath: result.filePath }
    },
  )
}

function createMainWindow(): void {
  const iconPath = path.join(
    VITE_DEV_SERVER_URL ? path.join(APP_ROOT, 'public') : RENDERER_DIST,
    'favicon.ico',
  )
  const isMac = process.platform === 'darwin'
  mainWindow = new BrowserWindow({
    title: 'ERJ Code',
    icon: iconPath,
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: nativeTheme.shouldUseDarkColors ? DARK_CHROME_BG : LIGHT_CHROME_BG,
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(isMac ? { trafficLightPosition: { x: 12, y: 12 } } : {}),
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    },
  })

  // 在首帧展示前注入默认 1.20× 物理缩放，避免窗口显示后再发生尺寸跳变
  mainWindow.webContents.on('dom-ready', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      applyLogicalZoom(mainWindow, currentLogicalZoom)
    }
  })

  const emitMaximizedState = () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('erj-code:window-maximized-changed', mainWindow.isMaximized())
    }
  }
  mainWindow.on('maximize', emitMaximizedState)
  mainWindow.on('unmaximize', emitMaximizedState)
  mainWindow.on('enter-full-screen', emitMaximizedState)
  mainWindow.on('leave-full-screen', emitMaximizedState)

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      applyLogicalZoom(mainWindow, currentLogicalZoom)
      mainWindow.show()
    }
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https:') || url.startsWith('http:')) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, navigationUrl) => {
    const allowedDev =
      Boolean(VITE_DEV_SERVER_URL) &&
      navigationUrl.startsWith(VITE_DEV_SERVER_URL!)
    const allowedProd = !VITE_DEV_SERVER_URL && navigationUrl.startsWith('file://')
    if (!allowedDev && !allowedProd) {
      event.preventDefault()
      if (navigationUrl.startsWith('https:') || navigationUrl.startsWith('http:')) {
        void shell.openExternal(navigationUrl)
      }
    }
  })

  if (VITE_DEV_SERVER_URL) {
    void mainWindow.loadURL(VITE_DEV_SERVER_URL)
  } else {
    void mainWindow.loadFile(path.join(RENDERER_DIST, 'index.html'))
  }

  mainWindow.webContents.on('did-start-loading', () => {
    deepLinkRendererReady = false
  })

  mainWindow.on('closed', () => {
    deepLinkRendererReady = false
    mainWindow = null
    // 同步销毁所有隐藏受控调试窗口，防止主窗关闭后阻塞 Electron 退出
    void embeddedBrowserService.disposeAll()
  })
}

app.whenReady().then(() => {
  if (!hasSingleInstanceLock) return
  registerProtocolClient()
  // 统一修正 file:// 协议下访问本地或线上后端时的 Origin 头
  session.defaultSession.webRequest.onBeforeSendHeaders(
    {
      urls: [
        'https://aichat.yanggenbwebsite.site/*',
        'http://localhost:*/*',
        'http://127.0.0.1:*/*',
      ],
    },
    (details, callback) => {
      const headers = { ...details.requestHeaders }
      const origin = headers.Origin || headers.origin
      if (!origin || origin === 'null' || origin.startsWith('file://')) {
        headers.Origin = details.url.startsWith('https://aichat.yanggenbwebsite.site')
          ? 'https://aichat.yanggenbwebsite.site'
          : 'http://localhost:5174'
      }
      callback({ requestHeaders: headers })
    },
  )

  registerIpcHandlers()
  ensureRuntimeProcess()
  createMainWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  isShuttingDown = true
  if (runtimeRestartTimer) {
    clearTimeout(runtimeRestartTimer)
    runtimeRestartTimer = null
  }
  void embeddedBrowserService.disposeAll()
  runtimeProcess?.postMessage({ type: 'shutdown' })
})
