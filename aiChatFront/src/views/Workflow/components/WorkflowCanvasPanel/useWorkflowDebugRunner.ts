import { ref, type Ref } from 'vue'
import type { Edge, Node } from '@vue-flow/core'
import {
  debugRunWorkflowStream,
  type DagNodeData,
  type DagNodeRuntimeStatus,
  type WorkflowItem,
} from '@/api/workflow'
import type { SwarmTimelineEvent } from '@/interface/chat'
import {
  buildEdgeStyle,
  type WorkflowCanvasDrawerMode,
  type WorkflowDebugMeta,
} from './WorkflowCanvasPanel.types'

export interface WorkflowDebugRunnerDeps {
  activeWorkflow: Ref<WorkflowItem | null>
  flowNodes: Ref<Node[]>
  flowEdges: Ref<Edge[]>
  drawerMode: Ref<WorkflowCanvasDrawerMode>
  handleSaveDraft: () => Promise<boolean>
  syncEdgeHighlights: () => void
}

/**
 * 工作流画布 SSE 调试试跑与节点实时运行态管理
 */
export function useWorkflowDebugRunner(deps: WorkflowDebugRunnerDeps) {
  const runtimeStatusMap = ref<Record<string, DagNodeRuntimeStatus>>({})
  const runtimeDurationMap = ref<Record<string, number>>({})
  const runtimeErrorMap = ref<Record<string, string>>({})

  const debugging = ref(false)
  const debugInput = ref('')
  const debugOutput = ref('')
  const debugError = ref('')
  const debugTimeline = ref<SwarmTimelineEvent[]>([])
  const lastDebugTraceId = ref<string | null>(null)
  const debugMeta = ref<WorkflowDebugMeta | null>(null)

  let debugStreamController: { close: () => void } | null = null

  const resetRuntimeState = () => {
    runtimeStatusMap.value = {}
    runtimeDurationMap.value = {}
    runtimeErrorMap.value = {}
  }

  const syncDefaultDebugInput = (startNode?: Node) => {
    debugInput.value =
      (startNode?.data as DagNodeData)?.defaultInput ||
      '请帮我总结近期重点数据与执行建议'
  }

  const openDebugDrawer = () => {
    deps.drawerMode.value = 'debug'
    if (!debugInput.value.trim()) {
      const startNode = deps.flowNodes.value.find((n) => n.type === 'start')
      debugInput.value =
        (startNode?.data as DagNodeData)?.defaultInput ||
        '请分析并输出今日工作建议'
    }
  }

  const stopDebugRun = () => {
    debugStreamController?.close()
    debugStreamController = null
    debugging.value = false
    deps.syncEdgeHighlights()
  }

  const runDebugWorkflow = async () => {
    if (!deps.activeWorkflow.value || !debugInput.value.trim()) return
    const ok = await deps.handleSaveDraft()
    if (!ok) return

    deps.drawerMode.value = 'debug'
    debugging.value = true
    debugOutput.value = ''
    debugError.value = ''
    debugTimeline.value = []
    debugMeta.value = null
    lastDebugTraceId.value = null
    resetRuntimeState()
    deps.flowEdges.value = deps.flowEdges.value.map((e) => ({
      ...e,
      ...buildEdgeStyle(true, true),
    }))

    debugStreamController = debugRunWorkflowStream(
      deps.activeWorkflow.value.id,
      debugInput.value.trim(),
      {
        onEvent: (evt) => {
          if (evt.traceId) {
            lastDebugTraceId.value = evt.traceId
          }
          switch (evt.type) {
            case 'dag_node_status':
              if (evt.nodeId && evt.status) {
                runtimeStatusMap.value = {
                  ...runtimeStatusMap.value,
                  [evt.nodeId]: evt.status,
                }
                if (typeof evt.durationMs === 'number') {
                  runtimeDurationMap.value = {
                    ...runtimeDurationMap.value,
                    [evt.nodeId]: evt.durationMs,
                  }
                }
                if (evt.error) {
                  runtimeErrorMap.value = {
                    ...runtimeErrorMap.value,
                    [evt.nodeId]: evt.error,
                  }
                }
              }
              break
            case 'agent_timeline_event':
              if (evt.timelineEvent?.id) {
                const idx = debugTimeline.value.findIndex(
                  (t) => t.id === evt.timelineEvent!.id,
                )
                if (idx >= 0) {
                  debugTimeline.value[idx] = evt.timelineEvent
                } else {
                  debugTimeline.value.push(evt.timelineEvent)
                }
              }
              break
            case 'done':
              debugOutput.value = evt.message || ''
              debugMeta.value = {
                durationMs: evt.durationMs || 0,
                totalTokens: evt.usage?.totalTokens || 0,
                chargedCredits: evt.chargedCredits || 0,
              }
              debugging.value = false
              deps.syncEdgeHighlights()
              break
            case 'error':
              debugError.value = evt.error || '运行异常'
              debugging.value = false
              deps.syncEdgeHighlights()
              break
          }
        },
        onError: (errMsg) => {
          debugError.value = errMsg
          debugging.value = false
          deps.syncEdgeHighlights()
        },
      },
    )
  }

  return {
    runtimeStatusMap,
    runtimeDurationMap,
    runtimeErrorMap,
    debugging,
    debugInput,
    debugOutput,
    debugError,
    debugTimeline,
    lastDebugTraceId,
    debugMeta,
    resetRuntimeState,
    syncDefaultDebugInput,
    openDebugDrawer,
    stopDebugRun,
    runDebugWorkflow,
  }
}
