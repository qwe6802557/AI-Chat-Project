<template>
  <div
    :class="[
      'dag-node-card',
      `node-type-${type}`,
      `runtime-${runtimeStatus || 'idle'}`,
      { 'is-selected': selected },
    ]"
    :style="nodeThemeVars"
  >
    <span v-if="selected" class="node-selected-pill">已选中</span>

    <Handle
      v-if="type !== 'start'"
      type="target"
      :position="Position.Left"
      class="dag-handle target-handle"
    />

    <div class="node-shell">
      <div class="node-top-ribbon" />

      <div class="node-cap-header">
        <div class="cap-left">
          <component :is="meta.icon" :size="14" :stroke-width="2" class="cap-icon" />
          <span class="cap-label">{{ meta.shortLabel }}</span>
        </div>
        <div class="cap-right">
          <span class="node-type-code">{{ meta.code }}</span>
          <span v-if="runtimeStatus" :class="['runtime-dot', runtimeStatus]" :title="statusLabel" />
        </div>
      </div>

      <div class="node-body">
        <div class="node-title" :title="data?.label || meta.defaultLabel">
          {{ data?.label || meta.defaultLabel }}
        </div>

        <div v-if="subtitleText" class="node-subtitle" :title="subtitleText">
          {{ subtitleText }}
        </div>

        <div v-if="type === 'condition'" class="condition-branches-preview">
          <div
            v-for="rule in conditionRules"
            :key="rule.id"
            class="branch-row"
          >
            <span class="branch-pill">{{ rule.label || rule.id }}</span>
            <Handle
              :id="rule.id"
              type="source"
              :position="Position.Right"
              class="dag-handle branch-handle"
            />
          </div>
          <div class="branch-row is-else">
            <span class="branch-pill">默认 Else</span>
            <Handle
              id="else"
              type="source"
              :position="Position.Right"
              class="dag-handle branch-handle"
            />
          </div>
        </div>
      </div>

      <div class="node-footer-slot">
        <span class="output-var-pill">{{ outputVarName }}</span>
        <div v-if="durationMs !== undefined || errorText" class="node-telemetry-inline">
          <span v-if="durationMs !== undefined" class="telemetry-ms">{{ durationMs }} ms</span>
          <span v-if="errorText" class="telemetry-err" :title="errorText">执行异常</span>
        </div>
      </div>
    </div>

    <Handle
      v-if="type !== 'end' && type !== 'condition'"
      type="source"
      :position="Position.Right"
      class="dag-handle source-handle"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, inject, type Ref } from 'vue'
import { Handle, Position } from '@vue-flow/core'
import type { DagNodeData, DagNodeRuntimeStatus, DagNodeType } from '@/api/workflow'
import { WORKFLOW_NODE_META } from '../workflowNodeMeta'

export interface DagRuntimeInjection {
  statusMap: Ref<Record<string, DagNodeRuntimeStatus>>
  durationMap: Ref<Record<string, number>>
  errorMap: Ref<Record<string, string>>
}

const props = defineProps<{
  id: string
  type: DagNodeType
  data: DagNodeData
  selected?: boolean
}>()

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
      return d.description || '会话输入与变量入口'
    case 'agent':
      if (d.modelId) return `模型: ${d.modelId}`
      if (d.roleId) return '已绑定智能体角色'
      return d.description || '自动匹配默认推理模型'
    case 'rag': {
      const cnt = d.knowledgeBaseIds?.length || 0
      return cnt > 0 ? `已挂载 ${cnt} 个知识库 · Top ${d.topK || 5}` : '尚未选择目标知识库'
    }
    case 'tool':
      return d.toolName ? `插件: ${d.toolName}` : '尚未选择内置工具'
    case 'condition':
      return `${conditionRules.value.length} 条分支规则 + Else`
    case 'end':
      return d.responseTemplate ? '已配置模板汇总输出' : '自动汇聚末层节点结果'
    default:
      return d.description || ''
  }
})
</script>

<style scoped>
.dag-node-card {
  position: relative;
  display: flex;
  width: 228px;
  background: var(--erj-surface);
  border: 1px solid #d8e1ee;
  border-radius: 12px;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.05), 0 10px 22px -8px rgba(15, 23, 42, 0.08);
  transition: transform 0.16s var(--erj-ease-spring), border-color 0.16s ease, box-shadow 0.16s ease, opacity 0.2s ease;
  font-family: var(--erj-font-body);
  overflow: visible;
}

