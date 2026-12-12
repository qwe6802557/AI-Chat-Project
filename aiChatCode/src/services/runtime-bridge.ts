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
      const timeout = setTimeout(() => {
        this.connectPromise = null
        reject(new Error('连接本地 Runtime 进程超时'))
      }, 10000)

      void window.erjCodeAPI!
        .connectRuntimePort((port) => {
          clearTimeout(timeout)
          this.port = port
          port.onmessage = (msgEvent) => {
            this.handleIncoming(msgEvent.data as RuntimeOutgoingMessage)
          }
          port.start()
          resolve()
        })
        .catch((err) => {
          clearTimeout(timeout)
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
    const fullRequest = { ...payload, id } as RuntimeRequest

    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: (data) => resolve(data as T),
        reject,
      })
      this.port!.postMessage(fullRequest)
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
