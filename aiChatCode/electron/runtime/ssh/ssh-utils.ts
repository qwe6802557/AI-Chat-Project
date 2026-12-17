import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { SshHostConfig, SshHostKeyFingerprint } from '../../ipc/protocol'

export const REMOTE_RPC_PREFIX = 'ERJ_RPC:'
export const BOOT_NEED_AGENT_PREFIX = 'ERJ_NEED_AGENT:'
export const BOOT_ERR_PREFIX = 'ERJ_BOOT_ERR:'

const SAFE_SSH_TOKEN_RE = /^[A-Za-z0-9._:@%+-]{1,255}$/
const SAFE_PROXY_JUMP_RE = /^[A-Za-z0-9._:@%+,-]{1,255}$/
const SAFE_USER_RE = /^[A-Za-z0-9._-]{1,64}$/
const SAFE_HOST_NAME_RE = /^[A-Za-z0-9._:\[\]-]{1,253}$/

/**
 * 使用 POSIX 单引号安全转义远程 Shell 参数
 */
export function shellQuotePosix(raw: string): string {
  return `'${raw.replace(/'/g, "'\\''")}'`
}

/**
 * 展开 ~ 前缀为本机用户主目录
 */
export function expandLocalHome(rawPath: string): string {
  const trimmed = rawPath.trim()
  if (trimmed === '~') return os.homedir()
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return path.join(os.homedir(), trimmed.slice(2))
  }
  return trimmed
}

/**
 * 校验应用内配置的 SSH 连接字段，阻断选项注入与换行注入
 */
export function validateSshHostFields(input: {
  hostName: string
  port: number
  user: string
  identityFile?: string
  proxyJump?: string
  nodePath?: string
}): void {
  const hostName = input.hostName.trim()
  if (!hostName || hostName.startsWith('-') || !SAFE_HOST_NAME_RE.test(hostName)) {
    throw new Error('主机地址格式无效（支持域名、IPv4 或 IPv6，且不能以 - 开头）')
  }
  if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65535) {
    throw new Error('SSH 端口必须为 1–65535 的整数')
  }
  const user = input.user.trim()
  if (!user || user.startsWith('-') || !SAFE_USER_RE.test(user)) {
    throw new Error('登录用户名格式无效（仅支持字母、数字、.、_、-，且不能以 - 开头）')
  }
  if (input.identityFile && /[\0\r\n]/.test(input.identityFile)) {
    throw new Error('私钥文件路径包含非法字符')
  }
  if (input.proxyJump) {
    const pj = input.proxyJump.trim()
    if (pj && (pj.startsWith('-') || !SAFE_PROXY_JUMP_RE.test(pj))) {
      throw new Error('ProxyJump 跳板机配置包含非法字符')
    }
  }
  if (input.nodePath && /[\0\r\n]/.test(input.nodePath)) {
    throw new Error('自定义 Node 路径包含非法字符')
  }
}

/**
 * 查找本机 OpenSSH 客户端路径（优先 ERJ_CODE_SSH_BIN，其次系统常见位置与 PATH）
 */
export function resolveSshBinary(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.ERJ_CODE_SSH_BIN?.trim()
  if (override) {
    if (!fs.existsSync(override)) {
      throw new Error(`ERJ_CODE_SSH_BIN 指向的 ssh 可执行文件不存在: ${override}`)
    }
    return override
  }

  if (process.platform === 'win32') {
    const systemRoot = env.SystemRoot || 'C:\\Windows'
    const winOpenSsh = path.join(systemRoot, 'System32', 'OpenSSH', 'ssh.exe')
    if (fs.existsSync(winOpenSsh)) return winOpenSsh
  }

  return process.platform === 'win32' ? 'ssh.exe' : 'ssh'
}

/**
 * 推导与 ssh 同目录或 PATH 中的配套工具（ssh-keyscan / ssh-keygen）
 */
export function resolveSshCompanionBinary(
  tool: 'ssh-keyscan' | 'ssh-keygen',
  sshBinary: string,
): string {
  const exeName = process.platform === 'win32' ? `${tool}.exe` : tool
  if (path.isAbsolute(sshBinary)) {
    const sibling = path.join(path.dirname(sshBinary), exeName)
    if (fs.existsSync(sibling)) return sibling
  }
  return exeName
}

