<template>
  <div class="canvas-workspace">
    <!-- 左侧：工作流目录 + 6类核心节点面板 -->
    <aside class="canvas-left-rail">
      <div class="rail-section">
        <div class="section-header">
          <span class="section-title">工作流目录 ({{ workflows.length }})</span>
          <button
            type="button"
            class="mini-ceramic-btn"
            title="新建工作流"
            @click="handleCreateWorkflow"
          >
            <Plus :size="13" :stroke-width="2" />
            <span>新建</span>
          </button>
        </div>

        <div v-if="loadingList" class="skeleton-stack">
          <div v-for="i in 3" :key="i" class="wf-skeleton-row" />
        </div>

        <div v-else-if="workflows.length === 0" class="rail-empty">
          暂无工作流，点击「新建」快速起步
        </div>

        <div v-else class="wf-list">
          <div
            v-for="wf in workflows"
            :key="wf.id"
            :class="['wf-list-item', { active: activeWorkflow?.id === wf.id }]"
            @click="selectWorkflow(wf.id)"
          >
            <span class="wf-name" :title="wf.name">{{ wf.name }}</span>
            <div class="wf-item-right">
              <span :class="['wf-status-pill', wf.status]">
                {{ wf.status === 'published' ? `已发布 v${wf.version}` : '草稿' }}
              </span>
              <a-popconfirm
                title="确定删除此工作流？"
                ok-text="删除"
                cancel-text="取消"
                @confirm.stop="handleDeleteWorkflow(wf.id)"
              >
                <button
                  type="button"
                  class="wf-del-icon"
                  title="删除"
                  @click.stop
                >
                  <Trash2 :size="13" :stroke-width="1.8" />
                </button>
              </a-popconfirm>
            </div>
          </div>
        </div>
      </div>

      <div class="rail-section node-palette-section">
        <div class="section-header">
          <span class="section-title">组件节点库</span>
          <span class="section-hint">点击添加 ({{ flowNodes.length }}/20)</span>
        </div>

        <div class="palette-grid">
          <button
            v-for="item in PALETTE_ITEMS"
            :key="item.type"
            type="button"
            class="palette-item"
            :disabled="!activeWorkflow || (item.type === 'start' && hasStartNode) || flowNodes.length >= 20"
            @click="handleAddNode(item.type)"
          >
            <span
              class="palette-icon-badge"
              :style="{
                background: item.badgeGrad,
                borderColor: item.tintBorder,
                color: item.deepInk,
              }"
            >
              <component :is="item.icon" :size="15" :stroke-width="1.9" />
            </span>
            <div class="palette-text">
              <span class="palette-name">{{ item.label }}</span>
              <span class="palette-desc">{{ item.hint }}</span>
            </div>
          </button>
        </div>
      </div>
    </aside>

    <!-- 中央：Vue Flow 编排画布 -->
    <main class="canvas-center-stage">
      <div class="stage-toolbar">
        <div class="toolbar-left">
          <template v-if="activeWorkflow">
            <a-input
              v-model:value="editableName"
              class="wf-title-input"
              placeholder="输入工作流名称"
            />
            <span :class="['stage-badge', activeWorkflow.status]">
              {{ activeWorkflow.status === 'published' ? `线上快照 v${activeWorkflow.version}` : '草稿编辑态' }}
            </span>
            <span class="stage-topology-pill">
              {{ flowNodes.length }} 节点 · {{ flowEdges.length }} 连线
            </span>
          </template>
          <span v-else class="toolbar-empty-hint">请选择或新建一条 DAG 工作流</span>
        </div>

        <div v-if="activeWorkflow" class="toolbar-actions">
          <button
            v-if="selectedEdgeId"
            type="button"
            class="stitch-tool-btn danger"
            @click="handleRemoveSelectedEdge"
          >
            <Unlink2 :size="14" :stroke-width="1.9" />
            <span>断开连线</span>
          </button>

          <button
            type="button"
            class="stitch-tool-btn"
            :disabled="saving"
            @click="handleSaveDraft"
          >
            <Save :size="14" :stroke-width="1.9" />
            <span>{{ saving ? '保存中...' : '保存草稿' }}</span>
          </button>

          <button
            type="button"
            class="stitch-tool-btn"
            :disabled="debugging"
            @click="openDebugDrawer"
          >
            <Play :size="14" :stroke-width="1.9" />
            <span>{{ debugging ? '运行中...' : '调试运行' }}</span>
          </button>

          <button
            type="button"
            class="stitch-tool-btn primary"
            :disabled="publishing || saving"
            @click="handlePublish"
          >
            <CloudUpload :size="14" :stroke-width="1.9" />
            <span>{{ publishing ? '发布中...' : '发布快照' }}</span>
          </button>
        </div>
      </div>

      <!-- 移动端/窄屏提示 -->
      <div v-if="activeWorkflow" class="mobile-workflow-outline">
        <div class="mobile-outline-tip">当前为紧凑视图，按拓扑顺序展示节点（桌面端可自由拖拽连线）</div>
        <div class="mobile-node-chips">
          <button
            v-for="node in flowNodes"
            :key="node.id"
            type="button"
            :class="['mobile-node-chip', { active: selectedNodeId === node.id }]"
            @click="selectMobileNode(node.id)"
          >
            <span>{{ node.data?.label || node.type }}</span>
            <span class="chip-type">{{ node.type }}</span>
          </button>
        </div>
      </div>

      <div class="vue-flow-canvas-host">
        <VueFlow
          v-if="activeWorkflow"
          v-model:nodes="flowNodes"
          v-model:edges="flowEdges"
          :default-viewport="{ x: 40, y: 40, zoom: 0.95 }"
          :min-zoom="0.35"
          :max-zoom="1.8"
          fit-view-on-init
          @connect="handleConnect"
          @node-click="handleNodeClick"
          @edge-click="handleEdgeClick"
          @pane-click="handlePaneClick"
        >
          <template #node-start="nodeProps">
            <DagNodeCard v-bind="nodeProps" type="start" />
          </template>
          <template #node-agent="nodeProps">
            <DagNodeCard v-bind="nodeProps" type="agent" />
          </template>
          <template #node-rag="nodeProps">
            <DagNodeCard v-bind="nodeProps" type="rag" />
          </template>
          <template #node-tool="nodeProps">
            <DagNodeCard v-bind="nodeProps" type="tool" />
          </template>
          <template #node-condition="nodeProps">
            <DagNodeCard v-bind="nodeProps" type="condition" />
          </template>
          <template #node-end="nodeProps">
            <DagNodeCard v-bind="nodeProps" type="end" />
          </template>
        </VueFlow>

        <div v-else class="canvas-placeholder">
          <div class="placeholder-icon-badge">
            <Workflow :size="26" :stroke-width="1.6" />
          </div>
          <p class="placeholder-title">点击左侧「新建」或选择已有工作流进入可视化 DAG 编排</p>
          <p class="placeholder-sub">支持 6 类节点自由连线、条件分支路由与实时 SSE 链路调试</p>
        </div>

        <div v-if="activeWorkflow" class="canvas-zoom-bar">
          <button type="button" class="zoom-btn" title="放大" @click="zoomIn()">
            <Plus :size="14" :stroke-width="2" />
          </button>
          <button type="button" class="zoom-btn" title="缩小" @click="zoomOut()">
            <Minus :size="14" :stroke-width="2" />
          </button>
          <button type="button" class="zoom-btn fit" title="自适应视图" @click="fitView({ padding: 0.24, maxZoom: 1.05 })">
            <Maximize2 :size="13" :stroke-width="1.9" />
            <span>适配画布</span>
          </button>
        </div>
      </div>
    </main>

    <!-- 右侧：属性配置抽屉 / 空态拓扑总览 / SSE 调试控制台 -->
    <aside v-if="activeWorkflow" class="canvas-right-drawer">
      <div class="drawer-tab-strip">
        <button
          type="button"
          :class="['drawer-tab', { active: drawerMode === 'config' }]"
          @click="drawerMode = 'config'"
        >
          节点属性
        </button>
        <button
          type="button"
          :class="['drawer-tab', { active: drawerMode === 'debug' }]"
          @click="drawerMode = 'debug'"
        >
          调试试跑
        </button>
      </div>

      <div v-if="drawerMode === 'config'" class="drawer-body">
        <DagNodeInspector
          v-if="selectedNode"
          :node="selectedNode"
          :all-nodes="serializedNodes"
          :role-list="roleList"
          :model-list="modelList"
          :kb-list="kbList"
          @update-node-data="handleUpdateNodeData"
          @delete-node="handleDeleteNode"
        />
        <DagNodeEmptyInspector
          v-else
          :workflow-name="editableName || activeWorkflow.name"
          :workflow-status="activeWorkflow.status"
          :workflow-version="activeWorkflow.version"
          :nodes="serializedNodes"
          :edge-count="flowEdges.length"
          @select-node="selectMobileNode"
          @add-node="handleAddNode"
          @open-debug="openDebugDrawer"
        />
      </div>

      <div v-else class="drawer-body debug-console">
        <div class="debug-input-group">
          <label class="debug-label">测试输入 (start.input)</label>
          <a-textarea
            v-model:value="debugInput"
            :rows="3"
            placeholder="输入问题以触发工作流草稿 SSE 调试..."
            :disabled="debugging"
          />
          <div class="debug-action-row">
            <button
              v-if="debugging"
              type="button"
              class="debug-run-btn danger"
              @click="stopDebugRun"
            >
              <Square :size="13" :stroke-width="2" />
              <span>停止运行</span>
            </button>
            <button
              v-else
              type="button"
              class="debug-run-btn primary"
              :disabled="!debugInput.trim()"
              @click="runDebugWorkflow"
            >
              <Play :size="13" :stroke-width="2" />
              <span>执行工作流试跑</span>
            </button>

            <button
              v-if="lastDebugTraceId"
              type="button"
              class="trace-jump-chip"
              @click="emit('open-trace', lastDebugTraceId)"
            >
              <span>Trace: {{ lastDebugTraceId.slice(0, 12) }}</span>
              <ArrowUpRight :size="12" :stroke-width="2" />
            </button>
          </div>
        </div>

        <div v-if="debugError" class="debug-error-box">
          {{ debugError }}
        </div>

        <AgentCollaborationTimeline
          v-if="debugTimeline.length > 0"
          :timeline="debugTimeline"
        />

        <div v-if="debugOutput" class="debug-output-card">
          <div class="debug-output-head">
            <span>最终收敛输出</span>
            <span v-if="debugMeta" class="debug-meta-mono">
              {{ debugMeta.durationMs }} ms · {{ debugMeta.totalTokens }} tok · {{ debugMeta.chargedCredits }} 积分
            </span>
          </div>
          <pre class="debug-output-pre">{{ debugOutput }}</pre>
        </div>
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import {
  VueFlow,
  useVueFlow,
  MarkerType,
  type Connection,
  type Edge,
  type Node,
} from '@vue-flow/core'
import {
  ArrowUpRight,
  CloudUpload,
  Maximize2,
  Minus,
  Play,
  Plus,
  Save,
  Square,
  Trash2,
  Unlink2,
  Workflow,
} from 'lucide-vue-next'
import DagNodeCard from './DagNodeCard.vue'
import DagNodeEmptyInspector from './DagNodeEmptyInspector.vue'
import DagNodeInspector from './DagNodeInspector.vue'
import { WORKFLOW_PALETTE_LIST } from '../workflowNodeMeta'
import AgentCollaborationTimeline from '@/views/Chat/components/AgentCollaborationTimeline.vue'
import {
  createWorkflow,
  debugRunWorkflowStream,
  deleteWorkflow,
  getWorkflowList,
  publishWorkflow,
  updateWorkflow,
  type DagNodeData,
  type DagNodeRuntimeStatus,
  type DagNodeType,
  type DagWorkflowGraph,
  type DagWorkflowNode,
  type WorkflowItem,
} from '@/api/workflow'
import { getRoleList, type AgentRole } from '@/api/channel'
import { getActiveModels, type BackendAiModel } from '@/api/model'
import { getKnowledgeBases } from '@/api/knowledge'
import type { KnowledgeBaseItem } from '@/interface/knowledge'
import type { SwarmTimelineEvent } from '@/interface/chat'

