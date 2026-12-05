<template>
  <div class="dag-empty-inspector">
    <div class="empty-header-card">
      <div class="empty-eyebrow-row">
        <span class="empty-mono-badge">DAG TOPOLOGY</span>
        <span :class="['empty-status-pill', workflowStatus]">
          {{ workflowStatus === 'published' ? `已发布 v${workflowVersion}` : '草稿态' }}
        </span>
      </div>
      <h3 class="empty-title">{{ workflowName || '当前工作流' }}</h3>
      <p class="empty-desc">
        点击画布中的任意节点即可配置提示词、模型路由、RAG 知识库与条件分支规则。
      </p>

      <div class="topology-stats-grid">
        <div class="stat-cell">
          <span class="stat-label">节点数</span>
          <strong class="stat-value">{{ nodes.length }} / 20</strong>
        </div>
        <div class="stat-cell">
          <span class="stat-label">有向连线</span>
          <strong class="stat-value">{{ edgeCount }}</strong>
        </div>
        <div class="stat-cell">
          <span class="stat-label">可编辑节点</span>
          <strong class="stat-value">{{ editableNodeCount }}</strong>
        </div>
      </div>
    </div>

    <div class="outline-section">
      <div class="section-header-row">
        <span class="section-label">画布节点速览</span>
        <span class="section-hint">点击选中配置</span>
      </div>

      <div v-if="nodes.length === 0" class="outline-empty">
        画布暂无节点，可从下方快捷添加
      </div>

      <div v-else class="outline-list">
        <button
          v-for="node in nodes"
          :key="node.id"
          type="button"
          :data-outline-node-id="node.id"
          class="outline-node-row"
          @click="emit('select-node', node.id)"
        >
          <span class="node-type-dot" :style="{ backgroundColor: getNodeColor(node.type) }" />
          <div class="node-copy">
            <span class="node-title">{{ node.data?.label || getNodeTypeLabel(node.type) }}</span>
            <span class="node-id-mono">{{ node.id }} · {{ getNodeTypeLabel(node.type) }}</span>
          </div>
          <RightOutlined class="row-arrow" />
        </button>
      </div>
    </div>

    <div class="quick-actions-section">
      <div class="section-header-row">
        <span class="section-label">快捷编排动作</span>
      </div>
      <div class="quick-actions-grid">
        <button
          type="button"
          class="quick-action-btn"
          :disabled="nodes.length >= 20"
          data-quick-add="agent"
          @click="emit('add-node', 'agent')"
        >
          <PlusOutlined />
          <span>添加智能体</span>
        </button>
        <button
          type="button"
          class="quick-action-btn"
          :disabled="nodes.length >= 20"
          data-quick-add="rag"
          @click="emit('add-node', 'rag')"
        >
          <PlusOutlined />
          <span>添加知识检索</span>
        </button>
      </div>
      <button
        type="button"
        class="debug-jump-btn"
        data-quick-debug
        @click="emit('open-debug')"
      >
        <PlayCircleOutlined />
        <span>切换到调试试跑控制台</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import {
  PlayCircleOutlined,
  PlusOutlined,
  RightOutlined,
} from '@ant-design/icons-vue'
import type { DagNodeType, DagWorkflowNode } from '@/api/workflow'

defineOptions({
  name: 'DagNodeEmptyInspector',
})

const props = defineProps<{
  workflowName: string
  workflowStatus: 'draft' | 'published'
  workflowVersion: number
  nodes: DagWorkflowNode[]
  edgeCount: number
}>()

const emit = defineEmits<{
  'select-node': [nodeId: string]
  'add-node': [type: DagNodeType]
  'open-debug': []
}>()

const NODE_TYPE_META: Record<DagNodeType, { label: string; color: string }> = {
  start: { label: '开始触发', color: '#10b981' },
  agent: { label: '智能体推理', color: '#2563eb' },
  rag: { label: '知识库检索', color: '#0284c7' },
  tool: { label: '插件工具', color: '#d97706' },
  condition: { label: '条件路由', color: '#475569' },
  end: { label: '汇聚输出', color: '#0f172a' },
}

