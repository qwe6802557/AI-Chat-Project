import { computed } from 'vue'
import type { AgentRole } from '@/api/channel'
import type { BackendAiModel } from '@/api/model'
import type {
  DagConditionRule,
  DagNodeData,
  DagWorkflowNode,
} from '@/api/workflow'
import type { KnowledgeBaseItem } from '@/interface/knowledge'
import { DEFAULT_TOOLS } from '@/stores/tools'
import { deduplicateMigratedRoles } from '@/utils/agentRoleFilter'
import { WORKFLOW_NODE_META } from '../../workflowNodeMeta'

export interface DagNodeInspectorProps {
  node: DagWorkflowNode | null
  allNodes: DagWorkflowNode[]
  roleList: AgentRole[]
  modelList: BackendAiModel[]
  kbList: KnowledgeBaseItem[]
}

const TOOL_DEFAULT_ARGS: Record<string, Record<string, string>> = {
  calculator: { expression: '{{start.input}}' },
  weather: { city: '北京' },
  clock_calendar: { timezone: 'Asia/Shanghai' },
  url_fetcher: { url: '{{start.input}}' },
  web_search_v2: { query: '{{start.input}}' },
  code_interpreter: { language: 'python', code: 'print("ok")' },
  inspect_spreadsheets: { includeSampleRows: 'true' },
  query_spreadsheets: { intent: '{{start.input}}' },
  generate_presentation: { title: '{{start.input}}', theme: 'editorial_cobalt' },
}

/**
 * DAG 节点右侧属性检查器数据修补、上游变量注入与条件规则编辑逻辑
 */
export function useDagNodeInspector(
  props: DagNodeInspectorProps,
  emitUpdateNodeData: (nodeId: string, patch: Partial<DagNodeData>) => void,
) {
  const availableTools = DEFAULT_TOOLS

  const nodeMeta = computed(() =>
    props.node
      ? WORKFLOW_NODE_META[props.node.type] || WORKFLOW_NODE_META.agent
      : WORKFLOW_NODE_META.agent,
  )

  const dedupRoleResult = computed(() =>
    deduplicateMigratedRoles(props.roleList, props.node?.data?.roleId || null),
  )

  const variableChips = computed(() => {
    if (!props.node) return []
    return props.allNodes
      .filter((n) => n.id !== props.node?.id && n.type !== 'end')
      .map((n) => {
        const path = n.type === 'start' ? 'start.input' : `${n.id}.output`
        return {
          label: n.data?.label || n.id,
          path,
          expr: `{{${path}}}`,
        }
      })
  })

  const patchData = (patch: Partial<DagNodeData>) => {
    if (!props.node) return
    emitUpdateNodeData(props.node.id, patch)
  }

  const appendTemplateVar = (
    field: 'promptTemplate' | 'queryTemplate' | 'responseTemplate',
    expr: string,
  ) => {
    if (!props.node) return
    const current = String(props.node.data?.[field] || '')
    const next = current ? `${current} ${expr}` : expr
    patchData({ [field]: next })
  }

  const handleSelectTool = (toolName: string) => {
    const defaultArgs = TOOL_DEFAULT_ARGS[toolName] || { input: '{{start.input}}' }
    patchData({
      toolName,
      argsTemplate: { ...defaultArgs },
    })
  }

  const patchToolArg = (key: string, val: string) => {
    if (!props.node) return
    const current = { ...(props.node.data?.argsTemplate || {}) }
    current[key] = val
    patchData({ argsTemplate: current })
  }

  const addConditionRule = () => {
    if (!props.node) return
    const existing = [...(props.node.data?.rules || [])]
    const nextId = `branch_${Date.now().toString(36).slice(-4)}`
    existing.push({
      id: nextId,
      label: `分支 ${existing.length + 1}`,
      variable: variableChips.value[0]?.path || 'start.input',
      operator: 'contains',
      value: '',
    })
    patchData({ rules: existing })
  }

  const removeConditionRule = (ruleId: string) => {
    if (!props.node) return
    const next = (props.node.data?.rules || []).filter((r) => r.id !== ruleId)
    patchData({ rules: next })
  }

  const updateConditionRule = (
    ruleId: string,
    patch: Partial<DagConditionRule>,
  ) => {
    if (!props.node) return
    const next = (props.node.data?.rules || []).map((r) =>
      r.id === ruleId ? { ...r, ...patch } : r,
    )
    patchData({ rules: next })
  }

  return {
    availableTools,
    nodeMeta,
    dedupRoleResult,
    variableChips,
    patchData,
    appendTemplateVar,
    handleSelectTool,
    patchToolArg,
    addConditionRule,
    removeConditionRule,
    updateConditionRule,
  }
}
