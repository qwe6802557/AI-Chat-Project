import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import path from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { pathToFileURL } from 'node:url'
import { BackgroundTaskManagerService } from './background-task.manager'
import type {
  CommandExecResult,
  ITerminalBackend,
  ITerminalInstance,
  TerminalSpawnOptions,
} from './terminal-backend.interface'

type NodePtyModule = typeof import('node-pty')

/**
 * 兼容 Electron ASAR 打包态的 node-pty 加载器
 * 显式定位到 app.asar.unpacked 磁盘入口，确保内部 Worker 与 conpty_console_list_agent 子进程可正常拉起
 */
async function loadNodePtyModule(): Promise<NodePtyModule> {
  const req = createRequire(import.meta.url)
  const resolvedEntry = req.resolve('node-pty')
  const unpackedEntry = resolvedEntry.replace('app.asar', 'app.asar.unpacked')
  const loaded = (await import(pathToFileURL(unpackedEntry).href)) as
    | NodePtyModule
    | { default?: NodePtyModule }
  if ('spawn' in loaded && typeof loaded.spawn === 'function') {
    return loaded
  }
  if ('default' in loaded && loaded.default && typeof loaded.default.spawn === 'function') {
    return loaded.default
  }
  throw new Error('无法加载 node-pty 原生模块入口')
}

const MAX_COMMAND_OUTPUT_BYTES = 24 * 1024
const HEAD_BYTES = 8 * 1024
const TAIL_BYTES = 16 * 1024
const DEFAULT_EXEC_TIMEOUT_MS = 60 * 1000

function resolveDefaultShell(): string {
  if (process.platform === 'win32') {
    return process.env.ComSpec?.toLowerCase().includes('powershell')
      ? process.env.ComSpec
      : 'powershell.exe'
  }
  return process.env.SHELL || '/bin/bash'
}

/**
 * 强杀进程树（Windows 使用 taskkill /T /F，POSIX 使用负 PID 进程组信号）
 */
export function killProcessTree(pid: number): void {
  if (!pid || pid <= 0) return
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      })
    } else {
      process.kill(-pid, 'SIGKILL')
    }
  } catch {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      // 进程已退出时静默忽略
    }
  }
}

/**
 * 对超长命令输出执行头尾保留截断（防止构建日志撑爆上下文窗口）
 */
export function truncateCommandOutput(raw: string): {
  text: string
  truncated: boolean
} {
  const bytes = Buffer.byteLength(raw, 'utf8')
  if (bytes <= MAX_COMMAND_OUTPUT_BYTES) {
    return { text: raw, truncated: false }
  }
  const buf = Buffer.from(raw, 'utf8')
  const head = buf.subarray(0, HEAD_BYTES).toString('utf8')
  const tail = buf.subarray(buf.length - TAIL_BYTES).toString('utf8')
  const omittedKb = ((bytes - HEAD_BYTES - TAIL_BYTES) / 1024).toFixed(1)
  return {
    text: `${head}\n\n... [已截断中间约 ${omittedKb} KB 输出，仅保留首尾片段] ...\n\n${tail}`,
    truncated: true,
  }
}

/**
 * 主终端后端：基于 node-pty（N-API 预编译 ConPTY / PTY）
 */
class NodePtyBackend implements ITerminalBackend {
  readonly name = 'node-pty' as const

  async spawn(
    id: string,
    options: TerminalSpawnOptions,
  ): Promise<ITerminalInstance> {
    const ptyModule = await loadNodePtyModule()
    const shell = options.shell || resolveDefaultShell()
    const isWinPowerShell =
      process.platform === 'win32' && shell.toLowerCase().includes('powershell')
    const psInitScript = [
      'chcp 65001 >$null',
      '[Console]::InputEncoding = [Console]::OutputEncoding = $OutputEncoding = [System.Text.UTF8Encoding]::new($false)',
      'if (Get-Command Set-PSReadLineOption -ErrorAction SilentlyContinue) { try { $hp = (Get-PSReadLineOption).HistorySavePath; $dir = Split-Path $hp -Parent; if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }; $fs = [IO.File]::Open($hp, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::Write, [IO.FileShare]::ReadWrite); $fs.Close() } catch { Set-PSReadLineOption -HistorySaveStyle SaveNothing } }',
    ].join('; ')
    const args = options.args
      ? [...options.args]
      : isWinPowerShell
        ? [
            '-NoLogo',
            '-NoExit',
            '-EncodedCommand',
            Buffer.from(psInitScript, 'utf16le').toString('base64'),
          ]
        : []

    const pty = ptyModule.spawn(shell, args, {
      name: 'xterm-256color',
      cols: options.cols || 100,
      rows: options.rows || 24,
      cwd: options.cwd,
      env: { ...(process.env as Record<string, string>), ...(options.env || {}) },
    })

    return {
      id,
      pid: pty.pid,
      backendName: 'node-pty',
      write(data: string) {
        pty.write(data)
      },
      resize(cols: number, rows: number) {
        pty.resize(Math.max(10, cols), Math.max(4, rows))
      },
      kill() {
        try {
          pty.kill()
        } catch {
          killProcessTree(pty.pid)
        }
      },
      onData(listener) {
        const disposable = pty.onData(listener)
        return () => disposable.dispose()
      },
      onExit(listener) {
        const disposable = pty.onExit((e) => listener(e.exitCode ?? 0))
        return () => disposable.dispose()
      },
    }
  }
}

