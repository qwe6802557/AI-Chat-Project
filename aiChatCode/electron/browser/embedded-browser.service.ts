import { BrowserWindow, nativeImage, session } from 'electron'
import {
  type BrowserActParams,
  type BrowserActResult,
  type BrowserConsoleEntry,
  type BrowserConsoleNetworkParams,
  type BrowserConsoleNetworkResult,
  type BrowserErrorDigest,
  type BrowserNetworkEntry,
  type BrowserOpenParams,
  type BrowserOpenResult,
  type BrowserScreenshotParams,
  type BrowserScreenshotResult,
  type BrowserSessionStateResult,
  type BrowserSnapshotParams,
  type BrowserSnapshotResult,
  type IBrowserController,
  parseAllowedBrowserUrl,
} from '../runtime/browser/browser-bridge.types'
import {
  buildBrowserSnapshotExpression,
  buildCheckWaitConditionExpression,
  buildResolveTargetExpression,
  buildScrollExpression,
  buildSetFormValueExpression,
} from './browser-snapshot.script'
import { redactSecrets } from '../runtime/security/secret-redactor'

const EMBEDDED_BROWSER_PARTITION = 'erj-agent-browser'
const MAX_BROWSER_SESSIONS = 3
const MAX_CONSOLE_ENTRIES = 200
const MAX_NETWORK_ENTRIES = 200
const MAX_RESPONSE_BODY_CHARS = 4_000
const DEFAULT_VIEWPORT_WIDTH = 1280
const DEFAULT_VIEWPORT_HEIGHT = 800
const MAX_VIEWPORT_SCREENSHOT_EDGE = 1440
const MAX_FULLPAGE_SCREENSHOT_EDGE = 1600
const MAX_PNG_BYTES_BEFORE_JPEG_FALLBACK = 1_400_000

const SENSITIVE_HEADER_RE = /^(authorization|cookie|set-cookie|proxy-authorization|x-api-key)$/i

interface ManagedBrowserSession {
  sessionId: string
  window: BrowserWindow
  lastUsedAt: number
  consoleSeq: number
  consoleEntries: BrowserConsoleEntry[]
  networkEntries: BrowserNetworkEntry[]
  networkById: Map<string, BrowserNetworkEntry>
  inflightRequestIds: Set<string>
  lastMainDocStatusCode?: number
  debuggerAttached: boolean
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)))
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function redactHeaders(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v !== 'string' && typeof v !== 'number') continue
    out[k] = SENSITIVE_HEADER_RE.test(k) ? '[REDACTED]' : String(v).slice(0, 260)
  }
  return Object.keys(out).length > 0 ? out : undefined
}

function formatCdpRemoteObject(obj: Record<string, unknown>): string {
  if (typeof obj.value === 'string') return obj.value
  if (
    typeof obj.value === 'number' ||
    typeof obj.value === 'boolean' ||
    obj.value === null
  ) {
    return String(obj.value)
  }
  if (typeof obj.description === 'string' && obj.description.trim()) {
    return obj.description
  }
  if (obj.preview && typeof obj.preview === 'object') {
    const props = (obj.preview as { properties?: Array<{ name?: string; value?: string }> })
      .properties
    if (Array.isArray(props) && props.length > 0) {
      return `{ ${props.slice(0, 6).map((p) => `${p.name}: ${p.value}`).join(', ')} }`
    }
  }
  return String(obj.type || '[Object]')
}

interface ParsedKeyDescriptor {
  key: string
  code: string
  windowsVirtualKeyCode: number
  modifiers: number
  text?: string
}

const NAMED_KEY_MAP: Record<string, { key: string; code: string; vk: number; text?: string }> = {
  enter: { key: 'Enter', code: 'Enter', vk: 13, text: '\r' },
  escape: { key: 'Escape', code: 'Escape', vk: 27 },
  esc: { key: 'Escape', code: 'Escape', vk: 27 },
  tab: { key: 'Tab', code: 'Tab', vk: 9 },
  backspace: { key: 'Backspace', code: 'Backspace', vk: 8 },
  delete: { key: 'Delete', code: 'Delete', vk: 46 },
  space: { key: ' ', code: 'Space', vk: 32, text: ' ' },
  arrowup: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 },
  arrowdown: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 },
  arrowleft: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 },
  arrowright: { key: 'ArrowRight', code: 'ArrowRight', vk: 39 },
  home: { key: 'Home', code: 'Home', vk: 36 },
  end: { key: 'End', code: 'End', vk: 35 },
  pageup: { key: 'PageUp', code: 'PageUp', vk: 33 },
  pagedown: { key: 'PageDown', code: 'PageDown', vk: 34 },
}

