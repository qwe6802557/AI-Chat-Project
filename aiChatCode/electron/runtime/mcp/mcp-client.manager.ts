import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import { LoggingMessageNotificationSchema } from '@modelcontextprotocol/sdk/types.js'
import type {
  McpLogEntry,
  McpPromptDescriptor,
  McpPromptRenderedResult,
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
import type { SecretCipherAdapter } from '../security/secret-cipher'
import type { ILocalTool } from '../tools/tool.interface'
import type { ToolRegistryService } from '../tools/tool-registry.service'
import {
  McpConfigStore,
  parseStandardMcpJson,
  validateMcpServerConfig,
} from './mcp-config.store'
import { McpLogBuffer } from './mcp-log.buffer'
import {
  type RawMcpPrompt,
  type RawMcpResource,
  type RawMcpResourceTemplate,
  type RawMcpTool,
  buildQualifiedMcpToolName,
  formatMcpCallResult,
  formatMcpPromptMessages,
  isMethodNotFoundError,
  mapDiscoveredPrompts,
  mapDiscoveredResourceTemplates,
  mapDiscoveredResources,
  mapProtocolLogLevel,
  normalizeCwdForCompare,
  normalizeInputSchema,
  parseMcpResourceContents,
  summarizeArgsForLog,
} from './mcp-tool-adapter'
import { createMcpClientTransport, formatMcpConnectError } from './mcp-transport.factory'

export { buildQualifiedMcpToolName }

const CONNECT_TIMEOUT_MS = 45_000
const DEFAULT_CALL_TIMEOUT_MS = 30_000
const MAX_STDERR_LINES = 20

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

  async toggleServer(serverId: string, enabled: boolean): Promise<McpServerRuntimeState> {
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

  async reconnectServer(serverId: string): Promise<McpServerRuntimeState> {
    const entry = this.requireEntry(serverId)
    if (!entry.config.enabled) {
      entry.config = { ...entry.config, enabled: true }
      await this.persistConfigs()
    }
    return this.connectServer(serverId)
  }

  async removeServer(serverId: string): Promise<boolean> {
    const entry = this.entries.get(serverId)
    if (!entry) return false
    await this.disconnectEntry(entry)
    this.entries.delete(serverId)
    await this.persistConfigs()
    this.notifyStateChanged()
    return true
  }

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
      const items = parseMcpResourceContents(contents, cleanUri)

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
      const { messages, combinedText } = formatMcpPromptMessages(raw.messages || [])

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
      const built = createMcpClientTransport({
        config: entry.config,
        defaultCwd: this.defaultCwd,
        onStderrLines: (lines) => {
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
        },
      })
      transport = built.transport
      entry.spawnedCwd = built.spawnedCwd

      client = new Client(
        { name: 'erj-code', version: '0.3.3' },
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
                  entry.resources = mapDiscoveredResources(
                    entry.config.id,
                    entry.config.name,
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
                  entry.prompts = mapDiscoveredPrompts(
                    entry.config.id,
                    entry.config.name,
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
          typeof params.data === 'string' ? params.data : JSON.stringify(params.data ?? '')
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
        entry.error = formatMcpConnectError(entry.config, err)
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

  private async discoverAllCapabilities(
    entry: ManagedServerEntry,
    client: Client,
    epoch: number,
    signal?: AbortSignal,
  ): Promise<void> {
    const caps = entry.capabilities
    const opts = { signal, timeout: CONNECT_TIMEOUT_MS }

    const rawTools = caps?.tools ? (await client.listTools(undefined, opts)).tools || [] : []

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

    entry.resources = mapDiscoveredResources(entry.config.id, entry.config.name, rawResources)
    entry.resourceTemplates = mapDiscoveredResourceTemplates(
      entry.config.id,
      entry.config.name,
      rawTemplates,
    )
    entry.prompts = mapDiscoveredPrompts(entry.config.id, entry.config.name, rawPrompts)
    this.syncDiscoveredTools(entry, rawTools as RawMcpTool[])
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

  private syncDiscoveredTools(entry: ManagedServerEntry, rawTools: RawMcpTool[]): void {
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
      const qualifiedName = buildQualifiedMcpToolName(entry.config.name, raw.name, usedNames)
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

      const displayTitle = annotations?.title || raw.title || `${entry.config.name} · ${raw.name}`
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
