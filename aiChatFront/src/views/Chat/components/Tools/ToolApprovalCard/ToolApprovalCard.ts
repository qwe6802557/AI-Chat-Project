import { computed, ref, type Component } from 'vue'
import type { ToolCallItem } from '@/interface/chat'

/** 工具审批代码参数高亮预览结构 */
export interface ApprovalCodeArgPreview {
  language: string
  code: string
  extraArgs: Record<string, unknown> | null
}

/** 高危工具审批卡片 Props */
export interface ToolApprovalCardProps {
  tool: ToolCallItem
  toolTitle: string
  toolIcon: Component
  codeArgPreview?: ApprovalCodeArgPreview | null
  rawArgs?: unknown
  hasArgs?: boolean
  copied?: boolean
  decidingAction?: 'approved' | 'rejected' | null
}

/** 格式化审批参数为可读 JSON 文本 */
export function formatApprovalJson(val: unknown): string {
  if (typeof val === 'string') return val
  try {
    return JSON.stringify(val, null, 2)
  } catch {
    return String(val)
  }
}

/** 高危工具审批卡片折叠与风险等级派生逻辑 */
export function useToolApprovalCard(props: ToolApprovalCardProps) {
  const expanded = ref(true)

  const toggleExpanded = () => {
    expanded.value = !expanded.value
  }

  const riskLevel = computed<'high' | 'medium' | 'low'>(() => {
    const level = (props.tool.riskLevel || 'high').toLowerCase()
    if (level === 'medium' || level === 'low') return level
    return 'high'
  })

  const shortApprovalRef = computed(() => {
    const id = (props.tool.approvalId || '').trim()
    if (!id) return ''
    return id.length > 10 ? id.slice(-8) : id
  })

  return {
    expanded,
    toggleExpanded,
    riskLevel,
    shortApprovalRef,
    formatJson: formatApprovalJson,
  }
}