const props = defineProps<{
  initialWorkflowId?: string
}>()

const emit = defineEmits<{
  (e: 'open-trace', traceId: string): void
}>()

const PALETTE_ITEMS = WORKFLOW_PALETTE_LIST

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
const drawerMode = ref<'config' | 'debug'>('config')

const roleList = ref<AgentRole[]>([])
const modelList = ref<BackendAiModel[]>([])
const kbList = ref<KnowledgeBaseItem[]>([])

// 实时运行态注入给 DagNodeCard
const runtimeStatusMap = ref<Record<string, DagNodeRuntimeStatus>>({})
const runtimeDurationMap = ref<Record<string, number>>({})
const runtimeErrorMap = ref<Record<string, string>>({})
provide('dagRuntimeState', {
  statusMap: runtimeStatusMap,
  durationMap: runtimeDurationMap,
  errorMap: runtimeErrorMap,
})

// 调试状态
const debugging = ref(false)
const debugInput = ref('')
const debugOutput = ref('')
const debugError = ref('')
const debugTimeline = ref<SwarmTimelineEvent[]>([])
const lastDebugTraceId = ref<string | null>(null)
const debugMeta = ref<{
  durationMs: number
  totalTokens: number
  chargedCredits: number
} | null>(null)
let debugStreamController: { close: () => void } | null = null

