import type { ToolCallItem } from '@/interface/chat'

export type NormalizedToolStatus =
  | 'calling'
  | 'executing'
  | 'completed'
  | 'failed'
  | 'pending_approval'
  | 'rejected'

export interface RegularToolGroupSummary {
  count: number
  label: string
  progressText: string
  durationText: string
  totalDurationMs: number | null
  isRunning: boolean
  hasIssue: boolean
  issueCount: number
  primaryToolName: string | null
}

export const getToolStatus = (tool: ToolCallItem): NormalizedToolStatus => {
  if (tool.status === 'pending_approval') return 'pending_approval'
  if (tool.status === 'rejected') return 'rejected'
  if (tool.status === 'calling') return 'calling'
  if (tool.status === 'executing') return 'executing'
  if (tool.status === 'completed' || tool.status === 'success') return 'completed'
  if (tool.status === 'failed' || tool.status === 'error') return 'failed'

  if (tool.result) {
    if (typeof tool.result === 'object' && tool.result.status === 'error') {
      return 'failed'
    }
    return 'completed'
  }

  return 'calling'
}

export const isPendingApprovalTool = (tool: ToolCallItem): boolean =>
  getToolStatus(tool) === 'pending_approval'

export const isRejectedTool = (tool: ToolCallItem): boolean =>
  getToolStatus(tool) === 'rejected'

export const isCallingTool = (tool: ToolCallItem): boolean =>
  getToolStatus(tool) === 'calling'

export const isExecutingTool = (tool: ToolCallItem): boolean =>
  getToolStatus(tool) === 'executing'

export const isRunningTool = (tool: ToolCallItem): boolean =>
  isCallingTool(tool) || isExecutingTool(tool)

export const isFailedTool = (tool: ToolCallItem): boolean =>
  getToolStatus(tool) === 'failed'

export const partitionToolCalls = (
  toolCalls?: ToolCallItem[] | null,
): { pendingApprovalTools: ToolCallItem[]; regularTools: ToolCallItem[] } => {
  const list = toolCalls ?? []
  const pendingApprovalTools: ToolCallItem[] = []
  const regularTools: ToolCallItem[] = []

  for (const tool of list) {
    if (isPendingApprovalTool(tool)) {
      pendingApprovalTools.push(tool)
    } else {
      regularTools.push(tool)
    }
  }

  return { pendingApprovalTools, regularTools }
}

export const getToolArgs = (tool: ToolCallItem): unknown => {
  return tool.arguments ?? tool.args ?? null
}

export const getToolDurationMs = (tool: ToolCallItem): number | null => {
  if (typeof tool.durationMs === 'number') {
    return tool.durationMs
  }
  if (tool.result && typeof tool.result === 'object' && typeof tool.result.durationMs === 'number') {
    return tool.result.durationMs
  }
  return null
}

export const formatToolDuration = (ms: number): string => {
  if (ms >= 1000) {
    return `${(ms / 1000).toFixed(ms >= 10000 ? 1 : 2)}s`
  }
  return `${Math.round(ms)}ms`
}

export const truncateToolText = (text: string, maxLen = 28): string => {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= maxLen) return clean
  return `${clean.slice(0, maxLen)}…`
}

/**
 * 按真实插件入参契约提取人类可读的核心摘要（如搜索词、域名、表达式、城市或代码行数）
 */
