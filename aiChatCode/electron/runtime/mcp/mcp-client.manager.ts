import crypto from 'node:crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import {
  getDefaultEnvironment,
  StdioClientTransport,
} from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import { LoggingMessageNotificationSchema } from '@modelcontextprotocol/sdk/types.js'
import type {
  McpLogEntry,
  McpLogLevel,
  McpPromptArgumentDescriptor,
  McpPromptDescriptor,
  McpPromptRenderedMessage,
  McpPromptRenderedResult,
  McpResourceContentItem,
  McpResourceContentResult,
  McpResourceDescriptor,
  McpResourceTemplateDescriptor,
  McpServerCapabilitiesSummary,
  McpServerConfig,
  McpServerRuntimeState,
  McpServerSaveInput,
  McpToolAnnotations,
  McpToolDescriptor,
} from '../../ipc/protocol'
import type { ILocalTool, LocalToolResult } from '../tools/tool.interface'
import type { ToolRegistryService } from '../tools/tool-registry.service'
import type { SecretCipherAdapter } from '../security/secret-cipher'
import {
  McpConfigStore,
  parseStandardMcpJson,
  validateMcpServerConfig,
} from './mcp-config.store'
import { McpLogBuffer, redactSensitiveText } from './mcp-log.buffer'

const CONNECT_TIMEOUT_MS = 45_000
const DEFAULT_CALL_TIMEOUT_MS = 30_000
const MAX_STDERR_LINES = 20
const MAX_TOOL_OUTPUT_CHARS = 24_000
const MAX_RESOURCE_TEXT_CHARS = 65_536
const MAX_TOOL_NAME_LEN = 64

/**
 * 除 MCP SDK 默认白名单外，额外安全透传的宿主工具链、代理与包管理器缓存环境变量
 */
const EXTRA_STDIO_INHERITED_ENV_VARS = [
  'TMP',
  'TEMP',
  'COMSPEC',
  'PATHEXT',
  'WINDIR',
  'ProgramData',
  'NVM_HOME',
  'NVM_SYMLINK',
  'NODE_EXTRA_CA_CERTS',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'http_proxy',
  'https_proxy',
  'no_proxy',
  'npm_config_cache',
  'NPM_CONFIG_CACHE',
  'npm_config_registry',
  'UV_CACHE_DIR',
  'PIP_CACHE_DIR',
]

function buildStdioProcessEnv(configEnv?: Record<string, string>): Record<string, string> {
  const inherited: Record<string, string> = {
    ...getDefaultEnvironment(),
  }
  for (const key of EXTRA_STDIO_INHERITED_ENV_VARS) {
    const val = process.env[key]
    if (typeof val === 'string' && val.length > 0 && !val.startsWith('()')) {
      inherited[key] = val
    }
  }
  return {
    ...inherited,
    ...(configEnv || {}),
  }
}

interface RawMcpTool {
  name: string
  title?: string
  description?: string
  inputSchema?: Record<string, unknown>
  annotations?: McpToolAnnotations
}

interface RawMcpResource {
  uri: string
  name: string
  title?: string
  description?: string
  mimeType?: string
  size?: number
}

interface RawMcpResourceTemplate {
  uriTemplate: string
  name: string
  title?: string
  description?: string
  mimeType?: string
}

interface RawMcpPrompt {
  name: string
  title?: string
  description?: string
  arguments?: Array<{
    name: string
    description?: string
    required?: boolean
  }>
}

interface ManagedServerEntry {
  config: McpServerConfig
  status: McpServerRuntimeState['status']
  error?: string
  protocolVersion?: string
  serverInfo?: { name?: string; version?: string }
  capabilities?: McpServerCapabilitiesSummary
  tools: McpToolDescriptor[]
  resources: McpResourceDescriptor[]
  resourceTemplates: McpResourceTemplateDescriptor[]
  prompts: McpPromptDescriptor[]
  stderrTail: string[]
  connectedAt?: number
  spawnedCwd?: string
  client: Client | null
  transport: Transport | null
  epoch: number
}

function normalizeCwdForCompare(raw: string): string {
  const trimmed = raw.trim().replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? trimmed.toLowerCase() : trimmed
}

function mapProtocolLogLevel(raw?: string): McpLogLevel {
  const normalized = (raw || 'info').toLowerCase()
  if (normalized === 'debug') return 'debug'
  if (normalized === 'warning' || normalized === 'warn') return 'warn'
  if (
    normalized === 'error' ||
    normalized === 'critical' ||
    normalized === 'alert' ||
    normalized === 'emergency'
  ) {
    return 'error'
  }
  return 'info'
}

function isMethodNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const code = (err as { code?: unknown }).code
  if (code === -32601) return true
  const msg = err instanceof Error ? err.message : String(err)
  return /method not found|-32601/i.test(msg)
}

function summarizeArgsForLog(args?: Record<string, unknown>): string | undefined {
  if (!args || Object.keys(args).length === 0) return undefined
  try {
    return redactSensitiveText(JSON.stringify(args)).slice(0, 400)
  } catch {
    return undefined
  }
}

function slugifySegment(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return cleaned || 'item'
}

/**
 * 构造符合主流模型函数名正则（^[a-zA-Z0-9_-]{1,64}$）的全限定 MCP 工具名
 */
