<template>
  <div
    :class="[
      'trace-replay-node',
      `status-${runtimeStatus || 'idle'}`,
      { 'is-highlighted': isHighlighted },
    ]"
    :title="errorText || data?.label || meta.defaultLabel"
  >
    <Handle
      v-if="type !== 'start'"
      type="target"
      :position="Position.Left"
      class="replay-handle"
    />

    <span :class="['status-icon-box', runtimeStatus || 'idle']">
      <svg
        v-if="runtimeStatus === 'completed'"
        width="15"
        height="15"
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
      >
        <circle cx="8" cy="8" r="7" fill="#10B981" />
        <path
          d="M5.1 8.15L7.1 10.15L11.1 6.1"
          stroke="#FFFFFF"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      <XCircle v-else-if="runtimeStatus === 'failed'" :size="14" :stroke-width="2.1" />
      <Loader2 v-else-if="runtimeStatus === 'running'" :size="14" :stroke-width="2.1" class="is-spinning" />
      <MinusCircle v-else :size="14" :stroke-width="1.9" />
    </span>

    <div class="replay-copy">
      <span class="replay-label">{{ data?.label || meta.defaultLabel }}</span>
      <span class="replay-meta font-mono">
        {{ durationMs !== undefined ? `${durationMs.toLocaleString()}ms` : meta.code }}
      </span>
    </div>

    <Handle
      v-if="type !== 'end'"
      type="source"
      :position="Position.Right"
      class="replay-handle"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, inject, type Ref } from 'vue'
import { Handle, Position } from '@vue-flow/core'
import { Loader2, MinusCircle, XCircle } from 'lucide-vue-next'
import type { DagNodeData, DagNodeType } from '@/api/workflow'
import type { DagRuntimeInjection } from './DagNodeCard.vue'
import { WORKFLOW_NODE_META } from '../workflowNodeMeta'

defineOptions({
  name: 'TraceReplayNode',
})

const props = defineProps<{
  id: string
  type: DagNodeType
  data: DagNodeData
}>()

const runtime = inject<DagRuntimeInjection | null>('dagRuntimeState', null)
const highlightNodeId = inject<Ref<string | null> | null>('traceReplayHighlightId', null)

const runtimeStatus = computed(() => runtime?.statusMap.value?.[props.id])
const durationMs = computed(() => runtime?.durationMap.value?.[props.id])
const errorText = computed(() => runtime?.errorMap.value?.[props.id])
const isHighlighted = computed(() => Boolean(highlightNodeId?.value && highlightNodeId.value === props.id))
const meta = computed(() => WORKFLOW_NODE_META[props.type] || WORKFLOW_NODE_META.agent)
</script>

<style scoped>
@keyframes replay-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

.is-spinning {
  animation: replay-spin 0.9s linear infinite;
}

.trace-replay-node {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 146px;
  max-width: 190px;
  height: 50px;
  padding: 7px 14px;
  border-radius: 10px;
  background: #ffffff;
  border: 1px solid #dce3ee;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.03);
  cursor: pointer;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease;
  font-family: var(--erj-font-body);
}

.trace-replay-node:hover {
  border-color: #93c5fd;
  transform: translateY(-1px);
}

.trace-replay-node.is-highlighted {
  border-color: var(--erj-accent);
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.14), 0 4px 12px rgba(37, 99, 235, 0.12);
}

.trace-replay-node.status-failed {
  border-color: #fca5a5;
  background: #fffafa;
}

.trace-replay-node.status-skipped {
  opacity: 0.56;
  border-style: dashed;
}

.status-icon-box {
  width: 24px;
  height: 24px;
  border-radius: 7px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  background: #f1f5f9;
  color: #64748b;
}

.status-icon-box.completed {
  background: #dcfce7;
  color: #059669;
}

.status-icon-box.failed {
  background: #fee2e2;
  color: #dc2626;
}

.status-icon-box.running {
  background: #dbeafe;
  color: #2563eb;
}

.replay-copy {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.replay-label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  line-height: 1.25;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.replay-meta {
  font-size: 11px;
  color: var(--erj-ink-muted);
  line-height: 1.2;
}

.font-mono {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
}

.replay-handle {
  width: 6px;
  height: 6px;
  border: 1.5px solid #94a3b8;
  background: #ffffff;
  opacity: 0.7;
}
</style>
