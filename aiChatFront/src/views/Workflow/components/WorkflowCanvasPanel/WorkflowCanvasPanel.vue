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
          <span class="section-hint">({{ flowNodes.length }}/20)</span>
        </div>

        <div class="palette-grid">
          <button
            v-for="item in PALETTE_ITEMS"
            :key="item.type"
            type="button"
            class="palette-item"
            :title="item.hint"
            :disabled="!activeWorkflow || (item.type === 'start' && hasStartNode) || flowNodes.length >= 20"
            @click="handleAddNode(item.type)"
          >
            <span
              class="palette-icon-badge"
              :style="{
                background: item.tintBg,
                color: item.deepInk,
              }"
            >
              <component :is="item.icon" :size="15" :stroke-width="1.85" />
            </span>
            <span class="palette-name">{{ item.label }}</span>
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
          <button type="button" class="zoom-btn fit" title="自适应视图" @click="fitView({ padding: 0.28, maxZoom: 0.96 })">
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
import { VueFlow } from '@vue-flow/core'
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
import DagNodeCard from '../DagNodeCard.vue'
import DagNodeEmptyInspector from '../DagNodeEmptyInspector.vue'
import DagNodeInspector from '../DagNodeInspector.vue'
import { WORKFLOW_PALETTE_LIST as PALETTE_ITEMS } from '../../workflowNodeMeta'
import AgentCollaborationTimeline from '@/views/Chat/components/AgentCollaborationTimeline.vue'
import type { WorkflowCanvasPanelProps } from './WorkflowCanvasPanel.types'
import { useWorkflowCanvasPanel } from './WorkflowCanvasPanel'

defineOptions({
  name: 'WorkflowCanvasPanel',
})

const props = defineProps<WorkflowCanvasPanelProps>()

const emit = defineEmits<{
  (e: 'open-trace', traceId: string): void
}>()

const {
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
} = useWorkflowCanvasPanel(props)
</script>

<style>
@import '@vue-flow/core/dist/style.css';
@import '@vue-flow/core/dist/theme-default.css';
</style>

<style scoped lang="scss" src="./WorkflowCanvasPanel.scss"></style>
