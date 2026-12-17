import crypto from 'node:crypto'
import type { SshLogEntry, SshLogLevel, SshLogSource } from '../../ipc/protocol'

const MAX_LOG_ENTRIES = 300
const MAX_DETAIL_CHARS = 4_000

const SECRET_PATTERNS: Array<{ re: RegExp; replace: string }> = [
  { re: /(Bearer\s+)[A-Za-z0-9._-]{12,}/gi, replace: '$1***REDACTED***' },
  { re: /(-----BEGIN [A-Z0-9 ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]+PRIVATE KEY-----)/g, replace: '***PRIVATE_KEY_REDACTED***' },
  { re: /((?:password|passphrase|token|secret|api[_-]?key)\s*[=:]\s*["']?)[^\s"';,]{4,}/gi, replace: '$1***REDACTED***' },
  { re: /(ERJ_ASKPASS_TOKEN\s*[=:]\s*)[^\s"';,]+/gi, replace: '$1***REDACTED***' },
]

export function redactSshLogText(raw: string): string {
  let out = raw
  for (const rule of SECRET_PATTERNS) {
    out = out.replace(rule.re, rule.replace)
  }
  if (out.length > MAX_DETAIL_CHARS) {
    return `${out.slice(0, MAX_DETAIL_CHARS)}\n... [日志已截断至 ${MAX_DETAIL_CHARS} 字符]`
  }
  return out
}

/**
 * SSH 连接与自举日志环形缓冲（自动脱敏并推送增量条目）
 */
export class SshLogBuffer {
  private readonly entries: SshLogEntry[] = []

  constructor(private readonly onAppended?: (entries: SshLogEntry[]) => void) {}

  append(params: {
    hostId: string
    hostLabel: string
    level: SshLogLevel
    source: SshLogSource
    message: string
    detail?: string
  }): SshLogEntry {
    const entry: SshLogEntry = {
      id: `sshlog_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`,
      timestamp: Date.now(),
      hostId: params.hostId,
      hostLabel: params.hostLabel,
      level: params.level,
      source: params.source,
      message: redactSshLogText(params.message.trim()),
      detail: params.detail ? redactSshLogText(params.detail.trim()) : undefined,
    }
    this.entries.push(entry)
    if (this.entries.length > MAX_LOG_ENTRIES) {
      this.entries.splice(0, this.entries.length - MAX_LOG_ENTRIES)
    }
    this.onAppended?.([entry])
    return entry
  }

  list(hostId?: string, limit = MAX_LOG_ENTRIES): SshLogEntry[] {
    const safeLimit = Math.max(1, Math.min(MAX_LOG_ENTRIES, limit))
    const filtered = hostId
      ? this.entries.filter((item) => item.hostId === hostId)
      : this.entries
    return filtered.slice(-safeLimit)
  }

  clear(hostId?: string): void {
    if (!hostId) {
      this.entries.length = 0
      return
    }
    for (let i = this.entries.length - 1; i >= 0; i -= 1) {
      if (this.entries[i]?.hostId === hostId) {
        this.entries.splice(i, 1)
      }
    }
  }
}