/**
 * 兜底终端后端：基于 Node 原生 child_process.spawn
 */
class SpawnTerminalBackend implements ITerminalBackend {
  readonly name = 'spawn' as const

  async spawn(
    id: string,
    options: TerminalSpawnOptions,
  ): Promise<ITerminalInstance> {
    const shell = options.shell || resolveDefaultShell()
    const args = options.args
      ? [...options.args]
      : process.platform === 'win32' && shell.toLowerCase().includes('powershell')
        ? ['-NoLogo', '-NoProfile']
        : []

    const child = spawn(shell, args, {
      cwd: options.cwd,
      env: process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })

    const dataListeners = new Set<(chunk: string) => void>()
    const exitListeners = new Set<(exitCode: number) => void>()

    const emitData = (chunk: Buffer | string) => {
      const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8')
      for (const listener of dataListeners) {
        listener(text)
      }
    }

    child.stdout?.on('data', emitData)
    child.stderr?.on('data', emitData)
    child.on('exit', (code) => {
      for (const listener of exitListeners) {
        listener(code ?? 0)
      }
    })

    return {
      id,
      pid: child.pid ?? 0,
      backendName: 'spawn',
      write(data: string) {
        if (!child.killed && child.stdin?.writable) {
          // 兼容 xterm 回车符 \r -> \n
          child.stdin.write(data.replace(/\r/g, '\n'))
        }
      },
      resize() {
        // spawn 管道模式无 PTY 列行维度，静默忽略
      },
      kill() {
        if (child.pid) {
          killProcessTree(child.pid)
        }
      },
      onData(listener) {
        dataListeners.add(listener)
        return () => dataListeners.delete(listener)
      },
      onExit(listener) {
        exitListeners.add(listener)
        return () => exitListeners.delete(listener)
      },
    }
  }
}

/**
 * 终端会话与单次受控命令执行管理器
 */
export class TerminalManagerService {
  readonly backgroundTasks = new BackgroundTaskManagerService()
  private readonly primaryBackend: ITerminalBackend = new NodePtyBackend()
  private readonly fallbackBackend: ITerminalBackend = new SpawnTerminalBackend()
  private readonly instances = new Map<string, ITerminalInstance>()
  private readonly instanceCwds = new Map<string, string>()

  /**
   * 创建交互式终端会话（优先 node-pty，异常时自动回退 spawn）
   */
  async createSession(
    options: TerminalSpawnOptions,
    handlers: {
      onData: (terminalId: string, data: string) => void
      onExit: (terminalId: string, exitCode: number) => void
    },
  ): Promise<{ terminalId: string; backendName: 'node-pty' | 'spawn' }> {
    const terminalId = `term_${crypto.randomUUID().slice(0, 8)}`
    let instance: ITerminalInstance
    try {
      instance = await this.primaryBackend.spawn(terminalId, options)
    } catch {
      instance = await this.fallbackBackend.spawn(terminalId, options)
    }

    this.instances.set(terminalId, instance)
    this.instanceCwds.set(terminalId, path.resolve(options.cwd))
    instance.onData((chunk) => handlers.onData(terminalId, chunk))
    instance.onExit((exitCode) => {
      this.instances.delete(terminalId)
      this.instanceCwds.delete(terminalId)
      handlers.onExit(terminalId, exitCode)
    })

    return { terminalId, backendName: instance.backendName }
  }

  write(terminalId: string, data: string): void {
    this.instances.get(terminalId)?.write(data)
  }

  resize(terminalId: string, cols: number, rows: number): void {
    this.instances.get(terminalId)?.resize(cols, rows)
  }

  kill(terminalId: string): void {
    const inst = this.instances.get(terminalId)
    if (inst) {
      inst.kill()
      this.instances.delete(terminalId)
      this.instanceCwds.delete(terminalId)
    }
  }

