import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export type SandboxExecutionMode = 'off' | 'workspace-write' | 'docker'

export interface SandboxExecutionConfig {
  mode: SandboxExecutionMode
  allowNetwork?: boolean
  dockerImage?: string
}

export interface OsSandboxCapabilities {
  platform: NodeJS.Platform
  recommendedBackend:
    | 'windows-job-isolation'
    | 'macos-seatbelt'
    | 'linux-bwrap'
    | 'docker'
    | 'none'
  workspaceWriteAvailable: boolean
  workspaceWriteBackendLabel: string
  dockerAvailable: boolean
  defaultDockerImage: string
  notes: string[]
}

export interface SandboxedSpawnSpec {
  command: string
  args: string[]
  cwd: string
  env: NodeJS.ProcessEnv
  detached: boolean
  sandboxLabel?: string
}

export const DEFAULT_SANDBOX_DOCKER_IMAGE = 'node:22-alpine'

const SAFE_DOCKER_IMAGE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._/:@-]{0,127}$/
const SENSITIVE_ENV_KEY_RE =
  /(?:SECRET|TOKEN|API_KEY|PRIVATE_KEY|PASSWORD|PASSWD|CREDENTIAL|AUTH_HEADER|COOKIE|AWS_ACCESS|AWS_SECRET|AWS_SESSION|OPENAI_|ANTHROPIC_|CLAUDE_|GEMINI_|GOOGLE_API|GITHUB_|GITLAB_|NPM_TOKEN|STRIPE_|TWILIO_|SLACK_|DATABASE_URL|REDIS_URL|MONGO_URI)/i
const WINDOWS_SENSITIVE_PATH_RE =
  /(?:[\\/](?:\.ssh|\.aws|\.gnupg|\.kube|credentials\.json|byok-credentials\.json|\.erj[\\/]permissions\.local\.json)\b|appdata[\\/]roaming[\\/]ai-chat-code\b)/i

/**
 * 为沙箱子进程构建脱敏环境变量（剥离宿主敏感凭据变量并重定向临时目录至工作区专属隔离目录）
 */
export function buildSanitizedChildEnv(
  workspaceRoot: string,
  sandboxMode: SandboxExecutionMode,
  baseEnv: NodeJS.ProcessEnv = process.env,
): { env: NodeJS.ProcessEnv; sandboxTempDir: string } {
  const hash = crypto
    .createHash('sha1')
    .update(path.resolve(workspaceRoot).toLowerCase())
    .digest('hex')
    .slice(0, 12)
  const sandboxTempDir = path.join(os.tmpdir(), `erj-sandbox-${hash}`)
  try {
    fs.mkdirSync(sandboxTempDir, { recursive: true })
  } catch {
    // 忽略并发创建异常
  }

  const sanitized: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(baseEnv)) {
    if (value === undefined) continue
    if (SENSITIVE_ENV_KEY_RE.test(key)) continue
    sanitized[key] = value
  }
  sanitized.TEMP = sandboxTempDir
  sanitized.TMP = sandboxTempDir
  sanitized.TMPDIR = sandboxTempDir
  sanitized.PYTHONIOENCODING = sanitized.PYTHONIOENCODING || 'utf-8'
  sanitized.ERJ_SANDBOX_MODE = sandboxMode
  sanitized.ERJ_SANDBOX_WORKSPACE = path.resolve(workspaceRoot)

  return { env: sanitized, sandboxTempDir }
}

