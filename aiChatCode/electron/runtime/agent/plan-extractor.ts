import type { ProposedExecutionPlan } from '../../ipc/protocol'

export interface ExtractedPlanResult {
  plan: ProposedExecutionPlan | null
  cleanedContent: string
}

const ERJ_PLAN_FENCE_RE = /```erj-plan\s*([\s\S]*?)```/i
const CODE_FENCE_RE = /```[\s\S]*?```/g
const ORDERED_OR_TASK_STEP_RE = /^\s*(?:\d+[.)]|[-*+]\s*\[[\sxX]?\])\s+(.+)$/
const UNORDERED_STEP_RE = /^\s*[-*+]\s+(.+)$/
const FILE_PATH_BACKTICK_RE = /`([a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.[\]-]+)+\.[a-zA-Z0-9]{1,8})`/g
const PLAN_HEADING_RE = /(?:^|\n)#+\s*.*(?:方案|计划|步骤|蓝图|plan)/i
const ACTION_INTENT_RE =
  /(?:修改|重构|修复|新增|调整|优化|补齐|升级|删除|实现|update|fix|refactor|add|implement)/i
const VERIFY_LINE_RE = /(?:验证|测试|校验|verify|test|check)/i
const VERIFY_COMMAND_RE =
  /`((?:npm|pnpm|yarn|npx)\s+(?:run\s+)?(?:type-check|lint|test|build|vitest)[^`]*)`/i

function stripCodeFences(markdown: string): string {
  return markdown.replace(CODE_FENCE_RE, '')
}

function extractMarkdownVerificationCommand(text: string): string | undefined {
  for (const line of text.split(/\r?\n/)) {
    if (!VERIFY_LINE_RE.test(line)) continue
    const match = line.match(VERIFY_COMMAND_RE)
    if (match?.[1]?.trim()) {
      return match[1].trim().slice(0, 200)
    }
  }
  return undefined
}

function normalizeStringList(raw: unknown, maxCount: number): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const clean = item.trim()
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    result.push(clean)
    if (result.length >= maxCount) break
  }
  return result
}

function extractFallbackSummary(text: string): string {
  const lines = text.split(/\r?\n/).map((line) => line.trim())
  const heading = lines.find((line) => /^#+\s+\S/.test(line))
  if (heading) {
    const cleanHeading = heading.replace(/^#+\s*/, '').replace(/\*\*/g, '').replace(/`/g, '').trim()
    if (cleanHeading.length >= 2) {
      return cleanHeading.length > 120 ? `${cleanHeading.slice(0, 120)}...` : cleanHeading
    }
  }
  const prose = lines.find(
    (line) =>
      line.length >= 4 &&
      !line.startsWith('```') &&
      !ORDERED_OR_TASK_STEP_RE.test(line) &&
      !UNORDERED_STEP_RE.test(line),
  )
  const first = (prose || '架构与实施蓝图').replace(/\*\*/g, '').replace(/`/g, '').trim()
  return first.length > 120 ? `${first.slice(0, 120)}...` : first
}

/**
 * 从 Plan 模式输出中提取结构化实施蓝图
 * 优先解析 ```erj-plan JSON 围栏并清理正文；缺失时平滑回退至 Markdown 有序步骤与路径提取
 */
export function extractProposedPlan(rawContent: string): ExtractedPlanResult {
  const trimmed = rawContent.trim()
  if (!trimmed) {
    return { plan: null, cleanedContent: rawContent }
  }

  const fenceMatch = trimmed.match(ERJ_PLAN_FENCE_RE)
  if (fenceMatch) {
    try {
      const parsed = JSON.parse(fenceMatch[1].trim()) as Record<string, unknown>
      const steps = normalizeStringList(parsed.steps, 10)
      if (steps.length > 0) {
        const targetFiles = normalizeStringList(parsed.targetFiles, 12)
        const summary =
          typeof parsed.summary === 'string' && parsed.summary.trim()
            ? parsed.summary.trim().slice(0, 160)
            : extractFallbackSummary(trimmed.replace(ERJ_PLAN_FENCE_RE, ''))
        const verificationCommand =
          typeof parsed.verificationCommand === 'string' &&
          parsed.verificationCommand.trim()
            ? parsed.verificationCommand.trim().slice(0, 200)
            : undefined

        const cleanedContent = trimmed
          .replace(ERJ_PLAN_FENCE_RE, '')
          .replace(/\n{3,}/g, '\n\n')
          .trim()

        return {
          plan: {
            summary,
            targetFiles,
            steps,
            verificationCommand,
            status: 'pending',
          },
          cleanedContent: cleanedContent || summary,
        }
      }
    } catch {
      // JSON 解析失败时继续降级提取 Markdown 列表
    }
  }

  // 降级模式先剥离普通代码围栏，防止 diff 内容中的 - / + 行误判为实施步骤
  const proseOnly = stripCodeFences(trimmed)
  const steps: string[] = []
  let hasExplicitStepMarker = false
  for (const line of proseOnly.split(/\r?\n/)) {
    const orderedMatch = line.match(ORDERED_OR_TASK_STEP_RE)
    const unorderedMatch = orderedMatch ? null : line.match(UNORDERED_STEP_RE)
    const matched = orderedMatch || unorderedMatch
    if (!matched?.[1]) continue
    const stepText = matched[1].replace(/\*\*/g, '').replace(/`/g, '').trim()
    if (stepText.length < 4 || /^[-*_]{2,}$/.test(stepText)) continue
    if (orderedMatch) hasExplicitStepMarker = true
    steps.push(stepText.slice(0, 160))
    if (steps.length >= 10) break
  }

  const files = new Set<string>()
  let match: RegExpExecArray | null
  FILE_PATH_BACKTICK_RE.lastIndex = 0
  while ((match = FILE_PATH_BACKTICK_RE.exec(proseOnly)) !== null) {
    if (match[1]) {
      files.add(match[1])
      if (files.size >= 12) break
    }
  }

  if (steps.length === 0) {
    return { plan: null, cleanedContent: rawContent }
  }

  // 单步方案需具备路径、显式编号或明确实施意图，避免把普通单条列表误判为执行蓝图
  if (steps.length === 1) {
    const single = steps[0]
    const hasSingleStepSignal =
      files.size > 0 ||
      (hasExplicitStepMarker && single.length >= 8) ||
      PLAN_HEADING_RE.test(proseOnly) ||
      (single.length >= 8 && ACTION_INTENT_RE.test(single))
    if (!hasSingleStepSignal) {
      return { plan: null, cleanedContent: rawContent }
    }
  }

  return {
    plan: {
      summary: extractFallbackSummary(proseOnly),
      targetFiles: Array.from(files),
      steps,
      verificationCommand: extractMarkdownVerificationCommand(proseOnly),
      status: 'pending',
    },
    cleanedContent: rawContent,
  }
}