const hasStartNode = computed(() =>
  flowNodes.value.some((n) => n.type === 'start'),
)

const serializedNodes = computed<DagWorkflowNode[]>(() =>
  flowNodes.value.map((n) => ({
    id: n.id,
    type: (n.type || 'agent') as DagNodeType,
    position: { x: Math.round(n.position.x), y: Math.round(n.position.y) },
    data: { ...(n.data || { label: '' }) },
  })),
)

const selectedNode = computed<DagWorkflowNode | null>(() => {
  if (!selectedNodeId.value) return null
  return serializedNodes.value.find((n) => n.id === selectedNodeId.value) || null
})

// 默认静态连线为银灰，选中、关联当前选中节点或调试流经时动态高亮为钴蓝
const buildEdgeStyle = (highlighted = false, animated = false) => {
  const stroke = highlighted || animated ? '#2563EB' : '#94A3B8'
  return {
    type: 'default',
    animated,
    markerEnd: {
      type: MarkerType.ArrowClosed,
      color: stroke,
    },
    style: {
      stroke,
      strokeWidth: highlighted || animated ? 2.25 : 1.75,
    },
  }
}

const syncEdgeHighlights = () => {
  if (flowEdges.value.length === 0) return
  const activeNodeId = selectedNodeId.value
  const activeEdgeId = selectedEdgeId.value
  const isRunning = debugging.value
  flowEdges.value = flowEdges.value.map((edge) => {
    const isHighlighted =
      isRunning ||
      edge.id === activeEdgeId ||
      (Boolean(activeNodeId) && (edge.source === activeNodeId || edge.target === activeNodeId))
    return {
      ...edge,
      ...buildEdgeStyle(isHighlighted, isRunning),
    }
  })
}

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
      label: e.label || (e.sourceHandle && e.sourceHandle !== 'else' ? e.sourceHandle : undefined),
      ...buildEdgeStyle(isIncident, false),
    }
  })

  debugInput.value =
    (startNode?.data as DagNodeData)?.defaultInput ||
    '请帮我总结近期重点数据与执行建议'

  runtimeStatusMap.value = {}
  runtimeDurationMap.value = {}
  runtimeErrorMap.value = {}

  await nextTick()
  void fitView({ padding: 0.24, maxZoom: 1.05 })
}