function escapeSeatbeltString(input: string): string {
  return input.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

/**
 * 构造 macOS Seatbelt (sandbox-exec) 策略配置：仅允许写工作区与隔离临时目录，阻断读取敏感凭据目录
 */
export function buildMacOsSeatbeltProfile(params: {
  workspaceRoot: string
  sandboxTempDir: string
  homeDir: string
  allowNetwork: boolean
}): string {
  const ws = escapeSeatbeltString(path.resolve(params.workspaceRoot))
  const tmp = escapeSeatbeltString(path.resolve(params.sandboxTempDir))
  const home = path.resolve(params.homeDir)
  const sensitiveDirs = ['.ssh', '.aws', '.gnupg', '.kube'].map((seg) =>
    escapeSeatbeltString(path.join(home, seg)),
  )

  const lines = [
    '(version 1)',
    '(allow default)',
    ...sensitiveDirs.map((dir) => `(deny file-read* (subpath "${dir}"))`),
    '(deny file-write*)',
    `(allow file-write* (subpath "${ws}") (subpath "${tmp}") (literal "/dev/null") (literal "/dev/tty"))`,
  ]
  if (!params.allowNetwork) {
    lines.push('(deny network*)')
  }
  return lines.join('\n')
}

function commandExistsSync(bin: string, args: string[] = ['--version']): boolean {
  try {
    const res = spawnSync(bin, args, {
      stdio: 'ignore',
      timeout: 2_500,
      windowsHide: true,
      shell: false,
    })
    return !res.error && res.status === 0
  } catch {
    return false
  }
}

/**
 * 探测当前宿主机可用的 OS 级沙箱与 Docker 容器隔离能力（结果可被设置页实时展示）
 */
export function probeOsSandboxCapabilities(
  platform: NodeJS.Platform = process.platform,
): OsSandboxCapabilities {
  const dockerAvailable = commandExistsSync('docker', ['info', '--format', '{{.ServerVersion}}'])

  if (platform === 'darwin') {
    const hasSeatbelt = fs.existsSync('/usr/bin/sandbox-exec')
    return {
      platform,
      recommendedBackend: hasSeatbelt ? 'macos-seatbelt' : dockerAvailable ? 'docker' : 'none',
      workspaceWriteAvailable: hasSeatbelt,
      workspaceWriteBackendLabel: hasSeatbelt
        ? 'macOS Seatbelt (sandbox-exec)'
        : 'sandbox-exec 不可用',
      dockerAvailable,
      defaultDockerImage: DEFAULT_SANDBOX_DOCKER_IMAGE,
      notes: [
        '工作区沙箱通过 macOS 原生 sandbox-exec 仅允许写入当前项目与隔离临时目录，并阻断读取 ~/.ssh、~/.aws 与 ~/.gnupg。',
      ],
    }
  }

  if (platform === 'linux') {
    const hasBwrap = commandExistsSync('bwrap', ['--version'])
    return {
      platform,
      recommendedBackend: hasBwrap ? 'linux-bwrap' : dockerAvailable ? 'docker' : 'none',
      workspaceWriteAvailable: hasBwrap,
      workspaceWriteBackendLabel: hasBwrap
        ? 'Linux Bubblewrap (bwrap)'
        : '未检测到 bubblewrap (bwrap)',
      dockerAvailable,
      defaultDockerImage: DEFAULT_SANDBOX_DOCKER_IMAGE,
      notes: hasBwrap
        ? ['工作区沙箱通过 bwrap 只读挂载根文件系统并仅开放当前工作区与隔离 /tmp 写权限。']
        : ['请安装 bubblewrap (如 apt install bubblewrap) 或切换至 Docker 容器强隔离模式。'],
    }
  }

  if (platform === 'win32') {
    return {
      platform,
      recommendedBackend: 'windows-job-isolation',
      workspaceWriteAvailable: true,
      workspaceWriteBackendLabel: 'Windows Job 隔离 + 脱敏环境 + 敏感路径阻断',
      dockerAvailable,
      defaultDockerImage: DEFAULT_SANDBOX_DOCKER_IMAGE,
      notes: [
        '本机模式无需管理员权限，自动施加脱敏环境变量（剥离宿主机密钥/令牌）、隔离临时目录、敏感凭据目录阻断及进程树回收。',
        dockerAvailable
          ? '已检测到本机 Docker 可用，如需强内核级文件系统与断网隔离可切换至「Docker 容器强隔离」。'
          : '如需强内核级文件系统与断网隔离，可启动 Docker Desktop 后切换至「Docker 容器强隔离」。',
      ],
    }
  }

  return {
    platform,
    recommendedBackend: dockerAvailable ? 'docker' : 'none',
    workspaceWriteAvailable: false,
    workspaceWriteBackendLabel: '当前系统不支持原生沙箱',
    dockerAvailable,
    defaultDockerImage: DEFAULT_SANDBOX_DOCKER_IMAGE,
    notes: [],
  }
}

/**
 * 根据沙箱配置、平台与交互模式构建最终子进程 spawn 规格
 */
export function buildSandboxedSpawnSpec(params: {
  command: string
  cwd: string
  workspaceRoot?: string
  interactive?: boolean
  sandbox?: SandboxExecutionConfig
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  capabilitiesOverride?: Partial<OsSandboxCapabilities>
}): SandboxedSpawnSpec {
  const platform = params.platform ?? process.platform
  const mode: SandboxExecutionMode = params.sandbox?.mode ?? 'off'
  const allowNetwork = params.sandbox?.allowNetwork !== false
  const workspaceRoot = path.resolve(params.workspaceRoot || params.cwd)
  const resolvedCwd = path.resolve(params.cwd)
  const interactive = Boolean(params.interactive)

  const buildStandardShellSpec = (
    env: NodeJS.ProcessEnv,
    commandBody: string,
    sandboxLabel?: string,
  ): SandboxedSpawnSpec => {
    if (platform === 'win32') {
      // 交互式后台任务不设置 -OutputFormat Text 与 [Console]::InputEncoding，防止破坏 piped stdin
      const psScript = interactive
        ? `$ProgressPreference = 'SilentlyContinue'; $OutputEncoding = [System.Text.UTF8Encoding]::new($false); try { [Console]::OutputEncoding = $OutputEncoding } catch {}; ${commandBody}`
        : `$ProgressPreference = 'SilentlyContinue'; [Console]::InputEncoding = [Console]::OutputEncoding = $OutputEncoding = [System.Text.UTF8Encoding]::new($false); ${commandBody}`
      const args = interactive
        ? ['-NoLogo', '-NoProfile', '-EncodedCommand', Buffer.from(psScript, 'utf16le').toString('base64')]
        : [
            '-NoLogo',
            '-NoProfile',
            '-NonInteractive',
            '-OutputFormat',
            'Text',
            '-EncodedCommand',
            Buffer.from(psScript, 'utf16le').toString('base64'),
          ]
      return {
        command: 'powershell.exe',
        args,
        cwd: resolvedCwd,
        env,
        detached: false,
        sandboxLabel,
      }
    }

    return {
      command: '/bin/bash',
      args: ['-lc', commandBody],
      cwd: resolvedCwd,
      env,
      detached: true,
      sandboxLabel,
    }
  }

  if (mode === 'off') {
    const baseEnv = {
      ...(params.env ?? process.env),
      PYTHONIOENCODING: (params.env ?? process.env).PYTHONIOENCODING || 'utf-8',
    }
    return buildStandardShellSpec(baseEnv, params.command)
  }

  const { env: sanitizedEnv, sandboxTempDir } = buildSanitizedChildEnv(
    workspaceRoot,
    mode,
    params.env ?? process.env,
  )

  if (mode === 'docker') {
    const dockerOk =
      params.capabilitiesOverride?.dockerAvailable ??
      commandExistsSync('docker', ['info', '--format', '{{.ServerVersion}}'])
    if (!dockerOk) {
      throw new Error(
        'Docker 容器沙箱不可用：未检测到运行中的 Docker 守护进程（已启用 Fail-Closed 策略，未降级为裸机执行）',
      )
    }
    const image = (params.sandbox?.dockerImage || DEFAULT_SANDBOX_DOCKER_IMAGE).trim()
    if (!SAFE_DOCKER_IMAGE_RE.test(image)) {
      throw new Error(`非法的 Docker 沙箱镜像名: "${image}"`)
    }
    const relCwd = path
      .relative(workspaceRoot, resolvedCwd)
      .split(path.sep)
      .filter((seg) => seg && seg !== '.' && seg !== '..')
      .join('/')
    const containerWorkdir = relCwd ? `/workspace/${relCwd}` : '/workspace'
    const dockerArgs = [
      'run',
      '--rm',
      ...(interactive ? ['-i'] : []),
      '--workdir',
      containerWorkdir,
      '-v',
      `${workspaceRoot}:/workspace`,
      '--pids-limit',
      '128',
      '--memory',
      '2g',
      '--cpus',
      '2',
      ...(allowNetwork ? [] : ['--network', 'none']),
      image,
      'sh',
      '-lc',
      params.command,
    ]
    return {
      command: 'docker',
      args: dockerArgs,
      cwd: resolvedCwd,
      env: sanitizedEnv,
      detached: platform !== 'win32',
      sandboxLabel: allowNetwork ? `docker:${image}` : `docker:${image}·offline`,
    }
  }

  // mode === 'workspace-write'
  if (platform === 'darwin') {
    const hasSeatbelt =
      params.capabilitiesOverride?.workspaceWriteAvailable ??
      fs.existsSync('/usr/bin/sandbox-exec')
    if (!hasSeatbelt) {
      throw new Error('macOS sandbox-exec 不可用（已启用 Fail-Closed 策略）')
    }
    const profile = buildMacOsSeatbeltProfile({
      workspaceRoot,
      sandboxTempDir,
      homeDir: os.homedir(),
      allowNetwork,
    })
    return {
      command: '/usr/bin/sandbox-exec',
      args: ['-p', profile, '/bin/bash', '-lc', params.command],
      cwd: resolvedCwd,
      env: sanitizedEnv,
      detached: true,
      sandboxLabel: allowNetwork ? 'macos-seatbelt' : 'macos-seatbelt·offline',
    }
  }

  if (platform === 'linux') {
    const hasBwrap =
      params.capabilitiesOverride?.workspaceWriteAvailable ??
      commandExistsSync('bwrap', ['--version'])
    if (!hasBwrap) {
      throw new Error(
        'Linux 工作区沙箱需要 bubblewrap (bwrap)，请先安装 bubblewrap 或切换为 Docker / 关闭沙箱',
      )
    }
    const homeDir = os.homedir()
    const maskedArgs: string[] = []
    for (const seg of ['.ssh', '.aws', '.gnupg', '.kube']) {
      const target = path.join(homeDir, seg)
      if (fs.existsSync(target)) {
        maskedArgs.push('--tmpfs', target)
      }
    }
    return {
      command: 'bwrap',
      args: [
        '--ro-bind',
        '/',
        '/',
        '--bind',
        workspaceRoot,
        workspaceRoot,
        '--bind',
        sandboxTempDir,
        '/tmp',
        '--dev',
        '/dev',
        '--proc',
        '/proc',
        '--die-with-parent',
        ...maskedArgs,
        ...(allowNetwork ? [] : ['--unshare-net']),
        '--',
        '/bin/bash',
        '-lc',
        params.command,
      ],
      cwd: resolvedCwd,
      env: sanitizedEnv,
      detached: true,
      sandboxLabel: allowNetwork ? 'linux-bwrap' : 'linux-bwrap·offline',
    }
  }

  if (platform === 'win32') {
    // 1. 静态前置阻断敏感宿主凭据目录引用
    if (WINDOWS_SENSITIVE_PATH_RE.test(params.command)) {
      throw new Error(
        '[ERJ-Sandbox] 安全拦截：Windows 工作区沙箱禁止命令直接访问 .ssh / .aws / .gnupg / 凭据或权限规则文件',
      )
    }
    // 2. 在隔离环境与专属临时目录下执行命令，并保证与交互式 piped stdin 100% 兼容
    return buildStandardShellSpec(
      sanitizedEnv,
      params.command,
      'win-workspace-isolation',
    )
  }

  throw new Error(`当前平台 (${platform}) 暂不支持原生工作区沙箱，请改用 Docker 沙箱或关闭`)
}