export function buildQualifiedMcpToolName(
  serverName: string,
  originalToolName: string,
  usedNames: Set<string>,
): string {
  const serverSlug = slugifySegment(serverName).slice(0, 20)
  const toolSlug = slugifySegment(originalToolName)
  let candidate = `mcp__${serverSlug}__${toolSlug}`

  if (candidate.length > MAX_TOOL_NAME_LEN) {
    const hash = crypto
      .createHash('sha1')
      .update(`${serverName}:${originalToolName}`)
      .digest('hex')
      .slice(0, 6)
    const maxPrefixLen = MAX_TOOL_NAME_LEN - hash.length - 1
    candidate = `${candidate.slice(0, maxPrefixLen)}_${hash}`
  }

  if (!usedNames.has(candidate)) {
    usedNames.add(candidate)
    return candidate
  }

  let seq = 2
  while (seq < 100) {
    const suffix = `_${seq}`
    const next = `${candidate.slice(0, MAX_TOOL_NAME_LEN - suffix.length)}${suffix}`
    if (!usedNames.has(next)) {
      usedNames.add(next)
      return next
    }
    seq += 1
  }
  const fallbackHash = crypto
    .createHash('sha1')
    .update(`${serverName}:${originalToolName}:${Date.now()}`)
    .digest('hex')
    .slice(0, 8)
  const unique = `mcp_${fallbackHash}`
  usedNames.add(unique)
  return unique
}

/**
 * 规范化远端 MCP 工具的 JSON Schema，避免无参或缺失 properties 导致上游模型接口 400
 */
function normalizeInputSchema(
  raw?: Record<string, unknown>,
): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { type: 'object', properties: {} }
  }
  const next: Record<string, unknown> = { ...raw }
  if (next.type !== 'object') {
    next.type = 'object'
  }
  if (
    !next.properties ||
    typeof next.properties !== 'object' ||
    Array.isArray(next.properties)
  ) {
    next.properties = {}
  }
  return next
}

function formatMcpCallResult(raw: unknown): LocalToolResult {
  const result = raw as {
    content?: Array<Record<string, unknown>>
    structuredContent?: unknown
    isError?: boolean
  }

  const parts: string[] = []
  if (Array.isArray(result?.content)) {
    for (const block of result.content) {
      const type = String(block.type || '')
      if (type === 'text' && typeof block.text === 'string') {
        parts.push(block.text)
      } else if (type === 'resource' && block.resource && typeof block.resource === 'object') {
        const res = block.resource as { uri?: string; text?: string; mimeType?: string }
        if (typeof res.text === 'string') {
          parts.push(`[Resource ${res.uri || ''}]\n${res.text}`)
        } else {
          parts.push(`[Resource ${res.uri || ''} (${res.mimeType || 'binary'})]`)
        }
      } else if (type === 'resource_link') {
        parts.push(
          `[ResourceLink ${String(block.name || block.uri || '')}: ${String(block.uri || '')}]`,
        )
      } else if (type === 'image' || type === 'audio') {
        parts.push(`[${type} content (${String(block.mimeType || 'unknown')})]`)
      } else {
        parts.push(JSON.stringify(block))
      }
    }
  }

  if (parts.length === 0 && result?.structuredContent !== undefined) {
    parts.push(JSON.stringify(result.structuredContent, null, 2))
  }

  const joined = parts.join('\n').trim() || '(空输出)'
  const truncated =
    joined.length > MAX_TOOL_OUTPUT_CHARS
      ? `${joined.slice(0, MAX_TOOL_OUTPUT_CHARS)}\n... [MCP 工具输出已截断至 ${MAX_TOOL_OUTPUT_CHARS} 字符]`
      : joined

  const ok = result?.isError !== true
  const firstLine = truncated.split(/\r?\n/)[0]?.slice(0, 88) || (ok ? '调用成功' : '调用失败')

  return {
    ok,
    summary: ok ? firstLine : `MCP 工具返回错误: ${firstLine}`,
    content: truncated,
  }
}

/**
 * 本地 UtilityProcess 真实 MCP 客户端生命周期管理器
 * 支持 stdio / Streamable HTTP / SSE 三类显式传输协议，实时同步工具至 ToolRegistryService
 */
export class McpClientManager {
  private readonly entries = new Map<string, ManagedServerEntry>()
  private readonly configStore: McpConfigStore
  private readonly logBuffer: McpLogBuffer
  private defaultCwd: string

  constructor(
    storageBaseDir: string,
    private readonly toolRegistry: ToolRegistryService,
    private readonly onStateChanged?: (servers: McpServerRuntimeState[]) => void,
    defaultCwd = process.cwd(),
    onLogsAppended?: (entries: McpLogEntry[]) => void,
    secretCipher?: SecretCipherAdapter,
  ) {
    this.configStore = new McpConfigStore(storageBaseDir, secretCipher)
    this.logBuffer = new McpLogBuffer(onLogsAppended)
    this.defaultCwd = defaultCwd
  }

  listLogs(serverId?: string, limit?: number): McpLogEntry[] {
    return this.logBuffer.list(serverId, limit)
  }

  clearLogs(serverId?: string): number {
    return this.logBuffer.clear(serverId)
  }

  exportLogs(format: 'text' | 'jsonl', serverId?: string): string {
    return this.logBuffer.export(format, serverId)
  }