function parseKeyCombo(rawKey: string): ParsedKeyDescriptor {
  const parts = rawKey
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean)
  let modifiers = 0
  let mainToken = 'Enter'

  for (let i = 0; i < parts.length; i += 1) {
    const token = parts[i]
    const lower = token.toLowerCase()
    const isLast = i === parts.length - 1
    if (!isLast && (lower === 'alt' || lower === 'option')) {
      modifiers |= 1
    } else if (!isLast && (lower === 'control' || lower === 'ctrl')) {
      modifiers |= 2
    } else if (!isLast && (lower === 'meta' || lower === 'cmd' || lower === 'command')) {
      modifiers |= 4
    } else if (!isLast && lower === 'shift') {
      modifiers |= 8
    } else {
      mainToken = token
    }
  }

  const named = NAMED_KEY_MAP[mainToken.toLowerCase()]
  if (named) {
    return {
      key: named.key,
      code: named.code,
      windowsVirtualKeyCode: named.vk,
      modifiers,
      text: modifiers === 0 ? named.text : undefined,
    }
  }

  const single = mainToken.slice(0, 1) || ' '
  const upper = single.toUpperCase()
  const vk = upper.charCodeAt(0)
  const code = /^[A-Z]$/.test(upper)
    ? `Key${upper}`
    : /^[0-9]$/.test(single)
      ? `Digit${single}`
      : single
  return {
    key: single,
    code,
    windowsVirtualKeyCode: vk,
    modifiers,
    text: modifiers === 0 || modifiers === 8 ? single : undefined,
  }
}

/**
 * Electron 主进程内置受控浏览器服务（零外部依赖）
 * - 基于隔离内存分区 BrowserWindow + 原生 CDP (webContents.debugger) 实现
 * - 支持最多 3 个会话隔离窗口（LRU 回收）、语义 DOM 快照、真实鼠键输入、Console/Network 监控与压缩截屏
 */
export class EmbeddedBrowserService implements IBrowserController {
  private readonly sessions = new Map<string, ManagedBrowserSession>()

  private pushConsoleEntry(
    sess: ManagedBrowserSession,
    entry: Omit<BrowserConsoleEntry, 'id'>,
  ): void {
    sess.consoleSeq += 1
    const safeText = redactSecrets(entry.text.slice(0, 1_500)).text
    sess.consoleEntries.push({
      id: sess.consoleSeq,
      ...entry,
      text: safeText,
    })
    if (sess.consoleEntries.length > MAX_CONSOLE_ENTRIES) {
      sess.consoleEntries.splice(0, sess.consoleEntries.length - MAX_CONSOLE_ENTRIES)
    }
  }

  private pushNetworkEntry(sess: ManagedBrowserSession, entry: BrowserNetworkEntry): void {
    sess.networkEntries.push(entry)
    sess.networkById.set(entry.requestId, entry)
    if (sess.networkEntries.length > MAX_NETWORK_ENTRIES) {
      const removed = sess.networkEntries.splice(
        0,
        sess.networkEntries.length - MAX_NETWORK_ENTRIES,
      )
      for (const old of removed) {
        sess.networkById.delete(old.requestId)
      }
    }
  }

  private buildErrorDigest(
    sess: ManagedBrowserSession,
    fromConsoleSeq = 0,
    fromNetworkCount = 0,
  ): BrowserErrorDigest {
    const newConsoleErrors = sess.consoleEntries.filter(
      (e) =>
        e.id > fromConsoleSeq &&
        (e.level === 'error' || e.level === 'exception'),
    )
    const newNetworkErrors = sess.networkEntries
      .slice(fromNetworkCount)
      .filter((n) => n.failed || (typeof n.status === 'number' && n.status >= 400))

    const recentErrors: string[] = []
    for (const c of newConsoleErrors.slice(-3)) {
      recentErrors.push(`[console.${c.level}] ${c.text.slice(0, 220)}`)
    }
    for (const n of newNetworkErrors.slice(-3)) {
      const statusStr = n.failed
        ? `FAILED (${n.errorText || 'network error'})`
        : `HTTP ${n.status}`
      recentErrors.push(`[network] ${n.method} ${n.url.slice(0, 160)} -> ${statusStr}`)
    }
    return {
      consoleErrorCount: newConsoleErrors.length,
      networkErrorCount: newNetworkErrors.length,
      recentErrors: recentErrors.slice(0, 5),
    }
  }

