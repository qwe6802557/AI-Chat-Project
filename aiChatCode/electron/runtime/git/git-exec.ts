import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { isSshWorkspaceUri, normalizeWorkspaceKey } from '../../ipc/workspace-uri'

const LOCAL_GIT_TIMEOUT_MS = 15_000
const REMOTE_GIT_TIMEOUT_MS = 60_000
const DEFAULT_MAX_BUFFER_BYTES = 12 * 1024 * 1024

const SAFE_GIT_BRANCH_RE = /^[A-Za-z0-9._/-]{1,120}$/
const SAFE_COMMIT_HASH_RE = /^[0-9a-fA-F]{4,64}$/

export interface GitExecOptions {
  remote?: boolean
  timeoutMs?: number
  maxBufferBytes?: number
  env?: NodeJS.ProcessEnv
}

/**
 * 统一构造非交互式 Git 环境变量，防止 Windows 下弹出凭据框或 SSH 主机确认导致进程永久挂死
 */
export function buildNonInteractiveGitEnv(extraEnv?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const baseEnv: NodeJS.ProcessEnv = {
    ...process.env,
    ...extraEnv,
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'never',
    LC_ALL: 'C',
  }
  if (!baseEnv.GIT_SSH_COMMAND) {
    baseEnv.GIT_SSH_COMMAND = 'ssh -o BatchMode=yes'
  }
  return baseEnv
}

/**
 * 标准化路径比较键（解析 Windows 8.3 短路径/符号链接并统一斜杠与大小写）
 */
export function normalizePathKey(rawPath: string): string {
  if (isSshWorkspaceUri(rawPath)) {
    return normalizeWorkspaceKey(rawPath)
  }
  let canonical = path.resolve(rawPath)
  try {
    canonical = fs.realpathSync.native(canonical)
  } catch {
    // 路径尚未创建或已删除时沿用绝对路径解析结果
  }
  const normalized = canonical.replace(/\\/g, '/').replace(/\/+$/, '')
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized
}

/**
 * 校验 Git 分支名合法性，阻断参数注入与非法引用格式
 */
export function validateSafeGitBranchName(raw: string): string {
  const clean = raw.trim()
  if (
    !clean ||
    !SAFE_GIT_BRANCH_RE.test(clean) ||
    clean.startsWith('-') ||
    clean.startsWith('/') ||
    clean.endsWith('/') ||
    clean.endsWith('.lock') ||
    clean.includes('..') ||
    clean.includes('//') ||
    clean.includes('@{')
  ) {
    throw new Error('Git 分支名称不合法（仅支持字母、数字、.、_、-、/）')
  }
  return clean
}

/**
 * 校验 Git 提交哈希合法性
 */
export function validateSafeCommitHash(raw: string): string {
  const clean = raw.trim()
  if (!SAFE_COMMIT_HASH_RE.test(clean)) {
    throw new Error('Git 提交哈希格式无效')
  }
  return clean
}

/**
 * 将常见底层 Git 错误转为高可读中文指引，严禁吞错
 */
function formatGitErrorMessage(rawMessage: string, timedOut: boolean, timeoutMs: number): string {
  if (timedOut) {
    return `Git 命令执行超时（${Math.round(timeoutMs / 1000)}s），请检查网络连接或远端凭据配置`
  }
  const clean = rawMessage.trim()
  if (/terminal prompts disabled|could not read Username|Authentication failed|Permission denied \(publickey\)|Host key verification failed/i.test(clean)) {
    return `Git 远端鉴权失败（非交互模式已禁止弹窗阻塞）：请先在本地终端完成 SSH 密钥或凭据管理器登录。原始信息：${clean}`
  }
  if (/Not possible to fast-forward|diverging branches|can't be fast-forwarded/i.test(clean)) {
    return `当前分支与远端已分叉，严格 fast-forward 拉取已中止（避免静默产生冲突标记）。请在终端显式合并或变基后重试。`
  }
  if (/non-fast-forward|fetch first|failed to push some refs/i.test(clean)) {
    return `推送被远端拒绝（远端存在更新提交）。请先执行拉取同步，严禁隐式强制覆盖。`
  }
  return clean || 'Git 命令执行失败'
}

/**
 * 执行文本输出型 Git 命令（默认关闭路径八进制转义，保留中文路径可读性）
 */
export function execGit(
  cwd: string,
  args: string[],
  options: GitExecOptions = {},
): Promise<string> {
  const timeoutMs =
    options.timeoutMs ?? (options.remote ? REMOTE_GIT_TIMEOUT_MS : LOCAL_GIT_TIMEOUT_MS)
  const fullArgs = ['-c', 'core.quotepath=false', ...args]

  return new Promise((resolve, reject) => {
    execFile(
      'git',
      fullArgs,
      {
        cwd,
        windowsHide: true,
        timeout: timeoutMs,
        maxBuffer: options.maxBufferBytes ?? DEFAULT_MAX_BUFFER_BYTES,
        env: buildNonInteractiveGitEnv(options.env),
      },
      (err, stdout, stderr) => {
        if (err) {
          const timedOut = Boolean((err as NodeJS.ErrnoException & { killed?: boolean }).killed)
          const detail = stderr.trim() || stdout.trim() || err.message
          reject(new Error(formatGitErrorMessage(detail, timedOut, timeoutMs)))
          return
        }
        resolve(stdout)
      },
    )
  })
}

/**
 * 执行二进制 Buffer 输出型 Git 命令（用于精确判定文件是否为二进制内容）
 */
export function execGitBuffer(
  cwd: string,
  args: string[],
  options: GitExecOptions = {},
): Promise<Buffer> {
  const timeoutMs =
    options.timeoutMs ?? (options.remote ? REMOTE_GIT_TIMEOUT_MS : LOCAL_GIT_TIMEOUT_MS)
  const fullArgs = ['-c', 'core.quotepath=false', ...args]

  return new Promise((resolve, reject) => {
    execFile(
      'git',
      fullArgs,
      {
        cwd,
        encoding: 'buffer',
        windowsHide: true,
        timeout: timeoutMs,
        maxBuffer: options.maxBufferBytes ?? DEFAULT_MAX_BUFFER_BYTES,
        env: buildNonInteractiveGitEnv(options.env),
      },
      (err, stdout, stderr) => {
        if (err) {
          const timedOut = Boolean((err as NodeJS.ErrnoException & { killed?: boolean }).killed)
          const stderrText = Buffer.isBuffer(stderr) ? stderr.toString('utf8') : String(stderr || '')
          const detail = stderrText.trim() || err.message
          reject(new Error(formatGitErrorMessage(detail, timedOut, timeoutMs)))
          return
        }
        resolve(Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout))
      },
    )
  })
}
