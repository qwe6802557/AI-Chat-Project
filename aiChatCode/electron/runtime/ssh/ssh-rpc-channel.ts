import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import type readline from 'node:readline'

export interface PendingRpcCall {
  resolve: (data: unknown) => void
  reject: (err: Error) => void
  onOutput?: (chunk: string) => void
}

export interface ActiveSshConnection {
  hostId: string
  child: ChildProcessWithoutNullStreams
  rl: readline.Interface
  pending: Map<string, PendingRpcCall>
  reqSeq: number
  closingIntentionally: boolean
  remotePid?: number
  pingTimer?: ReturnType<typeof setInterval>
}

export interface RemoteRpcCallOptions {
  abortSignal?: AbortSignal
  onOutput?: (chunk: string) => void
  timeoutMs?: number
}

/**
 * 通过已建立的单条 stdio 长连接发送 NDJSON-RPC 请求，并支持超时熔断与取消帧
 */
export function sendRemoteRpcCall<T = unknown>(
  conn: ActiveSshConnection,
  method: string,
  params: Record<string, unknown> = {},
  options?: RemoteRpcCallOptions,
): Promise<T> {
  if (options?.abortSignal?.aborted) {
    return Promise.reject(new Error('操作已中止'))
  }

  const id = `rrpc_${Date.now()}_${++conn.reqSeq}`
  const payload = JSON.stringify({ id, method, params }) + '\n'

  return new Promise<T>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const cleanup = () => {
      if (timer) clearTimeout(timer)
      options?.abortSignal?.removeEventListener('abort', onAbort)
    }

    const onAbort = () => {
      if (!conn.pending.has(id)) return
      conn.pending.delete(id)
      cleanup()
      try {
        const cancelId = `cancel_${id}`
        conn.child.stdin.write(
          `${JSON.stringify({ id: cancelId, method: 'rpc:cancel', params: { callId: id } })}\n`,
        )
      } catch {
        // 忽略通道已断开
      }
      reject(new Error('操作已中止'))
    }

    if (options?.timeoutMs && options.timeoutMs > 0) {
      timer = setTimeout(() => {
        if (!conn.pending.has(id)) return
        conn.pending.delete(id)
        cleanup()
        reject(new Error(`远端调用 ${method} 超时（${Math.round(options.timeoutMs! / 1000)}s）`))
      }, options.timeoutMs)
    }

    options?.abortSignal?.addEventListener('abort', onAbort, { once: true })

    conn.pending.set(id, {
      resolve: (data) => {
        cleanup()
        resolve(data as T)
      },
      reject: (err) => {
        cleanup()
        reject(err)
      },
      onOutput: options?.onOutput,
    })

    try {
      conn.child.stdin.write(payload)
    } catch (err) {
      conn.pending.delete(id)
      cleanup()
      reject(err instanceof Error ? err : new Error(String(err)))
    }
  })
}

export function rejectAllPendingRpcCalls(conn: ActiveSshConnection, reason: string): void {
  for (const waiter of conn.pending.values()) {
    waiter.reject(new Error(reason))
  }
  conn.pending.clear()
}
