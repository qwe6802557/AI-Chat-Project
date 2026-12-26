import crypto from 'node:crypto'
import type { CodeCompletionMessage } from '@erj/shared'
import type {
  LocalAgentMessage,
  ProposedExecutionPlan,
  TelemetryEventRecord,
} from '../../ipc/protocol'
import type { ILlmProvider, LlmStreamCallbacks } from '../llm/provider.interface'
import { runTrackedStreamCompletion } from './llm-telemetry'

const DEFAULT_MAX_HISTORY_CHARS = 120_000
export const MAX_SINGLE_TOOL_MESSAGE_CHARS = 16_000
/** 触发工具大输出溢写落盘（Spill-to-Disk）的字符阈值 */
export const TOOL_OUTPUT_SPILL_THRESHOLD_CHARS = 14_000
/** 单张图片在上下文窗口字符估算中的等效权重，防止 Base64 字符串触发历史误裁剪 */
const IMAGE_PART_EQUIVALENT_CHARS = 4_000
/** 中英代码混合场景下字符与 Token 的经验折算比 */
export const CHARS_PER_TOKEN_ESTIMATE = 3.5

const DEFAULT_MAX_CONTEXT_TOKENS = 128_000
const MIN_CONTEXT_TOKENS = 8_000
const MAX_CONTEXT_TOKENS = 1_000_000
const DEFAULT_HYSTERESIS_TRIGGER_RATIO = 0.78
const DEFAULT_HYSTERESIS_TARGET_RATIO = 0.45
const DEFAULT_AUTO_COMPACT_RATIO = 0.85

/** 优先清理的可随时重拉只读工具集合（Tier 1） */
const TIER1_REFETCHABLE_TOOLS = new Set([
  'read_file',
  'list_dir',
  'grep_search',
  'git_inspect',
  'search_knowledge_base',
  'read_knowledge_chunk_context',
  'read_attachment_file',
  'discover_mcp_tools',
])

/** 需尽量延后清理的高保护工具集合（Tier 3） */
const TIER3_PROTECTED_TOOLS = new Set(['diagnostics_gate', 'load_skill'])

