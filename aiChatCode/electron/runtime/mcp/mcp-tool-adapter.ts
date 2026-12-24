import crypto from 'node:crypto'
import type {
  McpLogLevel,
  McpPromptArgumentDescriptor,
  McpPromptDescriptor,
  McpPromptRenderedMessage,
  McpResourceContentItem,
  McpResourceDescriptor,
  McpResourceTemplateDescriptor,
  McpToolAnnotations,
} from '../../ipc/protocol'
import type { LocalToolResult } from '../tools/tool.interface'
import { redactSensitiveText } from './mcp-log.buffer'

export const MAX_TOOL_OUTPUT_CHARS = 24_000
export const MAX_RESOURCE_TEXT_CHARS = 65_536
const MAX_TOOL_NAME_LEN = 64

export interface RawMcpTool {
  name: string
  title?: string
  description?: string
  inputSchema?: Record<string, unknown>
  annotations?: McpToolAnnotations
}

export interface RawMcpResource {
  uri: string
  name: string
  title?: string
  description?: string
  mimeType?: string
  size?: number
}

export interface RawMcpResourceTemplate {
  uriTemplate: string
  name: string
  title?: string
  description?: string
  mimeType?: string
}

export interface RawMcpPrompt {
  name: string
  title?: string
  description?: string
  arguments?: Array<{
    name: string
    description?: string
    required?: boolean
  }>
}

export function normalizeCwdForCompare(raw: string): string {
  const trimmed = raw.trim().replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? trimmed.toLowerCase() : trimmed
}

export function mapProtocolLogLevel(raw?: string): McpLogLevel {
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

export function isMethodNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const code = (err as { code?: unknown }).code
  if (code === -32601) return true
  const msg = err instanceof Error ? err.message : String(err)
  return /method not found|-32601/i.test(msg)
}

export function summarizeArgsForLog(args?: Record<string, unknown>): string | undefined {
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
export function normalizeInputSchema(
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

/**
 * 将 MCP 工具调用返回的多态内容块格式化为统一 LocalToolResult
 */
export function formatMcpCallResult(raw: unknown): LocalToolResult {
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

export function mapDiscoveredResources(
  serverId: string,
  serverName: string,
  rawList: RawMcpResource[],
): McpResourceDescriptor[] {
  return rawList.map((item) => ({
    serverId,
    serverName,
    uri: item.uri,
    name: item.name,
    title: item.title,
    description: item.description,
    mimeType: item.mimeType,
    size: typeof item.size === 'number' ? item.size : undefined,
  }))
}

export function mapDiscoveredResourceTemplates(
  serverId: string,
  serverName: string,
  rawList: RawMcpResourceTemplate[],
): McpResourceTemplateDescriptor[] {
  return rawList.map((item) => ({
    serverId,
    serverName,
    uriTemplate: item.uriTemplate,
    name: item.name,
    title: item.title,
    description: item.description,
    mimeType: item.mimeType,
  }))
}

export function mapDiscoveredPrompts(
  serverId: string,
  serverName: string,
  rawList: RawMcpPrompt[],
): McpPromptDescriptor[] {
  return rawList.map((item) => ({
    serverId,
    serverName,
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

export function parseMcpResourceContents(
  rawContents: unknown[],
  fallbackUri: string,
): McpResourceContentItem[] {
  return rawContents.map((item) => {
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
        uri: record.uri || fallbackUri,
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
      uri: record.uri || fallbackUri,
      mimeType: record.mimeType || 'application/octet-stream',
      isBinary: true,
      byteLength,
      truncated: false,
    }
  })
}

export function formatMcpPromptMessages(
  rawMessages: Array<{ role?: string; content: unknown }>,
): { messages: McpPromptRenderedMessage[]; combinedText: string } {
  const messages: McpPromptRenderedMessage[] = []
  for (const msg of rawMessages) {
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

  return { messages, combinedText }
}
