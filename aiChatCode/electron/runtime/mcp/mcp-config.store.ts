import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import type {
  McpServerConfig,
  McpServerSaveInput,
  McpTransportType,
} from '../../ipc/protocol'

const MIN_TIMEOUT_MS = 3_000
const MAX_TIMEOUT_MS = 120_000
const DEFAULT_TIMEOUT_MS = 30_000
const VALID_TRANSPORTS = new Set<McpTransportType>([
  'stdio',
  'streamable-http',
  'sse',
])

function normalizeStringMap(
  input: unknown,
  fieldLabel: string,
): Record<string, string> | undefined {
  if (input === undefined || input === null) return undefined
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new Error(`${fieldLabel} 必须是键值对对象`)
  }
  const result: Record<string, string> = {}
  for (const [rawKey, rawVal] of Object.entries(input as Record<string, unknown>)) {
    const key = rawKey.trim()
    if (!key) continue
    if (typeof rawVal !== 'string') {
      throw new Error(`${fieldLabel}.${key} 的值必须为字符串`)
    }
    result[key] = rawVal
  }
  return Object.keys(result).length > 0 ? result : undefined
}

function normalizeArgs(input: unknown): string[] | undefined {
  if (input === undefined || input === null) return undefined
  if (!Array.isArray(input)) {
    throw new Error('stdio args 必须是字符串数组')
  }
  const normalized = input.map((item) => {
    if (typeof item !== 'string') {
      throw new Error('stdio args 仅允许字符串项')
    }
    return item
  })
  return normalized.length > 0 ? normalized : undefined
}

/**
 * 严格校验并规范化单条 MCP 服务配置（禁止隐式补全协议或命令）
 */
export function validateMcpServerConfig(
  input: McpServerSaveInput,
  existingId?: string,
): McpServerConfig {
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  if (!name) {
    throw new Error('MCP 服务名称不能为空')
  }
  if (name.length > 64) {
    throw new Error('MCP 服务名称不能超过 64 个字符')
  }

  if (!VALID_TRANSPORTS.has(input.transport)) {
    throw new Error(
      `不支持的 MCP 传输协议: ${String(input.transport)}（仅支持 stdio / streamable-http / sse）`,
    )
  }

  const rawTimeout = input.timeoutMs ?? DEFAULT_TIMEOUT_MS
  if (
    typeof rawTimeout !== 'number' ||
    !Number.isFinite(rawTimeout) ||
    rawTimeout < MIN_TIMEOUT_MS ||
    rawTimeout > MAX_TIMEOUT_MS
  ) {
    throw new Error(
      `MCP 工具调用超时需在 ${MIN_TIMEOUT_MS}ms 至 ${MAX_TIMEOUT_MS}ms 之间`,
    )
  }

  const id = (input.id || existingId || `mcp_${crypto.randomUUID().slice(0, 10)}`).trim()

  if (input.transport === 'stdio') {
    const command = typeof input.command === 'string' ? input.command.trim() : ''
    if (!command) {
      throw new Error('stdio 传输模式必须填写可执行命令（command）')
    }
    const args = normalizeArgs(input.args)
    const env = normalizeStringMap(input.env, 'env')
    const cwd = typeof input.cwd === 'string' && input.cwd.trim() ? input.cwd.trim() : undefined
    return {
      id,
      name,
      transport: 'stdio',
      command,
      args,
      env,
      cwd,
      enabled: Boolean(input.enabled),
      autoApproveReadOnly: Boolean(input.autoApproveReadOnly),
      timeoutMs: Math.round(rawTimeout),
    }
  }

  const rawUrl = typeof input.url === 'string' ? input.url.trim() : ''
  if (!rawUrl) {
    throw new Error(`${input.transport} 传输模式必须填写服务端 URL`)
  }
  let parsedUrl: URL
  try {
    parsedUrl = new URL(rawUrl)
  } catch {
    throw new Error(`非法的 MCP 服务 URL: ${rawUrl}`)
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error(`MCP 服务 URL 仅支持 http:// 或 https:// 协议: ${rawUrl}`)
  }

  const headers = normalizeStringMap(input.headers, 'headers')
  return {
    id,
    name,
    transport: input.transport,
    url: parsedUrl.toString(),
    headers,
    enabled: Boolean(input.enabled),
    autoApproveReadOnly: Boolean(input.autoApproveReadOnly),
    timeoutMs: Math.round(rawTimeout),
  }
}

