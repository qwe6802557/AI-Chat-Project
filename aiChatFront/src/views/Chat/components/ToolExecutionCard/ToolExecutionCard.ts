import { computed, onBeforeUnmount, ref } from 'vue'
import {
  AppstoreOutlined,
  BarChartOutlined,
  CalculatorOutlined,
  ClockCircleOutlined,
  CloudOutlined,
  CodeOutlined,
  FilePptOutlined,
  GlobalOutlined,
  LinkOutlined,
  TableOutlined,
} from '@ant-design/icons-vue'
import { message } from 'ant-design-vue'
import { decideApproval } from '@/api/chat'
import type { ToolCallItem } from '@/interface/chat'
import {
  getToolArgs,
  getToolTitle,
  partitionToolCalls,
  summarizeRegularToolCalls,
} from '../../utils/toolCallSummary'
import type { ApprovalCodeArgPreview } from '../Tools/ToolApprovalCard'

/** 工具调用执行卡片 Props */
export interface ToolExecutionCardProps {
  toolCalls?: ToolCallItem[] | null
  /** 仅渲染置顶高危审批卡（常规工具交由 ChatReasoningPanel 统一收纳） */
  onlyPendingApprovals?: boolean
  /** 嵌入模式：去掉外层胶囊容器，仅渲染极简步骤时间轴 */
  embedded?: boolean
}

/** 按工具名称解析展示图标组件 */
export function resolveToolIconComponent(name: string) {
  switch (name) {
    case 'code_interpreter':
      return CodeOutlined
    case 'web_search':
    case 'web_search_v2':
      return GlobalOutlined
    case 'calculator':
      return CalculatorOutlined
    case 'weather':
      return CloudOutlined
    case 'clock_calendar':
      return ClockCircleOutlined
    case 'url_fetcher':
      return LinkOutlined
    case 'inspect_spreadsheets':
      return TableOutlined
    case 'query_spreadsheets':
      return BarChartOutlined
    case 'generate_presentation':
      return FilePptOutlined
    default:
      return AppstoreOutlined
  }
}

/** 工具执行聚合胶囊、审批裁决与代码参数提取逻辑 */
export function useToolExecutionCard(props: ToolExecutionCardProps) {
  const groupExpanded = ref(false)
  const hasMountedTimeline = ref(false)
  const stepExpandedMap = ref<Record<string, boolean>>({})
  const decidingMap = ref<Record<string, 'approved' | 'rejected'>>({})
  const copiedToolId = ref<string | null>(null)
  let copyResetTimer: ReturnType<typeof setTimeout> | null = null

  const partitionedTools = computed(() => partitionToolCalls(props.toolCalls))
  const pendingApprovalTools = computed(() => partitionedTools.value.pendingApprovalTools)
  const regularTools = computed(() => partitionedTools.value.regularTools)

  const shouldRender = computed(() => {
    if (props.embedded) return regularTools.value.length > 0
    if (props.onlyPendingApprovals) return pendingApprovalTools.value.length > 0
    return pendingApprovalTools.value.length > 0 || regularTools.value.length > 0
  })

  const groupSummary = computed(() => summarizeRegularToolCalls(regularTools.value))
  const isGroupRunning = computed(() => groupSummary.value.isRunning)
  const hasGroupIssue = computed(() => groupSummary.value.hasIssue)
  const groupDurationText = computed(() => groupSummary.value.durationText)
  const groupProgressText = computed(() => groupSummary.value.progressText)
  const groupSummaryLabel = computed(() => groupSummary.value.label)

  const groupPrimaryIcon = computed(() => {
    const primary = groupSummary.value.primaryToolName
    return primary ? resolveToolIconComponent(primary) : AppstoreOutlined
  })

  const toggleGroup = () => {
    const next = !groupExpanded.value
    groupExpanded.value = next
    if (next) {
      hasMountedTimeline.value = true
      // 仅有单条常规工具时，点开一级胶囊直接展开详情，避免二次点击
      if (regularTools.value.length === 1) {
        stepExpandedMap.value[regularTools.value[0]!.id] = true
      }
    }
  }

  const toggleStepExpand = (id: string) => {
    stepExpandedMap.value[id] = !stepExpandedMap.value[id]
  }

  /** 提取代码执行类工具的多行源码入参，避免 JSON.stringify 转义换行导致不可读 */
  const getCodeArgPreview = (tool: ToolCallItem): ApprovalCodeArgPreview | null => {
    const args = getToolArgs(tool)
    if (!args || typeof args !== 'object' || Array.isArray(args)) return null
    const record = args as Record<string, unknown>
    if (typeof record.code !== 'string' || !record.code.trim()) return null

    const language =
      typeof record.language === 'string' && record.language.trim()
        ? record.language.trim().toUpperCase()
        : 'CODE'
    const extraEntries = Object.entries(record).filter(
      ([key]) => key !== 'code' && key !== 'language',
    )
    return {
      language,
      code: record.code,
      extraArgs: extraEntries.length > 0 ? Object.fromEntries(extraEntries) : null,
    }
  }

  const handleCopyCode = async (toolId: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code)
      copiedToolId.value = toolId
      if (copyResetTimer) {
        clearTimeout(copyResetTimer)
      }
      copyResetTimer = setTimeout(() => {
        if (copiedToolId.value === toolId) {
          copiedToolId.value = null
        }
        copyResetTimer = null
      }, 1800)
    } catch {
      message.error('复制代码失败')
    }
  }

  onBeforeUnmount(() => {
    if (copyResetTimer) {
      clearTimeout(copyResetTimer)
      copyResetTimer = null
    }
  })

  const isDeciding = (approvalId?: string, action?: 'approved' | 'rejected'): boolean => {
    if (!approvalId) return false
    if (!action) return Boolean(decidingMap.value[approvalId])
    return decidingMap.value[approvalId] === action
  }

  const handleDecision = async (tool: ToolCallItem, decision: 'approved' | 'rejected') => {
    if (!tool.approvalId || isDeciding(tool.approvalId)) return
    decidingMap.value[tool.approvalId] = decision

    try {
      await decideApproval(tool.approvalId, { decision })
      if (decision === 'approved') {
        tool.status = 'executing'
        message.success('已批准执行该工具')
      } else {
        tool.status = 'rejected'
        tool.result = { status: 'error', error: '操作者已终止执行此高危操作' }
        message.info('已终止该高危工具调用')
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : '审批裁决提交失败'
      message.error(errMsg)
    } finally {
      delete decidingMap.value[tool.approvalId]
    }
  }

  const hasArgs = (tool: ToolCallItem): boolean => {
    const args = getToolArgs(tool)
    if (!args) return false
    if (typeof args === 'object') {
      return Object.keys(args).length > 0
    }
    return true
  }

  return {
    groupExpanded,
    hasMountedTimeline,
    stepExpandedMap,
    decidingMap,
    copiedToolId,
    pendingApprovalTools,
    regularTools,
    shouldRender,
    isGroupRunning,
    hasGroupIssue,
    groupDurationText,
    groupProgressText,
    groupSummaryLabel,
    groupPrimaryIcon,
    getArgs: getToolArgs,
    getToolTitle,
    getToolIcon: resolveToolIconComponent,
    toggleGroup,
    toggleStepExpand,
    getCodeArgPreview,
    handleCopyCode,
    handleDecision,
    hasArgs,
  }
}