  /**
   * 回收所有工作目录位于指定路径下的交互式终端进程树，避免 Windows 卸载 Worktree 时出现目录句柄占用
   */
  async closeSessionsInDirectory(dirPath: string): Promise<number> {
    const normalizedTarget = path.resolve(dirPath).replace(/\\/g, '/').toLowerCase()
    const prefix = normalizedTarget.endsWith('/') ? normalizedTarget : `${normalizedTarget}/`
    const matchedIds: string[] = []

    for (const [terminalId, cwd] of this.instanceCwds.entries()) {
      const normalizedCwd = path.resolve(cwd).replace(/\\/g, '/').toLowerCase()
      if (normalizedCwd === normalizedTarget || normalizedCwd.startsWith(prefix)) {
        matchedIds.push(terminalId)
      }
    }

    for (const terminalId of matchedIds) {
      this.kill(terminalId)
    }
    const bgKilled = this.backgroundTasks.disposeTasksInDirectory(dirPath)

    if ((matchedIds.length > 0 || bgKilled > 0) && process.platform === 'win32') {
      await new Promise((resolve) => setTimeout(resolve, 180))
    }
    return matchedIds.length + bgKilled
  }

  disposeAll(): void {
    for (const inst of this.instances.values()) {
      inst.kill()
    }
    this.instances.clear()
    this.instanceCwds.clear()
    this.backgroundTasks.disposeAll()
  }

  /**
   * 面向 Agent run_command 工具的单次受控命令执行（含流式输出、超时强杀与截断）
   */
  async execCommandOnce(params: {
    command: string
    cwd: string
    timeoutMs?: number
    abortSignal?: AbortSignal
    onOutput?: (chunk: string) => void
  }): Promise<CommandExecResult> {
    const startTime = Date.now()
    const timeoutMs = params.timeoutMs ?? DEFAULT_EXEC_TIMEOUT_MS

    return new Promise<CommandExecResult>((resolve) => {
      const shell = process.platform === 'win32' ? 'powershell.exe' : '/bin/bash'
      // Windows PowerShell 非交互命令默认走系统 OEM 代码页，注入 UTF-8 输出编码避免中文乱码
      const shellArgs =
        process.platform === 'win32'
          ? [
              '-NoLogo',
              '-NoProfile',
              '-NonInteractive',
              '-OutputFormat',
              'Text',
              '-EncodedCommand',
              Buffer.from(
                `$ProgressPreference = 'SilentlyContinue'; [Console]::InputEncoding = [Console]::OutputEncoding = $OutputEncoding = [System.Text.UTF8Encoding]::new($false); ${params.command}`,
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
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        detached: process.platform !== 'win32',
      })

      const stdoutDecoder = new StringDecoder('utf8')
      const stderrDecoder = new StringDecoder('utf8')
      let rawOutput = ''
      let timedOut = false
      let finished = false

      const appendText = (str: string) => {
        if (!str) return
        // 内存中保护硬上限 256 KB，避免极端输出 OOM
        if (rawOutput.length < 256 * 1024) {
          rawOutput += str
        }
        params.onOutput?.(str)
      }

      const finish = (exitCode: number) => {
        if (finished) return
        finished = true
        clearTimeout(timer)
        params.abortSignal?.removeEventListener('abort', onAbort)
        appendText(stdoutDecoder.end())
        appendText(stderrDecoder.end())
        const { text, truncated } = truncateCommandOutput(rawOutput)
        resolve({
          exitCode,
          durationMs: Date.now() - startTime,
          output: text,
          truncated,
          timedOut,
        })
      }

      const onAbort = () => {
        if (child.pid) killProcessTree(child.pid)
        rawOutput += '\n[命令已被用户中止]'
        finish(130)
      }

      if (params.abortSignal) {
        if (params.abortSignal.aborted) {
          onAbort()
          return
        }
        params.abortSignal.addEventListener('abort', onAbort, { once: true })
      }

      const timer = setTimeout(() => {
        timedOut = true
        if (child.pid) killProcessTree(child.pid)
        rawOutput += `\n[命令执行超时 (${Math.round(timeoutMs / 1000)}s)，已强制终止进程树]`
        finish(124)
      }, timeoutMs)

      child.stdout?.on('data', (chunk: Buffer | string) => {
        appendText(typeof chunk === 'string' ? chunk : stdoutDecoder.write(chunk))
      })
      child.stderr?.on('data', (chunk: Buffer | string) => {
        appendText(typeof chunk === 'string' ? chunk : stderrDecoder.write(chunk))
      })
      child.on('error', (err) => {
        appendText(`\n[进程启动异常]: ${err.message}`)
        finish(1)
      })
      child.on('close', (code) => {
        finish(code ?? 0)
      })
    })
  }
}
