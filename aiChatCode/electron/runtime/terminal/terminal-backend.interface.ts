/**
 * 可插拔本地伪终端后端抽象接口
 * 默认由 NodePtyBackend（ConPTY / PTY）实现，异常或无头单测环境自动回退 SpawnTerminalBackend
 */
export interface TerminalSpawnOptions {
  cwd: string
  cols?: number
  rows?: number
  shell?: string
  /** 显式传入启动参数（如 SSH 交互终端 `ssh.exe -tt ...`） */
  args?: string[]
  env?: Record<string, string>
}

export interface ITerminalInstance {
  readonly id: string
  readonly pid: number
  readonly backendName: 'node-pty' | 'spawn'
  write: (data: string) => void
  resize: (cols: number, rows: number) => void
  kill: () => void
  onData: (listener: (chunk: string) => void) => () => void
  onExit: (listener: (exitCode: number) => void) => () => void
}

export interface ITerminalBackend {
  readonly name: 'node-pty' | 'spawn'
  spawn: (id: string, options: TerminalSpawnOptions) => Promise<ITerminalInstance>
}

export interface CommandExecResult {
  exitCode: number
  durationMs: number
  output: string
  truncated: boolean
  timedOut: boolean
}
