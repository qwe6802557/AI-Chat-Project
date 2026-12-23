import crypto from 'node:crypto'
import type { CodeCompletionMessage } from '@erj/shared'
import type { LocalAgentMessage, TelemetryEventRecord } from '../../ipc/protocol'
import type { ILlmProvider, LlmStreamCallbacks } from '../llm/provider.interface'
import { runTrackedStreamCompletion } from './llm-telemetry'

const DEFAULT_MAX_HISTORY_CHARS = 120_000
const MAX_SINGLE_TOOL_MESSAGE_CHARS = 16_000
/** 单张图片在上下文窗口字符估算中的等效权重，防止 Base64 字符串触发历史误裁剪 */
const IMAGE_PART_EQUIVALENT_CHARS = 4_000

/**
 * 提取纯文本或多模态消息中的纯文本内容（并附带图片张数说明）
 */
function extractMessageTextSummary(content: CodeCompletionMessage['content']): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const texts: string[] = []
  let imageCount = 0
  for (const part of content) {
    if (!part || typeof part !== 'object') continue
    if (part.type === 'text' && typeof part.text === 'string') {
      texts.push(part.text)
    } else if (part.type === 'image_url') {
      imageCount += 1
    }
  }
  if (imageCount > 0) {
    texts.push(`[附图 ${imageCount} 张]`)
  }
  return texts.join(' ').trim()
}

/**
 * 计算单条消息的等效上下文字符量（对 image_url 采用固定等效权重而非 Base64 原长度）
 */
function estimateMessageEquivalentChars(msg: CodeCompletionMessage): number {
  let chars = 32
  if (msg.tool_calls) {
    chars += JSON.stringify(msg.tool_calls).length
  }
  if (typeof msg.content === 'string') {
    return chars + msg.content.length
  }
  if (!Array.isArray(msg.content)) {
    return chars
  }
  for (const part of msg.content) {
    if (!part || typeof part !== 'object') continue
    if (part.type === 'image_url') {
      chars += IMAGE_PART_EQUIVALENT_CHARS
    } else if (part.type === 'text' && typeof part.text === 'string') {
      chars += part.text.length
    } else {
      chars += JSON.stringify(part).length
    }
  }
  return chars
}

/**
 * 从即将裁剪的早期消息中提炼结构化工作记忆锚点，防止多轮编码后丢失早期约束与改动清单
 */
function buildCompactionAnchor(droppedMessages: CodeCompletionMessage[]): string {
  const userGoals: string[] = []
  const toolActions: string[] = []

  for (const msg of droppedMessages) {
    if (msg.role === 'user') {
      const clean = extractMessageTextSummary(msg.content).replace(/\s+/g, ' ').trim()
      if (clean && userGoals.length < 3) {
        userGoals.push(clean.slice(0, 140))
      }
    } else if (msg.role === 'tool' && msg.name) {
      const summary =
        typeof msg.content === 'string'
          ? msg.content.split(/\r?\n/)[0]?.trim().slice(0, 100) || ''
          : ''
      if (toolActions.length < 8) {
        toolActions.push(`${msg.name}: ${summary}`)
      }
    }
  }

  const lines: string[] = ['[会话工作记忆锚点（已折叠较早轮次以节省上下文窗口）]']
  if (userGoals.length > 0) {
    lines.push(`- 历史核心诉求：${userGoals.join(' / ')}`)
  }
  if (toolActions.length > 0) {
    lines.push(`- 已执行工具轨迹：\n  - ${toolActions.join('\n  - ')}`)
  }
  return lines.join('\n')
}

/**
 * 计算从指定下标起始的不可拆分消息原子组长度
 * 确保 assistant(tool_calls) 与其紧随的连续 role: 'tool' 消息始终成组剥离，避免触发上游网关 HTTP 400
 */
