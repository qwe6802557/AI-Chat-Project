import type { Component } from 'vue'
import type { ToolCallItem } from '@/interface/chat'
import {
  formatToolDuration,
  getStepActionVerb,
  getToolArgs,
  getToolArgSummary,
  getToolDurationMs,
  getToolStatus,
  getToolStatusLabel,
  isFailedTool,
  isRejectedTool,
  isRunningTool,
} from '../../../utils/toolCallSummary'
import type { ApprovalCodeArgPreview } from '../ToolApprovalCard'

/** 工具步骤时间轴 Props */
export interface ToolStepTimelineProps {
  tools: ToolCallItem[]
  expandedMap: Record<string, boolean>
  copiedToolId: string | null
  getToolIcon: (name: string) => Component
  getCodeArgPreview: (tool: ToolCallItem) => ApprovalCodeArgPreview | null
  hasArgs: (tool: ToolCallItem) => boolean
  embedded?: boolean
}

/** 格式化工具参数/输出为缩进 JSON 字符串 */
export function formatToolJson(val: unknown): string {
  if (typeof val === 'string') return val
  try {
    return JSON.stringify(val, null, 2)
  } catch {
    return String(val)
  }
}

/** 解析单步工具的错误或拒绝文案 */
export function getToolErrorMessage(tool: ToolCallItem): string | null {
  if (tool.result && typeof tool.result === 'object') {
    if (tool.result.error) return String(tool.result.error)
    if (tool.result.status === 'error' && tool.result.message) {
      return String(tool.result.message)
    }
  }
  if (isRejectedTool(tool)) {
    return '该操作未通过操作者安全核准，已被就地终止'
  }
  if (isFailedTool(tool)) {
    return '工具执行未成功返回结果'
  }
  return null
}

export function hasToolOutput(tool: ToolCallItem): boolean {
  return tool.result !== undefined && tool.result !== null
}

export function formatToolOutput(tool: ToolCallItem): string {
  const res = tool.result
  if (res && typeof res === 'object') {
    if (res.rawOutput) return String(res.rawOutput)
    if (res.output !== undefined) return formatToolJson(res.output)
  }
  return formatToolJson(res)
}

/** 工具步骤时间轴展开判定与结果格式化逻辑 */
export function useToolStepTimeline(props: ToolStepTimelineProps) {
  const isStepExpanded = (id: string): boolean => Boolean(props.expandedMap[id])

  return {
    isStepExpanded,
    formatToolDuration,
    getStepActionVerb,
    getToolArgs,
    getToolArgSummary,
    getToolDurationMs,
    getToolStatus,
    getToolStatusLabel,
    isFailedTool,
    isRejectedTool,
    isRunningTool,
    getErrorMessage: getToolErrorMessage,
    hasOutput: hasToolOutput,
    formatJson: formatToolJson,
    formatOutput: formatToolOutput,
  }
}
