import { spawn, type ChildProcess } from 'node:child_process'
import crypto from 'node:crypto'
import path from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { killProcessTree, truncateCommandOutput } from './terminal-manager.service'

const MAX_ACTIVE_TASKS_PER_SESSION = 6
const MAX_ACTIVE_TASKS_GLOBAL = 12
const MAX_RING_BUFFER_CHARS = 256 * 1024
const MAX_RETAINED_FINISHED_TASKS = 30
const DEFAULT_BG_INITIAL_WAIT_MS = 1_500
const DEFAULT_NON_DAEMON_BG_TIMEOUT_MS = 10 * 60 * 1000
const MAX_STATUS_WAIT_MS = 15_000
const MAX_TAIL_RETURN_CHARS = 12_000

export type BackgroundTaskStatus = 'running' | 'exited' | 'killed' | 'timed_out'

export interface BackgroundTaskSnapshot {
  taskId: string
  sessionId: string
  command: string
  cwd: string
  pid: number
  isDaemon: boolean
  status: BackgroundTaskStatus
  exitCode: number | null
  startedAt: number
  endedAt: number | null
  durationMs: number
  unreadChars: number
  totalOutputChars: number
}

export interface StartBackgroundCommandParams {
  sessionId: string
  command: string
  cwd: string
  isDaemon?: boolean
  /** 初始等待毫秒数；若在该时间内结束则直接返回完成结果，否则转后台返回 taskId */
  waitMsBeforeAsync?: number
  /** 非守护进程的最大运行超时（毫秒） */
  timeoutMs?: number
  abortSignal?: AbortSignal
  onOutput?: (chunk: string, taskId: string) => void
}

export interface StartBackgroundCommandResult {
  taskId: string
  backgrounded: boolean
  isDaemon: boolean
  status: BackgroundTaskStatus
  exitCode: number | null
  durationMs: number
  output: string
  truncated: boolean
  timedOut: boolean
}

interface ManagedBackgroundTask {
  taskId: string
  sessionId: string
  command: string
  cwd: string
  pid: number
  isDaemon: boolean
  child: ChildProcess
  status: BackgroundTaskStatus
  exitCode: number | null
  startedAt: number
  endedAt: number | null
  /** 环形尾缓冲（存储最近 MAX_RING_BUFFER_CHARS 字符） */
  outputBuffer: string
  /** 历史累计写入总字符数（用于计算未读增量偏移） */
  totalOutputChars: number
  /** 上次被 status 读取到的累计字符位置 */
  lastReadTotalChars: number
  /** 最近一次 sendInput 时刻对应的总输出位置，用于确保 status(waitMs) 等待输入后新响应 */
  pendingPostInputOffset: number | null
  timeoutHandle: ReturnType<typeof setTimeout> | null
  waiters: Set<() => void>
}

/**
 * 面向 Agent 后台长任务与守护服务的受控进程管理器
 * - 支持异步转后台、增量日志游标读取、stdin 交互输入与进程树彻底回收
 * - 严格按会话限流与总量限流，防止孤儿进程和目录句柄泄漏
 */
export class BackgroundTaskManagerService {
  private readonly tasks = new Map<string, ManagedBackgroundTask>()

  private countActive(sessionId?: string): number {
    let count = 0
    for (const task of this.tasks.values()) {
      if (task.status !== 'running') continue
      if (sessionId && task.sessionId !== sessionId) continue
      count += 1
    }
    return count
  }

  private pruneFinishedTasks(): void {
    const finished = Array.from(this.tasks.values())
      .filter((t) => t.status !== 'running')
      .sort((a, b) => (b.endedAt ?? b.startedAt) - (a.endedAt ?? a.startedAt))
    for (const stale of finished.slice(MAX_RETAINED_FINISHED_TASKS)) {
      this.tasks.delete(stale.taskId)
    }
  }

  private notifyWaiters(task: ManagedBackgroundTask): void {
    if (task.waiters.size === 0) return
    const listeners = Array.from(task.waiters)
    task.waiters.clear()
    for (const fn of listeners) {
      fn()
    }
  }