/**
 * 构造安全的 OpenSSH 公共连接参数与目标串（固定启用严格主机指纹校验，按需允许非 TTY 交互认证）
 */
export function buildSshConnectionArgs(
  host: SshHostConfig,
  options?: {
    allocateTty?: boolean
    disableTty?: boolean
    connectTimeoutSec?: number
    allowInteractiveAuth?: boolean
  },
): { args: string[]; target: string } {
  const timeoutSec = options?.connectTimeoutSec ?? 15
  const allowInteractive = Boolean(options?.allowInteractiveAuth)
  const args: string[] = [
    '-o', `BatchMode=${allowInteractive ? 'no' : 'yes'}`,
    ...(allowInteractive ? ['-o', 'NumberOfPasswordPrompts=3'] : []),
    '-o', 'StrictHostKeyChecking=yes',
    '-o', `ConnectTimeout=${timeoutSec}`,
    '-o', 'ServerAliveInterval=15',
    '-o', 'ServerAliveCountMax=3',
    '-o', 'ExitOnForwardFailure=yes',
  ]

  if (options?.allocateTty) {
    args.push('-tt')
  } else if (options?.disableTty) {
    args.push('-T')
  }

  if (host.source === 'ssh-config' && host.sshConfigAlias) {
    const alias = host.sshConfigAlias.trim()
    if (!alias || alias.startsWith('-') || !SAFE_SSH_TOKEN_RE.test(alias)) {
      throw new Error(`SSH 配置别名不合法: ${alias}`)
    }
    if (host.identityFile?.trim()) {
      args.push('-i', expandLocalHome(host.identityFile))
    }
    return { args, target: alias }
  }

  validateSshHostFields({
    hostName: host.hostName,
    port: host.port,
    user: host.user,
    identityFile: host.identityFile,
    proxyJump: host.proxyJump,
    nodePath: host.nodePath,
  })

  if (host.port && host.port !== 22) {
    args.push('-p', String(host.port))
  }
  if (host.identityFile?.trim()) {
    args.push('-i', expandLocalHome(host.identityFile), '-o', 'IdentitiesOnly=yes')
  }
  if (host.proxyJump?.trim()) {
    args.push('-J', host.proxyJump.trim())
  }
  return { args, target: `${host.user.trim()}@${host.hostName.trim()}` }
}

export const REMOTE_AGENT_KEEP_COUNT = 3

/**
 * 构造远端单连接自举命令中的 Node 加载器脚本（读取精确字节、校验 SHA-256、原子落盘并仅保留最近 N 份缓存）
 */
export function buildRemoteAgentLoaderJs(keepCount = REMOTE_AGENT_KEEP_COUNT): string {
  const safeKeep = Math.max(1, Math.floor(keepCount))
  return [
    'const fs=require("fs"),c=require("crypto"),u=require("url"),p=require("path");',
    'const target=process.argv[1],len=Number(process.argv[2]),sha=process.argv[3];',
    'const dir=p.dirname(target),base=p.basename(target);',
    'fs.mkdirSync(dir,{recursive:true,mode:0o700});',
    'const buf=Buffer.allocUnsafe(len);let off=0;',
    'while(off<len){const n=fs.readSync(0,buf,off,len-off,null);if(n<=0)throw new Error("unexpected EOF during agent upload");off+=n;}',
    'const actual=c.createHash("sha256").update(buf).digest("hex");',
    'if(actual!==sha)throw new Error("SHA256 mismatch: "+actual);',
    'const tmp=target+".tmp."+process.pid;',
    'fs.writeFileSync(tmp,buf,{mode:0o600});fs.renameSync(tmp,target);',
    // POSIX unlink 不影响已加载运行的旧代理进程，仅裁剪多余历史版本与残留临时文件
    `try{const files=[];for(const name of fs.readdirSync(dir)){if(/^remote-runtime-[a-f0-9]+\\.mjs\\.tmp\\./.test(name)){try{fs.unlinkSync(p.join(dir,name))}catch{}}else if(/^remote-runtime-[a-f0-9]+\\.mjs$/.test(name)&&name!==base){try{files.push({name,mt:fs.statSync(p.join(dir,name)).mtimeMs})}catch{}}}files.sort((a,b)=>b.mt-a.mt);for(const stale of files.slice(${safeKeep - 1})){try{fs.unlinkSync(p.join(dir,stale.name))}catch{}}}catch{}`,
    'import(u.pathToFileURL(target).href).catch(e=>{console.error(e);process.exit(1);});',
  ].join('')
}

