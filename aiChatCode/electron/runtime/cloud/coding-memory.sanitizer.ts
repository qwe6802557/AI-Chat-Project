import type { LocalAgentMessage } from '../../ipc/protocol'

const MAX_DIGEST_MESSAGES = 10
const MAX_DIGEST_CHARS_PER_MSG = 1200
const MAX_CODE_BLOCK_LINES = 8

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/\bsk-[A-Za-z0-9_-]{12,}\b/g, '[API_KEY_REDACTED]'],
  [/\bBearer\s+[A-Za-z0-9._-]{16,}\b/gi, 'Bearer [TOKEN_REDACTED]'],
  [/-----BEGIN [A-Z0-9 ]+ PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]+ PRIVATE KEY-----/g, '[PRIVATE_KEY_REDACTED]'],
  [/\b(password|passwd|secret|api_key|apikey|token)\s*[:=]\s*(['"]?)[^\s'"]{6,}\2/gi, '$1=[SECRET_REDACTED]'],
]

function collapseLargeCodeBlocks(text: string): string {
  return text.replace(/```[^\n]*\n([\s\S]*?)```/g, (full, body: string) => {
    const trimmedBody = body.replace(/\r?\n$/, '')
    const lineCount = trimmedBody ? trimmedBody.split(/\r?\n/).length : 0
    if (lineCount > MAX_CODE_BLOCK_LINES) {
      return `[代码块已脱敏 · ${lineCount} 行]`
    }
    return full
  })
}

/**
 * 清洗单条文本中的代码大块与常见敏感凭据，确保不将仓库源码或密钥传向云端记忆队列
 */
export function sanitizeMemoryDigestText(rawText: string): string {
  let clean = rawText.trim()
  if (!clean) return ''

  clean = collapseLargeCodeBlocks(clean)
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    clean = clean.replace(pattern, replacement)
  }

  // 清除首行附加的文件引用前缀噪音
  clean = clean.replace(/\n*\[用户引用的工作区文件\]:[^\n]*/g, '').trim()

  if (clean.length > MAX_DIGEST_CHARS_PER_MSG) {
    clean = `${clean.slice(0, MAX_DIGEST_CHARS_PER_MSG - 3)}...`
  }
  return clean
}

/**
 * 从本地编码会话消息中剥离 toolSteps 与源码，生成安全精炼的记忆提炼摘要消息对
 */
export function buildSanitizedMemoryDigestMessages(
  messages: LocalAgentMessage[],
): Array<{ role: 'user' | 'assistant'; content: string }> {
  const result: Array<{ role: 'user' | 'assistant'; content: string }> = []

  for (const msg of messages) {
    if (msg.compactedDigest) continue
    if (msg.status === 'streaming') continue
    if (msg.role !== 'user' && msg.role !== 'assistant') continue

    const sanitized = sanitizeMemoryDigestText(msg.content || '')
    if (!sanitized || sanitized.length < 2) continue

    result.push({
      role: msg.role,
      content: sanitized,
    })
  }

  return result.slice(-MAX_DIGEST_MESSAGES)
}