  setDefaultCwd(cwd: string): void {
    const trimmed = cwd.trim()
    if (!trimmed) return
    const prevNormalized = normalizeCwdForCompare(this.defaultCwd)
    const nextNormalized = normalizeCwdForCompare(trimmed)
    this.defaultCwd = trimmed
    if (prevNormalized === nextNormalized) return

    // 工作区切换后，自动重绑无显式 cwd 且已在旧目录启动的 stdio MCP 服务
    for (const entry of this.entries.values()) {
      if (
        !entry.config.enabled ||
        entry.config.transport !== 'stdio' ||
        entry.config.cwd?.trim() ||
        (entry.status !== 'connected' && entry.status !== 'connecting') ||
        !entry.spawnedCwd ||
        normalizeCwdForCompare(entry.spawnedCwd) === nextNormalized
      ) {
        continue
      }
      void this.connectServer(entry.config.id).catch(() => undefined)
    }
  }

  getStates(): McpServerRuntimeState[] {
    return Array.from(this.entries.values()).map((entry) => this.toPublicState(entry))
  }

  getConnectedServerSummaries(): Array<{ name: string; toolCount: number }> {
    return Array.from(this.entries.values())
      .filter((entry) => entry.status === 'connected' && entry.tools.length > 0)
      .map((entry) => ({
        name: entry.config.name,
        toolCount: entry.tools.length,
      }))
  }

  /**
   * 启动阶段加载全部本地配置，并并发连接所有已启用服务（单个服务失败互不阻塞）
   */
  async initialize(): Promise<McpServerRuntimeState[]> {
    const configs = await this.configStore.loadAll()
    for (const config of configs) {
      this.entries.set(config.id, this.createInitialEntry(config))
    }
    this.notifyStateChanged()

    const enabledIds = configs.filter((c) => c.enabled).map((c) => c.id)
    if (enabledIds.length > 0) {
      await Promise.allSettled(enabledIds.map((id) => this.connectServer(id)))
    }
    return this.getStates()
  }

  /**
   * 新增或更新单条 MCP 服务配置；若 enabled 为 true 则立即建立或重建连接
   */
  async saveServer(input: McpServerSaveInput): Promise<McpServerRuntimeState> {
    const existing = input.id ? this.entries.get(input.id) : undefined
    const validated = validateMcpServerConfig(input, existing?.config.id)

    for (const item of this.entries.values()) {
      if (
        item.config.id !== validated.id &&
        item.config.name.toLowerCase() === validated.name.toLowerCase()
      ) {
        throw new Error(`已存在同名 MCP 服务: ${validated.name}`)
      }
    }

    if (existing) {
      await this.disconnectEntry(existing)
      existing.config = validated
      existing.error = undefined
      existing.stderrTail = []
    } else {
      this.entries.set(validated.id, this.createInitialEntry(validated))
    }

    await this.persistConfigs()
    this.notifyStateChanged()

    if (validated.enabled) {
      return this.connectServer(validated.id)
    }
    return this.toPublicState(this.entries.get(validated.id)!)
  }

  /**
   * 批量校验并导入标准 `{ "mcpServers": { ... } }` JSON 配置
   */
  async importFromJson(rawJson: string): Promise<McpServerRuntimeState[]> {
    const imported = parseStandardMcpJson(rawJson)
    const idsToConnect: string[] = []

    for (const item of imported) {
      const existingByName = Array.from(this.entries.values()).find(
        (e) => e.config.name.toLowerCase() === item.name.toLowerCase(),
      )
      const validated = validateMcpServerConfig(item, existingByName?.config.id)
      if (existingByName) {
        await this.disconnectEntry(existingByName)
        existingByName.config = validated
        existingByName.error = undefined
        existingByName.stderrTail = []
      } else {
        this.entries.set(validated.id, this.createInitialEntry(validated))
      }
      if (validated.enabled) {
        idsToConnect.push(validated.id)
      }
    }

    await this.persistConfigs()
    this.notifyStateChanged()

    if (idsToConnect.length > 0) {
      await Promise.allSettled(idsToConnect.map((id) => this.connectServer(id)))
    }
    return this.getStates()
  }

  /**
   * 启停指定 MCP 服务并同步释放或注册工具
   */
  async toggleServer(
    serverId: string,
    enabled: boolean,
  ): Promise<McpServerRuntimeState> {
    const entry = this.requireEntry(serverId)
    entry.config = { ...entry.config, enabled }
    await this.persistConfigs()

    if (enabled) {
      return this.connectServer(serverId)
    }

    await this.disconnectEntry(entry)
    entry.error = undefined
    this.notifyStateChanged()
    return this.toPublicState(entry)
  }

  /**
   * 手动重连指定 MCP 服务并重新拉取工具清单
   */
  async reconnectServer(serverId: string): Promise<McpServerRuntimeState> {
    const entry = this.requireEntry(serverId)
    if (!entry.config.enabled) {
      entry.config = { ...entry.config, enabled: true }
      await this.persistConfigs()
    }
    return this.connectServer(serverId)
  }

  /**
   * 断开并移除指定 MCP 服务配置
   */
  async removeServer(serverId: string): Promise<boolean> {
    const entry = this.entries.get(serverId)
    if (!entry) return false
    await this.disconnectEntry(entry)
    this.entries.delete(serverId)
    await this.persistConfigs()
    this.notifyStateChanged()
    return true
  }