  private async ensureSession(
    sessionId: string,
    options?: { width?: number; height?: number; showWindow?: boolean },
  ): Promise<ManagedBrowserSession> {
    const existing = this.sessions.get(sessionId)
    if (existing && !existing.window.isDestroyed()) {
      existing.lastUsedAt = Date.now()
      if (options?.width || options?.height) {
        const bounds = existing.window.getContentBounds()
        const nextW = clamp(options.width ?? bounds.width, 320, 2560)
        const nextH = clamp(options.height ?? bounds.height, 240, 1600)
        existing.window.setContentSize(nextW, nextH)
      }
      if (options?.showWindow === true && !existing.window.isVisible()) {
        existing.window.show()
      }
      return existing
    }

    // 超出并发上限时按 LRU 回收最久未使用的受控调试窗口，控制 Chromium 内存占用
    if (this.sessions.size >= MAX_BROWSER_SESSIONS) {
      let oldest: ManagedBrowserSession | null = null
      for (const candidate of this.sessions.values()) {
        if (!oldest || candidate.lastUsedAt < oldest.lastUsedAt) {
          oldest = candidate
        }
      }
      if (oldest) {
        await this.closeSession(oldest.sessionId)
      }
    }

    const width = clamp(options?.width ?? DEFAULT_VIEWPORT_WIDTH, 320, 2560)
    const height = clamp(options?.height ?? DEFAULT_VIEWPORT_HEIGHT, 240, 1600)

    const win = new BrowserWindow({
      title: 'ERJ Code · 内置调试浏览器',
      width,
      height,
      useContentSize: true,
      show: options?.showWindow === true,
      paintWhenInitiallyHidden: true,
      autoHideMenuBar: true,
      backgroundColor: '#FFFFFF',
      webPreferences: {
        partition: EMBEDDED_BROWSER_PARTITION,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
        backgroundThrottling: false,
      },
    })

    const managed: ManagedBrowserSession = {
      sessionId,
      window: win,
      lastUsedAt: Date.now(),
      consoleSeq: 0,
      consoleEntries: [],
      networkEntries: [],
      networkById: new Map(),
      inflightRequestIds: new Set(),
      debuggerAttached: false,
    }

    const wc = win.webContents

    // 严格阻断非 HTTP(S) 跳转与失控弹窗（合法 HTTP(S) 弹窗转为同窗导航以便持续调试）
    wc.on('will-navigate', (event, targetUrl) => {
      if (targetUrl !== 'about:blank' && !parseAllowedBrowserUrl(targetUrl)) {
        event.preventDefault()
        this.pushConsoleEntry(managed, {
          timestamp: Date.now(),
          level: 'error',
          text: `安全策略已拦截非 HTTP(S) 页面跳转: ${targetUrl}`,
        })
      }
    })

    wc.setWindowOpenHandler(({ url }) => {
      if (parseAllowedBrowserUrl(url) && !win.isDestroyed()) {
        void wc.loadURL(url).catch(() => undefined)
      }
      return { action: 'deny' }
    })

    win.on('closed', () => {
      if (this.sessions.get(sessionId) === managed) {
        this.sessions.delete(sessionId)
      }
    })

    this.sessions.set(sessionId, managed)
    // 先加载 about:blank 派生初始 Chromium 渲染进程，确保后续 CDP Page/Runtime/Network.enable 立即就绪且能完整捕获首跳请求
    await wc.loadURL('about:blank')
    await this.attachDebugger(managed)
    return managed
  }