/**
 * 构造远端单连接自举命令：定位 Node >= 18，命中哈希缓存则直接 exec，否则经 stdin 精确读取并校验 SHA-256 后动态加载
 */
export function buildRemoteBootstrapCommand(params: {
  hash8: string
  fullSha256: string
  byteLength: number
  customNodePath?: string
}): string {
  const { hash8, fullSha256, byteLength, customNodePath } = params
  const safeCustom = customNodePath?.trim() ? shellQuotePosix(customNodePath.trim()) : "''"
  const loaderJs = buildRemoteAgentLoaderJs(REMOTE_AGENT_KEEP_COUNT)

  const lines = [
    'set -e',
    `CUSTOM_NODE=${safeCustom}`,
    'NODE_BIN=""',
    'LAST_VER=""',
    'PROBED=""',
    'check_node(){',
    '  cand="$1"',
    '  [ -n "$cand" ] || return 1',
    '  PROBED="${PROBED}${PROBED:+,}$cand"',
    '  [ -x "$cand" ] || return 1',
    '  ver=$("$cand" -p "process.versions.node" 2>/dev/null || true)',
    '  [ -n "$ver" ] || return 1',
    '  LAST_VER="$ver"',
    '  major=${ver%%.*}',
    '  [ "$major" -ge 18 ] 2>/dev/null || return 1',
    '  NODE_BIN="$cand"',
    '  return 0',
    '}',
    'if [ -n "$CUSTOM_NODE" ]; then check_node "$CUSTOM_NODE" || true; fi',
    'if [ -z "$NODE_BIN" ]; then check_node "$(command -v node 2>/dev/null || true)" || true; fi',
    'if [ -z "$NODE_BIN" ]; then check_node "$HOME/.nvm/current/bin/node" || true; fi',
    'if [ -z "$NODE_BIN" ] && [ -d "$HOME/.nvm/versions/node" ]; then',
    '  for d in $(ls -1r "$HOME/.nvm/versions/node" 2>/dev/null); do check_node "$HOME/.nvm/versions/node/$d/bin/node" && break; done',
    'fi',
    'if [ -z "$NODE_BIN" ]; then check_node "$HOME/.volta/bin/node" || true; fi',
    'if [ -z "$NODE_BIN" ]; then check_node "$HOME/.fnm/aliases/default/bin/node" || true; fi',
    'if [ -z "$NODE_BIN" ]; then check_node "/usr/local/bin/node" || true; fi',
    'if [ -z "$NODE_BIN" ]; then check_node "/usr/bin/node" || true; fi',
    `if [ -z "$NODE_BIN" ]; then printf '%s%s|%s\\n' '${BOOT_ERR_PREFIX}NODE_MISSING:' "$LAST_VER" "$PROBED"; exit 42; fi`,
    `AGENT_DIR="$HOME/.erj-code-server/agents"`,
    `AGENT_PATH="$AGENT_DIR/remote-runtime-${hash8}.mjs"`,
    'mkdir -p -m 700 "$AGENT_DIR" 2>/dev/null || mkdir -p "$AGENT_DIR"',
    `if [ -f "$AGENT_PATH" ]; then`,
    `  CACHE_OK=$("$NODE_BIN" -e 'const f=require("fs"),c=require("crypto");try{process.stdout.write(c.createHash("sha256").update(f.readFileSync(process.argv[1])).digest("hex"))}catch{}' "$AGENT_PATH" 2>/dev/null || true)`,
    `  if [ "$CACHE_OK" = "${fullSha256}" ]; then exec "$NODE_BIN" "$AGENT_PATH"; fi`,
    'fi',
    `printf '%s${hash8}\\n' '${BOOT_NEED_AGENT_PREFIX}'`,
    `exec "$NODE_BIN" -e ${shellQuotePosix(loaderJs)} "$AGENT_PATH" ${byteLength} ${fullSha256}`,
  ]
  return `sh -c ${shellQuotePosix(lines.join('\n'))}`
}

/**
 * 编码单条 ERJ_RPC 帧
 */
export function encodeRpcFrame(payload: unknown): string {
  return `${REMOTE_RPC_PREFIX}${JSON.stringify(payload)}\n`
}