  /**
   * 按需读取指定 MCP 服务的单个资源或已展开的模板 URI 内容（支持 64KB 文本截断与二进制标注）
   */
  async readResource(serverId: string, uri: string): Promise<McpResourceContentResult> {
    const entry = this.requireEntry(serverId)
    const activeClient = entry.client
    const cleanUri = uri.trim()
    if (!cleanUri) {
      throw new Error('资源 URI 不能为空')
    }
    if (!activeClient || entry.status !== 'connected') {
      throw new Error(`MCP 服务 ${entry.config.name} 当前未连接，无法读取资源`)
    }

    const startedAt = Date.now()
    const timeoutMs = entry.config.timeoutMs || DEFAULT_CALL_TIMEOUT_MS
    try {
      const raw = await activeClient.readResource({ uri: cleanUri }, { timeout: timeoutMs })
      const contents = Array.isArray(raw?.contents) ? raw.contents : []
      const items: McpResourceContentItem[] = contents.map((item) => {
        const record = item as {
          uri?: string
          mimeType?: string
          text?: string
          blob?: string
        }
        if (typeof record.text === 'string') {
          const byteLength = Buffer.byteLength(record.text, 'utf8')
          const truncated = record.text.length > MAX_RESOURCE_TEXT_CHARS
          return {
            uri: record.uri || cleanUri,
            mimeType: record.mimeType,
            text: truncated
              ? `${record.text.slice(0, MAX_RESOURCE_TEXT_CHARS)}\n... [资源正文已截断至 ${MAX_RESOURCE_TEXT_CHARS} 字符]`
              : record.text,
            isBinary: false,
            byteLength,
            truncated,
          }
        }
        const blobStr = typeof record.blob === 'string' ? record.blob : ''
        const byteLength = blobStr ? Buffer.from(blobStr, 'base64').byteLength : 0
        return {
          uri: record.uri || cleanUri,
          mimeType: record.mimeType || 'application/octet-stream',
          isBinary: true,
          byteLength,
          truncated: false,
        }
      })

      this.logBuffer.append({
        serverId: entry.config.id,
        serverName: entry.config.name,
        level: 'info',
        source: 'rpc',
        message: `readResource ${cleanUri}（${items.length} 段）`,
        durationMs: Date.now() - startedAt,
      })

      return {
        serverId: entry.config.id,
        serverName: entry.config.name,
        uri: cleanUri,
        items,
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      this.logBuffer.append({
        serverId: entry.config.id,
        serverName: entry.config.name,
        level: 'error',
        source: 'rpc',
        message: `readResource 失败: ${cleanUri}`,
        detail: msg,
        durationMs: Date.now() - startedAt,
      })
      throw err instanceof Error ? err : new Error(msg)
    }
  }

  /**
   * 按需渲染指定 MCP 服务的提示词模板，校验必填参数并输出规范化对话文本
   */
  async getPrompt(
    serverId: string,
    name: string,
    args?: Record<string, string>,
  ): Promise<McpPromptRenderedResult> {
    const entry = this.requireEntry(serverId)
    const activeClient = entry.client
    const cleanName = name.trim()
    if (!cleanName) {
      throw new Error('提示词名称不能为空')
    }
    if (!activeClient || entry.status !== 'connected') {
      throw new Error(`MCP 服务 ${entry.config.name} 当前未连接，无法获取提示词`)
    }

    const cleanArgs: Record<string, string> = {}
    if (args) {
      for (const [key, value] of Object.entries(args)) {
        if (typeof value === 'string' && value.length > 0) {
          cleanArgs[key] = value
        }
      }
    }

    const descriptor = entry.prompts.find((p) => p.name === cleanName)
    if (descriptor) {
      const missingRequired = descriptor.arguments
        .filter((arg) => arg.required && !cleanArgs[arg.name]?.trim())
        .map((arg) => arg.name)
      if (missingRequired.length > 0) {
        throw new Error(`提示词 ${cleanName} 缺少必填参数: ${missingRequired.join(', ')}`)
      }
    }

    const startedAt = Date.now()
    const timeoutMs = entry.config.timeoutMs || DEFAULT_CALL_TIMEOUT_MS
    try {
      const raw = await activeClient.getPrompt(
        {
          name: cleanName,
          arguments: Object.keys(cleanArgs).length > 0 ? cleanArgs : undefined,
        },
        { timeout: timeoutMs },
      )
      const messages: McpPromptRenderedMessage[] = []
      for (const msg of raw.messages || []) {
        const content = msg.content as Record<string, unknown>
        const type = String(content?.type || '')
        let text = ''
        if (type === 'text' && typeof content.text === 'string') {
          text = content.text
        } else if (type === 'resource' && content.resource && typeof content.resource === 'object') {
          const res = content.resource as { uri?: string; text?: string; mimeType?: string }
          text =
            typeof res.text === 'string'
              ? `[Resource ${res.uri || ''}]\n${res.text}`
              : `[Resource ${res.uri || ''} (${res.mimeType || 'binary'})]`
        } else if (type === 'resource_link') {
          text = `[ResourceLink ${String(content.name || content.uri || '')}: ${String(content.uri || '')}]`
        } else if (type === 'image' || type === 'audio') {
          text = `[${type} content (${String(content.mimeType || 'unknown')})]`
        } else {
          text = JSON.stringify(content)
        }
        messages.push({
          role: msg.role === 'assistant' ? 'assistant' : 'user',
          text,
        })
      }

      const combinedText =
        messages.length <= 1
          ? messages[0]?.text || ''
          : messages
              .map((m) => (m.role === 'assistant' ? `[Assistant]\n${m.text}` : m.text))
              .join('\n\n')

      this.logBuffer.append({
        serverId: entry.config.id,
        serverName: entry.config.name,
        level: 'info',
        source: 'rpc',
        message: `getPrompt ${cleanName}（${messages.length} 条消息）`,
        detail: summarizeArgsForLog(cleanArgs),
        durationMs: Date.now() - startedAt,
      })

      return {
        serverId: entry.config.id,
        serverName: entry.config.name,
        name: cleanName,
        description: raw.description || descriptor?.description,
        messages,
        combinedText,
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      this.logBuffer.append({
        serverId: entry.config.id,
        serverName: entry.config.name,
        level: 'error',
        source: 'rpc',
        message: `getPrompt 失败: ${cleanName}`,
        detail: msg,
        durationMs: Date.now() - startedAt,
      })
      throw err instanceof Error ? err : new Error(msg)
    }
  }

  /**
   * 仅刷新已连接 MCP 服务的 Tools / Resources / Templates / Prompts 清单，无需断开重建连接
   */
  async refreshServerCapabilities(serverId: string): Promise<McpServerRuntimeState> {
    const entry = this.requireEntry(serverId)
    if (!entry.client || entry.status !== 'connected') {
      throw new Error(`MCP 服务 ${entry.config.name} 当前未连接`)
    }
    const startedAt = Date.now()
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), CONNECT_TIMEOUT_MS)
    try {
      await this.discoverAllCapabilities(entry, entry.client, entry.epoch, abort.signal)
      this.logBuffer.append({
        serverId: entry.config.id,
        serverName: entry.config.name,
        level: 'info',
        source: 'lifecycle',
        message: `刷新能力完成（${entry.tools.length} 工具 / ${entry.resources.length} 资源 / ${entry.prompts.length} 提示词）`,
        durationMs: Date.now() - startedAt,
      })
      return this.toPublicState(entry)
    } finally {
      clearTimeout(timer)
    }
  }