  private buildSnapshot(task: ManagedBackgroundTask): BackgroundTaskSnapshot {
    const end = task.endedAt ?? Date.now()
    return {
      taskId: task.taskId,
      sessionId: task.sessionId,
      command: task.command,
      cwd: task.cwd,
      pid: task.pid,
      isDaemon: task.isDaemon,
      status: task.status,
      exitCode: task.exitCode,
      startedAt: task.startedAt,
      endedAt: task.endedAt,
      durationMs: Math.max(0, end - task.startedAt),
      unreadChars: Math.max(0, task.totalOutputChars - task.lastReadTotalChars),
      totalOutputChars: task.totalOutputChars,
    }
  }

  private readUnreadOutput(task: ManagedBackgroundTask, includeFullTail = false): string {
    if (includeFullTail) {
      task.lastReadTotalChars = task.totalOutputChars
      return task.outputBuffer.length > MAX_TAIL_RETURN_CHARS
        ? task.outputBuffer.slice(-MAX_TAIL_RETURN_CHARS)
        : task.outputBuffer
    }

    const unreadLen = Math.max(0, task.totalOutputChars - task.lastReadTotalChars)
    task.lastReadTotalChars = task.totalOutputChars
    if (unreadLen === 0) return ''
    if (unreadLen >= task.outputBuffer.length) {
      return task.outputBuffer.length > MAX_TAIL_RETURN_CHARS
        ? task.outputBuffer.slice(-MAX_TAIL_RETURN_CHARS)
        : task.outputBuffer
    }
    const slice = task.outputBuffer.slice(-unreadLen)
    return slice.length > MAX_TAIL_RETURN_CHARS ? slice.slice(-MAX_TAIL_RETURN_CHARS) : slice
  }

