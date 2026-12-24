import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import type {
  McpServerConfig,
  McpServerSaveInput,
  McpTransportType,
} from '../../ipc/protocol'
import {
  isEncryptedSecret,
  type SecretCipherAdapter,
} from '../security/secret-cipher'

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

function cloneConfigForStorage(config: McpServerConfig): McpServerConfig {
  return {
    ...config,
    ...(config.args ? { args: [...config.args] } : {}),
    ...(config.env ? { env: { ...config.env } } : {}),
    ...(config.headers ? { headers: { ...config.headers } } : {}),
  }
}

function collectCredentialSlots(
  configs: McpServerConfig[],
): Array<{ map: Record<string, string>; key: string; value: string }> {
  const slots: Array<{ map: Record<string, string>; key: string; value: string }> = []
  for (const cfg of configs) {
    if (cfg.env) {
      for (const [key, value] of Object.entries(cfg.env)) {
        if (value) slots.push({ map: cfg.env, key, value })
      }
    }
    if (cfg.headers) {
      for (const [key, value] of Object.entries(cfg.headers)) {
        if (value) slots.push({ map: cfg.headers, key, value })
      }
    }
  }
  return slots
}

/**
 * 本地 MCP 服务配置持久化存储（仅写入应用隔离目录，支持 env/headers 系统级加密与旧版明文平滑迁移）
 */
export class McpConfigStore {
  private readonly configFilePath: string

  constructor(
    storageBaseDir: string,
    private readonly secretCipher?: SecretCipherAdapter,
  ) {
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
    const configs = parsed.map((item) =>
      validateMcpServerConfig(item as McpServerSaveInput, (item as McpServerConfig)?.id),
    )

    const slots = collectCredentialSlots(configs)
    if (slots.length === 0) {
      return configs
    }

    if (!this.secretCipher) {
      for (const slot of slots) {
        if (isEncryptedSecret(slot.value)) {
          slot.map[slot.key] = ''
        }
      }
      return configs
    }

    const { values, hadPlaintext } = await this.secretCipher.decryptBatch(
      slots.map((s) => s.value),
    )
    let hadUnrecoverable = false
    for (let i = 0; i < slots.length; i += 1) {
      const plain = values[i]
      if (plain === null || plain === undefined) {
        // 跨设备或系统钥匙串不可用导致无法解密时置空内存态，防止将密文前缀串误发给外部服务端
        slots[i].map[slots[i].key] = ''
        hadUnrecoverable = true
      } else {
        slots[i].map[slots[i].key] = plain
      }
    }

    // 检测到历史明文且无不可恢复条目时，原子回写升级为系统级密文
    if (hadPlaintext && !hadUnrecoverable && (await this.secretCipher.isAvailable())) {
      await this.saveAll(configs)
    }

    return configs
  }

  async saveAll(configs: McpServerConfig[]): Promise<void> {
    const diskConfigs = configs.map(cloneConfigForStorage)
    const slots = collectCredentialSlots(diskConfigs)
    if (slots.length > 0 && this.secretCipher && (await this.secretCipher.isAvailable())) {
      const encrypted = await this.secretCipher.encryptBatch(slots.map((s) => s.value))
      for (let i = 0; i < slots.length; i += 1) {
        slots[i].map[slots[i].key] = encrypted[i] ?? slots[i].value
      }
    }

    await fs.mkdir(path.dirname(this.configFilePath), { recursive: true })
    const tmpPath = `${this.configFilePath}.${process.pid}.${Date.now()}.tmp`
    await fs.writeFile(tmpPath, JSON.stringify(diskConfigs, null, 2), 'utf8')
    await fs.rename(tmpPath, this.configFilePath)
  }
}
