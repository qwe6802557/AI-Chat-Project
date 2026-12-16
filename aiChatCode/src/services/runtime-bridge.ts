import type {
  RuntimeEvent,
  RuntimeOutgoingMessage,
  RuntimeRequest,
  RuntimeRequestPayload,
} from '../../electron/ipc/protocol'

type EventHandler = (event: RuntimeEvent) => void

interface PendingRpc {
  resolve: (data: unknown) => void
  reject: (error: Error) => void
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
  private reqCounter = 0
  private readonly pending = new Map<string, PendingRpc>()
  private readonly listeners = new Set<EventHandler>()

  isElectronRuntimeAvailable(): boolean {
    return typeof window !== 'undefined' && Boolean(window.erjCodeAPI)
  }

  async ensureConnected(): Promise<void> {
    if (this.port) return
    if (!this.isElectronRuntimeAvailable()) {
      throw new Error('当前处于纯浏览器预览模式，本地文件与终端工具需在 Electron 桌面端运行')
    }
    if (this.connectPromise) return this.connectPromise

    this.connectPromise = new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        window.removeEventListener('message', onWindowMessage)
      }
      const timeout = setTimeout(() => {
        cleanup()
        this.connectPromise = null
        reject(new Error('连接本地 Runtime 进程超时'))
      }, 10000)

      const onWindowMessage = (event: MessageEvent) => {
        const data = event.data as { type?: string } | null
        const transferredPort = event.ports?.[0]
        if (
          event.source !== window ||
          data?.type !== 'erj-code:runtime-port' ||
          !transferredPort
        ) {
          return
        }
        clearTimeout(timeout)
        cleanup()
        this.port = transferredPort
        transferredPort.onmessage = (msgEvent) => {
          this.handleIncoming(msgEvent.data as RuntimeOutgoingMessage)
        }
        transferredPort.start()
        resolve()
      }

      window.addEventListener('message', onWindowMessage)

      void window.erjCodeAPI!
        .requestRuntimePort()
        .then((ok) => {
          if (!ok) {
            clearTimeout(timeout)
            cleanup()
            this.connectPromise = null
            reject(new Error('主进程未能分配 Runtime 通信端口'))
          }
        })
        .catch((err) => {
          clearTimeout(timeout)
          cleanup()
          this.connectPromise = null
          reject(err instanceof Error ? err : new Error(String(err)))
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

  async invoke<T = unknown>(
    payload: RuntimeRequestPayload,
  ): Promise<T> {
    await this.ensureConnected()
    const id = `rpc_${Date.now()}_${++this.reqCounter}`
    const fullRequest = toPlainCloneable({ ...payload, id }) as RuntimeRequest

    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: (data) => resolve(data as T),
        reject,
      })
      try {
        this.port!.postMessage(fullRequest)
      } catch (err) {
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