  /**
   * 应用退出时优雅关闭所有 MCP 客户端与 stdio 子进程，防止僵尸进程残留
   */
  async disposeAll(): Promise<void> {
    const all = Array.from(this.entries.values())
    await Promise.allSettled(all.map((entry) => this.disconnectEntry(entry)))
    this.logBuffer.dispose()
  }

  private async connectServer(serverId: string): Promise<McpServerRuntimeState> {
    const entry = this.requireEntry(serverId)
    await this.disconnectEntry(entry)

    const epoch = entry.epoch + 1
    const connectStartedAt = Date.now()
    entry.epoch = epoch
    entry.status = 'connecting'
    entry.error = undefined
    entry.stderrTail = []
    this.logBuffer.append({
      serverId: entry.config.id,
      serverName: entry.config.name,
      level: 'info',
      source: 'lifecycle',
      message: `正在连接 (${entry.config.transport})`,
    })
    this.notifyStateChanged()

    let transport: Transport | null = null
    let client: Client | null = null

    try {
      transport = this.createTransport(entry)
      client = new Client(
        { name: 'erj-code', version: '0.3.2' },
        {
          capabilities: {},
          listChanged: {
            tools: {
              onChanged: (err, nextTools) => {
                if (entry.epoch !== epoch) return
                if (err) {
                  entry.error = `刷新工具列表失败: ${err.message}`
                  this.logBuffer.append({
                    serverId: entry.config.id,
                    serverName: entry.config.name,
                    level: 'error',
                    source: 'lifecycle',
                    message: '收到 tools/list_changed 但刷新失败',
                    detail: err.message,
                  })
                  this.notifyStateChanged()
                  return
                }
                if (Array.isArray(nextTools)) {
                  this.syncDiscoveredTools(entry, nextTools as RawMcpTool[])
                  this.logBuffer.append({
                    serverId: entry.config.id,
                    serverName: entry.config.name,
                    level: 'info',
                    source: 'lifecycle',
                    message: `工具清单已热更新（${entry.tools.length} 项）`,
                  })
                }
              },
            },
            resources: {
              onChanged: (err, nextResources) => {
                if (entry.epoch !== epoch) return
                if (err) {
                  this.logBuffer.append({
                    serverId: entry.config.id,
                    serverName: entry.config.name,
                    level: 'warn',
                    source: 'lifecycle',
                    message: '收到 resources/list_changed 但刷新失败',
                    detail: err.message,
                  })
                  return
                }
                if (Array.isArray(nextResources)) {
                  entry.resources = this.mapDiscoveredResources(
                    entry,
                    nextResources as RawMcpResource[],
                  )
                  this.logBuffer.append({
                    serverId: entry.config.id,
                    serverName: entry.config.name,
                    level: 'info',
                    source: 'lifecycle',
                    message: `资源清单已热更新（${entry.resources.length} 项）`,
                  })
                  this.notifyStateChanged()
                }
              },
            },
            prompts: {
              onChanged: (err, nextPrompts) => {
                if (entry.epoch !== epoch) return
                if (err) {
                  this.logBuffer.append({
                    serverId: entry.config.id,
                    serverName: entry.config.name,
                    level: 'warn',
                    source: 'lifecycle',
                    message: '收到 prompts/list_changed 但刷新失败',
                    detail: err.message,
                  })
                  return
                }
                if (Array.isArray(nextPrompts)) {
                  entry.prompts = this.mapDiscoveredPrompts(
                    entry,
                    nextPrompts as RawMcpPrompt[],
                  )
                  this.logBuffer.append({
                    serverId: entry.config.id,
                    serverName: entry.config.name,
                    level: 'info',
                    source: 'lifecycle',
                    message: `提示词清单已热更新（${entry.prompts.length} 项）`,
                  })
                  this.notifyStateChanged()
                }
              },
            },
          },
        },
      )

      client.setNotificationHandler(LoggingMessageNotificationSchema, (notification) => {
        if (entry.epoch !== epoch) return
        const params = notification.params
        const loggerPrefix = params.logger ? `[${params.logger}] ` : ''
        const text =
          typeof params.data === 'string'
            ? params.data
            : JSON.stringify(params.data ?? '')
        this.logBuffer.append({
          serverId: entry.config.id,
          serverName: entry.config.name,
          level: mapProtocolLogLevel(params.level),
          source: 'protocol',
          message: `${loggerPrefix}${text}`,
        })
      })

      const connectAbort = new AbortController()
      const timer = setTimeout(() => connectAbort.abort(), CONNECT_TIMEOUT_MS)

      try {
        await client.connect(transport, {
          signal: connectAbort.signal,
          timeout: CONNECT_TIMEOUT_MS,
        })
        if (entry.epoch !== epoch) {
          await client.close().catch(() => undefined)
          return this.toPublicState(entry)
        }

        const rawCaps = client.getServerCapabilities()
        entry.capabilities = {
          tools: Boolean(rawCaps?.tools),
          resources: Boolean(rawCaps?.resources),
          prompts: Boolean(rawCaps?.prompts),
          logging: Boolean(rawCaps?.logging),
        }
        entry.client = client
        entry.transport = transport
        entry.status = 'connected'
        entry.connectedAt = Date.now()
        const serverVer = client.getServerVersion()
        entry.serverInfo = serverVer
          ? { name: serverVer.name, version: serverVer.version }
          : undefined

        this.bindLifecycleHandlers(entry, transport, epoch)
        await this.discoverAllCapabilities(entry, client, epoch, connectAbort.signal)

        this.logBuffer.append({
          serverId: entry.config.id,
          serverName: entry.config.name,
          level: 'info',
          source: 'lifecycle',
          message: `连接成功（${entry.tools.length} 工具 · ${entry.resources.length} 资源 · ${entry.resourceTemplates.length} 模板 · ${entry.prompts.length} 提示词）`,
          durationMs: Date.now() - connectStartedAt,
        })
        return this.toPublicState(entry)
      } finally {
        clearTimeout(timer)
      }
    } catch (err) {
      if (client) {
        await client.close().catch(() => undefined)
      } else if (transport) {
        await transport.close().catch(() => undefined)
      }

      if (entry.epoch === epoch) {
        this.toolRegistry.removeMcpServerTools(entry.config.id)
        entry.client = null
        entry.transport = null
        entry.spawnedCwd = undefined
        entry.tools = []
        entry.resources = []
        entry.resourceTemplates = []
        entry.prompts = []
        entry.capabilities = undefined
        entry.status = 'error'
        entry.error = this.formatConnectError(entry.config, err)
        this.logBuffer.append({
          serverId: entry.config.id,
          serverName: entry.config.name,
          level: 'error',
          source: 'lifecycle',
          message: '连接失败',
          detail: entry.error,
          durationMs: Date.now() - connectStartedAt,
        })
        this.notifyStateChanged()
      }
      return this.toPublicState(entry)
    }
  }