const getNodeColor = (type: DagNodeType): string => NODE_TYPE_META[type]?.color || '#64748b'
const getNodeTypeLabel = (type: DagNodeType): string => NODE_TYPE_META[type]?.label || type

const editableNodeCount = computed(
  () => props.nodes.filter((n) => n.type !== 'start').length,
)
</script>

<style scoped lang="scss">
.dag-empty-inspector {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 14px 16px 18px;
  font-family: var(--erj-font-body);
}

.empty-header-card {
  padding: 14px;
  border-radius: var(--erj-radius-md, 10px);
  background: var(--erj-canvas, #f8fafc);
  border: 1px solid var(--erj-border, #e2e8f0);
}

.empty-eyebrow-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}

.empty-mono-badge {
  font-family: var(--erj-font-mono);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--erj-accent, #2563eb);
  background: var(--erj-accent-soft, #eff6ff);
  border: 1px solid var(--erj-accent-border, #dbeafe);
  padding: 1px 7px;
  border-radius: 4px;
}

.empty-status-pill {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 10.5px;
  font-weight: 600;
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--erj-surface-subtle, #f1f5f9);
  color: var(--erj-ink-secondary, #334155);

  &.published {
    background: var(--erj-mint-soft, #ecfdf5);
    color: var(--erj-mint-ink, #047857);
    border: 1px solid #a7f3d0;
  }
}

.empty-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 15px;
  font-weight: 700;
  color: var(--erj-ink-primary, #0f172a);
  letter-spacing: -0.02em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.empty-desc {
  margin: 5px 0 12px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--erj-ink-muted, #64748b);
}

.topology-stats-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.stat-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border-radius: var(--erj-radius-sm, 6px);
  background: var(--erj-surface, #ffffff);
  border: 1px solid var(--erj-border, #e2e8f0);
}

.stat-label {
  font-size: 10.5px;
  color: var(--erj-ink-muted, #64748b);
}

.stat-value {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 13px;
  font-weight: 700;
  color: var(--erj-ink-primary, #0f172a);
}

.outline-section,
.quick-actions-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.section-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.section-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
}

.section-hint {
  font-size: 11px;
  color: var(--erj-ink-subtle, #94a3b8);
}

.outline-empty {
  padding: 16px 12px;
  text-align: center;
  font-size: 12px;
  color: var(--erj-ink-subtle, #94a3b8);
  border: 1px dashed var(--erj-border-strong, #cbd5e1);
  border-radius: var(--erj-radius-sm, 6px);
}

.outline-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.outline-node-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 10px;
  border-radius: var(--erj-radius-sm, 6px);
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  text-align: left;
  cursor: pointer;
  transition: all 0.15s ease;

  &:hover {
    border-color: var(--erj-accent-border, #bfdbfe);
    background: var(--erj-accent-soft, #eff6ff);

    .row-arrow {
      color: var(--erj-accent, #2563eb);
      transform: translateX(2px);
    }
  }
}

.node-type-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}

.node-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.node-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.node-id-mono {
  font-family: var(--erj-font-mono);
  font-size: 10.5px;
  color: var(--erj-ink-muted, #64748b);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-arrow {
  font-size: 11px;
  color: var(--erj-ink-subtle, #94a3b8);
  flex-shrink: 0;
  transition: transform 0.15s ease, color 0.15s ease;
}

.quick-actions-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.quick-action-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 32px;
  padding: 0 10px;
  border-radius: var(--erj-radius-sm, 6px);
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  color: var(--erj-ink-primary, #0f172a);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s ease;

  &:hover:not(:disabled) {
    border-color: var(--erj-accent, #2563eb);
    color: var(--erj-accent, #2563eb);
    background: var(--erj-accent-soft, #eff6ff);
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.debug-jump-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  height: 34px;
  border-radius: var(--erj-radius-sm, 6px);
  border: 1px solid var(--erj-accent-border, #dbeafe);
  background: var(--erj-accent-soft, #eff6ff);
  color: var(--erj-accent, #2563eb);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s ease;

  &:hover {
    background: var(--erj-accent, #2563eb);
    border-color: var(--erj-accent, #2563eb);
    color: var(--erj-surface, #ffffff);
  }
}
</style>
