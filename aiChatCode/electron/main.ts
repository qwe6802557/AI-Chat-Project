import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  MessageChannelMain,
  safeStorage,
  session,
  shell,
  utilityProcess,
  type UtilityProcess,
} from 'electron'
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

let mainWindow: BrowserWindow | null = null
let runtimeProcess: UtilityProcess | null = null
let desktopUpdater: DesktopUpdaterService | null = null

interface StoredCredentials {
  encrypted: boolean
  payload: string
}

function getCredentialsFilePath(): string {
  return path.join(app.getPath('userData'), 'credentials.json')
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
  runtimeProcess = utilityProcess.fork(runtimeEntry, [], {
    serviceName: 'erj-code-runtime',
    env: {
      ...process.env,
      ERJ_CODE_USER_DATA: app.getPath('userData'),
    },
  })
  runtimeProcess.on('exit', () => {
    runtimeProcess = null
  })
  return runtimeProcess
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

  ipcMain.handle('erj-code:request-runtime-port', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (win) {
      attachRuntimePortToWindow(win)
      return true
    }
    return false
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

  ipcMain.handle('erj-code:get-app-version', () => app.getVersion())

  ipcMain.handle('erj-code:get-zoom-factor', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    return win ? Number(win.webContents.getZoomFactor().toFixed(2)) : 1
  })

  ipcMain.handle('erj-code:set-zoom-factor', (event, factor: number) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win || typeof factor !== 'number' || !Number.isFinite(factor)) return 1
    const clamped = Math.min(1.5, Math.max(0.75, Math.round(factor * 100) / 100))
    win.webContents.setZoomFactor(clamped)
    return clamped
  })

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
}

function createMainWindow(): void {
  const iconPath = path.join(
    VITE_DEV_SERVER_URL ? path.join(APP_ROOT, 'public') : RENDERER_DIST,
    'favicon.ico',
  )
  mainWindow = new BrowserWindow({
    title: 'ERJ Code',
    icon: iconPath,
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: '#F4F7FA',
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

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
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

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

app.whenReady().then(() => {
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
  runtimeProcess?.postMessage({ type: 'shutdown' })
})