  /**
   * 依据服务端握手声明的能力按需发现 Tools / Resources / ResourceTemplates / Prompts
   */
  private async discoverAllCapabilities(
    entry: ManagedServerEntry,
    client: Client,
    epoch: number,
    signal?: AbortSignal,
  ): Promise<void> {
    const caps = entry.capabilities
    const opts = { signal, timeout: CONNECT_TIMEOUT_MS }

    const rawTools = caps?.tools
      ? ((await client.listTools(undefined, opts)).tools || [])
      : []

    let rawResources: RawMcpResource[] = []
    let rawTemplates: RawMcpResourceTemplate[] = []
    if (caps?.resources) {
      const listedRes = await client.listResources(undefined, opts)
      rawResources = (listedRes.resources || []) as RawMcpResource[]
      try {
        const listedTpl = await client.listResourceTemplates(undefined, opts)
        rawTemplates = (listedTpl.resourceTemplates || []) as RawMcpResourceTemplate[]
      } catch (err) {
        if (isMethodNotFoundError(err)) {
          this.logBuffer.append({
            serverId: entry.config.id,
            serverName: entry.config.name,
            level: 'debug',
            source: 'lifecycle',
            message: '服务端未实现 resources/templates/list，已跳过模板枚举',
          })
        } else {
          this.logBuffer.append({
            serverId: entry.config.id,
            serverName: entry.config.name,
            level: 'warn',
            source: 'lifecycle',
            message: '枚举资源模板失败',
            detail: err instanceof Error ? err.message : String(err),
          })
        }
      }
    }

    let rawPrompts: RawMcpPrompt[] = []
    if (caps?.prompts) {
      const listedPrompts = await client.listPrompts(undefined, opts)
      rawPrompts = (listedPrompts.prompts || []) as RawMcpPrompt[]
    }

    if (entry.epoch !== epoch) return

    entry.resources = this.mapDiscoveredResources(entry, rawResources)
    entry.resourceTemplates = this.mapDiscoveredResourceTemplates(entry, rawTemplates)
    entry.prompts = this.mapDiscoveredPrompts(entry, rawPrompts)
    this.syncDiscoveredTools(entry, rawTools as RawMcpTool[])
  }