export const getToolArgSummary = (tool: ToolCallItem): string | null => {
  const args = getToolArgs(tool)
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return typeof args === 'string' && args.trim() ? truncateToolText(args, 40) : null
  }

  const record = args as Record<string, unknown>

  if (tool.name === 'web_search_v2' || tool.name === 'web_search') {
    if (typeof record.query === 'string' && record.query.trim()) {
      return record.query.trim()
    }
  }

  if (tool.name === 'url_fetcher' && typeof record.url === 'string' && record.url.trim()) {
    try {
      const parsed = new URL(record.url.trim())
      const pathPart = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : ''
      return `${parsed.hostname.replace(/^www\./, '')}${pathPart}`
    } catch {
      return record.url.trim()
    }
  }

  if (tool.name === 'code_interpreter') {
    const lang =
      typeof record.language === 'string' && record.language.trim()
        ? record.language.trim().toUpperCase()
        : 'CODE'
    if (typeof record.code === 'string' && record.code.trim()) {
      const lineCount = record.code.trim().split(/\r?\n/).length
      return `${lang} · ${lineCount} 行`
    }
    return lang
  }

  if (tool.name === 'calculator' && typeof record.expression === 'string' && record.expression.trim()) {
    return record.expression.trim()
  }

  if (tool.name === 'weather') {
    const city =
      typeof record.city === 'string'
        ? record.city
        : typeof record.location === 'string'
          ? record.location
          : ''
    if (city.trim()) return city.trim()
  }

  if (tool.name === 'clock_calendar' && typeof record.timezone === 'string' && record.timezone.trim()) {
    return record.timezone.trim()
  }

  if (tool.name === 'inspect_spreadsheets') {
    return typeof record.fileName === 'string' && record.fileName.trim()
      ? record.fileName.trim()
      : '全部上传表格'
  }

  if (tool.name === 'query_spreadsheets') {
    const src = record.source as Record<string, unknown> | undefined
    const join = record.join as Record<string, unknown> | undefined
    if (src && typeof src.fileName === 'string' && src.fileName.trim()) {
      return join && typeof join.fileName === 'string' && join.fileName.trim()
        ? `${src.fileName.trim()} ⋈ ${join.fileName.trim()}`
        : src.fileName.trim()
    }
  }

  if (tool.name === 'generate_presentation') {
    const spec = record.spec as Record<string, unknown> | undefined
    if (record.mode === 'patch') {
      const patch = record.patch as Record<string, unknown> | undefined
      if (patch && typeof patch.updateTitle === 'string' && patch.updateTitle.trim()) {
        return patch.updateTitle.trim()
      }
      return '局部增量更新'
    }
    if (spec && typeof spec.title === 'string' && spec.title.trim()) {
      const count = Array.isArray(spec.slides) ? spec.slides.length : 0
      return count > 0 ? `${spec.title.trim()} · ${count} 页` : spec.title.trim()
    }
  }

  for (const val of Object.values(record)) {
    if (typeof val === 'string' && val.trim()) {
      return val.trim()
    }
  }
  return null
}

export const getToolTitle = (tool: ToolCallItem): string => {
  if (tool.title && tool.title.trim()) return tool.title.trim()

  switch (tool.name) {
    case 'calculator':
      return '计算器'
    case 'clock_calendar':
      return '时钟与日历'
    case 'code_interpreter':
      return '代码沙箱'
    case 'url_fetcher':
      return '网页读取'
    case 'weather':
      return '天气查询'
    case 'web_search':
    case 'web_search_v2':
      return '网络搜索'
    case 'inspect_spreadsheets':
      return '表格结构探查'
    case 'query_spreadsheets':
      return '多表聚合分析'
    case 'generate_presentation':
      return 'PPT 生成引擎'
    default:
      return tool.name
  }
}

export const getStepActionVerb = (tool: ToolCallItem): string => {
  switch (tool.name) {
    case 'web_search':
    case 'web_search_v2':
      return '搜索'
    case 'url_fetcher':
      return '读取网页'
    case 'code_interpreter':
      return '运行代码'
    case 'calculator':
      return '计算'
    case 'weather':
      return '查询天气'
    case 'clock_calendar':
      return '获取时间'
    case 'inspect_spreadsheets':
      return '探查表格'
    case 'query_spreadsheets':
      return '聚合分析'
    case 'generate_presentation':
      return '生成演示稿'
    default:
      return getToolTitle(tool)
  }
}

export const getToolStatusLabel = (tool: ToolCallItem): string => {
  switch (getToolStatus(tool)) {
    case 'pending_approval':
      return '待审批确认'
    case 'rejected':
      return '已终止'
    case 'calling':
      return '准备中'
    case 'executing':
      return '执行中'
    case 'completed':
      return '完成'
    case 'failed':
      return '失败'
  }
}

