/**
 * 内置受控浏览器（Electron Main Process CDP <-> UtilityProcess）跨进程契约
 * 保持零 electron 直接依赖，供主进程、UtilityProcess 运行时与单元测试共享
 */

export interface BrowserViewportSize {
  width?: number
  height?: number
}

export interface BrowserOpenParams {
  sessionId: string
  action?: 'goto' | 'reload' | 'back' | 'close'
  url?: string
  viewport?: BrowserViewportSize
  waitUntil?: 'domcontentloaded' | 'load' | 'networkidle'
  timeoutMs?: number
  showWindow?: boolean
  clearStorage?: boolean
  clearLogs?: boolean
}

export interface BrowserConsoleEntry {
  id: number
  timestamp: number
  level: 'log' | 'info' | 'warn' | 'error' | 'debug' | 'exception' | 'dialog'
  text: string
  sourceUrl?: string
  lineNumber?: number
}

export interface BrowserNetworkEntry {
  requestId: string
  timestamp: number
  method: string
  url: string
  resourceType?: string
  status?: number
  statusText?: string
  mimeType?: string
  durationMs?: number
  failed?: boolean
  errorText?: string
  requestHeaders?: Record<string, string>
  responseHeaders?: Record<string, string>
}

export interface BrowserErrorDigest {
  consoleErrorCount: number
  networkErrorCount: number
  recentErrors: string[]
}

export interface BrowserOpenResult {
  ok: boolean
  closed?: boolean
  url: string
  title: string
  statusCode?: number
  loadDurationMs: number
  viewport: { width: number; height: number }
  windowVisible: boolean
  errorDigest: BrowserErrorDigest
  message?: string
}

export interface BrowserSnapshotParams {
  sessionId: string
  selector?: string
  interactiveOnly?: boolean
  maxChars?: number
}

export interface BrowserSnapshotResult {
  ok: boolean
  url: string
  title: string
  viewport: { width: number; height: number }
  snapshotGen: number
  elementCount: number
  truncated: boolean
  treeText: string
  windowVisible: boolean
}

export type BrowserActAction =
  | 'click'
  | 'fill'
  | 'type'
  | 'press'
  | 'select'
  | 'hover'
  | 'scroll'
  | 'wait'

export interface BrowserActParams {
  sessionId: string
  action: BrowserActAction
  ref?: string
  selector?: string
  text?: string
  key?: string
  deltaY?: number
  scrollTo?: 'top' | 'bottom'
  waitMs?: number
  clearFirst?: boolean
}

export interface BrowserActResult {
  ok: boolean
  action: BrowserActAction
  summary: string
  url: string
  title: string
  navigated: boolean
  windowVisible: boolean
  errorDigest: BrowserErrorDigest
}

export interface BrowserConsoleNetworkParams {
  sessionId: string
  scope?: 'all' | 'console' | 'network'
  onlyErrors?: boolean
  urlFilter?: string
  requestId?: string
  limit?: number
  clear?: boolean
}

export interface BrowserConsoleNetworkResult {
  ok: boolean
  url: string
  title: string
  consoleEntries: BrowserConsoleEntry[]
  networkEntries: BrowserNetworkEntry[]
  totalConsoleCount: number
  totalNetworkCount: number
  requestDetail?: {
    requestId: string
    method: string
    url: string
    status?: number
    statusText?: string
    mimeType?: string
    durationMs?: number
    errorText?: string
    requestHeaders?: Record<string, string>
    responseHeaders?: Record<string, string>
    responseBody?: string
    bodyTruncated?: boolean
  }
}

export interface BrowserScreenshotParams {
  sessionId: string
  selector?: string
  ref?: string
  fullPage?: boolean
  format?: 'jpeg' | 'png'
}

export interface BrowserScreenshotResult {
  ok: boolean
  url: string
  title: string
  width: number
  height: number
  mimeType: 'image/jpeg' | 'image/png'
  sizeBytes: number
  dataBase64: string
  windowVisible: boolean
}

export interface BrowserSessionStateResult {
  active: boolean
  url?: string
  title?: string
  visible?: boolean
}

/**
 * 内置受控浏览器统一控制契约
 */
export interface IBrowserController {
  open(params: BrowserOpenParams): Promise<BrowserOpenResult>
  snapshot(params: BrowserSnapshotParams): Promise<BrowserSnapshotResult>
  act(params: BrowserActParams): Promise<BrowserActResult>
  inspectConsoleNetwork(
    params: BrowserConsoleNetworkParams,
  ): Promise<BrowserConsoleNetworkResult>
  screenshot(params: BrowserScreenshotParams): Promise<BrowserScreenshotResult>
  setWindowVisible(
    sessionId: string,
    visible: boolean,
  ): Promise<{ visible: boolean; active: boolean }>
  getSessionState(sessionId: string): Promise<BrowserSessionStateResult>
  closeSession(sessionId: string): Promise<{ closed: boolean }>
  disposeAll(): Promise<void>
  /** 供权限引擎同步读取当前会话已知 URL（仅客户端本地缓存） */
  getLastKnownUrl?(sessionId: string): string | undefined
}

/**
 * 严格校验浏览器目标 URL：仅放行 http:// 与 https:// 协议，阻断 file:// / javascript: / chrome:// 等协议
 */
export function parseAllowedBrowserUrl(rawUrl: string): URL | null {
  const clean = rawUrl.trim()
  if (!clean) return null
  try {
    const parsed = new URL(clean)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

/**
 * 判断 URL 是否为本机回环开发地址（localhost / 127.0.0.1 / ::1 / *.localhost）
 */
export function isLoopbackBrowserUrl(rawUrl: string): boolean {
  const parsed = parseAllowedBrowserUrl(rawUrl)
  if (!parsed) return false
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host.endsWith('.localhost')
  )
}
