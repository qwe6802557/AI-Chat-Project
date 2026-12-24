import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { useVueFlow, type Connection, type Edge, type Node } from '@vue-flow/core'
import {
  createWorkflow,
  deleteWorkflow,
  getWorkflowList,
  publishWorkflow,
  updateWorkflow,
  type DagNodeData,
  type DagNodeType,
  type DagWorkflowGraph,
  type DagWorkflowNode,
  type WorkflowItem,
} from '@/api/workflow'
import { getRoleList, type AgentRole } from '@/api/channel'
import { getActiveModels, type BackendAiModel } from '@/api/model'
import { getKnowledgeBases } from '@/api/knowledge'
import type { KnowledgeBaseItem } from '@/interface/knowledge'
import {
  buildEdgeStyle,
  buildWorkflowGraphPayload,
  createDefaultNodeData,
  findNextNodePosition,
  getWorkflowErrorMessage,
  serializeFlowNodes,
  type WorkflowCanvasDrawerMode,
  type WorkflowCanvasPanelProps,
} from './WorkflowCanvasPanel.types'
import { useWorkflowDebugRunner } from './useWorkflowDebugRunner'

/**
 * 工作流 DAG 编排画布状态、节点拓扑编辑、草稿保存与发布逻辑
 */
export function useWorkflowCanvasPanel(props: WorkflowCanvasPanelProps) {
  const { fitView, zoomIn, zoomOut } = useVueFlow()

  const workflows = ref<WorkflowItem[]>([])
  const loadingList = ref(false)
  const activeWorkflow = ref<WorkflowItem | null>(null)
  const editableName = ref('')
  const saving = ref(false)
  const publishing = ref(false)

  const flowNodes = ref<Node[]>([])
  const flowEdges = ref<Edge[]>([])
  const selectedNodeId = ref<string | null>(null)
  const selectedEdgeId = ref<string | null>(null)
  const drawerMode = ref<WorkflowCanvasDrawerMode>('config')

  const roleList = ref<AgentRole[]>([])
  const modelList = ref<BackendAiModel[]>([])
  const kbList = ref<KnowledgeBaseItem[]>([])

  const hasStartNode = computed(() =>
    flowNodes.value.some((n) => n.type === 'start'),
  )

  const serializedNodes = computed<DagWorkflowNode[]>(() =>
    serializeFlowNodes(flowNodes.value),
  )

  const selectedNode = computed<DagWorkflowNode | null>(() => {
    if (!selectedNodeId.value) return null
    return serializedNodes.value.find((n) => n.id === selectedNodeId.value) || null
  })

  const handleSaveDraft = async (): Promise<boolean> => {
    if (!activeWorkflow.value) return false
    try {
      saving.value = true
      const res = await updateWorkflow(activeWorkflow.value.id, {
        name: editableName.value.trim() || activeWorkflow.value.name,
        draftGraph: buildWorkflowGraphPayload(serializedNodes.value, flowEdges.value),
      })
      if (res.data) {
        activeWorkflow.value = res.data
        workflows.value = workflows.value.map((w) =>
          w.id === res.data!.id ? res.data! : w,
        )
        message.success('草稿拓扑已保存')
      }
      return true
    } catch (err: unknown) {
      message.error(getWorkflowErrorMessage(err, '草稿校验或保存失败'))
      return false
    } finally {
      saving.value = false
    }
  }

  let syncEdgeHighlightsRef: () => void = () => {}

  const debugRunner = useWorkflowDebugRunner({
    activeWorkflow,
    flowNodes,
    flowEdges,
    drawerMode,
    handleSaveDraft,
    syncEdgeHighlights: () => syncEdgeHighlightsRef(),
  })

  const {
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
  } = debugRunner

  // 实时运行态注入给 DagNodeCard
  provide('dagRuntimeState', {
    statusMap: runtimeStatusMap,
    durationMap: runtimeDurationMap,
    errorMap: runtimeErrorMap,
  })

  const syncEdgeHighlights = () => {
    if (flowEdges.value.length === 0) return
    const activeNodeId = selectedNodeId.value
    const activeEdgeId = selectedEdgeId.value
    const isRunning = debugging.value
    flowEdges.value = flowEdges.value.map((edge) => {
      const isHighlighted =
        isRunning ||
        edge.id === activeEdgeId ||
        (Boolean(activeNodeId) &&
          (edge.source === activeNodeId || edge.target === activeNodeId))
      return {
        ...edge,
        ...buildEdgeStyle(isHighlighted, isRunning),
      }
    })
  }
  syncEdgeHighlightsRef = syncEdgeHighlights

  watch([selectedNodeId, selectedEdgeId, debugging], syncEdgeHighlights)

  const hydrateGraphIntoCanvas = async (graph: DagWorkflowGraph) => {
    flowNodes.value = (graph.nodes || []).map((n) => ({
      id: n.id,
      type: n.type,
      position: n.position || { x: 100, y: 160 },
      data: { ...(n.data || {}) },
    }))

    const startNode = flowNodes.value.find((n) => n.type === 'start')
    const defaultSelectedId = flowNodes.value[0]?.id || null
    selectedNodeId.value = defaultSelectedId
    selectedEdgeId.value = null

    flowEdges.value = (graph.edges || []).map((e) => {
      const isIncident =
        Boolean(defaultSelectedId) &&
        (e.source === defaultSelectedId || e.target === defaultSelectedId)
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle || undefined,
        targetHandle: e.targetHandle || undefined,
        label:
          e.label || (e.sourceHandle && e.sourceHandle !== 'else' ? e.sourceHandle : undefined),
        ...buildEdgeStyle(isIncident, false),
      }
    })

    syncDefaultDebugInput(startNode)
    resetRuntimeState()

    await nextTick()
    void fitView({ padding: 0.28, maxZoom: 0.96 })
  }

  const selectWorkflow = async (id: string) => {
    const found = workflows.value.find((w) => w.id === id)
    if (!found) return
    activeWorkflow.value = found
    editableName.value = found.name
    drawerMode.value = 'config'
    await hydrateGraphIntoCanvas(found.draftGraph || { nodes: [], edges: [] })
  }

  const loadInitialData = async () => {
    try {
      loadingList.value = true
      const [wfRes, roleRes, modelRes, kbRes] = await Promise.all([
        getWorkflowList(),
        getRoleList().catch(() => ({ data: [] })),
        getActiveModels({ category: 'chat' }).catch(() => ({ data: [] })),
        getKnowledgeBases().catch(() => ({ data: [] })),
      ])
      workflows.value = wfRes.data || []
      roleList.value = roleRes.data || []
      modelList.value = modelRes.data || []
      kbList.value = kbRes.data || []

      const targetId =
        props.initialWorkflowId && workflows.value.some((w) => w.id === props.initialWorkflowId)
          ? props.initialWorkflowId
          : workflows.value[0]?.id

      if (targetId) {
        await selectWorkflow(targetId)
      } else {
        activeWorkflow.value = null
      }
    } catch (err: unknown) {
      message.error(getWorkflowErrorMessage(err, '加载工作流列表失败'))
    } finally {
      loadingList.value = false
    }
  }

  watch(
    () => props.initialWorkflowId,
    (nextId) => {
      if (nextId && workflows.value.some((w) => w.id === nextId)) {
        void selectWorkflow(nextId)
      }
    },
  )

  const handleCreateWorkflow = async () => {
    try {
      const seq = workflows.value.length + 1
      const res = await createWorkflow({
        name: `智能编排流程 ${seq}`,
        description: '可视化 DAG 多智能体协同编排工作流',
      })
      if (res.data) {
        workflows.value.unshift(res.data)
        await selectWorkflow(res.data.id)
        message.success('已创建工作流并加载起始拓扑')
      }
    } catch (err: unknown) {
      message.error(getWorkflowErrorMessage(err, '新建工作流失败'))
    }
  }

  const handleDeleteWorkflow = async (id: string) => {
    try {
      await deleteWorkflow(id)
      workflows.value = workflows.value.filter((w) => w.id !== id)
      if (activeWorkflow.value?.id === id) {
        if (workflows.value[0]) {
          await selectWorkflow(workflows.value[0].id)
        } else {
          activeWorkflow.value = null
          flowNodes.value = []
          flowEdges.value = []
        }
      }
      message.success('工作流已删除')
    } catch (err: unknown) {
      message.error(getWorkflowErrorMessage(err, '删除工作流失败'))
    }
  }

  const handlePublish = async () => {
    if (!activeWorkflow.value) return
    const saved = await handleSaveDraft()
    if (!saved) return
    try {
      publishing.value = true
      const res = await publishWorkflow(activeWorkflow.value.id)
      if (res.data) {
        activeWorkflow.value = res.data
        workflows.value = workflows.value.map((w) =>
          w.id === res.data!.id ? res.data! : w,
        )
        message.success(`工作流已发布不可变快照 (v${res.data.version})`)
      }
    } catch (err: unknown) {
      message.error(getWorkflowErrorMessage(err, '发布失败'))
    } finally {
      publishing.value = false
    }
  }

  const handleAddNode = (type: DagNodeType) => {
    if (!activeWorkflow.value || flowNodes.value.length >= 20) return
    const index = flowNodes.value.length + 1
    const id = `${type}_${Date.now().toString(36).slice(-4)}`
    const position = findNextNodePosition(flowNodes.value)
    flowNodes.value.push({
      id,
      type,
      position,
      data: createDefaultNodeData(type, index),
    })
    selectedNodeId.value = id
    drawerMode.value = 'config'
    void nextTick(() => {
      void fitView({ padding: 0.28, maxZoom: 0.96 })
    })
  }

  const handleConnect = (connection: Connection) => {
    if (!connection.source || !connection.target || connection.source === connection.target) {
      return
    }
    const exists = flowEdges.value.some(
      (e) =>
        e.source === connection.source &&
        e.target === connection.target &&
        (e.sourceHandle || null) === (connection.sourceHandle || null),
    )
    if (exists) return

    flowEdges.value.push({
      id: `e-${connection.source}-${connection.target}-${Date.now().toString(36).slice(-3)}`,
      source: connection.source,
      target: connection.target,
      sourceHandle: connection.sourceHandle || undefined,
      targetHandle: connection.targetHandle || undefined,
      label:
        connection.sourceHandle && connection.sourceHandle !== 'else'
          ? connection.sourceHandle
          : connection.sourceHandle === 'else'
            ? 'Else'
            : undefined,
      ...buildEdgeStyle(
        connection.source === selectedNodeId.value || connection.target === selectedNodeId.value,
        false,
      ),
    })
  }

  const handleNodeClick = ({ node }: { node: Node }) => {
    selectedNodeId.value = node.id
    selectedEdgeId.value = null
    drawerMode.value = 'config'
  }

  const handleEdgeClick = ({ edge }: { edge: Edge }) => {
    selectedEdgeId.value = edge.id
  }

  const handlePaneClick = () => {
    selectedEdgeId.value = null
    selectedNodeId.value = null
  }

  const handleRemoveSelectedEdge = () => {
    if (!selectedEdgeId.value) return
    flowEdges.value = flowEdges.value.filter((e) => e.id !== selectedEdgeId.value)
    selectedEdgeId.value = null
  }

  const selectMobileNode = (nodeId: string) => {
    selectedNodeId.value = nodeId
    drawerMode.value = 'config'
  }

  const handleUpdateNodeData = (nodeId: string, patch: Partial<DagNodeData>) => {
    flowNodes.value = flowNodes.value.map((n) =>
      n.id === nodeId ? { ...n, data: { ...(n.data || {}), ...patch } } : n,
    )
  }

  const handleDeleteNode = (nodeId: string) => {
    flowNodes.value = flowNodes.value.filter((n) => n.id !== nodeId)
    flowEdges.value = flowEdges.value.filter(
      (e) => e.source !== nodeId && e.target !== nodeId,
    )
    if (selectedNodeId.value === nodeId) {
      selectedNodeId.value = flowNodes.value[0]?.id || null
    }
  }

  onMounted(() => {
    void loadInitialData()
  })

  onBeforeUnmount(() => {
    stopDebugRun()
  })

  return {
    fitView,
    zoomIn,
    zoomOut,
    workflows,
    loadingList,
    activeWorkflow,
    editableName,
    saving,
    publishing,
    flowNodes,
    flowEdges,
    selectedNodeId,
    selectedEdgeId,
    drawerMode,
    roleList,
    modelList,
    kbList,
    hasStartNode,
    serializedNodes,
    selectedNode,
    debugging,
    debugInput,
    debugOutput,
    debugError,
    debugTimeline,
    lastDebugTraceId,
    debugMeta,
    selectWorkflow,
    handleCreateWorkflow,
    handleDeleteWorkflow,
    handleSaveDraft,
    handlePublish,
    handleAddNode,
    handleConnect,
    handleNodeClick,
    handleEdgeClick,
    handlePaneClick,
    handleRemoveSelectedEdge,
    selectMobileNode,
    handleUpdateNodeData,
    handleDeleteNode,
    openDebugDrawer,
    stopDebugRun,
    runDebugWorkflow,
  }
}
