export type ErjCodeDeepLinkAction = 'open' | 'task'

/**
 * 解析后的 erjcode:// 协议任务载荷（跨主进程、preload 与工作台共享）
 */
export interface ErjCodeDeepLinkPayload {
  action: ErjCodeDeepLinkAction
  rawUrl: string
  noteId?: string
  title?: string
  notebook?: string
  endpoint?: string
  receivedAt: number
}

const MAX_DEEP_LINK_LENGTH = 2048
const MAX_TITLE_LENGTH = 120
const MAX_NOTEBOOK_LENGTH = 60
const MAX_ENDPOINT_LENGTH = 300
const MONGO_OBJECT_ID_RE = /^[a-f0-9]{24}$/i
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]+/g

function stripWrappingQuotes(raw: string): string {
  const trimmed = raw.trim()
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

function sanitizeText(raw: string | null, maxLen: number): string | undefined {
  if (!raw) return undefined
  const cleaned = raw.replace(CONTROL_CHAR_RE, ' ').replace(/\s+/g, ' ').trim()
  if (!cleaned) return undefined
  return cleaned.slice(0, maxLen)
}

function sanitizeEndpoint(raw: string | null): string | undefined {
  if (!raw) return undefined
  const trimmed = raw.trim().slice(0, MAX_ENDPOINT_LENGTH)
  if (!trimmed) return undefined
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined
    }
    return parsed.toString()
  } catch {
    return undefined
  }
}

/**
 * 安全解析并校验 erjcode:// 自定义协议 URL
 * 支持：
 * - erjcode://open
 * - erjcode://task?noteId=<24hex>&title=...&notebook=...&endpoint=...
 */
export function parseErjCodeDeepLink(
  rawUrl: string,
  now: number = Date.now(),
): ErjCodeDeepLinkPayload | null {
  if (typeof rawUrl !== 'string') return null
  const clean = stripWrappingQuotes(rawUrl)
  if (!clean || clean.length > MAX_DEEP_LINK_LENGTH) return null
  if (!/^erjcode:\/\//i.test(clean)) return null

  let parsed: URL
  try {
    parsed = new URL(clean)
  } catch {
    return null
  }
  if (parsed.protocol !== 'erjcode:') return null

  const hostAction = parsed.hostname.toLowerCase()
  const pathAction = parsed.pathname.replace(/^\/+/, '').split('/')[0]?.toLowerCase() || ''
  const action = hostAction || pathAction

  if (action === 'open') {
    return {
      action: 'open',
      rawUrl: clean,
      receivedAt: now,
    }
  }

  if (action === 'task') {
    const rawNoteId = parsed.searchParams.get('noteId')?.trim() || ''
    if (!MONGO_OBJECT_ID_RE.test(rawNoteId)) {
      return null
    }
    return {
      action: 'task',
      rawUrl: clean,
      noteId: rawNoteId,
      title: sanitizeText(parsed.searchParams.get('title'), MAX_TITLE_LENGTH),
      notebook: sanitizeText(parsed.searchParams.get('notebook'), MAX_NOTEBOOK_LENGTH),
      endpoint: sanitizeEndpoint(parsed.searchParams.get('endpoint')),
      receivedAt: now,
    }
  }

  return null
}

/**
 * 从命令行 argv 列表中提取首个合法的 erjcode:// Deep Link 载荷
 */
export function findErjCodeDeepLinkInArgv(
  argv: readonly string[],
  now: number = Date.now(),
): ErjCodeDeepLinkPayload | null {
  if (!Array.isArray(argv)) return null
  for (const arg of argv) {
    if (typeof arg !== 'string') continue
    const clean = stripWrappingQuotes(arg)
    if (!/^erjcode:\/\//i.test(clean)) continue
    const payload = parseErjCodeDeepLink(clean, now)
    if (payload) return payload
  }
  return null
}
