import { execFile } from 'node:child_process'

function probeSystemBinary(binary: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(binary, ['--version'], { timeout: 2500, windowsHide: true }, (err) => {
      resolve(!err)
    })
  })
}

/**
 * 解析当前运行态可用的 ripgrep 可执行文件路径（兼容远端单文件代理与 Electron ASAR 解包）
 */
export async function resolveRipgrepBinary(): Promise<string | null> {
  if (process.env.ERJ_REMOTE_RUNTIME === '1') {
    return (await probeSystemBinary('rg')) ? 'rg' : null
  }
  try {
    const mod = await import('@vscode/ripgrep')
    const raw = (mod as { rgPath?: string }).rgPath
    if (!raw) return null
    return raw.replace('app.asar', 'app.asar.unpacked')
  } catch {
    return (await probeSystemBinary('rg')) ? 'rg' : null
  }
}

/**
 * 执行 ripgrep 并容忍退出码 1（无命中结果）
 */
export function runRipgrep(
  rgBinary: string,
  args: string[],
  cwd: string,
  options: { timeoutMs?: number } = {},
): Promise<{ stdout: string; exitCode: number }> {
  return new Promise((resolve, reject) => {
    execFile(
      rgBinary,
      args,
      {
        cwd,
        maxBuffer: 4 * 1024 * 1024,
        timeout: options.timeoutMs ?? 15_000,
        windowsHide: true,
      },
      (err, stdout) => {
        if (!err) {
          resolve({ stdout: String(stdout || ''), exitCode: 0 })
          return
        }
        const code = (err as { code?: number | string }).code
        if (code === 1) {
          resolve({ stdout: '', exitCode: 1 })
          return
        }
        reject(err)
      },
    )
  })
}
