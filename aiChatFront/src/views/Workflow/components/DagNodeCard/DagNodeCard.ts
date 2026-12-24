import { computed, inject, type Ref } from 'vue'
import type { DagNodeData, DagNodeRuntimeStatus, DagNodeType } from '@/api/workflow'
import { WORKFLOW_NODE_META } from '../../workflowNodeMeta'

/** 工作流画布运行时状态注入契约 */
export interface DagRuntimeInjection {
  statusMap: Ref<Record<string, DagNodeRuntimeStatus>>
  durationMap: Ref<Record<string, number>>
  errorMap: Ref<Record<string, string>>
}

/** DAG 节点卡片 Props */
export interface DagNodeCardProps {
  id: string
  type: DagNodeType
  data: DagNodeData
  selected?: boolean
}

/** DAG 节点主题变量、运行时遥测与摘要文案派生逻辑 */
export function useDagNodeCard(props: DagNodeCardProps) {
  const runtime = inject<DagRuntimeInjection | null>('dagRuntimeState', null)

  const runtimeStatus = computed(() => runtime?.statusMap.value?.[props.id])
  const durationMs = computed(() => runtime?.durationMap.value?.[props.id])
  const errorText = computed(() => runtime?.errorMap.value?.[props.id])

  const statusLabel = computed(() => {
    switch (runtimeStatus.value) {
      case 'running':
        return '运行中'
      case 'completed':
        return '已完成'
      case 'failed':
        return '执行失败'
      case 'skipped':
        return '条件未命中已跳过'
      default:
        return ''
    }
  })

  const meta = computed(() => WORKFLOW_NODE_META[props.type] || WORKFLOW_NODE_META.agent)

  const nodeThemeVars = computed(() => ({
    '--node-accent': meta.value.accent,
    '--node-deep-ink': meta.value.deepInk,
    '--node-tint-bg': meta.value.tintBg,
    '--node-tint-border': meta.value.tintBorder,
  }))

  const outputVarName = computed(() => {
    if (props.type === 'start') return 'start.input'
    if (props.type === 'end') return 'final.output'
    return `${props.id}.output`
  })

  const conditionRules = computed(() => {
    if (props.type !== 'condition') return []
    return Array.isArray(props.data?.rules) ? props.data.rules : []
  })

  const subtitleText = computed(() => {
    const d = props.data || {}
    switch (props.type) {
      case 'start':
        return '触发: 会话输入'
      case 'agent':
        if (d.modelId) return `模型: ${d.modelId}`
        if (d.roleId) return '角色: 已绑定'
        return '模型: 默认主模型'
      case 'rag': {
        const cnt = d.knowledgeBaseIds?.length || 0
        return cnt > 0 ? `知识库: ${cnt} 个 · Top ${d.topK || 5}` : '知识库: 待选择'
      }
      case 'tool':
        return d.toolName ? `工具: ${d.toolName}` : '工具: 待选择'
      case 'condition':
        return `${conditionRules.value.length} 分支 + Else`
      case 'end':
        return d.responseTemplate ? '输出: 模板汇聚' : '输出: 自动汇总'
      default:
        return d.description || ''
    }
  })

  return {
    runtimeStatus,
    durationMs,
    errorText,
    statusLabel,
    meta,
    nodeThemeVars,
    outputVarName,
    conditionRules,
    subtitleText,
  }
}