const selectWorkflow = async (id: string) => {
  const found = workflows.value.find((w) => w.id === id)
  if (!found) return
  activeWorkflow.value = found
  editableName.value = found.name
  drawerMode.value = 'config'
  await hydrateGraphIntoCanvas(found.draftGraph || { nodes: [], edges: [] })
}

const getErrorMessage = (err: unknown, fallback: string): string =>
  err instanceof Error && err.message ? err.message : fallback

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
    message.error(getErrorMessage(err, '加载工作流列表失败'))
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
    message.error(getErrorMessage(err, '新建工作流失败'))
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
    message.error(getErrorMessage(err, '删除工作流失败'))
  }
}

const buildCurrentGraphPayload = (): DagWorkflowGraph => ({
  nodes: serializedNodes.value,
  edges: flowEdges.value.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    sourceHandle: e.sourceHandle || null,
    targetHandle: e.targetHandle || null,
    label: typeof e.label === 'string' ? e.label : undefined,
  })),
})

const handleSaveDraft = async (): Promise<boolean> => {
  if (!activeWorkflow.value) return false
  try {
    saving.value = true
    const res = await updateWorkflow(activeWorkflow.value.id, {
      name: editableName.value.trim() || activeWorkflow.value.name,
      draftGraph: buildCurrentGraphPayload(),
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
    message.error(getErrorMessage(err, '草稿校验或保存失败'))
    return false
  } finally {
    saving.value = false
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
    message.error(getErrorMessage(err, '发布失败'))
  } finally {
    publishing.value = false
  }
}

// 碰撞检测式网格排布，避免连续新增节点互相叠压遮挡
const findNextNodePosition = (): { x: number; y: number } => {
  const nodes = flowNodes.value
  if (nodes.length === 0) return { x: 80, y: 160 }

  const CLEARANCE_X = 256
  const CLEARANCE_Y = 188
  const isOccupied = (cx: number, cy: number) =>
    nodes.some(
      (n) => Math.abs(n.position.x - cx) < CLEARANCE_X && Math.abs(n.position.y - cy) < CLEARANCE_Y,
    )

  const baseY = Math.round(nodes[0]?.position.y ?? 160)
  const minX = nodes.reduce((acc, n) => Math.min(acc, n.position.x), 80)

  for (let row = 0; row < 5; row++) {
    const cy = baseY + row * 204
    for (let col = 0; col < 6; col++) {
      const cx = minX + col * 276
      if (!isOccupied(cx, cy)) {
        return { x: cx, y: cy }
      }
    }
  }

  const maxX = nodes.reduce((acc, n) => Math.max(acc, n.position.x), 80)
  return { x: maxX + 276, y: baseY }
}

const handleAddNode = (type: DagNodeType) => {
  if (!activeWorkflow.value || flowNodes.value.length >= 20) return
  const index = flowNodes.value.length + 1
  const id = `${type}_${Date.now().toString(36).slice(-4)}`
  const defaultLabels: Record<DagNodeType, string> = {
    start: '触发输入',
    agent: `分析智能体 ${index}`,
    rag: '知识库召回',
    tool: '插件工具',
    condition: '条件分支',
    end: '输出汇总',
  }

  const extraData: Partial<DagNodeData> = {}
  if (type === 'condition') {
    extraData.rules = [
      {
        id: 'branch_1',
        label: '规则分支',
        variable: 'start.input',
        operator: 'not_empty',
        value: '',
      },
    ]
  } else if (type === 'tool') {
    extraData.toolName = 'calculator'
    extraData.argsTemplate = { expression: '1+1' }
  } else if (type === 'agent') {
    extraData.promptTemplate = '{{start.input}}'
  }

  const position = findNextNodePosition()
  flowNodes.value.push({
    id,
    type,
    position,
    data: { label: defaultLabels[type], ...extraData },
  })
  selectedNodeId.value = id
  drawerMode.value = 'config'
  void nextTick(() => {
    void fitView({ padding: 0.24, maxZoom: 1.05 })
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

const openDebugDrawer = () => {
  drawerMode.value = 'debug'
  if (!debugInput.value.trim()) {
    const startNode = flowNodes.value.find((n) => n.type === 'start')
    debugInput.value =
      (startNode?.data as DagNodeData)?.defaultInput ||
      '请分析并输出今日工作建议'
  }
}

const stopDebugRun = () => {
  debugStreamController?.close()
  debugStreamController = null
  debugging.value = false
  syncEdgeHighlights()
}

const runDebugWorkflow = async () => {
  if (!activeWorkflow.value || !debugInput.value.trim()) return
  const ok = await handleSaveDraft()
  if (!ok) return

  drawerMode.value = 'debug'
  debugging.value = true
  debugOutput.value = ''
  debugError.value = ''
  debugTimeline.value = []
  debugMeta.value = null
  lastDebugTraceId.value = null
  runtimeStatusMap.value = {}
  runtimeDurationMap.value = {}
  runtimeErrorMap.value = {}
  flowEdges.value = flowEdges.value.map((e) => ({ ...e, ...buildEdgeStyle(true, true) }))

  debugStreamController = debugRunWorkflowStream(
    activeWorkflow.value.id,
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
            syncEdgeHighlights()
            break
          case 'error':
            debugError.value = evt.error || '运行异常'
            debugging.value = false
            syncEdgeHighlights()
            break
        }
      },
      onError: (errMsg) => {
        debugError.value = errMsg
        debugging.value = false
        syncEdgeHighlights()
      },
    },
  )
}

onMounted(() => {
  void loadInitialData()
})

onBeforeUnmount(() => {
  stopDebugRun()
})
</script>

<style>
@import '@vue-flow/core/dist/style.css';
@import '@vue-flow/core/dist/theme-default.css';
</style>

<style scoped>
.canvas-workspace {
  display: flex;
  flex: 1;
  min-height: calc(100vh - 100px);
  background-color: #eff3f8;
  overflow: hidden;
  font-family: var(--erj-font-body);
}

.canvas-left-rail {
  width: 260px;
  flex-shrink: 0;
  margin: 0;
  border-right: 1px solid var(--erj-border);
  background: #fafbfd;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
}

.rail-section {
  padding: 16px;
  border-bottom: 1px solid #e6ecf4;
}

.rail-section:last-child {
  border-bottom: none;
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.section-title {
  font-family: var(--erj-font-display);
  font-size: 13.5px;
  font-weight: 700;
  color: var(--erj-ink-primary);
}

.section-hint {
  font-family: var(--erj-font-mono);
  font-size: 11px;
  color: var(--erj-ink-subtle);
  font-variant-numeric: tabular-nums;
}

.mini-ceramic-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid #cbd5e1;
  background: linear-gradient(180deg, #ffffff 0%, #f8fafc 100%);
  color: var(--erj-ink-secondary);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: var(--erj-shadow-ceramic-btn);
  transition: all 0.15s ease;
}

.mini-ceramic-btn:hover {
  border-color: var(--erj-accent-border);
  color: var(--erj-accent);
  box-shadow: var(--erj-shadow-ceramic-btn-hover);
}

.skeleton-stack {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.wf-skeleton-row {
  height: 38px;
  border-radius: 8px;
  background: var(--erj-surface-subtle);
  animation: wf-pulse 1.4s infinite ease-in-out;
}

@keyframes wf-pulse {
  0%, 100% { opacity: 0.45; }
  50% { opacity: 0.9; }
}

.rail-empty {
  font-size: 12px;
  color: var(--erj-ink-muted);
  padding: 12px 4px;
}

.wf-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
  max-height: 240px;
  overflow-y: auto;
}

.wf-list-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 38px;
  padding: 7px 10px 7px 12px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.wf-list-item:hover {
  background: #ffffff;
  border-color: #e6ecf4;
}

.wf-list-item:hover .wf-del-icon {
  opacity: 1;
}

.wf-list-item.active {
  background: #eaf1fc;
  border-color: #d4e3fa;
  box-shadow: inset 3px 0 0 var(--erj-accent);
}

.wf-name {
  flex: 1;
  min-width: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.wf-item-right {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.wf-status-pill {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 5px;
  background: #e2e8f0;
  color: var(--erj-ink-secondary);
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
}

.wf-status-pill.published {
  background: var(--erj-mint-soft);
  color: var(--erj-mint-ink);
  border: 1px solid #bbf7d0;
}

.wf-del-icon {
  opacity: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 5px;
  border: none;
  background: transparent;
  color: var(--erj-ink-subtle);
  cursor: pointer;
  transition: opacity 0.14s ease, color 0.14s ease, background-color 0.14s ease;
}

.wf-del-icon:hover {
  color: var(--erj-coral);
  background: var(--erj-coral-soft);
}

.palette-grid {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.palette-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 44px;
  text-align: left;
  padding: 7px 10px;
  border-radius: 10px;
  border: 1px solid #e2e8f0;
  background: #ffffff;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03), var(--erj-highlight-inset);
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease;
}

.palette-item:hover:not(:disabled) {
  border-color: #93c5fd;
  background: #f8fbff;
  transform: translateX(2px);
  box-shadow: 0 4px 12px -2px rgba(37, 99, 235, 0.12);
}

.palette-item:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.palette-icon-badge {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: 1px solid transparent;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.88), 0 1px 2px rgba(15, 23, 42, 0.06);
}

.palette-text {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.palette-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  line-height: 1.25;
}

.palette-desc {
  font-size: 11px;
  color: var(--erj-ink-muted);
  line-height: 1.25;
}

.canvas-center-stage {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background-color: #eff3f8;
  background-image: radial-gradient(rgba(148, 163, 184, 0.38) 1.1px, transparent 1.1px);
  background-size: 16px 16px;
}

.stage-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 50px;
  margin: 16px 20px 0;
  padding: 8px 16px;
  border: 1px solid #dfe6f0;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(12px);
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.05), var(--erj-highlight-inset);
  flex-wrap: wrap;
}

.toolbar-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.wf-title-input {
  width: 184px;
  font-family: var(--erj-font-display);
  font-size: 15.5px;
  font-weight: 700;
  color: var(--erj-ink-primary);
  border-color: transparent;
  background: transparent;
  box-shadow: none;
  padding: 2px 8px;
  border-radius: 7px;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.wf-title-input:hover {
  border-color: #dbe3ee;
  background: #f8fafc;
}

.wf-title-input:focus {
  border-color: var(--erj-accent);
  background: #ffffff;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.1);
}

.stage-badge {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  font-weight: 600;
  padding: 3px 9px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-secondary);
}

.stage-badge.published {
  background: var(--erj-mint-soft);
  color: var(--erj-mint);
  border: 1px solid #bbf7d0;
}

.stage-topology-pill {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.toolbar-empty-hint {
  font-size: 13px;
  color: var(--erj-ink-muted);
}

.toolbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.stitch-tool-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 34px;
  padding: 0 14px;
  font-size: 13px;
  font-weight: 600;
  border-radius: 8px;
  border: 1px solid #cbd5e1;
  background: linear-gradient(180deg, #ffffff 0%, #f8fafc 100%);
  color: var(--erj-ink-secondary);
  box-shadow: var(--erj-shadow-ceramic-btn);
  cursor: pointer;
  transition: all 0.16s var(--erj-ease-spring);
}

.stitch-tool-btn:hover:not(:disabled) {
  border-color: #94a3b8;
  background: linear-gradient(180deg, #ffffff 0%, #f1f5f9 100%);
  box-shadow: var(--erj-shadow-ceramic-btn-hover);
}

.stitch-tool-btn.primary {
  background: linear-gradient(180deg, #3b82f6 0%, #2563eb 100%);
  border-color: #1d4ed8;
  color: #ffffff;
  box-shadow: var(--erj-shadow-cta);
}

.stitch-tool-btn.primary:hover:not(:disabled) {
  background: linear-gradient(180deg, #2563eb 0%, #1d4ed8 100%);
  box-shadow: var(--erj-shadow-cta-hover);
}

.stitch-tool-btn.danger {
  color: var(--erj-coral);
  border-color: #fecaca;
  background: var(--erj-coral-soft);
  box-shadow: none;
}

.stitch-tool-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.vue-flow-canvas-host {
  position: relative;
  flex: 1;
  min-height: 460px;
  background: transparent;
}

.canvas-placeholder {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 32px;
  text-align: center;
}

.placeholder-icon-badge {
  width: 56px;
  height: 56px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.94);
  border: 1px solid #d8e2f0;
  color: var(--erj-accent);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-shadow: var(--erj-shadow-card), var(--erj-highlight-inset);
}

.placeholder-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 14.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.placeholder-sub {
  margin: 0;
  font-size: 12.5px;
  color: var(--erj-ink-muted);
}

.canvas-zoom-bar {
  position: absolute;
  left: 20px;
  bottom: 18px;
  height: 34px;
  display: inline-flex;
  align-items: stretch;
  background: rgba(255, 255, 255, 0.92);
  backdrop-filter: blur(8px);
  border: 1px solid #dfe6f0;
  border-radius: 10px;
  overflow: hidden;
  box-shadow: var(--erj-shadow-card);
  z-index: 5;
}

.zoom-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border: none;
  border-right: 1px solid #e6ecf4;
  background: transparent;
  color: var(--erj-ink-secondary);
  font-family: var(--erj-font-body);
  padding: 0 11px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.zoom-btn:last-child {
  border-right: none;
}

.zoom-btn:hover {
  background: #f1f5f9;
  color: var(--erj-accent);
}

.canvas-right-drawer {
  width: 328px;
  flex-shrink: 0;
  margin: 0;
  border-left: 1px solid var(--erj-border);
  background: var(--erj-surface);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.drawer-tab-strip {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  border-bottom: 1px solid #e6ecf4;
  background: #f8fafc;
}

.drawer-tab {
  border: none;
  background: transparent;
  padding: 11px 10px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-muted);
  cursor: pointer;
  border-bottom: 2px solid transparent;
  transition: color 0.15s ease, background-color 0.15s ease;
}

.drawer-tab:hover {
  color: var(--erj-ink-primary);
}

.drawer-tab.active {
  background: #ffffff;
  color: var(--erj-accent);
  border-bottom-color: var(--erj-accent);
}

.drawer-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: #cbd5e1 transparent;
}

.drawer-body::-webkit-scrollbar {
  width: 4px;
}

.drawer-body::-webkit-scrollbar-thumb {
  background: #cbd5e1;
  border-radius: 999px;
}

.debug-console {
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.debug-input-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.debug-label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-secondary);
}

.debug-action-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.debug-run-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 34px;
  padding: 0 14px;
  border-radius: 8px;
  border: 1px solid transparent;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.16s ease;
}

.debug-run-btn.primary {
  background: linear-gradient(180deg, #3b82f6 0%, #2563eb 100%);
  border-color: #1d4ed8;
  color: #ffffff;
  box-shadow: var(--erj-shadow-cta);
}

.debug-run-btn.primary:hover:not(:disabled) {
  background: linear-gradient(180deg, #2563eb 0%, #1d4ed8 100%);
  box-shadow: var(--erj-shadow-cta-hover);
}

.debug-run-btn.danger {
  background: var(--erj-coral-soft);
  border-color: #fecaca;
  color: var(--erj-coral);
}

.debug-run-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
  box-shadow: none;
}

.trace-jump-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-radius: 7px;
  border: 1px solid var(--erj-accent-border);
  background: var(--erj-accent-soft);
  color: var(--erj-accent);
  font-size: 11px;
  font-weight: 600;
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: background-color 0.14s ease;
}

.trace-jump-chip:hover {
  background: #dbeafe;
}

.debug-error-box {
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--erj-coral-soft);
  border: 1px solid #fecaca;
  color: var(--erj-error);
  font-size: 12px;
}

.debug-output-card {
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #f8fafc;
  overflow: hidden;
}

.debug-output-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 12px;
  background: #ffffff;
  border-bottom: 1px solid #eef2f7;
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.debug-meta-mono {
  font-size: 11px;
  font-weight: 500;
  color: var(--erj-ink-muted);
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
}

.debug-output-pre {
  margin: 0;
  padding: 10px 12px;
  font-size: 12px;
  line-height: 1.55;
  color: var(--erj-ink-secondary);
  white-space: pre-wrap;
  word-break: break-word;
  font-family: inherit;
}

.mobile-workflow-outline {
  display: none;
}

@media (max-width: 768px) {
  .canvas-workspace {
    flex-direction: column;
  }

  .canvas-left-rail {
    width: 100%;
    max-height: 220px;
    border-right: none;
    border-bottom: 1px solid var(--erj-border);
  }

  .node-palette-section {
    display: none;
  }

  .canvas-right-drawer {
    width: 100%;
    border-left: none;
    border-top: 1px solid var(--erj-border);
  }

  .mobile-workflow-outline {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px 12px;
    border-bottom: 1px solid var(--erj-border);
    background: var(--erj-canvas);
  }

  .mobile-outline-tip {
    font-size: 11px;
    color: var(--erj-ink-muted);
  }

  .mobile-node-chips {
    display: flex;
    gap: 6px;
    overflow-x: auto;
  }

  .mobile-node-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 8px;
    border-radius: var(--erj-radius-sm);
    border: 1px solid var(--erj-border);
    background: var(--erj-surface);
    font-size: 12px;
    white-space: nowrap;
  }

  .mobile-node-chip.active {
    border-color: var(--erj-accent);
    color: var(--erj-accent);
  }

  .chip-type {
    font-size: 10px;
    color: var(--erj-ink-subtle);
    font-family: var(--erj-font-mono);
  }
}
</style>