  private mapDiscoveredResources(
    entry: ManagedServerEntry,
    rawList: RawMcpResource[],
  ): McpResourceDescriptor[] {
    return rawList.map((item) => ({
      serverId: entry.config.id,
      serverName: entry.config.name,
      uri: item.uri,
      name: item.name,
      title: item.title,
      description: item.description,
      mimeType: item.mimeType,
      size: typeof item.size === 'number' ? item.size : undefined,
    }))
  }

  private mapDiscoveredResourceTemplates(
    entry: ManagedServerEntry,
    rawList: RawMcpResourceTemplate[],
  ): McpResourceTemplateDescriptor[] {
    return rawList.map((item) => ({
      serverId: entry.config.id,
      serverName: entry.config.name,
      uriTemplate: item.uriTemplate,
      name: item.name,
      title: item.title,
      description: item.description,
      mimeType: item.mimeType,
    }))
  }

  private mapDiscoveredPrompts(
    entry: ManagedServerEntry,
    rawList: RawMcpPrompt[],
  ): McpPromptDescriptor[] {
    return rawList.map((item) => ({
      serverId: entry.config.id,
      serverName: entry.config.name,
      name: item.name,
      title: item.title,
      description: item.description,
      arguments: Array.isArray(item.arguments)
        ? item.arguments.map(
            (arg): McpPromptArgumentDescriptor => ({
              name: arg.name,
              description: arg.description,
              required: Boolean(arg.required),
            }),
          )
        : [],
    }))
  }

  private createTransport(entry: ManagedServerEntry): Transport {
    const { config } = entry

    if (config.transport === 'stdio') {
      const mergedEnv = buildStdioProcessEnv(config.env)
      const effectiveCwd = config.cwd?.trim() || this.defaultCwd
      entry.spawnedCwd = effectiveCwd
      const stdioTransport = new StdioClientTransport({
        command: config.command!,
        args: config.args || [],
        env: mergedEnv,
        cwd: effectiveCwd,
        stderr: 'pipe',
      })

      stdioTransport.stderr?.on('data', (chunk: Buffer | string) => {
        const lines = String(chunk)
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
        if (lines.length === 0) return
        entry.stderrTail = [...entry.stderrTail, ...lines].slice(-MAX_STDERR_LINES)
        for (const line of lines) {
          this.logBuffer.append({
            serverId: entry.config.id,
            serverName: entry.config.name,
            level: 'warn',
            source: 'stderr',
            message: line,
          })
        }
      })
      return stdioTransport
    }

    const endpoint = new URL(config.url!)
    const requestInit: RequestInit | undefined = config.headers
      ? { headers: { ...config.headers } }
      : undefined

    if (config.transport === 'streamable-http') {
      return new StreamableHTTPClientTransport(endpoint, {
        requestInit,
      })
    }

    return new SSEClientTransport(endpoint, {
      requestInit,
    })
  }

  private bindLifecycleHandlers(
    entry: ManagedServerEntry,
    transport: Transport,
    epoch: number,
  ): void {
    const prevOnClose = transport.onclose
    const prevOnError = transport.onerror

    transport.onclose = () => {
      prevOnClose?.()
      if (entry.epoch !== epoch) return
      this.toolRegistry.removeMcpServerTools(entry.config.id)
      entry.client = null
      entry.transport = null
      entry.tools = []
      entry.resources = []
      entry.resourceTemplates = []
      entry.prompts = []
      entry.capabilities = undefined
      if (entry.status !== 'error') {
        entry.status = 'disconnected'
      }
      this.logBuffer.append({
        serverId: entry.config.id,
        serverName: entry.config.name,
        level: 'warn',
        source: 'lifecycle',
        message: '传输连接已关闭',
      })
      this.notifyStateChanged()
    }

    transport.onerror = (error: Error) => {
      prevOnError?.(error)
      if (entry.epoch !== epoch) return
      entry.error = error.message
      this.logBuffer.append({
        serverId: entry.config.id,
        serverName: entry.config.name,
        level: 'error',
        source: 'lifecycle',
        message: '传输层异常',
        detail: error.message,
      })
      this.notifyStateChanged()
    }
  }

