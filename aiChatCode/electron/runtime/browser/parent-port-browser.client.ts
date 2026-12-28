import crypto from 'node:crypto'
import type {
  BrowserActParams,
  BrowserActResult,
  BrowserConsoleNetworkParams,
  BrowserConsoleNetworkResult,
  BrowserOpenParams,
  BrowserOpenResult,
  BrowserScreenshotParams,
  BrowserScreenshotResult,
  BrowserSessionStateResult,
  BrowserSnapshotParams,
  BrowserSnapshotResult,
  IBrowserController,
} from './browser-bridge.types'

export interface UtilityProcessBrowserHostTarget {
  on: (event: 'message', listener: (message: unknown) => void) => unknown
  postMessage: (message: unknown) => void
}

export interface ParentPortBrowserTarget {
  on: (event: 'message', listener: (event: { data: unknown }) => void) => unknown
  postMessage: (message: unknown) => void
}

type BrowserBridgeAction =
  | 'open'
  | 'snapshot'
  | 'act'
  | 'inspect-console-network'
  | 'screenshot'
  | 'set-window-visible'
  | 'get-session-state'
  | 'close-session'
  | 'dispose-all'

interface BrowserBridgeRpcRequest {
  type: 'browser-bridge:req'
  requestId: string
  action: BrowserBridgeAction
  payload?: unknown
}

interface BrowserBridgeRpcResponse {
  type: 'browser-bridge:res'
  requestId: string
  ok: boolean
  data?: unknown
  error?: string
}

/**
 * 在主进程 UtilityProcess 实例上挂载受控浏览器 RPC 服务端桥
 */
export function attachBrowserHost(
  proc: UtilityProcessBrowserHostTarget,
  controller: IBrowserController,
): void {
  proc.on('message', (rawMsg: unknown) => {
    const candidate =
      rawMsg && typeof rawMsg === 'object' && 'type' in rawMsg
        ? rawMsg
        : (rawMsg as { data?: unknown } | null)?.data
    const req = candidate as Partial<BrowserBridgeRpcRequest> | null
    if (!req || req.type !== 'browser-bridge:req' || typeof req.requestId !== 'string') {
      return
    }

    const requestId = req.requestId
    void (async () => {
      try {
        let data: unknown
        switch (req.action) {
          case 'open':
            data = await controller.open(req.payload as BrowserOpenParams)
            break
          case 'snapshot':
            data = await controller.snapshot(req.payload as BrowserSnapshotParams)
            break
          case 'act':
            data = await controller.act(req.payload as BrowserActParams)
            break
          case 'inspect-console-network':
            data = await controller.inspectConsoleNetwork(
              req.payload as BrowserConsoleNetworkParams,
            )
            break
          case 'screenshot':
            data = await controller.screenshot(req.payload as BrowserScreenshotParams)
            break
          case 'set-window-visible': {
            const p = req.payload as { sessionId: string; visible: boolean }
            data = await controller.setWindowVisible(p.sessionId, Boolean(p.visible))
            break
          }
          case 'get-session-state': {
            const p = req.payload as { sessionId: string }
            data = await controller.getSessionState(p.sessionId)
            break
          }
          case 'close-session': {
            const p = req.payload as { sessionId: string }
            data = await controller.closeSession(p.sessionId)
            break
          }
          case 'dispose-all':
            await controller.disposeAll()
            data = { disposed: true }
            break
          default:
            throw new Error(`未知的内置浏览器桥接操作: ${String(req.action)}`)
        }
        const res: BrowserBridgeRpcResponse = {
          type: 'browser-bridge:res',
          requestId,
          ok: true,
          data,
        }
        proc.postMessage(res)
      } catch (err) {
        const res: BrowserBridgeRpcResponse = {
          type: 'browser-bridge:res',
          requestId,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }
        proc.postMessage(res)
      }
    })()
  })
}

/**
 * 在 UtilityProcess 内通过 process.parentPort 调用主进程受控浏览器的客户端适配器
 * - 无 parentPort（纯 Node 无头模式或独立单测）时返回 undefined
 */