const getSingleToolRunningLabel = (tool: ToolCallItem): string => {
  const prefix = isCallingTool(tool) ? '准备' : '正在'
  const verb = getStepActionVerb(tool)
  const summary = getToolArgSummary(tool)
  if (summary) {
    return `${prefix}${verb}「${truncateToolText(summary, 24)}」`
  }
  return `${prefix}调用 ${getToolTitle(tool)}`
}

const getSingleToolFinishedLabel = (tool: ToolCallItem): string => {
  const summary = getToolArgSummary(tool)
  const title = getToolTitle(tool)
  if (isRejectedTool(tool)) {
    return `已终止 ${title}`
  }
  if (isFailedTool(tool)) {
    return summary ? `${title}失败「${truncateToolText(summary, 20)}」` : `${title}执行失败`
  }
  const verb = getStepActionVerb(tool)
  return summary ? `已${verb}「${truncateToolText(summary, 24)}」` : `已完成 ${title}`
}

/**
 * 聚合一组常规工具调用（不含待审批工具），输出统一标题、进度、总耗时与异常统计
 */
export const summarizeRegularToolCalls = (
  regularTools: ToolCallItem[],
): RegularToolGroupSummary => {
  if (regularTools.length === 0) {
    return {
      count: 0,
      label: '',
      progressText: '',
      durationText: '',
      totalDurationMs: null,
      isRunning: false,
      hasIssue: false,
      issueCount: 0,
      primaryToolName: null,
    }
  }

  let activeRunningTool: ToolCallItem | null = null
  for (let i = regularTools.length - 1; i >= 0; i -= 1) {
    if (isRunningTool(regularTools[i]!)) {
      activeRunningTool = regularTools[i]!
      break
    }
  }

  const isRunning = activeRunningTool !== null
  const issueCount = regularTools.filter(
    (tool) => isFailedTool(tool) || isRejectedTool(tool),
  ).length
  const hasIssue = issueCount > 0

  let totalDuration = 0
  let hasDuration = false
  for (const tool of regularTools) {
    const duration = getToolDurationMs(tool)
    if (duration !== null) {
      totalDuration += duration
      hasDuration = true
    }
  }
  const totalDurationMs = hasDuration ? totalDuration : null
  const durationText = totalDurationMs !== null ? formatToolDuration(totalDurationMs) : ''

  let progressText = ''
  if (isRunning && regularTools.length > 1) {
    const completedCount = regularTools.filter((tool) => !isRunningTool(tool)).length
    const currentStep = Math.min(regularTools.length, completedCount + 1)
    progressText = `${currentStep}/${regularTools.length}`
  }

  const firstName = regularTools[0]!.name
  const primaryToolName = regularTools.every((item) => item.name === firstName) ? firstName : null

  let label = ''
  if (activeRunningTool) {
    label = getSingleToolRunningLabel(activeRunningTool)
  } else if (regularTools.length === 1) {
    label = getSingleToolFinishedLabel(regularTools[0]!)
  } else {
    const counts = new Map<string, number>()
    for (const item of regularTools) {
      const title = getToolTitle(item)
      counts.set(title, (counts.get(title) ?? 0) + 1)
    }

    const issueSuffix = issueCount > 0 ? `（${issueCount} 项异常）` : ''
    if (counts.size === 1) {
      const [onlyTitle] = counts.keys()
      label = `已完成 ${regularTools.length} 次${onlyTitle}${issueSuffix}`
    } else if (issueCount > 0) {
      label = `已调用 ${regularTools.length} 项工具（${issueCount} 项异常）`
    } else {
      const breakdown = Array.from(counts.entries())
        .slice(0, 2)
        .map(([title, count]) => (count > 1 ? `${title} ×${count}` : title))
        .join('、')
      const moreSuffix = counts.size > 2 ? ' 等' : ''
      label = `已调用 ${regularTools.length} 项工具（${breakdown}${moreSuffix}）`
    }
  }

  return {
    count: regularTools.length,
    label,
    progressText,
    durationText,
    totalDurationMs,
    isRunning,
    hasIssue,
    issueCount,
    primaryToolName,
  }
}