.dag-node-card:hover {
  border-color: #b6c4d8;
  box-shadow: 0 4px 10px rgba(15, 23, 42, 0.06), 0 14px 28px -8px rgba(15, 23, 42, 0.11);
}

.dag-node-card.is-selected {
  background: #ffffff;
  border: 2px solid var(--erj-accent);
  box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.16), 0 12px 28px -6px rgba(37, 99, 235, 0.24);
}

.dag-node-card.runtime-running {
  border-color: var(--erj-accent);
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.16);
}

.dag-node-card.runtime-completed {
  border-color: var(--erj-mint);
}

.dag-node-card.runtime-failed {
  border-color: var(--erj-coral);
  background: var(--erj-coral-soft);
}

.dag-node-card.runtime-skipped {
  opacity: 0.52;
  border-style: dashed;
}

.node-selected-pill {
  position: absolute;
  top: -11px;
  right: 10px;
  z-index: 6;
  padding: 1px 8px;
  border-radius: 999px;
  background: #eff6ff;
  border: 1px solid #93c5fd;
  color: var(--erj-accent);
  font-size: 10px;
  font-weight: 700;
  line-height: 1.5;
  box-shadow: 0 2px 6px rgba(37, 99, 235, 0.16);
  pointer-events: none;
}

.node-shell {
  width: 100%;
  min-width: 0;
  border-radius: 11px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.node-top-ribbon {
  height: 3.5px;
  width: 100%;
  background: var(--node-accent);
  flex-shrink: 0;
}

.node-cap-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 12px;
  background: var(--node-tint-bg);
  border-bottom: 1px solid rgba(15, 23, 42, 0.05);
}

.cap-left {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.cap-icon {
  color: var(--node-deep-ink);
  flex-shrink: 0;
}

.cap-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--node-deep-ink);
  white-space: nowrap;
}

.cap-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.node-type-code {
  font-size: 9.5px;
  font-weight: 700;
  color: var(--node-deep-ink);
  opacity: 0.78;
  letter-spacing: 0.05em;
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
}

.node-body {
  flex: 1;
  min-width: 0;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 7px;
  background: #ffffff;
}

.node-title {
  font-family: var(--erj-font-display);
  font-size: 13.5px;
  font-weight: 700;
  color: var(--erj-ink-primary);
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.runtime-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}

.runtime-dot.running {
  background: var(--erj-accent);
  animation: pulseDot 1.2s ease-in-out infinite;
}

.runtime-dot.completed {
  background: var(--erj-mint);
}

.runtime-dot.failed {
  background: var(--erj-coral);
}

.runtime-dot.skipped {
  background: var(--erj-ink-subtle);
}

@keyframes pulseDot {
  0%, 100% {
    transform: scale(1);
    opacity: 1;
  }
  50% {
    transform: scale(1.35);
    opacity: 0.6;
  }
}

.node-subtitle {
  font-size: 11px;
  font-weight: 500;
  color: var(--node-deep-ink);
  background: var(--node-tint-bg);
  border: 1px solid var(--node-tint-border);
  border-radius: 6px;
  padding: 3px 8px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.condition-branches-preview {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 2px;
}

.branch-row {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  height: 22px;
  padding-right: 4px;
}

.branch-pill {
  font-size: 11px;
  color: var(--erj-ink-secondary);
  background: #f8fafc;
  border: 1px solid var(--erj-border);
  border-radius: 5px;
  padding: 1px 7px;
  max-width: 162px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.branch-row.is-else .branch-pill {
  color: var(--erj-ink-muted);
}

.node-footer-slot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 7px 12px 9px;
  background: #fafcff;
  border-top: 1px solid #f1f5f9;
}

.output-var-pill {
  display: inline-block;
  max-width: 136px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 1px 8px;
  border-radius: 999px;
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
  color: #475569;
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 10.5px;
  font-weight: 500;
}

.node-telemetry-inline {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 10.5px;
}

.telemetry-ms {
  color: var(--erj-mint-ink);
  font-weight: 600;
}

.telemetry-err {
  color: var(--erj-coral);
  font-weight: 600;
}

.dag-handle {
  width: 10px;
  height: 10px;
  background: #ffffff;
  border: 2px solid #94a3b8;
  border-radius: 50%;
  transition: border-color 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease;
}

.dag-node-card.is-selected .dag-handle,
.dag-handle:hover {
  border-color: var(--erj-accent);
  background: #eff6ff;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.18);
}

.dag-handle:hover {
  transform: scale(1.2);
}

.branch-handle {
  right: -17px !important;
  top: 50% !important;
}
</style>