  /**
   * 启动支持转后台的受控命令进程：在初始等待窗口内结束则直接返回终态，否则后台保活返回 taskId
   */
  async startTask(params: StartBackgroundCommandParams): Promise<StartBackgroundCommandResult> {
    const sessionKey = params.sessionId.trim() || 'default'
    if (this.countActive(sessionKey) >= MAX_ACTIVE_TASKS_PER_SESSION) {
      throw new Error(
        `当前会话活跃后台任务已达上限 (${MAX_ACTIVE_TASKS_PER_SESSION})，请先用 manage_task(action="kill") 清理不再使用的进程`,
      )
    }
    if (this.countActive() >= MAX_ACTIVE_TASKS_GLOBAL) {
      throw new Error(
        `全局活跃后台任务已达上限 (${MAX_ACTIVE_TASKS_GLOBAL})，请先停止部分后台服务后再启动`,
      )
    }

    const taskId = `bg_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`
    const isDaemon = Boolean(params.isDaemon)
    const waitMs = Math.min(
      15_000,
      Math.max(200, Math.trunc(params.waitMsBeforeAsync ?? DEFAULT_BG_INITIAL_WAIT_MS)),
    )
    const shell = process.platform === 'win32' ? 'powershell.exe' : '/bin/bash'
    // 后台/交互任务省略 -NonInteractive/-OutputFormat 且不修改 [Console]::InputEncoding，确保 piped stdin 透传给子进程
    const shellArgs =
      process.platform === 'win32'
        ? [
            '-NoLogo',
            '-NoProfile',
            '-EncodedCommand',
            Buffer.from(
              `$ProgressPreference = 'SilentlyContinue'; $OutputEncoding = [System.Text.UTF8Encoding]::new($false); try { [Console]::OutputEncoding = $OutputEncoding } catch {}; ${params.command}`,
              'utf16le',
            ).toString('base64'),
          ]
        : ['-lc', params.command]

    const child = spawn(shell, shellArgs, {
      cwd: params.cwd,
      env: {
        ...process.env,
        PYTHONIOENCODING: process.env.PYTHONIOENCODING || 'utf-8',
      },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      detached: process.platform !== 'win32',
    })

    const task: ManagedBackgroundTask = {
      taskId,
      sessionId: sessionKey,
      command: params.command,
      cwd: path.resolve(params.cwd),
      pid: child.pid ?? 0,
      isDaemon,
      child,
      status: 'running',
      exitCode: null,
      startedAt: Date.now(),
      endedAt: null,
      outputBuffer: '',
      totalOutputChars: 0,
      lastReadTotalChars: 0,
      pendingPostInputOffset: null,
      timeoutHandle: null,
      waiters: new Set(),
    }
    this.tasks.set(taskId, task)

    const stdoutDecoder = new StringDecoder('utf8')
    const stderrDecoder = new StringDecoder('utf8')

    const appendOutput = (text: string) => {
      if (!text) return
      task.totalOutputChars += text.length
      task.outputBuffer += text
      if (task.outputBuffer.length > MAX_RING_BUFFER_CHARS) {
        task.outputBuffer = task.outputBuffer.slice(-MAX_RING_BUFFER_CHARS)
      }
      params.onOutput?.(text, taskId)
      this.notifyWaiters(task)
    }

    let settledCompletion: (() => void) | null = null
    const completionPromise = new Promise<void>((resolve) => {
      settledCompletion = resolve
    })

    const markEnded = (nextStatus: BackgroundTaskStatus, code: number | null) => {
      if (task.status !== 'running') return
      if (task.timeoutHandle) {
        clearTimeout(task.timeoutHandle)
        task.timeoutHandle = null
      }
      appendOutput(stdoutDecoder.end())
      appendOutput(stderrDecoder.end())
      task.status = nextStatus
      task.exitCode = code
      task.endedAt = Date.now()
      this.pruneFinishedTasks()
      this.notifyWaiters(task)
      settledCompletion?.()
    }

    child.stdout?.on('data', (chunk: Buffer | string) => {
      appendOutput(typeof chunk === 'string' ? chunk : stdoutDecoder.write(chunk))
    })
    child.stderr?.on('data', (chunk: Buffer | string) => {
      appendOutput(typeof chunk === 'string' ? chunk : stderrDecoder.write(chunk))
    })
    child.on('error', (err) => {
      appendOutput(`\n[后台进程启动异常]: ${err.message}\n`)
      markEnded('exited', 1)
    })
    child.on('close', (code) => {
      markEnded('exited', code ?? 0)
    })

    if (!isDaemon) {
      const maxTimeout = Math.max(
        waitMs + 5_000,
        params.timeoutMs ?? DEFAULT_NON_DAEMON_BG_TIMEOUT_MS,
      )
      task.timeoutHandle = setTimeout(() => {
        if (task.status === 'running') {
          appendOutput(`\n[后台任务运行超时 (${Math.round(maxTimeout / 1000)}s)，已强制终止进程树]\n`)
          if (task.pid) killProcessTree(task.pid)
          markEnded('timed_out', 124)
        }
      }, maxTimeout)
      if (typeof task.timeoutHandle.unref === 'function') {
        task.timeoutHandle.unref()
      }
    }

    // 在初始等待期内若用户主动中止当前任务，仅中止非守护进程（守护进程由显式 kill 或退出回收）
    const onAbortDuringWait = () => {
      if (!isDaemon && task.status === 'running') {
        if (task.pid) killProcessTree(task.pid)
        appendOutput('\n[后台任务已随当前轮次中止]\n')
        markEnded('killed', 130)
      }
    }
    params.abortSignal?.addEventListener('abort', onAbortDuringWait, { once: true })

    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, waitMs)
      void completionPromise.then(() => {
        clearTimeout(timer)
        resolve()
      })
    })

    params.abortSignal?.removeEventListener('abort', onAbortDuringWait)

    const initialOutput = this.readUnreadOutput(task, true)
    const truncatedRes = truncateCommandOutput(initialOutput)
    const durationMs = Math.max(0, (task.endedAt ?? Date.now()) - task.startedAt)

    return {
      taskId,
      backgrounded: task.status === 'running',
      isDaemon,
      status: task.status,
      exitCode: task.exitCode,
      durationMs,
      output: truncatedRes.text,
      truncated: truncatedRes.truncated,
      timedOut: task.status === 'timed_out',
    }
  }

  listTasks(sessionId?: string): BackgroundTaskSnapshot[] {
    const list: BackgroundTaskSnapshot[] = []
    for (const task of this.tasks.values()) {
      if (sessionId && task.sessionId !== sessionId) continue
      list.push(this.buildSnapshot(task))
    }
    return list.sort((a, b) => b.startedAt - a.startedAt)
  }

  async getTaskStatus(
    taskId: string,
    options?: { waitMs?: number; includeFullTail?: boolean },
  ): Promise<{ snapshot: BackgroundTaskSnapshot; outputDelta: string } | null> {
    const task = this.tasks.get(taskId)
    if (!task) return null

    const waitMs = Math.min(MAX_STATUS_WAIT_MS, Math.max(0, Math.trunc(options?.waitMs ?? 0)))
    const awaitingPostInput =
      task.pendingPostInputOffset !== null &&
      task.totalOutputChars <= task.pendingPostInputOffset
    const awaitingAnyUnread = task.totalOutputChars <= task.lastReadTotalChars

    if (waitMs > 0 && task.status === 'running' && (awaitingAnyUnread || awaitingPostInput)) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          task.waiters.delete(onWake)
          resolve()
        }, waitMs)
        const onWake = () => {
          if (
            task.status === 'running' &&
            task.pendingPostInputOffset !== null &&
            task.totalOutputChars <= task.pendingPostInputOffset
          ) {
            return
          }
          clearTimeout(timer)
          task.waiters.delete(onWake)
          resolve()
        }
        task.waiters.add(onWake)
      })
    }

    if (
      task.pendingPostInputOffset !== null &&
      task.totalOutputChars > task.pendingPostInputOffset
    ) {
      task.pendingPostInputOffset = null
    }
    const outputDelta = this.readUnreadOutput(task, Boolean(options?.includeFullTail))
    return {
      snapshot: this.buildSnapshot(task),
      outputDelta,
    }
  }

  sendInput(taskId: string, input: string): { ok: boolean; error?: string } {
    const task = this.tasks.get(taskId)
    if (!task) {
      return { ok: false, error: `未找到后台任务: ${taskId}` }
    }
    if (task.status !== 'running') {
      return { ok: false, error: `任务 ${taskId} 已结束 (状态: ${task.status})，无法写入标准输入` }
    }
    if (!task.child.stdin || !task.child.stdin.writable) {
      return { ok: false, error: `任务 ${taskId} 标准输入通道不可写` }
    }
    task.pendingPostInputOffset = task.totalOutputChars
    task.child.stdin.write(input)
    return { ok: true }
  }

  killTask(taskId: string): { killed: boolean; snapshot?: BackgroundTaskSnapshot } {
    const task = this.tasks.get(taskId)
    if (!task) return { killed: false }
    if (task.status === 'running') {
      if (task.timeoutHandle) {
        clearTimeout(task.timeoutHandle)
        task.timeoutHandle = null
      }
      if (task.pid) {
        killProcessTree(task.pid)
      } else {
        try {
          task.child.kill()
        } catch {
          // 忽略已退出进程异常
        }
      }
      task.status = 'killed'
      task.exitCode = task.exitCode ?? 137
      task.endedAt = Date.now()
      this.notifyWaiters(task)
      this.pruneFinishedTasks()
    }
    return { killed: true, snapshot: this.buildSnapshot(task) }
  }

  disposeSessionTasks(sessionId: string, includeDaemons = true): number {
    let killed = 0
    for (const task of this.tasks.values()) {
      if (task.sessionId !== sessionId || task.status !== 'running') continue
      if (!includeDaemons && task.isDaemon) continue
      if (this.killTask(task.taskId).killed) killed += 1
    }
    return killed
  }

  disposeTasksInDirectory(dirPath: string): number {
    const normalizedTarget = path.resolve(dirPath).replace(/\\/g, '/').toLowerCase()
    const prefix = normalizedTarget.endsWith('/') ? normalizedTarget : `${normalizedTarget}/`
    let killed = 0
    for (const task of this.tasks.values()) {
      if (task.status !== 'running') continue
      const normalizedCwd = task.cwd.replace(/\\/g, '/').toLowerCase()
      if (normalizedCwd === normalizedTarget || normalizedCwd.startsWith(prefix)) {
        if (this.killTask(task.taskId).killed) killed += 1
      }
    }
    return killed
  }

  disposeAll(): void {
    for (const task of this.tasks.values()) {
      if (task.status === 'running') {
        this.killTask(task.taskId)
      }
    }
    this.tasks.clear()
  }
}