  private async attachDebugger(sess: ManagedBrowserSession): Promise<void> {
    if (sess.debuggerAttached || sess.window.isDestroyed()) return
    const dbg = sess.window.webContents.debugger
    if (!dbg.isAttached()) {
      dbg.attach('1.3')
    }
    sess.debuggerAttached = true

    dbg.on('detach', () => {
      sess.debuggerAttached = false
    })

    dbg.on('message', (_event, method: string, params: Record<string, unknown>) => {
      if (method === 'Runtime.consoleAPICalled') {
        const type = String(params.type || 'log')
        const level: BrowserConsoleEntry['level'] =
          type === 'error' || type === 'assert'
            ? 'error'
            : type === 'warning'
              ? 'warn'
              : type === 'info'
                ? 'info'
                : type === 'debug'
                  ? 'debug'
                  : 'log'
        const args = Array.isArray(params.args)
          ? (params.args as Array<Record<string, unknown>>)
              .map(formatCdpRemoteObject)
              .join(' ')
          : ''
        const stackFrames = (
          params.stackTrace as { callFrames?: Array<{ url?: string; lineNumber?: number }> } | undefined
        )?.callFrames
        this.pushConsoleEntry(sess, {
          timestamp: Date.now(),
          level,
          text: args || `[console.${type}]`,
          sourceUrl: stackFrames?.[0]?.url,
          lineNumber:
            typeof stackFrames?.[0]?.lineNumber === 'number'
              ? stackFrames[0].lineNumber + 1
              : undefined,
        })
        return
      }

      if (method === 'Runtime.exceptionThrown') {
        const detail = (params.exceptionDetails || {}) as Record<string, unknown>
        const exc = (detail.exception || {}) as Record<string, unknown>
        const text =
          (typeof exc.description === 'string' && exc.description) ||
          (typeof detail.text === 'string' && detail.text) ||
          'Uncaught page exception'
        this.pushConsoleEntry(sess, {
          timestamp: Date.now(),
          level: 'exception',
          text,
          sourceUrl: typeof detail.url === 'string' ? detail.url : undefined,
          lineNumber:
            typeof detail.lineNumber === 'number' ? detail.lineNumber + 1 : undefined,
        })
        return
      }

      if (method === 'Log.entryAdded') {
        const entry = (params.entry || {}) as Record<string, unknown>
        const rawLevel = String(entry.level || 'info')
        const level: BrowserConsoleEntry['level'] =
          rawLevel === 'error' ? 'error' : rawLevel === 'warning' ? 'warn' : 'info'
        this.pushConsoleEntry(sess, {
          timestamp: Date.now(),
          level,
          text: String(entry.text || ''),
          sourceUrl: typeof entry.url === 'string' ? entry.url : undefined,
          lineNumber:
            typeof entry.lineNumber === 'number' ? entry.lineNumber : undefined,
        })
        return
      }

      if (method === 'Page.javascriptDialogOpening') {
        const dialogType = String(params.type || 'alert')
        const msg = String(params.message || '')
        this.pushConsoleEntry(sess, {
          timestamp: Date.now(),
          level: 'dialog',
          text: `自动关闭页面弹窗 [${dialogType}]: ${msg}`,
        })
        void dbg
          .sendCommand('Page.handleJavaScriptDialog', { accept: false })
          .catch(() => undefined)
        return
      }

      if (method === 'Network.requestWillBeSent') {
        const requestId = String(params.requestId || '')
        const request = (params.request || {}) as Record<string, unknown>
        const resourceType = typeof params.type === 'string' ? params.type : undefined
        if (!requestId) return
        if (resourceType !== 'WebSocket' && resourceType !== 'EventSource') {
          sess.inflightRequestIds.add(requestId)
        }
        this.pushNetworkEntry(sess, {
          requestId,
          timestamp: Date.now(),
          method: String(request.method || 'GET'),
          url: String(request.url || ''),
          resourceType,
          requestHeaders: redactHeaders(request.headers),
        })
        return
      }

      if (method === 'Network.responseReceived') {
        const requestId = String(params.requestId || '')
        const response = (params.response || {}) as Record<string, unknown>
        const entry = sess.networkById.get(requestId)
        const status = typeof response.status === 'number' ? response.status : undefined
        if (entry) {
          entry.status = status
          entry.statusText =
            typeof response.statusText === 'string' ? response.statusText : undefined
          entry.mimeType =
            typeof response.mimeType === 'string' ? response.mimeType : undefined
          entry.responseHeaders = redactHeaders(response.headers)
        }
        if (params.type === 'Document' && status !== undefined) {
          sess.lastMainDocStatusCode = status
        }
        return
      }

      if (method === 'Network.loadingFinished') {
        const requestId = String(params.requestId || '')
        sess.inflightRequestIds.delete(requestId)
        const entry = sess.networkById.get(requestId)
        if (entry) {
          entry.durationMs = Math.max(0, Date.now() - entry.timestamp)
        }
        return
      }

      if (method === 'Network.loadingFailed') {
        const requestId = String(params.requestId || '')
        sess.inflightRequestIds.delete(requestId)
        const entry = sess.networkById.get(requestId)
        if (entry) {
          entry.durationMs = Math.max(0, Date.now() - entry.timestamp)
          entry.failed = !params.canceled
          entry.errorText = String(params.errorText || 'Request failed')
        }
      }
    })

    await dbg.sendCommand('Page.enable')
    await dbg.sendCommand('Runtime.enable')
    await dbg.sendCommand('Log.enable')
    await dbg.sendCommand('Network.enable')
  }

  private getRequiredSession(sessionId: string): ManagedBrowserSession {
    const sess = this.sessions.get(sessionId)
    if (!sess || sess.window.isDestroyed()) {
      throw new Error('当前会话尚未打开内置浏览器页面，请先调用 browser_open 打开目标 URL')
    }
    sess.lastUsedAt = Date.now()
    return sess
  }