function getLeadingAtomicGroupLength(
  list: CodeCompletionMessage[],
  startIdx: number,
): number {
  const head = list[startIdx]
  if (!head) return 0

  if (head.role === 'assistant' && Array.isArray(head.tool_calls) && head.tool_calls.length > 0) {
    let end = startIdx + 1
    while (end < list.length && list[end]?.role === 'tool') {
      end += 1
    }
    return end - startIdx
  }

  if (head.role === 'tool') {
    let end = startIdx + 1
    while (end < list.length && list[end]?.role === 'tool') {
      end += 1
    }
    return end - startIdx
  }

  return 1
}

/**
 * 轻量上下文压缩器（结构化锚点增强版）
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
    list.reduce((sum, item) => sum + estimateMessageEquivalentChars(item), 0)

  if (measure(normalized) <= maxTotalChars || normalized.length <= 6) {
    return normalized
  }

  const systemMsg = normalized[0]?.role === 'system' ? normalized[0] : null
  const body = systemMsg ? normalized.slice(1) : normalized.slice()

  // 保留最近 6 条完整消息，优先压缩较早的 tool 回传正文
  const recentProtectCount = 6
  const compactedBody = body.map((msg, idx) => {
    if (idx < body.length - recentProtectCount && msg.role === 'tool') {
      const firstLine =
        typeof msg.content === 'string'
          ? msg.content.split(/\r?\n/)[0]?.slice(0, 260) || ''
          : ''
      return {
        ...msg,
        content: `[工具 ${msg.name || 'tool'} 输出已折叠] ${firstLine}`,
      }
    }
    return msg
  })

  const result = systemMsg ? [systemMsg, ...compactedBody] : compactedBody
  const dropped: CodeCompletionMessage[] = []
  const headIdx = systemMsg ? 1 : 0

  // 超限时按完整原子组（assistant tool_calls + 紧随连续 tool）整组剥离，保留末尾安全窗口并生成记忆锚点
  while (measure(result) > maxTotalChars && result.length - headIdx > recentProtectCount) {
    const groupLen = getLeadingAtomicGroupLength(result, headIdx)
    if (groupLen <= 0 || result.length - headIdx - groupLen < 1) {
      break
    }
    const removedGroup = result.splice(headIdx, groupLen)
    dropped.push(...removedGroup)
  }

  while (result[headIdx]?.role === 'tool' && result.length - headIdx > 1) {
    const orphanTool = result.splice(headIdx, 1)[0]
    if (orphanTool) dropped.push(orphanTool)
  }

  if (dropped.length > 0) {
    const anchorMsg: CodeCompletionMessage = {
      role: 'user',
      content: buildCompactionAnchor(dropped),
    }
    result.splice(headIdx, 0, anchorMsg)
  }

  return result
}

/**
 * 无模型调用时的确定性结构化会话摘要生成器（供离线回退与预览沙盒使用）
 */
export function buildDeterministicSessionDigest(
  messages: LocalAgentMessage[],
): string {
  const userPrompts: string[] = []
  const modifiedFiles = new Set<string>()
  const verifications: string[] = []

  for (const msg of messages) {
    if (msg.role === 'user') {
      const imgSuffix =
        msg.images && msg.images.length > 0
          ? ` [附图 ${msg.images.length} 张: ${msg.images.map((i) => i.name).join(', ')}]`
          : ''
      const combined = `${msg.content.replace(/\s+/g, ' ').trim()}${imgSuffix}`.trim()
      if (combined) {
        userPrompts.push(combined.slice(0, 140))
      }
    }
    for (const step of msg.toolSteps || []) {
      if (step.changedFilePath) modifiedFiles.add(step.changedFilePath)
      if (step.name === 'run_command' || step.name === 'diagnostics_gate') {
        verifications.push(`${step.title} (${step.status}): ${step.summary || ''}`)
      }
    }
  }

  const lastAssistant = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant' && m.content.trim())

  return [
    '### 会话上下文压缩摘要',
    `- **历史目标数**：共压缩 ${messages.length} 条消息`,
    userPrompts.length > 0
      ? `- **核心诉求**：${userPrompts.slice(0, 3).join('；')}`
      : '',
    modifiedFiles.size > 0
      ? `- **已修改文件**：${Array.from(modifiedFiles).join(', ')}`
      : '- **已修改文件**：暂无磁盘写入',
    verifications.length > 0
      ? `- **最近校验记录**：${verifications.slice(-2).join('；')}`
      : '',
    lastAssistant
      ? `- **最新进展结论**：${lastAssistant.content.replace(/\s+/g, ' ').trim().slice(0, 220)}`
      : '',
  ]
    .filter(Boolean)
    .join('\n')
}

