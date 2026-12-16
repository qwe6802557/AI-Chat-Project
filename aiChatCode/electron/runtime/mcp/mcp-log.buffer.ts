import type { McpLogEntry, McpLogLevel, McpLogSource } from '../../ipc/protocol'

const DEFAULT_MAX_LOG_ENTRIES = 500
const DEFAULT_FLUSH_INTERVAL_MS = 80
const MAX_MESSAGE_CHARS = 1200
const MAX_DETAIL_CHARS = 4000
const MASK = '••••••••'

export interface AppendMcpLogInput {
  serverId: string
  serverName: string
  level: McpLogLevel
  source: McpLogSource
  message: string
  detail?: string
  durationMs?: number
  timestamp?: number
}

/**
 * 脱敏日志与参数摘要中的敏感令牌、密钥与密码片段，防止观测面板与导出文件泄漏凭证
 */
export function redactSensitiveText(raw: string): string {
  if (!raw) return ''
  return raw
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi, `$1 ${MASK}`)
    .replace(
      /(--?(?:api[-_]?key|access[-_]?token|auth[-_]?token|token|secret|password|passwd|key)(?:=|\s+))("[^"]*"|'[^']*'|[^\s,;}\]]+)/gi,
      `$1${MASK}`,
    )
    .replace(
      /("(?:api[-_]?key|access[-_]?token|auth[-_]?token|token|secret|password|authorization)"\s*:\s*")([^"]*)(")/gi,
      `$1${MASK}$3`,
    )
    .replace(
      /(\b(?:api[-_]?key|access[-_]?token|auth[-_]?token|token|secret|password|authorization)\s*[:=]\s*)(?!(?:Bearer|Basic)\s)([^\s"',;}\]]{4,})/gi,
      `$1${MASK}`,
    )
}

function formatLogTimestamp(ts: number): string {
  const d = new Date(ts)
  const pad2 = (n: number) => String(n).padStart(2, '0')
  const pad3 = (n: number) => String(n).padStart(3, '0')
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}.${pad3(d.getMilliseconds())}`
}

/**
 * MCP 结构化环形日志缓冲区
 * 统一汇聚连接生命周期、RPC 调用、协议日志与 stderr，支持微批量节流推送与脱敏导出
 */
export class McpLogBuffer {
  private entries: McpLogEntry[] = []
  private pendingBatch: McpLogEntry[] = []
  private flushTimer: ReturnType<typeof setTimeout> | null = null
  private seq = 0

  constructor(
    private readonly onBatchFlushed?: (entries: McpLogEntry[]) => void,
    private readonly maxEntries = DEFAULT_MAX_LOG_ENTRIES,
    private readonly flushIntervalMs = DEFAULT_FLUSH_INTERVAL_MS,
  ) {}

  append(input: AppendMcpLogInput): McpLogEntry {
    this.seq += 1
    const cleanMessage = redactSensitiveText(input.message.trim()).slice(0, MAX_MESSAGE_CHARS)
    const cleanDetail = input.detail
      ? redactSensitiveText(input.detail.trim()).slice(0, MAX_DETAIL_CHARS)
      : undefined

    const entry: McpLogEntry = {
      id: `mcplog-${Date.now()}-${this.seq}`,
      timestamp: input.timestamp ?? Date.now(),
      serverId: input.serverId,
      serverName: input.serverName,
      level: input.level,
      source: input.source,
      message: cleanMessage || '(空日志)',
      detail: cleanDetail || undefined,
      durationMs:
        typeof input.durationMs === 'number' && Number.isFinite(input.durationMs)
          ? Math.max(0, Math.round(input.durationMs))
          : undefined,
    }

    this.entries.push(entry)
    if (this.entries.length > this.maxEntries) {
      this.entries.splice(0, this.entries.length - this.maxEntries)
    }

    if (this.onBatchFlushed) {
      this.pendingBatch.push(entry)
      this.scheduleFlush()
    }

    return entry
  }

  list(serverId?: string, limit?: number): McpLogEntry[] {
    const filtered = serverId
      ? this.entries.filter((item) => item.serverId === serverId)
      : this.entries
    const sliced =
      typeof limit === 'number' && limit > 0 ? filtered.slice(-limit) : filtered
    return sliced.map((item) => ({ ...item }))
  }

  clear(serverId?: string): number {
    const before = this.entries.length
    if (serverId) {
      this.entries = this.entries.filter((item) => item.serverId !== serverId)
      this.pendingBatch = this.pendingBatch.filter((item) => item.serverId !== serverId)
    } else {
      this.entries = []
      this.pendingBatch = []
    }
    return before - this.entries.length
  }

  export(format: 'text' | 'jsonl', serverId?: string): string {
    const list = this.list(serverId)
    if (format === 'jsonl') {
      return list.map((item) => JSON.stringify(item)).join('\n')
    }
    return list
      .map((item) => {
        const dur = item.durationMs !== undefined ? ` (${item.durationMs}ms)` : ''
        const head = `[${formatLogTimestamp(item.timestamp)}] [${item.level.toUpperCase()}] [${item.serverName}] [${item.source}] ${item.message}${dur}`
        return item.detail ? `${head}\n  ${item.detail.replace(/\r?\n/g, '\n  ')}` : head
      })
      .join('\n')
  }

  flushNow(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer)
      this.flushTimer = null
    }
    if (this.pendingBatch.length === 0) return
    const batch = this.pendingBatch.splice(0, this.pendingBatch.length)
    this.onBatchFlushed?.(batch)
  }

  dispose(): void {
    this.flushNow()
  }

  private scheduleFlush(): void {
    if (this.flushTimer) return
    if (this.flushIntervalMs <= 0) {
      this.flushNow()
      return
    }
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null
      this.flushNow()
    }, this.flushIntervalMs)
  }
}
