import type {
  RuntimeEvent,
  RuntimeOutgoingMessage,
  RuntimeRequest,
  RuntimeRequestPayload,
} from '../../electron/ipc/protocol'

export interface RuntimeStatusPayload {
  status: 'restarting' | 'crashed'
  code?: number
  fatal?: boolean
}

type EventHandler = (event: RuntimeEvent) => void
type ReconnectedHandler = () => void
type StatusHandler = (status: RuntimeStatusPayload) => void

interface PendingRpc {
  resolve: (data: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

const DEFAULT_RPC_TIMEOUT_MS = 30_000
const LONG_RPC_TIMEOUT_MS = 120_000

const LONG_TIMEOUT_TYPES = new Set<string>([
  'workspace:git-fetch',
  'workspace:git-pull',
  'workspace:git-push',
  'workspace:generate-commit-message',
  'agent:compact-session',
])

function resolveRpcTimeoutMs(type: string, overrideMs?: number): number {
  if (typeof overrideMs === 'number' && Number.isFinite(overrideMs) && overrideMs > 0) {
    return overrideMs
  }
  if (
    LONG_TIMEOUT_TYPES.has(type) ||
    type.startsWith('ssh:') ||
    type.startsWith('mcp:') ||
    type.startsWith('workspace:git-worktree-') ||
    type.startsWith('cloud:') ||
    type.startsWith('ppt:')
  ) {
    return LONG_RPC_TIMEOUT_MS
  }
  return DEFAULT_RPC_TIMEOUT_MS
}

/**
 * 将可能包含 Vue/Pinia 响应式 Proxy 的载荷递归转为可安全通过 MessagePort 结构化克隆的纯数据
 */
function toPlainCloneable<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) {
    return value.map((item) => toPlainCloneable(item)) as unknown as T
  }
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v !== undefined) {
      out[k] = toPlainCloneable(v)
    }
  }
  return out as T
}

/**
 * 渲染进程 <-> Local Agent Runtime (UtilityProcess) 强类型通信桥
 */
class RuntimeBridgeService {
  private port: MessagePort | null = null
  private connectPromise: Promise<void> | null = null
  private connectWaiters: Array<{ resolve: () => void; reject: (err: Error) => void }> = []
  private connectTimeout: ReturnType<typeof setTimeout> | null = null
  private windowListenerAttached = false
  private hasConnectedOnce = false
  private needsReconnectNotify = false
  private reqCounter = 0
  private readonly pending = new Map<string, PendingRpc>()
  private readonly listeners = new Set<EventHandler>()
  private readonly reconnectedListeners = new Set<ReconnectedHandler>()
  private readonly statusListeners = new Set<StatusHandler>()

  private readonly handleWindowMessage = (event: MessageEvent): void => {
    if (event.source !== window) return
    const data = event.data as { type?: string; payload?: RuntimeStatusPayload } | null
    if (!data?.type) return

    if (data.type === 'erj-code:runtime-status' && data.payload) {
      this.port?.close()
      this.port = null
      this.connectPromise = null
      this.needsReconnectNotify = true
      const reason = data.payload.fatal
        ? '本地 Runtime 进程异常退出次数过多，请重启应用'
        : '本地 Runtime 进程已崩溃重启，请重试当前操作'
      this.rejectAllPending(reason)
      for (const listener of this.statusListeners) {
        listener(data.payload)
      }
      return
    }

    if (data.type === 'erj-code:runtime-port') {
      const transferredPort = event.ports?.[0]
      if (!transferredPort) return
      const isReconnect = this.hasConnectedOnce || this.needsReconnectNotify || Boolean(this.port)
      if (this.port) {
        this.port.close()
        this.rejectAllPending('本地 Runtime 进程已重启，请重试当前操作')
      }
      this.port = transferredPort
      this.hasConnectedOnce = true
      this.needsReconnectNotify = false
      transferredPort.onmessage = (msgEvent) => {
        this.handleIncoming(msgEvent.data as RuntimeOutgoingMessage)
      }
      transferredPort.start()
      this.resolveConnectWaiters()
      if (isReconnect) {
        for (const listener of this.reconnectedListeners) {
          listener()
        }
      }
    }
  }

  private ensureWindowListener(): void {
    if (this.windowListenerAttached || typeof window === 'undefined') return
    window.addEventListener('message', this.handleWindowMessage)
    this.windowListenerAttached = true
  }