/**
 * 主动触发的 /compact 会话历史结构化压缩（优先调用当前模型提炼，失败自动降级本地摘要）
 */
export async function compactSessionHistory(params: {
  sessionId: string
  messages: LocalAgentMessage[]
  provider?: ILlmProvider
  modelId?: string
  accountScope?: string
  sessionTitle?: string
  workspaceRoot?: string
  projectName?: string
  onCreditsUpdated?: LlmStreamCallbacks['onCreditsUpdated']
  onTelemetryEvent?: (record: TelemetryEventRecord) => void
}): Promise<LocalAgentMessage[]> {
  const { sessionId, messages, provider, modelId } = params
  if (messages.length <= 2) return messages

  const keepTailCount = Math.min(2, messages.length - 1)
  const headMessages = messages.slice(0, messages.length - keepTailCount)
  const tailMessages = messages.slice(-keepTailCount)

  let digestText = buildDeterministicSessionDigest(headMessages)

  if (provider && modelId) {
    try {
      const transcript = headMessages
        .map((m) => {
          const steps = (m.toolSteps || [])
            .map((s) => `[${s.name}:${s.status} ${s.changedFilePath || s.summary || ''}]`)
            .join(' ')
          const imgInfo =
            m.images && m.images.length > 0
              ? `[附图 ${m.images.length} 张: ${m.images.map((i) => i.name).join(', ')}]`
              : ''
          return `${m.role.toUpperCase()}: ${m.content.slice(0, 800)} ${imgInfo} ${steps}`.trim()
        })
        .join('\n\n')
        .slice(0, 18_000)

      const compactReqId = `cg_cmp_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
      const compactIdSuffix = compactReqId.slice(3)
      const res = await runTrackedStreamCompletion({
        provider,
        request: {
          model: modelId,
          clientRequestId: compactReqId,
          sessionId:
            /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
              sessionId,
            )
              ? sessionId
              : undefined,
          maxTokens: 600,
          messages: [
            {
              role: 'system',
              content:
                '请将以下编码会话提炼为 300 字以内的中文结构化工作记忆摘要，必须保留：1) 用户核心目标与约束；2) 已修改文件路径与关键改动；3) 已通过/未通过的校验结果与遗留待办。不要输出客套话。',
            },
            { role: 'user', content: transcript },
          ],
        },
        callbacks: {
          onCreditsUpdated: params.onCreditsUpdated,
        },
        abortSignal: new AbortController().signal,
        telemetry: {
          id: `tel_${compactIdSuffix}`,
          accountScope: params.accountScope,
          sessionId,
          sessionTitle: params.sessionTitle || '会话压缩',
          workspaceRoot: params.workspaceRoot || '',
          projectName: params.projectName || '未归属项目',
          turnId: `turn_${compactIdSuffix}`,
          stepIndex: 1,
          onTelemetryEvent: params.onTelemetryEvent,
        },
      })
      if (res.answer.trim().length >= 30) {
        digestText = `### 会话上下文压缩摘要\n\n${res.answer.trim()}`
      }
    } catch {
      // 模型压缩失败时无感回退至本地确定性结构化摘要
    }
  }

  const digestMessage: LocalAgentMessage = {
    id: `msg_cmp_${crypto.randomUUID().slice(0, 10)}`,
    turnId: `turn_cmp_${crypto.randomUUID().slice(0, 8)}`,
    role: 'assistant',
    content: digestText,
    compactedDigest: true,
    timestamp: Date.now(),
    status: 'done',
  }

  return [digestMessage, ...tailMessages]
}
