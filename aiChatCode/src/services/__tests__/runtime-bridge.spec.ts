import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runtimeBridge } from '../runtime-bridge'

class MockMessagePort {
  onmessage: ((event: MessageEvent) => void) | null = null
  closed = false
  started = false
  readonly sent: unknown[] = []

  postMessage(data: unknown): void {
    this.sent.push(data)
  }

  start(): void {
    this.started = true
  }

  close(): void {
    this.closed = true
  }
}

describe('RuntimeBridgeService 超时与崩溃重连', () => {
  const originalErjCodeAPI = window.erjCodeAPI

  beforeEach(() => {
    vi.useFakeTimers()
    window.erjCodeAPI = {
      requestRuntimePort: vi.fn(async () => true),
    } as unknown as Window['erjCodeAPI']
  })

  afterEach(() => {
    vi.useRealTimers()
    window.erjCodeAPI = originalErjCodeAPI
    vi.restoreAllMocks()
  })

  it('RPC 请求超出指定时限后主动 reject 并清理 pending', async () => {
    const port = new MockMessagePort()
    const connectPromise = runtimeBridge.ensureConnected()
    window.dispatchEvent(
      new MessageEvent('message', {
        source: window,
        data: { type: 'erj-code:runtime-port' },
        ports: [port as unknown as MessagePort],
      }),
    )
    await connectPromise

    const callPromise = runtimeBridge.invoke(
      { type: 'workspace:git-status' },
      { timeoutMs: 200 },
    )
    const assertion = expect(callPromise).rejects.toThrow('Runtime 请求超时')
    await vi.advanceTimersByTimeAsync(250)
    await assertion
  })

  it('Runtime 重启推送新端口时立即 reject 悬空 RPC 并触发 onReconnected', async () => {
    const port1 = new MockMessagePort()
    const reconnectedSpy = vi.fn()
    const statusSpy = vi.fn()
    const offReconnect = runtimeBridge.onReconnected(reconnectedSpy)
    const offStatus = runtimeBridge.onStatus(statusSpy)

    try {
      window.dispatchEvent(
        new MessageEvent('message', {
          source: window,
          data: { type: 'erj-code:runtime-port' },
          ports: [port1 as unknown as MessagePort],
        }),
      )
      reconnectedSpy.mockClear()

      const inFlight = runtimeBridge.invoke({ type: 'workspace:git-status' })
      const inFlightAssertion = expect(inFlight).rejects.toThrow('崩溃重启')
      await Promise.resolve()

      window.dispatchEvent(
        new MessageEvent('message', {
          source: window,
          data: {
            type: 'erj-code:runtime-status',
            payload: { status: 'restarting', code: 1, fatal: false },
          },
        }),
      )
      await inFlightAssertion
      expect(statusSpy).toHaveBeenCalledWith({ status: 'restarting', code: 1, fatal: false })
      expect(port1.closed).toBe(true)

      const port2 = new MockMessagePort()
      window.dispatchEvent(
        new MessageEvent('message', {
          source: window,
          data: { type: 'erj-code:runtime-port' },
          ports: [port2 as unknown as MessagePort],
        }),
      )
      expect(reconnectedSpy).toHaveBeenCalledTimes(1)

      const nextCall = runtimeBridge.invoke<{ branch: string }>({ type: 'workspace:git-status' })
      await Promise.resolve()
      const sentReq = port2.sent[0] as { id: string }
      port2.onmessage?.({
        data: { id: sentReq.id, kind: 'response', ok: true, data: { branch: 'master' } },
      } as MessageEvent)
      await expect(nextCall).resolves.toEqual({ branch: 'master' })
    } finally {
      offReconnect()
      offStatus()
    }
  })
})