export function createParentPortBrowserClient(
  parentPort: ParentPortBrowserTarget | undefined | null,
  timeoutMs = 45_000,
): IBrowserController | undefined {
  if (!parentPort) {
    return undefined
  }

  const pending = new Map<
    string,
    {
      resolve: (data: unknown) => void
      reject: (err: Error) => void
      timer: ReturnType<typeof setTimeout>
    }
  >()
  const lastKnownUrls = new Map<string, string>()

  parentPort.on('message', (event) => {
    const res = event?.data as Partial<BrowserBridgeRpcResponse> | null
    if (!res || res.type !== 'browser-bridge:res' || typeof res.requestId !== 'string') {
      return
    }
    const entry = pending.get(res.requestId)
    if (!entry) return
    pending.delete(res.requestId)
    clearTimeout(entry.timer)
    if (res.ok) {
      entry.resolve(res.data)
    } else {
      entry.reject(new Error(res.error || '内置浏览器主进程调用失败'))
    }
  })

  const invoke = <T>(action: BrowserBridgeAction, payload?: unknown): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const requestId = `br_${crypto.randomUUID()}`
      const timer = setTimeout(() => {
        pending.delete(requestId)
        reject(new Error(`主进程内置浏览器响应超时 (${action})`))
      }, timeoutMs)
      pending.set(requestId, {
        resolve: (data) => resolve(data as T),
        reject,
        timer,
      })
      const req: BrowserBridgeRpcRequest = {
        type: 'browser-bridge:req',
        requestId,
        action,
        ...(payload !== undefined ? { payload } : {}),
      }
      parentPort.postMessage(req)
    })

  return {
    async open(params: BrowserOpenParams): Promise<BrowserOpenResult> {
      const res = await invoke<BrowserOpenResult>('open', params)
      if (res.closed) {
        lastKnownUrls.delete(params.sessionId)
      } else if (res.url) {
        lastKnownUrls.set(params.sessionId, res.url)
      }
      return res
    },

    async snapshot(params: BrowserSnapshotParams): Promise<BrowserSnapshotResult> {
      const res = await invoke<BrowserSnapshotResult>('snapshot', params)
      if (res.url) lastKnownUrls.set(params.sessionId, res.url)
      return res
    },

    async act(params: BrowserActParams): Promise<BrowserActResult> {
      const res = await invoke<BrowserActResult>('act', params)
      if (res.url) lastKnownUrls.set(params.sessionId, res.url)
      return res
    },

    async inspectConsoleNetwork(
      params: BrowserConsoleNetworkParams,
    ): Promise<BrowserConsoleNetworkResult> {
      return invoke<BrowserConsoleNetworkResult>('inspect-console-network', params)
    },

    async screenshot(params: BrowserScreenshotParams): Promise<BrowserScreenshotResult> {
      const res = await invoke<BrowserScreenshotResult>('screenshot', params)
      if (res.url) lastKnownUrls.set(params.sessionId, res.url)
      return res
    },

    async setWindowVisible(
      sessionId: string,
      visible: boolean,
    ): Promise<{ visible: boolean; active: boolean }> {
      return invoke<{ visible: boolean; active: boolean }>('set-window-visible', {
        sessionId,
        visible,
      })
    },

    async getSessionState(sessionId: string): Promise<BrowserSessionStateResult> {
      const res = await invoke<BrowserSessionStateResult>('get-session-state', { sessionId })
      if (!res.active) {
        lastKnownUrls.delete(sessionId)
      } else if (res.url) {
        lastKnownUrls.set(sessionId, res.url)
      }
      return res
    },

    async closeSession(sessionId: string): Promise<{ closed: boolean }> {
      lastKnownUrls.delete(sessionId)
      return invoke<{ closed: boolean }>('close-session', { sessionId })
    },

    async disposeAll(): Promise<void> {
      lastKnownUrls.clear()
      await invoke('dispose-all')
    },

    getLastKnownUrl(sessionId: string): string | undefined {
      return lastKnownUrls.get(sessionId)
    },
  }
}