  private resolveConnectWaiters(): void {
    if (this.connectTimeout) {
      clearTimeout(this.connectTimeout)
      this.connectTimeout = null
    }
    this.connectPromise = null
    const waiters = this.connectWaiters.splice(0)
    for (const w of waiters) w.resolve()
  }

  private rejectConnectWaiters(error: Error): void {
    if (this.connectTimeout) {
      clearTimeout(this.connectTimeout)
      this.connectTimeout = null
    }
    this.connectPromise = null
    const waiters = this.connectWaiters.splice(0)
    for (const w of waiters) w.reject(error)
  }

  private rejectAllPending(messageText: string): void {
    const entries = Array.from(this.pending.values())
    this.pending.clear()
    for (const waiter of entries) {
      clearTimeout(waiter.timer)
      waiter.reject(new Error(messageText))
    }
  }

  isElectronRuntimeAvailable(): boolean {
    return typeof window !== 'undefined' && Boolean(window.erjCodeAPI)
  }

  async ensureConnected(): Promise<void> {
    this.ensureWindowListener()
    if (this.port) return
    if (!this.isElectronRuntimeAvailable()) {
      throw new Error('当前处于纯浏览器预览模式，本地文件与终端工具需在 Electron 桌面端运行')
    }
    if (this.connectPromise) return this.connectPromise

    this.connectPromise = new Promise<void>((resolve, reject) => {
      this.connectWaiters.push({ resolve, reject })
      this.connectTimeout = setTimeout(() => {
        this.rejectConnectWaiters(new Error('连接本地 Runtime 进程超时'))
      }, 10000)

      void window.erjCodeAPI!
        .requestRuntimePort()
        .then((ok) => {
          if (!ok) {
            this.rejectConnectWaiters(new Error('主进程未能分配 Runtime 通信端口'))
          }
        })
        .catch((err) => {
          this.rejectConnectWaiters(err instanceof Error ? err : new Error(String(err)))
        })
    })

    return this.connectPromise
  }

  onEvent(handler: EventHandler): () => void {
    this.listeners.add(handler)
    return () => {
      this.listeners.delete(handler)
    }
  }

  onReconnected(handler: ReconnectedHandler): () => void {
    this.ensureWindowListener()
    this.reconnectedListeners.add(handler)
    return () => {
      this.reconnectedListeners.delete(handler)
    }
  }

  onStatus(handler: StatusHandler): () => void {
    this.ensureWindowListener()
    this.statusListeners.add(handler)
    return () => {
      this.statusListeners.delete(handler)
    }
  }

  async invoke<T = unknown>(
    payload: RuntimeRequestPayload,
    options?: { timeoutMs?: number },
  ): Promise<T> {
    await this.ensureConnected()
    if (!this.port) {
      throw new Error('本地 Runtime 进程正在重启，请重试当前操作')
    }
    const id = `rpc_${Date.now()}_${++this.reqCounter}`
    const fullRequest = toPlainCloneable({ ...payload, id }) as RuntimeRequest
    const timeoutMs = resolveRpcTimeoutMs(payload.type, options?.timeoutMs)

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        const waiter = this.pending.get(id)
        if (!waiter) return
        this.pending.delete(id)
        waiter.reject(new Error(`Runtime 请求超时 (${payload.type}, ${timeoutMs}ms)`))
      }, timeoutMs)

      this.pending.set(id, {
        resolve: (data) => resolve(data as T),
        reject,
        timer,
      })
      try {
        this.port!.postMessage(fullRequest)
      } catch (err) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(err instanceof Error ? err : new Error(String(err)))
      }
    })
  }

  private handleIncoming(msg: RuntimeOutgoingMessage): void {
    if (!msg) return
    if (msg.kind === 'response') {
      const waiter = this.pending.get(msg.id)
      if (!waiter) return
      clearTimeout(waiter.timer)
      this.pending.delete(msg.id)
      if (msg.ok) waiter.resolve(msg.data)
      else waiter.reject(new Error(msg.error || 'Runtime 执行失败'))
      return
    }
    if (msg.kind === 'event') {
      for (const listener of this.listeners) {
        listener(msg)
      }
    }
  }
}

export const runtimeBridge = new RuntimeBridgeService()