/**
 * 尝试解析 stdout 单行中的 ERJ_RPC 帧；非帧行返回 null
 */
export function tryDecodeRpcFrame(line: string): unknown | null {
  if (!line.startsWith(REMOTE_RPC_PREFIX)) return null
  const jsonText = line.slice(REMOTE_RPC_PREFIX.length)
  try {
    return JSON.parse(jsonText)
  } catch {
    return null
  }
}

/**
 * 检测本机 OpenSSH 是否支持 SSH_ASKPASS_REQUIRE=force（需 OpenSSH >= 8.4）
 */
export async function checkOpenSshAskpassSupport(
  sshBinary: string,
): Promise<{ supported: boolean; version: string | null }> {
  return new Promise((resolve) => {
    execFile(sshBinary, ['-V'], { timeout: 5000, windowsHide: true }, (_err, stdout, stderr) => {
      const output = `${stderr || ''}\n${stdout || ''}`
      const match = output.match(/OpenSSH(?:_for_Windows)?_(\d+)\.(\d+)/i)
      if (!match) {
        resolve({ supported: true, version: null })
        return
      }
      const major = Number.parseInt(match[1], 10)
      const minor = Number.parseInt(match[2], 10)
      resolve({
        supported: major > 8 || (major === 8 && minor >= 4),
        version: `${major}.${minor}`,
      })
    })
  })
}

/**
 * 扫描直连目标主机的 SSH 公钥并通过 ssh-keygen 计算 SHA-256 指纹
 */
export async function scanHostKeyFingerprints(
  sshBinary: string,
  hostName: string,
  port: number,
): Promise<{ rawKeyLines: string[]; fingerprints: SshHostKeyFingerprint[] }> {
  const keyscanBin = resolveSshCompanionBinary('ssh-keyscan', sshBinary)
  const keygenBin = resolveSshCompanionBinary('ssh-keygen', sshBinary)
  const scanArgs = ['-T', '5', '-p', String(port || 22), '-t', 'ed25519,ecdsa,rsa', hostName]

  const rawStdout = await new Promise<string>((resolve, reject) => {
    execFile(keyscanBin, scanArgs, { timeout: 8000, windowsHide: true }, (err, stdout, stderr) => {
      if (err && !stdout.trim()) {
        reject(new Error(stderr.trim() || err.message))
        return
      }
      resolve(stdout)
    })
  })

  const rawKeyLines = rawStdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))

  if (rawKeyLines.length === 0) {
    throw new Error(`未能从 ${hostName}:${port || 22} 获取任何 SSH 主机公钥`)
  }

  const fingerprints: SshHostKeyFingerprint[] = []
  for (const keyLine of rawKeyLines) {
    const fpLine = await new Promise<string>((resolve, reject) => {
      const child = execFile(keygenBin, ['-lf', '-'], { timeout: 5000, windowsHide: true }, (err, stdout, stderr) => {
        if (err) {
          reject(new Error(stderr.trim() || err.message))
          return
        }
        resolve(stdout.trim())
      })
      child.stdin?.end(`${keyLine}\n`)
    })
    const match = fpLine.match(/^(\d+)\s+(SHA256:[^\s]+)\s+.*?\(([^)]+)\)\s*$/)
    if (match) {
      fingerprints.push({
        bits: Number.parseInt(match[1], 10),
        fingerprint: match[2],
        keyType: match[3],
      })
    } else {
      const parts = fpLine.split(/\s+/)
      fingerprints.push({
        keyType: keyLine.split(/\s+/)[1] || 'unknown',
        fingerprint: parts[1] || fpLine,
      })
    }
  }

  return { rawKeyLines, fingerprints }
}

/**
 * 解析 ssh-keygen -R 应使用的主机标识（非 22 端口按 OpenSSH 约定加 [host]:port）
 */
export function formatKnownHostsTarget(hostName: string, port: number): string {
  const clean = hostName.trim()
  if (port && port !== 22) {
    return `[${clean}]:${port}`
  }
  return clean
}

/**
 * 解析 stderr 中的指纹冲突行信息
 */
export function extractOffendingKeyLocation(stderr: string): string | undefined {
  const m = stderr.match(/Offending [^\r\n]+ key in ([^\r\n]+)/i)
  return m ? m[1].trim() : undefined
}