  private async evaluateInPage<T>(sess: ManagedBrowserSession, expression: string): Promise<T> {
    if (!sess.debuggerAttached) {
      await this.attachDebugger(sess)
    }
    const res = (await sess.window.webContents.debugger.sendCommand('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })) as {
      result?: { value?: T }
      exceptionDetails?: { text?: string; exception?: { description?: string } }
    }
    if (res.exceptionDetails) {
      const msg =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        '页面脚本执行失败'
      throw new Error(msg)
    }
    return res.result?.value as T
  }

  private async waitForNetworkIdle(
    sess: ManagedBrowserSession,
    maxWaitMs: number,
  ): Promise<void> {
    const deadline = Date.now() + Math.min(maxWaitMs, 8_000)
    let quietSince = sess.inflightRequestIds.size === 0 ? Date.now() : 0
    while (Date.now() < deadline) {
      if (sess.inflightRequestIds.size === 0) {
        if (!quietSince) quietSince = Date.now()
        if (Date.now() - quietSince >= 400) return
      } else {
        quietSince = 0
      }
      await delay(100)
    }
  }

  async open(params: BrowserOpenParams): Promise<BrowserOpenResult> {
    const action = params.action || 'goto'
    if (action === 'close') {
      await this.closeSession(params.sessionId)
      return {
        ok: true,
        closed: true,
        url: '',
        title: '',
        loadDurationMs: 0,
        viewport: { width: 0, height: 0 },
        windowVisible: false,
        errorDigest: { consoleErrorCount: 0, networkErrorCount: 0, recentErrors: [] },
        message: '已关闭当前会话的内置调试浏览器窗口',
      }
    }

    if (params.clearStorage) {
      const ses = session.fromPartition(EMBEDDED_BROWSER_PARTITION)
      await ses.clearStorageData().catch(() => undefined)
    }

    const startedAt = Date.now()
    const timeoutMs = clamp(params.timeoutMs ?? 20_000, 2_000, 45_000)
    const waitUntil = params.waitUntil || 'load'

    let sess: ManagedBrowserSession
    if (action === 'reload' || action === 'back') {
      sess = this.getRequiredSession(params.sessionId)
      if (params.viewport?.width || params.viewport?.height) {
        const bounds = sess.window.getContentBounds()
        sess.window.setContentSize(
          clamp(params.viewport.width ?? bounds.width, 320, 2560),
          clamp(params.viewport.height ?? bounds.height, 240, 1600),
        )
      }
      if (params.showWindow === true) sess.window.show()
      else if (params.showWindow === false) sess.window.hide()
    } else {
      const parsedUrl = parseAllowedBrowserUrl(params.url || '')
      if (!parsedUrl) {
        throw new Error('browser_open 仅允许合法的 http:// 或 https:// 地址')
      }
      sess = await this.ensureSession(params.sessionId, {
        width: params.viewport?.width,
        height: params.viewport?.height,
        showWindow: params.showWindow,
      })
      if (params.showWindow === false && sess.window.isVisible()) {
        sess.window.hide()
      }
    }

    if (params.clearLogs !== false && action === 'goto') {
      sess.consoleEntries = []
      sess.networkEntries = []
      sess.networkById.clear()
      sess.inflightRequestIds.clear()
      sess.lastMainDocStatusCode = undefined
    }

    const consoleCursor = sess.consoleSeq
    const networkCursor = sess.networkEntries.length
    const wc = sess.window.webContents

    const waitNavigation = new Promise<void>((resolve, reject) => {
      let done = false
      const cleanup = () => {
        clearTimeout(timer)
        wc.removeListener('dom-ready', onDomReady)
        wc.removeListener('did-finish-load', onFinishLoad)
        wc.removeListener('did-fail-load', onFailLoad)
      }
      const finish = () => {
        if (done) return
        done = true
        cleanup()
        resolve()
      }
      const fail = (err: Error) => {
        if (done) return
        done = true
        cleanup()
        reject(err)
      }
      const onDomReady = () => {
        if (waitUntil === 'domcontentloaded') finish()
      }
      const onFinishLoad = () => finish()
      const onFailLoad = (
        _evt: Electron.Event,
        errorCode: number,
        errorDescription: string,
        validatedURL: string,
        isMainFrame: boolean,
      ) => {
        if (!isMainFrame || errorCode === -3) return
        fail(
          new Error(
            `页面加载失败 (${errorCode} ${errorDescription}): ${validatedURL || params.url || ''}`,
          ),
        )
      }
      const timer = setTimeout(() => {
        finish()
      }, timeoutMs)

      wc.on('dom-ready', onDomReady)
      wc.on('did-finish-load', onFinishLoad)
      wc.on('did-fail-load', onFailLoad)
    })

    if (action === 'reload') {
      wc.reload()
    } else if (action === 'back') {
      if (wc.navigationHistory.canGoBack()) {
        wc.navigationHistory.goBack()
      } else {
        throw new Error('当前页面没有可返回的上一条历史记录')
      }
    } else {
      await wc.loadURL(params.url!.trim()).catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err)
        if (!msg.includes('ERR_ABORTED')) throw err
      })
    }

    await waitNavigation
    if (waitUntil === 'networkidle') {
      await this.waitForNetworkIdle(sess, Math.max(1_000, timeoutMs - (Date.now() - startedAt)))
    } else {
      await delay(150)
    }

    const bounds = sess.window.getContentBounds()
    return {
      ok: true,
      url: wc.getURL(),
      title: wc.getTitle(),
      statusCode: sess.lastMainDocStatusCode,
      loadDurationMs: Date.now() - startedAt,
      viewport: { width: bounds.width, height: bounds.height },
      windowVisible: sess.window.isVisible(),
      errorDigest: this.buildErrorDigest(sess, consoleCursor, networkCursor),
    }
  }

  async snapshot(params: BrowserSnapshotParams): Promise<BrowserSnapshotResult> {
    const sess = this.getRequiredSession(params.sessionId)
    const raw = await this.evaluateInPage<
      | {
          ok: true
          url: string
          title: string
          viewport: { width: number; height: number }
          snapshotGen: number
          elementCount: number
          truncated: boolean
          treeText: string
        }
      | { ok: false; error: string }
    >(
      sess,
      buildBrowserSnapshotExpression({
        selector: params.selector,
        interactiveOnly: params.interactiveOnly,
        maxChars: params.maxChars,
      }),
    )

    if (!raw || !raw.ok) {
      throw new Error((raw as { error?: string } | null)?.error || '生成页面语义快照失败')
    }

    return {
      ...raw,
      windowVisible: sess.window.isVisible(),
    }
  }

  async act(params: BrowserActParams): Promise<BrowserActResult> {
    const sess = this.getRequiredSession(params.sessionId)
    const wc = sess.window.webContents
    const dbg = wc.debugger
    const beforeUrl = wc.getURL()
    const consoleCursor = sess.consoleSeq
    const networkCursor = sess.networkEntries.length

    let summary = ''
    switch (params.action) {
      case 'click':
      case 'hover': {
        const target = await this.evaluateInPage<
          | { ok: true; x: number; y: number; tagName: string; disabled: boolean }
          | { ok: false; error: string }
        >(
          sess,
          buildResolveTargetExpression({
            ref: params.ref,
            selector: params.selector,
            scrollIntoView: true,
          }),
        )
        if (!target || !target.ok) {
          throw new Error((target as { error?: string } | null)?.error || '未找到可交互目标元素')
        }
        await dbg.sendCommand('Input.dispatchMouseEvent', {
          type: 'mouseMoved',
          x: target.x,
          y: target.y,
        })
        if (params.action === 'click') {
          await dbg.sendCommand('Input.dispatchMouseEvent', {
            type: 'mousePressed',
            x: target.x,
            y: target.y,
            button: 'left',
            clickCount: 1,
          })
          await dbg.sendCommand('Input.dispatchMouseEvent', {
            type: 'mouseReleased',
            x: target.x,
            y: target.y,
            button: 'left',
            clickCount: 1,
          })
          summary = `已点击 <${target.tagName}> (${params.ref || params.selector}) @ (${Math.round(target.x)}, ${Math.round(target.y)})`
        } else {
          summary = `已悬停于 <${target.tagName}> (${params.ref || params.selector})`
        }
        break
      }

      case 'fill':
      case 'select': {
        const res = await this.evaluateInPage<
          { ok: true; summary: string } | { ok: false; error: string }
        >(
          sess,
          buildSetFormValueExpression({
            ref: params.ref,
            selector: params.selector,
            text: params.text ?? '',
            clearFirst: params.clearFirst,
            mode: params.action,
          }),
        )
        if (!res || !res.ok) {
          throw new Error((res as { error?: string } | null)?.error || '表单赋值失败')
        }
        summary = res.summary
        break
      }

      case 'type': {
        if (params.ref || params.selector) {
          const target = await this.evaluateInPage<
            { ok: true; x: number; y: number; tagName: string } | { ok: false; error: string }
          >(
            sess,
            buildResolveTargetExpression({
              ref: params.ref,
              selector: params.selector,
              scrollIntoView: true,
            }),
          )
          if (!target || !target.ok) {
            throw new Error((target as { error?: string } | null)?.error || '无法聚焦输入元素')
          }
          await dbg.sendCommand('Input.dispatchMouseEvent', {
            type: 'mousePressed',
            x: target.x,
            y: target.y,
            button: 'left',
            clickCount: 1,
          })
          await dbg.sendCommand('Input.dispatchMouseEvent', {
            type: 'mouseReleased',
            x: target.x,
            y: target.y,
            button: 'left',
            clickCount: 1,
          })
        }
        const text = params.text ?? ''
        await dbg.sendCommand('Input.insertText', { text })
        summary = `已键入文本 (${text.length} 字符)`
        break
      }

      case 'press': {
        const rawKey = params.key?.trim() || 'Enter'
        const desc = parseKeyCombo(rawKey)
        await dbg.sendCommand('Input.dispatchKeyEvent', {
          type: 'rawKeyDown',
          key: desc.key,
          code: desc.code,
          windowsVirtualKeyCode: desc.windowsVirtualKeyCode,
          modifiers: desc.modifiers,
        })
        if (desc.text) {
          await dbg.sendCommand('Input.dispatchKeyEvent', {
            type: 'char',
            text: desc.text,
            unmodifiedText: desc.text,
            key: desc.key,
            code: desc.code,
            windowsVirtualKeyCode: desc.windowsVirtualKeyCode,
            modifiers: desc.modifiers,
          })
        }
        await dbg.sendCommand('Input.dispatchKeyEvent', {
          type: 'keyUp',
          key: desc.key,
          code: desc.code,
          windowsVirtualKeyCode: desc.windowsVirtualKeyCode,
          modifiers: desc.modifiers,
        })
        summary = `已发送按键 ${rawKey}`
        break
      }

      case 'scroll': {
        const scrollRes = await this.evaluateInPage<{
          ok: boolean
          scrollY: number
          scrollHeight: number
        }>(
          sess,
          buildScrollExpression({
            ref: params.ref,
            selector: params.selector,
            deltaY: params.deltaY,
            scrollTo: params.scrollTo,
          }),
        )
        summary = `已滚动至 Y=${scrollRes?.scrollY ?? 0} / ${scrollRes?.scrollHeight ?? 0}`
        break
      }

      case 'wait': {
        const maxMs = clamp(params.waitMs ?? (params.selector || params.text ? 5_000 : 800), 50, 15_000)
        if (params.selector || params.text) {
          const deadline = Date.now() + maxMs
          let matched = false
          while (Date.now() < deadline) {
            matched = await this.evaluateInPage<boolean>(
              sess,
              buildCheckWaitConditionExpression({
                selector: params.selector,
                text: params.text,
              }),
            )
            if (matched) break
            await delay(150)
          }
          if (!matched) {
            throw new Error(
              `等待超时 (${maxMs}ms)，页面未出现预期内容: ${params.selector || params.text}`,
            )
          }
          summary = `已等到目标出现: ${params.selector || params.text}`
        } else {
          await delay(maxMs)
          summary = `已等待 ${maxMs}ms`
        }
        break
      }
    }

    // 交互后短暂静默等待，捕获同步/异步 DOM 更新与接口错误增量
    if (params.action !== 'wait') {
      await delay(250)
    }

    const afterUrl = wc.getURL()
    return {
      ok: true,
      action: params.action,
      summary,
      url: afterUrl,
      title: wc.getTitle(),
      navigated: afterUrl !== beforeUrl,
      windowVisible: sess.window.isVisible(),
      errorDigest: this.buildErrorDigest(sess, consoleCursor, networkCursor),
    }
  }

  async inspectConsoleNetwork(
    params: BrowserConsoleNetworkParams,
  ): Promise<BrowserConsoleNetworkResult> {
    const sess = this.getRequiredSession(params.sessionId)
    const scope = params.scope || 'all'
    const onlyErrors = Boolean(params.onlyErrors)
    const urlFilter = params.urlFilter?.trim().toLowerCase() || ''
    const limit = clamp(params.limit ?? 40, 1, 100)

    let consoleEntries: BrowserConsoleEntry[] = []
    if (scope === 'all' || scope === 'console') {
      const filtered = onlyErrors
        ? sess.consoleEntries.filter(
            (e) => e.level === 'error' || e.level === 'warn' || e.level === 'exception',
          )
        : sess.consoleEntries
      consoleEntries = filtered.slice(-limit)
    }

    let networkEntries: BrowserNetworkEntry[] = []
    if (scope === 'all' || scope === 'network') {
      const filtered = sess.networkEntries.filter((n) => {
        if (onlyErrors && !n.failed && !(typeof n.status === 'number' && n.status >= 400)) {
          return false
        }
        if (urlFilter && !n.url.toLowerCase().includes(urlFilter)) {
          return false
        }
        return true
      })
      networkEntries = filtered.slice(-limit)
    }

    let requestDetail: BrowserConsoleNetworkResult['requestDetail']
    if (params.requestId?.trim()) {
      const reqId = params.requestId.trim()
      const hit = sess.networkById.get(reqId)
      if (hit) {
        let responseBody: string | undefined
        let bodyTruncated = false
        try {
          const bodyRes = (await sess.window.webContents.debugger.sendCommand(
            'Network.getResponseBody',
            { requestId: reqId },
          )) as { body?: string; base64Encoded?: boolean }
          if (typeof bodyRes?.body === 'string') {
            const rawText = bodyRes.base64Encoded
              ? `[base64 binary ${bodyRes.body.length} chars]`
              : redactSecrets(bodyRes.body).text
            if (rawText.length > MAX_RESPONSE_BODY_CHARS) {
              responseBody = rawText.slice(0, MAX_RESPONSE_BODY_CHARS)
              bodyTruncated = true
            } else {
              responseBody = rawText
            }
          }
        } catch {
          responseBody = undefined
        }
        requestDetail = {
          requestId: hit.requestId,
          method: hit.method,
          url: hit.url,
          status: hit.status,
          statusText: hit.statusText,
          mimeType: hit.mimeType,
          durationMs: hit.durationMs,
          errorText: hit.errorText,
          requestHeaders: hit.requestHeaders,
          responseHeaders: hit.responseHeaders,
          responseBody,
          bodyTruncated,
        }
      }
    }

    const totalConsoleCount = sess.consoleEntries.length
    const totalNetworkCount = sess.networkEntries.length

    if (params.clear) {
      if (scope === 'all' || scope === 'console') sess.consoleEntries = []
      if (scope === 'all' || scope === 'network') {
        sess.networkEntries = []
        sess.networkById.clear()
      }
    }

    return {
      ok: true,
      url: sess.window.webContents.getURL(),
      title: sess.window.webContents.getTitle(),
      consoleEntries,
      networkEntries,
      totalConsoleCount,
      totalNetworkCount,
      ...(requestDetail ? { requestDetail } : {}),
    }
  }

  async screenshot(params: BrowserScreenshotParams): Promise<BrowserScreenshotResult> {
    const sess = this.getRequiredSession(params.sessionId)
    const wc = sess.window.webContents
    const dbg = wc.debugger
    const requestedFormat = params.format === 'png' ? 'png' : 'jpeg'
    const fullPage = Boolean(params.fullPage)

    let clip:
      | { x: number; y: number; width: number; height: number; scale: number }
      | undefined
    if (params.ref || params.selector) {
      const target = await this.evaluateInPage<
        | {
            ok: true
            rect: {
              x: number
              y: number
              width: number
              height: number
              pageX: number
              pageY: number
            }
          }
        | { ok: false; error: string }
      >(
        sess,
        buildResolveTargetExpression({
          ref: params.ref,
          selector: params.selector,
          scrollIntoView: !fullPage,
        }),
      )
      if (!target || !target.ok) {
        throw new Error((target as { error?: string } | null)?.error || '未找到要截图的目标元素')
      }
      clip = {
        x: fullPage ? target.rect.pageX : target.rect.x,
        y: fullPage ? target.rect.pageY : target.rect.y,
        width: Math.max(1, target.rect.width),
        height: Math.max(1, target.rect.height),
        scale: 1,
      }
    }

    let rawBuffer: Buffer
    // 隐藏窗口且非整页滚动截图时，优先直走 wc.capturePage（~60ms），避免 Windows DWM 下 CDP fromSurface 等待合成帧超时
    const preferDirectCapturePage = !sess.window.isVisible() && !fullPage
    if (preferDirectCapturePage) {
      const captureRect = clip
        ? {
            x: Math.max(0, Math.round(clip.x)),
            y: Math.max(0, Math.round(clip.y)),
            width: Math.max(1, Math.round(clip.width)),
            height: Math.max(1, Math.round(clip.height)),
          }
        : undefined
      const directImg = captureRect ? await wc.capturePage(captureRect) : await wc.capturePage()
      rawBuffer = directImg.toPNG()
    } else {
      try {
        const shot = await Promise.race([
          dbg.sendCommand('Page.captureScreenshot', {
            format: requestedFormat,
            ...(requestedFormat === 'jpeg' ? { quality: 82 } : {}),
            fromSurface: true,
            ...(clip ? { clip } : {}),
            ...(fullPage && !clip ? { captureBeyondViewport: true } : {}),
          }) as Promise<{ data?: string }>,
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('CDP captureScreenshot timeout')), 3_000),
          ),
        ])
        if (!shot?.data) {
          throw new Error('CDP Page.captureScreenshot 未返回图像数据')
        }
        rawBuffer = Buffer.from(shot.data, 'base64')
      } catch {
        const fallbackImg = await wc.capturePage()
        rawBuffer = fallbackImg.toPNG()
      }
    }

    // 统一做尺寸封顶与体积压缩，确保稳定控制在网关 2MB 单图阈值以内
    let img = nativeImage.createFromBuffer(rawBuffer)
    const origSize = img.getSize()
    const maxEdge = fullPage ? MAX_FULLPAGE_SCREENSHOT_EDGE : MAX_VIEWPORT_SCREENSHOT_EDGE
    const longest = Math.max(origSize.width, origSize.height)
    if (longest > maxEdge && origSize.width > 0 && origSize.height > 0) {
      const ratio = maxEdge / longest
      img = img.resize({
        width: Math.max(1, Math.round(origSize.width * ratio)),
        height: Math.max(1, Math.round(origSize.height * ratio)),
        quality: 'good',
      })
    }
    const finalSize = img.getSize()

    let outBuf: Buffer
    let mimeType: 'image/jpeg' | 'image/png'
    if (requestedFormat === 'png') {
      const pngBuf = img.toPNG()
      if (pngBuf.byteLength <= MAX_PNG_BYTES_BEFORE_JPEG_FALLBACK) {
        outBuf = pngBuf
        mimeType = 'image/png'
      } else {
        outBuf = img.toJPEG(80)
        mimeType = 'image/jpeg'
      }
    } else {
      outBuf = img.toJPEG(80)
      mimeType = 'image/jpeg'
    }

    return {
      ok: true,
      url: wc.getURL(),
      title: wc.getTitle(),
      width: finalSize.width,
      height: finalSize.height,
      mimeType,
      sizeBytes: outBuf.byteLength,
      dataBase64: outBuf.toString('base64'),
      windowVisible: sess.window.isVisible(),
    }
  }

  async setWindowVisible(
    sessionId: string,
    visible: boolean,
  ): Promise<{ visible: boolean; active: boolean }> {
    const sess = this.sessions.get(sessionId)
    if (!sess || sess.window.isDestroyed()) {
      return { visible: false, active: false }
    }
    if (visible) {
      if (sess.window.isMinimized()) sess.window.restore()
      sess.window.show()
      sess.window.focus()
    } else {
      sess.window.hide()
    }
    return { visible: sess.window.isVisible(), active: true }
  }

  async getSessionState(sessionId: string): Promise<BrowserSessionStateResult> {
    const sess = this.sessions.get(sessionId)
    if (!sess || sess.window.isDestroyed()) {
      return { active: false }
    }
    return {
      active: true,
      url: sess.window.webContents.getURL(),
      title: sess.window.webContents.getTitle(),
      visible: sess.window.isVisible(),
    }
  }

  async closeSession(sessionId: string): Promise<{ closed: boolean }> {
    const sess = this.sessions.get(sessionId)
    if (!sess) return { closed: false }
    this.sessions.delete(sessionId)
    if (!sess.window.isDestroyed()) {
      try {
        if (sess.window.webContents.debugger.isAttached()) {
          sess.window.webContents.debugger.detach()
        }
      } catch {
        // 忽略已分离的调试器句柄
      }
      sess.window.destroy()
    }
    return { closed: true }
  }

  async disposeAll(): Promise<void> {
    const ids = Array.from(this.sessions.keys())
    for (const id of ids) {
      await this.closeSession(id)
    }
  }
}