  private syncDiscoveredTools(
    entry: ManagedServerEntry,
    rawTools: RawMcpTool[],
  ): void {
    const usedNames = new Set<string>(this.toolRegistry.getReservedBuiltinNames())
    for (const other of this.entries.values()) {
      if (other.config.id === entry.config.id) continue
      for (const tool of other.tools) {
        usedNames.add(tool.qualifiedName)
      }
    }

    const descriptors: McpToolDescriptor[] = []
    const bridgedTools: ILocalTool[] = []

    for (const raw of rawTools) {
      const qualifiedName = buildQualifiedMcpToolName(
        entry.config.name,
        raw.name,
        usedNames,
      )
      const normalizedSchema = normalizeInputSchema(raw.inputSchema)
      const annotations: McpToolAnnotations | undefined = raw.annotations
        ? {
            title: raw.annotations.title,
            readOnlyHint: raw.annotations.readOnlyHint,
            destructiveHint: raw.annotations.destructiveHint,
            idempotentHint: raw.annotations.idempotentHint,
            openWorldHint: raw.annotations.openWorldHint,
          }
        : undefined

      const displayTitle =
        annotations?.title || raw.title || `${entry.config.name} · ${raw.name}`
      const readOnlyHint = annotations?.readOnlyHint === true
      const destructiveHint = annotations?.destructiveHint === true

      const descriptor: McpToolDescriptor = {
        qualifiedName,
        serverId: entry.config.id,
        serverName: entry.config.name,
        originalName: raw.name,
        title: displayTitle,
        description: raw.description || `MCP 工具 ${entry.config.name}/${raw.name}`,
        inputSchema: normalizedSchema,
        annotations,
      }
      descriptors.push(descriptor)

      bridgedTools.push({
        name: qualifiedName,
        title: displayTitle,
        readonly: readOnlyHint && !destructiveHint,
        source: 'mcp',
        mcpMeta: {
          serverId: entry.config.id,
          serverName: entry.config.name,
          originalName: raw.name,
          readOnlyHint,
          destructiveHint,
          autoApproveReadOnly: Boolean(entry.config.autoApproveReadOnly),
        },
        definition: {
          type: 'function',
          function: {
            name: qualifiedName,
            description: `[MCP:${entry.config.name}] ${descriptor.description}`,
            parameters: normalizedSchema,
          },
        },
        execute: async (args, ctx) => {
          const activeClient = entry.client
          if (!activeClient || entry.status !== 'connected') {
            return {
              ok: false,
              summary: `MCP 服务 ${entry.config.name} 未连接`,
              content: `无法调用 ${raw.name}：MCP 服务 ${entry.config.name} 当前未连接`,
            }
          }

          const startedAt = Date.now()
          const timeoutMs = entry.config.timeoutMs || DEFAULT_CALL_TIMEOUT_MS
          try {
            const callResult = await activeClient.callTool(
              { name: raw.name, arguments: args },
              undefined,
              {
                signal: ctx.abortSignal,
                timeout: timeoutMs,
              },
            )
            const formatted = formatMcpCallResult(callResult)
            this.logBuffer.append({
              serverId: entry.config.id,
              serverName: entry.config.name,
              level: formatted.ok ? 'info' : 'warn',
              source: 'rpc',
              message: `callTool ${raw.name}${formatted.ok ? '' : '（返回错误）'}`,
              detail: summarizeArgsForLog(args),
              durationMs: Date.now() - startedAt,
            })
            return formatted
          } catch (err) {
            this.logBuffer.append({
              serverId: entry.config.id,
              serverName: entry.config.name,
              level: 'error',
              source: 'rpc',
              message: `callTool ${raw.name} 异常`,
              detail: err instanceof Error ? err.message : String(err),
              durationMs: Date.now() - startedAt,
            })
            throw err
          }
        },
      })
    }

    entry.tools = descriptors
    this.toolRegistry.replaceMcpServerTools(entry.config.id, bridgedTools)
    this.notifyStateChanged()
  }

  private async disconnectEntry(entry: ManagedServerEntry): Promise<void> {
    entry.epoch += 1
    this.toolRegistry.removeMcpServerTools(entry.config.id)
    const client = entry.client
    const transport = entry.transport
    entry.client = null
    entry.transport = null
    entry.spawnedCwd = undefined
    entry.tools = []
    entry.resources = []
    entry.resourceTemplates = []
    entry.prompts = []
    entry.capabilities = undefined
    entry.status = 'disconnected'
    entry.connectedAt = undefined

    if (client) {
      await client.close().catch(() => undefined)
    } else if (transport) {
      await transport.close().catch(() => undefined)
    }
  }

  private formatConnectError(config: McpServerConfig, err: unknown): string {
    const detail = err instanceof Error ? err.message : String(err)
    if (config.transport === 'streamable-http') {
      return `Streamable HTTP 握手失败（若目标仅支持旧版 SSE，请切换传输协议为 sse）: ${detail}`
    }
    if (config.transport === 'sse') {
      return `SSE 握手失败（若目标采用新版 Streamable HTTP，请切换传输协议为 streamable-http）: ${detail}`
    }
    return `stdio 子进程连接失败: ${detail}`
  }

  private createInitialEntry(config: McpServerConfig): ManagedServerEntry {
    return {
      config,
      status: 'disconnected',
      tools: [],
      resources: [],
      resourceTemplates: [],
      prompts: [],
      stderrTail: [],
      client: null,
      transport: null,
      epoch: 0,
    }
  }

  private requireEntry(serverId: string): ManagedServerEntry {
    const entry = this.entries.get(serverId)
    if (!entry) {
      throw new Error(`未找到 MCP 服务配置: ${serverId}`)
    }
    return entry
  }

  private async persistConfigs(): Promise<void> {
    const all = Array.from(this.entries.values()).map((entry) => entry.config)
    await this.configStore.saveAll(all)
  }

  private toPublicState(entry: ManagedServerEntry): McpServerRuntimeState {
    return {
      config: { ...entry.config },
      status: entry.status,
      error: entry.error,
      protocolVersion: entry.protocolVersion,
      serverInfo: entry.serverInfo ? { ...entry.serverInfo } : undefined,
      capabilities: entry.capabilities ? { ...entry.capabilities } : undefined,
      tools: entry.tools.map((t) => ({ ...t })),
      resources: entry.resources.map((r) => ({ ...r })),
      resourceTemplates: entry.resourceTemplates.map((rt) => ({ ...rt })),
      prompts: entry.prompts.map((p) => ({
        ...p,
        arguments: p.arguments.map((a) => ({ ...a })),
      })),
      stderrTail: [...entry.stderrTail],
      connectedAt: entry.connectedAt,
    }
  }

  private notifyStateChanged(): void {
    this.onStateChanged?.(this.getStates())
  }
}