/**
 * 解析标准 Claude / Cursor 风格 `{ "mcpServers": { "<name>": { ... } } }` JSON 导入文本
 */
export function parseStandardMcpJson(rawJson: string): McpServerSaveInput[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson)
  } catch (err) {
    throw new Error(
      `JSON 解析失败: ${err instanceof Error ? err.message : String(err)}`,
    )
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('MCP 导入配置必须是 JSON 对象，例如 { "mcpServers": { ... } }')
  }

  const root = parsed as Record<string, unknown>
  const serversMap =
    root.mcpServers && typeof root.mcpServers === 'object' && !Array.isArray(root.mcpServers)
      ? (root.mcpServers as Record<string, unknown>)
      : root

  const entries = Object.entries(serversMap)
  if (entries.length === 0) {
    throw new Error('未在导入 JSON 中发现任何 MCP 服务条目')
  }

  const results: McpServerSaveInput[] = []
  for (const [serverName, rawEntry] of entries) {
    if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) {
      throw new Error(`服务 "${serverName}" 配置必须是对象`)
    }
    const entry = rawEntry as Record<string, unknown>
    const rawType = typeof entry.transport === 'string'
      ? entry.transport
      : typeof entry.type === 'string'
        ? entry.type
        : undefined

    const rawUrl =
      typeof entry.url === 'string'
        ? entry.url
        : typeof entry.serverUrl === 'string'
          ? entry.serverUrl
          : undefined

    let transport: McpTransportType
    if (rawType === 'stdio' || rawType === 'streamable-http' || rawType === 'sse') {
      transport = rawType
    } else if (rawType === 'http') {
      transport = 'streamable-http'
    } else if (!rawType && typeof entry.command === 'string') {
      transport = 'stdio'
    } else if (!rawType && rawUrl) {
      throw new Error(
        `服务 "${serverName}" 使用远程 URL 时请显式声明 "transport": "streamable-http" 或 "sse"`,
      )
    } else {
      throw new Error(
        `服务 "${serverName}" 缺少有效的 transport（stdio / streamable-http / sse）或 command`,
      )
    }

    const validated = validateMcpServerConfig({
      name: serverName,
      transport,
      command: typeof entry.command === 'string' ? entry.command : undefined,
      args: Array.isArray(entry.args) ? (entry.args as string[]) : undefined,
      env: entry.env as Record<string, string> | undefined,
      cwd: typeof entry.cwd === 'string' ? entry.cwd : undefined,
      url: rawUrl,
      headers: entry.headers as Record<string, string> | undefined,
      enabled: entry.disabled === true ? false : entry.enabled !== false,
      autoApproveReadOnly: Boolean(entry.autoApproveReadOnly),
      timeoutMs: typeof entry.timeoutMs === 'number' ? entry.timeoutMs : undefined,
    })
    results.push(validated)
  }

  return results
}

/**
 * 本地 MCP 服务配置持久化存储（仅写入应用隔离目录，采用原子重命名落盘）
 */
export class McpConfigStore {
  private readonly configFilePath: string

  constructor(storageBaseDir: string) {
    this.configFilePath = path.join(storageBaseDir, 'mcp-servers.json')
  }

  async loadAll(): Promise<McpServerConfig[]> {
    let raw: string
    try {
      raw = await fs.readFile(this.configFilePath, 'utf8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        return []
      }
      throw err
    }

    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) {
      throw new Error('mcp-servers.json 格式损坏：根节点必须为数组')
    }
    return parsed.map((item) =>
      validateMcpServerConfig(item as McpServerSaveInput, (item as McpServerConfig)?.id),
    )
  }

  async saveAll(configs: McpServerConfig[]): Promise<void> {
    await fs.mkdir(path.dirname(this.configFilePath), { recursive: true })
    const tmpPath = `${this.configFilePath}.${process.pid}.${Date.now()}.tmp`
    await fs.writeFile(tmpPath, JSON.stringify(configs, null, 2), 'utf8')
    await fs.rename(tmpPath, this.configFilePath)
  }
}
