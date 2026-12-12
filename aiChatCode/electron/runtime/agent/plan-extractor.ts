import type { ProposedExecutionPlan } from '../../ipc/protocol'

export interface ExtractedPlanResult {
  plan: ProposedExecutionPlan | null
  cleanedContent: string
}

const ERJ_PLAN_FENCE_RE = /```erj-plan\s*([\s\S]*?)```/i
const ORDERED_STEP_RE = /^\s*(?:\d+[.)]|-\s*\[\s?\])\s+(.+)$/
const FILE_PATH_BACKTICK_RE = /`([a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.[\]-]+)+\.[a-zA-Z0-9]{1,8})`/g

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
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/^#+\s*/, '').trim())
    .filter((line) => line.length >= 6 && !line.startsWith('```'))
  const first = lines[0] || '架构与实施蓝图'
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

  // 降级模式：从 Markdown 正文中提取有序步骤与反引号文件路径
  const steps: string[] = []
  for (const line of trimmed.split(/\r?\n/)) {
    const m = line.match(ORDERED_STEP_RE)
    if (m?.[1]) {
      const stepText = m[1].replace(/\*\*/g, '').trim()
      if (stepText.length >= 4) {
        steps.push(stepText.slice(0, 160))
        if (steps.length >= 10) break
      }
    }
  }

  if (steps.length < 2) {
    return { plan: null, cleanedContent: rawContent }
  }

  const files = new Set<string>()
  let match: RegExpExecArray | null
  FILE_PATH_BACKTICK_RE.lastIndex = 0
  while ((match = FILE_PATH_BACKTICK_RE.exec(trimmed)) !== null) {
    if (match[1]) {
      files.add(match[1])
      if (files.size >= 12) break
    }
  }

  return {
    plan: {
      summary: extractFallbackSummary(trimmed),
      targetFiles: Array.from(files),
      steps,
      status: 'pending',
    },
    cleanedContent: rawContent,
  }
}
