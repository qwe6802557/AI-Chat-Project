import crypto from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type {
  SshConnectErrorCode,
  SshConnectFailureDetails,
  SshConnectStage,
  SshConnectionStatus,
  SshHostConfig,
  SshHostKeyFingerprint,
} from '../../ipc/protocol'
import {
  extractOffendingKeyLocation,
  formatKnownHostsTarget,
  type scanHostKeyFingerprints,
} from './ssh-utils'

export interface AgentBundleCache {
  buffer: Buffer
  sha256: string
  hash8: string
}

export interface HostRuntimeMeta {
  status: SshConnectionStatus
  stage?: SshConnectStage
  error?: string
  errorCode?: SshConnectErrorCode
  failureDetails?: SshConnectFailureDetails
  nodeVersion?: string
  remotePlatform?: string
  remoteArch?: string
  remoteHomedir?: string
  rttMs?: number
  connectedAt?: number
}

export interface PendingHostKeyEntry {
  hostId: string
  hostName: string
  port: number
  rawKeyLines: string[]
  fingerprints: SshHostKeyFingerprint[]
  expiresAt: number
}

export const PENDING_HOST_KEY_TTL_MS = 5 * 60 * 1000

const DEFAULT_NODE_INSTALL_HINT =
  'curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs'

export function resolveDefaultAgentBundlePath(): string {
  const dir = path.dirname(fileURLToPath(import.meta.url))
  return path.join(dir, 'remote-runtime.mjs')
}

export function classifySshStderr(stderr: string): {
  kind: 'host_key_changed' | 'host_key_unknown' | 'auth_failed' | 'other'
} {
  if (/REMOTE HOST IDENTIFICATION HAS CHANGED|OFFENDING .* KEY/i.test(stderr)) {
    return { kind: 'host_key_changed' }
  }
  if (/Host key verification failed|No .* host key is known/i.test(stderr)) {
    return { kind: 'host_key_unknown' }
  }
  if (
    /Permission denied|Authentication failed|publickey|Too many authentication failures/i.test(
      stderr,
    )
  ) {
    return { kind: 'auth_failed' }
  }
  return { kind: 'other' }
}

export interface HandshakeFailureClassification {
  code: SshConnectErrorCode
  message: string
  details?: SshConnectFailureDetails
  pendingHostKey?: { token: string; entry: PendingHostKeyEntry }
}

/**
 * 综合分析远端引导错误行与 OpenSSH stderr，输出结构化失败原因与 TOFU 临时指纹令牌
 */
export async function classifyHandshakeFailure(params: {
  host: SshHostConfig
  sshBin: string
  exitCode: number | null
  bootErrLine: string
  stderrBuf: string
  hostKeyScanner: typeof scanHostKeyFingerprints
}): Promise<HandshakeFailureClassification> {
  const { host, sshBin, exitCode, bootErrLine, stderrBuf, hostKeyScanner } = params

  if (bootErrLine.startsWith('NODE_MISSING:')) {
    const detail = bootErrLine.slice('NODE_MISSING:'.length)
    const [detectedVer, probedRaw] = detail.split('|')
    const probedPaths = (probedRaw || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    const message = detectedVer
      ? `远端检测到 Node.js v${detectedVer}，低于最低要求 v18`
      : '远端主机未检测到 Node.js >= 18'
    return {
      code: 'node_missing',
      message,
      details: {
        detectedNodeVersion: detectedVer || undefined,
        probedPaths,
        installHint: DEFAULT_NODE_INSTALL_HINT,
        rawStderr: stderrBuf.trim() || undefined,
      },
    }
  }

  const stderr = stderrBuf.trim()
  const classified = classifySshStderr(stderr)

  if (classified.kind === 'host_key_changed') {
    const targetKey = formatKnownHostsTarget(host.hostName, host.port)
    return {
      code: 'host_key_changed',
      message: `远端主机 ${host.hostName}:${host.port} 的 SSH 指纹已发生变化，已强制阻断连接以防范中间人攻击`,
      details: {
        hostName: host.hostName,
        port: host.port,
        offendingLocation: extractOffendingKeyLocation(stderr),
        removeCommand: `ssh-keygen -R ${targetKey}`,
        rawStderr: stderr,
      },
    }
  }

  if (classified.kind === 'host_key_unknown') {
    if (host.proxyJump) {
      const alias = host.sshConfigAlias || `${host.user}@${host.hostName}`
      return {
        code: 'host_key_unknown',
        message: `首次连接经跳板机访问的主机 ${host.label}，请先在终端执行一次 ssh ${alias} 核验并保存主机指纹`,
        details: {
          hostName: host.hostName,
          port: host.port,
          viaProxyJump: true,
          proxyAlias: alias,
          rawStderr: stderr,
        },
      }
    }
    try {
      const scanned = await hostKeyScanner(sshBin, host.hostName, host.port)
      const token = crypto.randomUUID()
      return {
        code: 'host_key_unknown',
        message: `首次连接未知主机 ${host.hostName}:${host.port}，请核对 SSH 指纹后信任并继续`,
        details: {
          hostName: host.hostName,
          port: host.port,
          token,
          fingerprints: scanned.fingerprints,
          rawStderr: stderr,
        },
        pendingHostKey: {
          token,
          entry: {
            hostId: host.id,
            hostName: host.hostName,
            port: host.port,
            rawKeyLines: scanned.rawKeyLines,
            fingerprints: scanned.fingerprints,
            expiresAt: Date.now() + PENDING_HOST_KEY_TTL_MS,
          },
        },
      }
    } catch (scanErr) {
      const alias = host.sshConfigAlias || `${host.user}@${host.hostName}`
      return {
        code: 'host_key_unknown',
        message: `无法自动获取主机指纹（${scanErr instanceof Error ? scanErr.message : String(scanErr)}），请先在终端执行 ssh ${alias} 完成首次指纹确认`,
        details: {
          hostName: host.hostName,
          port: host.port,
          viaProxyJump: true,
          proxyAlias: alias,
          rawStderr: stderr,
        },
      }
    }
  }

  if (classified.kind === 'auth_failed') {
    return {
      code: 'auth_failed',
      message:
        'SSH 鉴权失败：请检查私钥权限与 authorized_keys，或点击「使用密码 / 口令重试」进行纯内存交互式认证',
      details: { rawStderr: stderr },
    }
  }

  return {
    code: 'connect_failed',
    message: stderr
      ? `SSH 连接失败（退出码 ${exitCode ?? -1}）：${stderr.split(/\r?\n/)[0]}`
      : `SSH 连接失败（退出码 ${exitCode ?? -1}）`,
    details: { rawStderr: stderr || undefined },
  }
}