const ERROR_SIGNAL_RE =
  /(?:工具执行失败|未通过|退出码\s*[1-9]\d*|exit\s*code\s*[1-9]\d*|\bFAIL\b|\bERROR\b|Error:|TypeError:|SyntaxError:|TS\d{4}:|Traceback \(most recent call last\)|AssertionError)/i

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
export function estimateMessageEquivalentChars(msg: CodeCompletionMessage): number {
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
 * 估算消息列表的等效 Token 总量
 */
export function estimateMessagesTokens(messages: CodeCompletionMessage[]): number {
  const totalChars = messages.reduce((sum, item) => sum + estimateMessageEquivalentChars(item), 0)
  return Math.ceil(totalChars / CHARS_PER_TOKEN_ESTIMATE)
}

/**
 * 在换行边界附近安全截取前缀，避免将关键行从中间劈断
 */
function sliceHeadAtLineBoundary(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  const raw = text.slice(0, maxChars)
  const lastNewline = raw.lastIndexOf('\n')
  if (lastNewline >= Math.floor(maxChars * 0.65)) {
    return raw.slice(0, lastNewline)
  }
  return raw
}

/**
 * 在换行边界附近安全截取后缀，完整保留末尾编译器/测试报错摘要
 */
function sliceTailAtLineBoundary(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  const start = text.length - maxChars
  const raw = text.slice(start)
  const firstNewline = raw.indexOf('\n')
  if (firstNewline !== -1 && firstNewline <= Math.floor(maxChars * 0.35)) {
    return raw.slice(firstNewline + 1)
  }
  return raw
}

/**
 * 头尾保真截断工具超长输出（头部 35% + 尾部 60%），并在中间插入省略行数与溢写回查句柄
 */
export function formatToolOutputWithHeadTail(
  content: string,
  options?: {
    maxChars?: number
    spillFileName?: string
    totalLines?: number
  },
): { content: string; truncated: boolean } {
  const maxChars = Math.max(600, options?.maxChars ?? MAX_SINGLE_TOOL_MESSAGE_CHARS)
  if (content.length <= maxChars) {
    return { content, truncated: false }
  }

  const headBudget = Math.floor(maxChars * 0.35)
  const tailBudget = Math.floor(maxChars * 0.6)
  const head = sliceHeadAtLineBoundary(content, headBudget)
  const tail = sliceTailAtLineBoundary(content, tailBudget)
  const omittedChars = Math.max(0, content.length - head.length - tail.length)
  const middleChunk = content.slice(head.length, Math.max(head.length, content.length - tail.length))
  const omittedLines = middleChunk ? middleChunk.split(/\r?\n/).length : 0
  const totalLines = options?.totalLines ?? content.split(/\r?\n/).length

  const spillHint = options?.spillFileName
    ? `完整输出（共 ${totalLines} 行）已溢写至 fileId="spill:${options.spillFileName}"，如需查看中间片段请调用 read_attachment_file(fileId="spill:${options.spillFileName}", startLine=..., endLine=...) 或传 query 关键词检索。`
    : `完整输出共 ${totalLines} 行，已自动保留头部上下文与尾部报错摘要。`

  const marker = `\n\n... [中间省略约 ${omittedLines} 行 / ${omittedChars} 字符；${spillHint}] ...\n\n`
  return {
    content: `${head}${marker}${tail}`,
    truncated: true,
  }
}

/**
 * 判定工具回传消息的微清理优先级（Tier 1 最先清理，Tier 3 高保护最后清理）
 */
export function classifyToolClearingTier(msg: CodeCompletionMessage): 1 | 2 | 3 {
  if (msg.role !== 'tool') return 3
  const name = msg.name || ''
  const text = typeof msg.content === 'string' ? msg.content : ''
  if (TIER3_PROTECTED_TOOLS.has(name) || ERROR_SIGNAL_RE.test(text)) {
    return 3
  }
  if (TIER1_REFETCHABLE_TOOLS.has(name)) {
    return 1
  }
  return 2
}

/**
 * 将较早的 tool 回传折叠为带首行与尾行（若含错误）的紧凑存根
 */
function foldToolMessageToStub(msg: CodeCompletionMessage): CodeCompletionMessage {
  const raw = typeof msg.content === 'string' ? msg.content : ''
  if (raw.startsWith('[工具 ') && raw.includes(' 输出已折叠]')) {
    return msg
  }
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  const firstLine = (lines[0] || '').slice(0, 220)
  const spillMatch = raw.match(/fileId="(spill:[^"]+)"/)
  const spillSuffix = spillMatch ? ` · 完整日志 ${spillMatch[1]}` : ''

  if (classifyToolClearingTier(msg) === 3 && lines.length > 1) {
    const tailPreview = lines.slice(-3).join(' | ').slice(0, 260)
    return {
      ...msg,
      content: `[工具 ${msg.name || 'tool'} 输出已折叠] ${firstLine} ... 尾部关键信息: ${tailPreview}${spillSuffix}`,
    }
  }
  return {
    ...msg,
    content: `[工具 ${msg.name || 'tool'} 输出已折叠] ${firstLine}${spillSuffix}`,
  }
}

/**
 * 从即将裁剪的早期消息中提炼结构化工作记忆锚点，防止多轮编码后丢失早期约束与改动清单
 */
