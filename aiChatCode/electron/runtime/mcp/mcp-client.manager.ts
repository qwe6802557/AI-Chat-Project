import crypto from 'node:crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import {
  getDefaultEnvironment,
  StdioClientTransport,
} from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import type {
  McpServerConfig,
  McpServerRuntimeState,
  McpServerSaveInput,
  McpToolAnnotations,
  McpToolDescriptor,
} from '../../ipc/protocol'
import type { ILocalTool, LocalToolResult } from '../tools/tool.interface'
import type { ToolRegistryService } from '../tools/tool-registry.service'
import {
  McpConfigStore,
  parseStandardMcpJson,
  validateMcpServerConfig,
} from './mcp-config.store'

const CONNECT_TIMEOUT_MS = 45_000
const DEFAULT_CALL_TIMEOUT_MS = 30_000
const MAX_STDERR_LINES = 20
const MAX_TOOL_OUTPUT_CHARS = 24_000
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

interface ManagedServerEntry {
  config: McpServerConfig
  status: McpServerRuntimeState['status']
  error?: string
  protocolVersion?: string
  serverInfo?: { name?: string; version?: string }
  tools: McpToolDescriptor[]
  stderrTail: string[]
  connectedAt?: number
  client: Client | null
  transport: Transport | null
  epoch: number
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
  private defaultCwd: string

  constructor(
    storageBaseDir: string,
    private readonly toolRegistry: ToolRegistryService,
    private readonly onStateChanged?: (servers: McpServerRuntimeState[]) => void,
    defaultCwd = process.cwd(),
  ) {
    this.configStore = new McpConfigStore(storageBaseDir)
    this.defaultCwd = defaultCwd
  }

  setDefaultCwd(cwd: string): void {
    if (cwd.trim()) {
      this.defaultCwd = cwd.trim()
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
   * 应用退出时优雅关闭所有 MCP 客户端与 stdio 子进程，防止僵尸进程残留
   */
  async disposeAll(): Promise<void> {
    const all = Array.from(this.entries.values())
    await Promise.allSettled(all.map((entry) => this.disconnectEntry(entry)))
  }

  private async connectServer(serverId: string): Promise<McpServerRuntimeState> {
    const entry = this.requireEntry(serverId)
    await this.disconnectEntry(entry)

    const epoch = entry.epoch + 1
    entry.epoch = epoch
    entry.status = 'connecting'
    entry.error = undefined
    entry.stderrTail = []
    this.notifyStateChanged()

    let transport: Transport | null = null
    let client: Client | null = null

    try {
      transport = this.createTransport(entry)
      client = new Client(
        { name: 'erj-code', version: '0.1.0' },
        {
          capabilities: {},
          listChanged: {
            tools: {
              onChanged: (err, nextTools) => {
                if (entry.epoch !== epoch) return
                if (err) {
                  entry.error = `刷新工具列表失败: ${err.message}`
                  this.notifyStateChanged()
                  return
                }
                if (Array.isArray(nextTools)) {
                  this.syncDiscoveredTools(entry, nextTools as RawMcpTool[])
                }
              },
            },
          },
        },
      )

      const connectAbort = new AbortController()
      const timer = setTimeout(() => connectAbort.abort(), CONNECT_TIMEOUT_MS)

      try {
        await client.connect(transport, {
          signal: connectAbort.signal,
          timeout: CONNECT_TIMEOUT_MS,
        })
        const listed = await client.listTools(undefined, {
          signal: connectAbort.signal,
          timeout: CONNECT_TIMEOUT_MS,
        })
        if (entry.epoch !== epoch) {
          await client.close().catch(() => undefined)
          return this.toPublicState(entry)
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
        this.syncDiscoveredTools(entry, (listed.tools || []) as RawMcpTool[])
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
        entry.tools = []
        entry.status = 'error'
        entry.error = this.formatConnectError(entry.config, err)
        this.notifyStateChanged()
      }
      return this.toPublicState(entry)
    }
  }

  private createTransport(entry: ManagedServerEntry): Transport {
    const { config } = entry

    if (config.transport === 'stdio') {
      const mergedEnv = buildStdioProcessEnv(config.env)
      const stdioTransport = new StdioClientTransport({
        command: config.command!,
        args: config.args || [],
        env: mergedEnv,
        cwd: config.cwd || this.defaultCwd,
        stderr: 'pipe',
      })

      stdioTransport.stderr?.on('data', (chunk: Buffer | string) => {
        const lines = String(chunk)
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
        if (lines.length === 0) return
        entry.stderrTail = [...entry.stderrTail, ...lines].slice(-MAX_STDERR_LINES)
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
      if (entry.status !== 'error') {
        entry.status = 'disconnected'
      }
      this.notifyStateChanged()
    }

    transport.onerror = (error: Error) => {
      prevOnError?.(error)
      if (entry.epoch !== epoch) return
      entry.error = error.message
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

          const timeoutMs = entry.config.timeoutMs || DEFAULT_CALL_TIMEOUT_MS
          const callResult = await activeClient.callTool(
            { name: raw.name, arguments: args },
            undefined,
            {
              signal: ctx.abortSignal,
              timeout: timeoutMs,
            },
          )
          return formatMcpCallResult(callResult)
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
    entry.tools = []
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
      tools: entry.tools.map((t) => ({ ...t })),
      stderrTail: [...entry.stderrTail],
      connectedAt: entry.connectedAt,
    }
  }

  private notifyStateChanged(): void {
    this.onStateChanged?.(this.getStates())
  }
}
