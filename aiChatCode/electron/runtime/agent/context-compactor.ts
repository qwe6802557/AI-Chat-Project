import type { CodeCompletionMessage } from '@erj/shared'

const DEFAULT_MAX_HISTORY_CHARS = 120_000
const MAX_SINGLE_TOOL_MESSAGE_CHARS = 16_000

/**
 * 轻量上下文压缩器
 * 防止多步工具输出无限膨胀导致超长上下文跳档计费或触发模型上下文上限
 */
export function compactConversationMessages(
  messages: CodeCompletionMessage[],
  maxTotalChars = DEFAULT_MAX_HISTORY_CHARS,
): CodeCompletionMessage[] {
  const normalized = messages.map((msg) => {
    if (
      msg.role === 'tool' &&
      typeof msg.content === 'string' &&
      msg.content.length > MAX_SINGLE_TOOL_MESSAGE_CHARS
    ) {
      return {
        ...msg,
        content: `${msg.content.slice(0, MAX_SINGLE_TOOL_MESSAGE_CHARS)}\n... [工具历史输出已压缩]`,
      }
    }
    return msg
  })

  const measure = (list: CodeCompletionMessage[]) =>
    list.reduce((sum, item) => sum + JSON.stringify(item).length, 0)

  if (measure(normalized) <= maxTotalChars || normalized.length <= 6) {
    return normalized
  }

  const systemMsg = normalized[0]?.role === 'system' ? normalized[0] : null
  const body = systemMsg ? normalized.slice(1) : normalized.slice()

  // 保留最近 6 条完整消息，优先压缩较早的 tool 回传正文
  const recentProtectCount = 6
  const compactedBody = body.map((msg, idx) => {
    if (idx < body.length - recentProtectCount && msg.role === 'tool') {
      const preview =
        typeof msg.content === 'string' ? msg.content.slice(0, 600) : ''
      return {
        ...msg,
        content: `${preview}\n... [较早轮次工具输出已折叠以节省上下文]`,
      }
    }
    return msg
  })

  const result = systemMsg ? [systemMsg, ...compactedBody] : compactedBody
  // 若仍超限，则按时间顺序裁掉最早的非 system 消息，但保留最近 6 条
  while (measure(result) > maxTotalChars && result.length > recentProtectCount + 1) {
    result.splice(systemMsg ? 1 : 0, 1)
  }
  return result
}