function buildCompactionAnchor(droppedMessages: CodeCompletionMessage[]): string {
  const userGoals: string[] = []
  const toolActions: string[] = []
  const errorSignals: string[] = []

  for (const msg of droppedMessages) {
    if (msg.role === 'user') {
      const clean = extractMessageTextSummary(msg.content).replace(/\s+/g, ' ').trim()
      if (clean && !clean.startsWith('[会话工作记忆锚点') && userGoals.length < 4) {
        userGoals.push(clean.slice(0, 160))
      }
    } else if (msg.role === 'tool' && msg.name) {
      const text = typeof msg.content === 'string' ? msg.content : ''
      const firstLine = text.split(/\r?\n/)[0]?.trim().slice(0, 110) || ''
      if (toolActions.length < 10) {
        toolActions.push(`${msg.name}: ${firstLine}`)
      }
      if (ERROR_SIGNAL_RE.test(text) && errorSignals.length < 4) {
        const tailLines = text
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(-2)
          .join(' | ')
          .slice(0, 180)
        errorSignals.push(`${msg.name}: ${tailLines || firstLine}`)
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
  if (errorSignals.length > 0) {
    lines.push(`- 关键报错与诊断记录：\n  - ${errorSignals.join('\n  - ')}`)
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
 * 从消息体尾部按完整原子组切分最近 N 组消息，保证 tool_calls 与 tool 成对保留无孤儿消息
 */
function sliceTrailingAtomicGroups(
  body: CodeCompletionMessage[],
  keepGroupCount: number,
): CodeCompletionMessage[] {
  if (body.length === 0 || keepGroupCount <= 0) return []
  const groups: CodeCompletionMessage[][] = []
  let idx = 0
  while (idx < body.length) {
    const len = getLeadingAtomicGroupLength(body, idx)
    if (len <= 0) break
    groups.push(body.slice(idx, idx + len))
    idx += len
  }
  const kept = groups.slice(-keepGroupCount).flat()
  while (kept[0]?.role === 'tool') {
    kept.shift()
  }
  return kept
}

/**
 * 轻量上下文压缩器（头尾保真 + 工具分层清理 + 原子组锚点增强版）
 * 防止多步工具输出无限膨胀导致超长上下文跳档计费或触发模型上下文上限
 */
export function compactConversationMessages(
  messages: CodeCompletionMessage[],
  maxTotalChars = DEFAULT_MAX_HISTORY_CHARS,
  options?: {
    recentProtectCount?: number
  },
): CodeCompletionMessage[] {
  const recentProtectCount = Math.max(2, options?.recentProtectCount ?? 6)
  const normalized = messages.map((msg) => {
    if (
      msg.role === 'tool' &&
      typeof msg.content === 'string' &&
      msg.content.length > MAX_SINGLE_TOOL_MESSAGE_CHARS
    ) {
      return {
        ...msg,
        content: formatToolOutputWithHeadTail(msg.content, {
          maxChars: MAX_SINGLE_TOOL_MESSAGE_CHARS,
        }).content,
      }
    }
    return msg
  })

  const measure = (list: CodeCompletionMessage[]) =>
    list.reduce((sum, item) => sum + estimateMessageEquivalentChars(item), 0)

  if (measure(normalized) <= maxTotalChars || normalized.length <= recentProtectCount) {
    return normalized
  }

  const systemMsg = normalized[0]?.role === 'system' ? normalized[0] : null
  const body = systemMsg ? normalized.slice(1) : normalized.slice()
  const mutableEndIdx = Math.max(0, body.length - recentProtectCount)

  // 按 Tier 1（可重拉只读）-> Tier 2（普通写入/成功命令）-> Tier 3（报错栈与技能指南）逐层微清扫
  const workingBody = body.slice()
  for (const tier of [1, 2, 3] as const) {
    const currentTotal =
      (systemMsg ? estimateMessageEquivalentChars(systemMsg) : 0) + measure(workingBody)
    if (currentTotal <= maxTotalChars) break
    for (let idx = 0; idx < mutableEndIdx; idx += 1) {
      const msg = workingBody[idx]
      if (msg?.role === 'tool' && classifyToolClearingTier(msg) === tier) {
        workingBody[idx] = foldToolMessageToStub(msg)
      }
    }
  }

  const result = systemMsg ? [systemMsg, ...workingBody] : workingBody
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

export interface HysteresisCompactionResult {
  messages: CodeCompletionMessage[]
  compacted: boolean
  needsAutoCompact: boolean
  estimatedTokens: number
  occupancyRatio: number
  estimatedSavedChars: number
  /** 建议注入第 3 个显式 Prompt Cache 断点的稳定前缀末尾下标 */
  stablePrefixEndIndex?: number
}

/**
 * 模型感知的滞回批量上下文压缩器（Prefix Cache Pinning）
 * - 水位低于触发阈值（默认 78%）时严格冻结前缀 100% 不改写历史消息，最大化 KV/Prompt Cache 命中率
 * - 触发阈值时一次性批压缩至目标低水位（默认 45%）并冻结新基线；若逼近 85% 上限则通知引擎执行 LLM 重构级自动压缩
 */
export class HysteresisContextCompactor {
  readonly maxContextTokens: number
  readonly triggerRatio: number
  readonly targetRatio: number
  readonly autoCompactRatio: number
  readonly recentProtectCount: number

  private pinnedPrefix: CodeCompletionMessage[] | null = null
  private pinnedSourceCount = 0
  private lastObservedSourceLen = 0
  private lastObservedPromptTokens: number | null = null

  constructor(options?: {
    maxContextTokens?: number
    triggerRatio?: number
    targetRatio?: number
    autoCompactRatio?: number
    recentProtectCount?: number
  }) {
    const rawMax = options?.maxContextTokens ?? DEFAULT_MAX_CONTEXT_TOKENS
    this.maxContextTokens = Math.min(
      MAX_CONTEXT_TOKENS,
      Math.max(MIN_CONTEXT_TOKENS, Math.round(rawMax || DEFAULT_MAX_CONTEXT_TOKENS)),
    )
    this.triggerRatio = options?.triggerRatio ?? DEFAULT_HYSTERESIS_TRIGGER_RATIO
    this.targetRatio = options?.targetRatio ?? DEFAULT_HYSTERESIS_TARGET_RATIO
    this.autoCompactRatio = options?.autoCompactRatio ?? DEFAULT_AUTO_COMPACT_RATIO
    this.recentProtectCount = Math.max(2, options?.recentProtectCount ?? 6)
  }

  /**
   * 登记上一步由上游模型返回的真实 promptTokens，用于下一步精准窗口占用估算
   */
  recordObservedPromptTokens(sourceLenAtStep: number, promptTokens: number | null | undefined): void {
    if (typeof promptTokens === 'number' && promptTokens > 0) {
      this.lastObservedSourceLen = sourceLenAtStep
      this.lastObservedPromptTokens = promptTokens
    }
  }

  /**
   * 准备本步发往上游模型的消息队列（未超水位原样直通保活前缀缓存，超水位批量降至目标水位）
   */
  prepareMessages(sourceMessages: CodeCompletionMessage[]): HysteresisCompactionResult {
    const effective =
      this.pinnedPrefix && this.pinnedSourceCount <= sourceMessages.length
        ? [...this.pinnedPrefix, ...sourceMessages.slice(this.pinnedSourceCount)]
        : sourceMessages

    let estimatedTokens: number
    if (
      this.lastObservedPromptTokens !== null &&
      this.lastObservedSourceLen > 0 &&
      this.lastObservedSourceLen <= sourceMessages.length
    ) {
      const deltaMessages = sourceMessages.slice(this.lastObservedSourceLen)
      estimatedTokens = this.lastObservedPromptTokens + estimateMessagesTokens(deltaMessages)
    } else {
      estimatedTokens = estimateMessagesTokens(effective)
    }

    const occupancyRatio = estimatedTokens / this.maxContextTokens
    const triggerTokens = Math.floor(this.maxContextTokens * this.triggerRatio)
    const resolveStablePrefixEndIndex = (list: CodeCompletionMessage[]): number | undefined => {
      if (this.pinnedPrefix && this.pinnedPrefix.length >= 2 && this.pinnedPrefix.length < list.length) {
        return this.pinnedPrefix.length - 1
      }
      return list.length >= 3 ? list.length - 2 : undefined
    }

    if (estimatedTokens < triggerTokens) {
      return {
        messages: effective,
        compacted: false,
        needsAutoCompact: false,
        estimatedTokens,
        occupancyRatio,
        estimatedSavedChars: 0,
        stablePrefixEndIndex: resolveStablePrefixEndIndex(effective),
      }
    }

    // 消息条数较少但实测/估算已逼近 85% 危险水位（如超大文件或重型工具输出）时，仍须触发 LLM 自动压缩
    if (effective.length <= this.recentProtectCount) {
      return {
        messages: effective,
        compacted: false,
        needsAutoCompact: occupancyRatio >= this.autoCompactRatio && effective.length >= 4,
        estimatedTokens,
        occupancyRatio,
        estimatedSavedChars: 0,
        stablePrefixEndIndex: resolveStablePrefixEndIndex(effective),
      }
    }

    const beforeChars = effective.reduce((s, m) => s + estimateMessageEquivalentChars(m), 0)
    const targetChars = Math.max(
      12_000,
      Math.floor(this.maxContextTokens * this.targetRatio * CHARS_PER_TOKEN_ESTIMATE),
    )
    const compacted = compactConversationMessages(effective, targetChars, {
      recentProtectCount: this.recentProtectCount,
    })
    const afterChars = compacted.reduce((s, m) => s + estimateMessageEquivalentChars(m), 0)
    const postTokens = Math.ceil(afterChars / CHARS_PER_TOKEN_ESTIMATE)
    const postRatio = postTokens / this.maxContextTokens

    this.pinnedPrefix = compacted
    this.pinnedSourceCount = sourceMessages.length
    this.lastObservedPromptTokens = null
    this.lastObservedSourceLen = 0

    const needsAutoCompact =
      occupancyRatio >= this.autoCompactRatio || postRatio >= this.triggerRatio

    return {
      messages: compacted,
      compacted: true,
      needsAutoCompact,
      estimatedTokens: postTokens,
      occupancyRatio: postRatio,
      estimatedSavedChars: Math.max(0, beforeChars - afterChars),
      stablePrefixEndIndex: compacted.length >= 3 ? compacted.length - 2 : undefined,
    }
  }

  /**
   * 写入 LLM 重构级 Auto-Compact 摘要并冻结为全新前缀基线（保留尾部完整原子消息组）
   */
  applyAutoCompactDigest(
    sourceMessages: CodeCompletionMessage[],
    digestText: string,
    keepTailGroups = 1,
  ): CodeCompletionMessage[] {
    const systemMsg = sourceMessages[0]?.role === 'system' ? sourceMessages[0] : null
    const body = systemMsg ? sourceMessages.slice(1) : sourceMessages.slice()
    const tail = sliceTrailingAtomicGroups(body, keepTailGroups)
    const rebuilt: CodeCompletionMessage[] = [
      ...(systemMsg ? [systemMsg] : []),
      { role: 'user', content: digestText },
      ...tail,
    ]
    this.pinnedPrefix = rebuilt
    this.pinnedSourceCount = sourceMessages.length
    this.lastObservedPromptTokens = null
    this.lastObservedSourceLen = 0
    return rebuilt
  }
}

/**
 * 构建压缩后状态恢复锚点（重注入活跃架构蓝图、工程规则与近期修改文件清单）
 */
export function buildPostCompactRestorationBlock(params?: {
  focus?: string
  activePlan?: ProposedExecutionPlan
  activeRules?: Array<{ title: string; relativePath: string }>
  editedFiles?: string[]
  editedFileSnippets?: Array<{ relativePath: string; preview: string }>
}): string {
  if (!params) return ''
  const lines: string[] = []
  if (params.focus?.trim()) {
    lines.push(`- **用户指定保留焦点**：${params.focus.trim()}`)
  }
  if (params.activePlan) {
    lines.push(`- **活跃实施蓝图（${params.activePlan.status}）**：${params.activePlan.summary}`)
    if (params.activePlan.targetFiles.length > 0) {
      lines.push(`  - 涉及文件：${params.activePlan.targetFiles.join(', ')}`)
    }
    if (params.activePlan.steps.length > 0) {
      lines.push(
        `  - 步骤清单：\n${params.activePlan.steps.map((s, i) => `    ${i + 1}. ${s}`).join('\n')}`,
      )
    }
    if (params.activePlan.verificationCommand) {
      lines.push(`  - 验证命令：\`${params.activePlan.verificationCommand}\``)
    }
  }
  if (params.activeRules && params.activeRules.length > 0) {
    lines.push(
      `- **生效工程规则**：${params.activeRules.map((r) => `${r.title} (${r.relativePath})`).join('、')}`,
    )
  }
  if (params.editedFiles && params.editedFiles.length > 0) {
    lines.push(`- **近期修改关键文件**：${params.editedFiles.slice(-6).join(', ')}`)
  }
  if (params.editedFileSnippets && params.editedFileSnippets.length > 0) {
    for (const item of params.editedFileSnippets.slice(0, 3)) {
      lines.push(`\n#### 已修改文件快照：\`${item.relativePath}\`\n\`\`\`\n${item.preview}\n\`\`\``)
    }
  }
  if (lines.length === 0) return ''
  return `\n\n### 压缩后状态恢复锚点\n${lines.join('\n')}`
}

/**
 * 无模型调用时的确定性结构化会话摘要生成器（供离线回退、自动压缩兜底与预览沙盒使用）
 */
export function buildDeterministicSessionDigest(
  messages: LocalAgentMessage[],
  options?: {
    focus?: string
    activePlan?: ProposedExecutionPlan
    activeRules?: Array<{ title: string; relativePath: string }>
    editedFiles?: string[]
  },
): string {
  const userPrompts: string[] = []
  const modifiedFiles = new Set<string>(options?.editedFiles || [])
  const verifications: string[] = []
  const errorRecords: string[] = []

  for (const msg of messages) {
    if (msg.role === 'user') {
      const imgSuffix =
        msg.images && msg.images.length > 0
          ? ` [附图 ${msg.images.length} 张: ${msg.images.map((i) => i.name).join(', ')}]`
          : ''
      const combined = `${msg.content.replace(/\s+/g, ' ').trim()}${imgSuffix}`.trim()
      if (combined) {
        userPrompts.push(combined.slice(0, 180))
      }
    }
    for (const step of msg.toolSteps || []) {
      if (step.changedFilePath) modifiedFiles.add(step.changedFilePath)
      if (step.name === 'run_command' || step.name === 'diagnostics_gate') {
        verifications.push(`${step.title} (${step.status}): ${step.summary || ''}`)
      }
      if (step.status === 'error' && (step.error || step.summary)) {
        errorRecords.push(`${step.name}: ${(step.error || step.summary || '').slice(0, 140)}`)
      }
    }
  }

  const lastAssistant = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant' && m.content.trim())

  const restorationBlock = buildPostCompactRestorationBlock({
    focus: options?.focus,
    activePlan: options?.activePlan,
    activeRules: options?.activeRules,
    editedFiles: Array.from(modifiedFiles),
  })

  return [
    '### 会话上下文压缩摘要',
    `- **历史目标数**：共压缩 ${messages.length} 条消息`,
    options?.focus?.trim() ? `- **指定聚焦保留**：${options.focus.trim()}` : '',
    userPrompts.length > 0
      ? `- **核心诉求**：${userPrompts.slice(0, 4).join('；')}`
      : '',
    modifiedFiles.size > 0
      ? `- **已修改文件**：${Array.from(modifiedFiles).join(', ')}`
      : '- **已修改文件**：暂无磁盘写入',
    verifications.length > 0
      ? `- **最近校验记录**：${verifications.slice(-3).join('；')}`
      : '',
    errorRecords.length > 0
      ? `- **关键报错与排障线索**：${errorRecords.slice(-3).join('；')}`
      : '',
    lastAssistant
      ? `- **最新进展结论**：${lastAssistant.content.replace(/\s+/g, ' ').trim().slice(0, 320)}`
      : '',
  ]
    .filter(Boolean)
    .join('\n')
    .concat(restorationBlock)
}

const RECONSTRUCTION_COMPACT_SYSTEM_PROMPT = [
  '你是编码智能体的上下文重构专家。请将给定会话提炼为高保真中文工程交接记忆，使智能体压缩后无需重新排查即可无缝续工。',
  '请严格按以下 Markdown 结构输出（无内容的分节可写“暂无”，严禁客套话与臆造信息）：',
  '1. **核心目标与硬性约束**：用户的原始需求、明确边界与禁止事项。',
  '2. **关键架构与技术决策**：已敲定的实现路线、数据结构与权衡依据。',
  '3. **已修改文件与关键符号**：精确列出相对路径、核心改动函数/类及增删要点。',
  '4. **已定位问题与验证结论**：报错根因、已通过/失败的命令与静态检查结果。',
  '5. **未解决风险与遗留待办**：尚未完成的步骤、待确认细节与潜在坑点。',
  '6. **关键命令与环境备忘**：构建、测试、端口、路径或特殊参数。',
  '7. **直接可执行的下一步行动**：压缩后立即承接的具体动作。',
  '如用户指定了【压缩聚焦重点】，必须额外增加 **专项聚焦保留** 分节并完整保留相关细节。',
].join('\n')

function sliceTranscriptSnippet(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  const head = Math.floor(maxChars * 0.55)
  const tail = Math.floor(maxChars * 0.4)
  return `${text.slice(0, head)}\n...[省略 ${text.length - head - tail} 字符]...\n${text.slice(-tail)}`
}

/**
 * 主动触发的 /compact [<focus>] 会话历史重构级压缩（优先调用当前模型提炼，失败自动降级本地摘要）
 */
export async function compactSessionHistory(params: {
  sessionId: string
  messages: LocalAgentMessage[]
  provider?: ILlmProvider
  modelId?: string
  focus?: string
  reason?: 'manual' | 'auto'
  backupFileName?: string
  activePlan?: ProposedExecutionPlan
  activeRules?: Array<{ title: string; relativePath: string }>
  editedFiles?: string[]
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
  const cleanFocus = params.focus?.trim() || undefined

  const discoveredModifiedFiles = new Set<string>(params.editedFiles || [])
  let latestActivePlan = params.activePlan
  for (const msg of headMessages) {
    if (msg.proposedPlan && msg.proposedPlan.status !== 'completed') {
      latestActivePlan = msg.proposedPlan
    }
    for (const step of msg.toolSteps || []) {
      if (step.changedFilePath) discoveredModifiedFiles.add(step.changedFilePath)
    }
  }
  const restoredFiles = Array.from(discoveredModifiedFiles).slice(-6)

  let digestText = buildDeterministicSessionDigest(headMessages, {
    focus: cleanFocus,
    activePlan: latestActivePlan,
    activeRules: params.activeRules,
    editedFiles: restoredFiles,
  })

  if (provider && modelId) {
    try {
      const transcript = headMessages
        .map((m) => {
          const steps = (m.toolSteps || [])
            .map((s) => {
              const target = s.changedFilePath || s.summary || ''
              const errNote = s.status === 'error' && s.error ? ` ERR:${s.error.slice(0, 140)}` : ''
              return `[${s.name}:${s.status} ${target}${errNote}]`
            })
            .join(' ')
          const imgInfo =
            m.images && m.images.length > 0
              ? `[附图 ${m.images.length} 张: ${m.images.map((i) => i.name).join(', ')}]`
              : ''
          const body = sliceTranscriptSnippet(m.content, 2_400)
          return `${m.role.toUpperCase()}: ${body} ${imgInfo} ${steps}`.trim()
        })
        .join('\n\n')
        .slice(0, 48_000)

      const focusPrompt = cleanFocus
        ? `\n\n【压缩聚焦重点（必须高保真保留）】：${cleanFocus}`
        : ''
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
          maxTokens: 2_400,
          messages: [
            {
              role: 'system',
              content: RECONSTRUCTION_COMPACT_SYSTEM_PROMPT,
            },
            { role: 'user', content: `${transcript}${focusPrompt}` },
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
        const restorationBlock = buildPostCompactRestorationBlock({
          focus: cleanFocus,
          activePlan: latestActivePlan,
          activeRules: params.activeRules,
          editedFiles: restoredFiles,
        })
        digestText = `### 会话上下文压缩摘要\n\n${res.answer.trim()}${restorationBlock}`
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
    compactedMeta: {
      reason: params.reason ?? 'manual',
      ...(cleanFocus ? { focus: cleanFocus } : {}),
      compressedMessageCount: headMessages.length,
      ...(params.backupFileName ? { backupFileName: params.backupFileName } : {}),
      ...(restoredFiles.length > 0 ? { restoredFiles } : {}),
      ...(latestActivePlan ? { restoredPlanSummary: latestActivePlan.summary } : {}),
    },
    timestamp: Date.now(),
    status: 'done',
  }

  return [digestMessage, ...tailMessages]
}

/**
 * ReAct 运行循环内触发的 85% 自动重构级压缩：将中间消息流提炼为结构化交接摘要并重注入工作锚点
 */
export async function buildAutoCompactDigestForLoop(params: {
  sessionId: string
  turnId: string
  stepIndex: number
  llmMessages: CodeCompletionMessage[]
  provider: ILlmProvider
  modelId: string
  abortSignal: AbortSignal
  activePlan?: ProposedExecutionPlan
  activeRules?: Array<{ title: string; relativePath: string }>
  editedFiles?: string[]
  editedFileSnippets?: Array<{ relativePath: string; preview: string }>
  accountScope?: string
  sessionTitle?: string
  workspaceRoot?: string
  projectName?: string
  onCreditsUpdated?: LlmStreamCallbacks['onCreditsUpdated']
  onTelemetryEvent?: (record: TelemetryEventRecord) => void
}): Promise<string> {
  const body =
    params.llmMessages[0]?.role === 'system'
      ? params.llmMessages.slice(1)
      : params.llmMessages.slice()

  const fallbackAnchor = buildCompactionAnchor(body)
  const restorationBlock = buildPostCompactRestorationBlock({
    activePlan: params.activePlan,
    activeRules: params.activeRules,
    editedFiles: params.editedFiles,
    editedFileSnippets: params.editedFileSnippets,
  })

  const transcript = body
    .map((m) => {
      const text = sliceTranscriptSnippet(extractMessageTextSummary(m.content), 1_800)
      const roleTag = m.role === 'tool' ? `TOOL(${m.name || 'tool'})` : m.role.toUpperCase()
      return `${roleTag}: ${text}`
    })
    .join('\n\n')
    .slice(0, 36_000)

  try {
    const reqId = `cg_acmp_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`
    const res = await runTrackedStreamCompletion({
      provider: params.provider,
      request: {
        model: params.modelId,
        clientRequestId: reqId,
        sessionId:
          /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
            params.sessionId,
          )
            ? params.sessionId
            : undefined,
        maxTokens: 2_000,
        messages: [
          {
            role: 'system',
            content: RECONSTRUCTION_COMPACT_SYSTEM_PROMPT,
          },
          { role: 'user', content: transcript },
        ],
      },
      callbacks: {
        onCreditsUpdated: params.onCreditsUpdated,
      },
      abortSignal: params.abortSignal,
      telemetry: {
        id: `tel_${reqId.slice(3)}`,
        accountScope: params.accountScope,
        sessionId: params.sessionId,
        sessionTitle: params.sessionTitle || '自动上下文压缩',
        workspaceRoot: params.workspaceRoot || '',
        projectName: params.projectName || '未归属项目',
        turnId: params.turnId,
        stepIndex: params.stepIndex,
        onTelemetryEvent: params.onTelemetryEvent,
      },
    })
    if (res.answer.trim().length >= 30) {
      return `[自动上下文压缩交接摘要（已释放上下文窗口，请直接基于下列状态继续执行）]\n\n${res.answer.trim()}${restorationBlock}`
    }
  } catch {
    // 自动压缩 LLM 提炼异常时平滑降级为本地结构化锚点 + 状态恢复块
  }

  return `${fallbackAnchor}${restorationBlock}`
}
