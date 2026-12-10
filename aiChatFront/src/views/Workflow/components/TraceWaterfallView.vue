<template>
  <div class="trace-waterfall">
    <div v-if="spans.length === 0" class="waterfall-empty">
      暂无 Span 时序明细数据
    </div>

    <template v-else>
      <div class="waterfall-ruler">
        <div class="col-name">执行阶段 / Span 层级</div>
        <div class="col-timeline">
          <span>0 ms</span>
          <span>{{ Math.round(totalWindowMs * 0.25).toLocaleString() }} ms</span>
          <span>{{ Math.round(totalWindowMs * 0.5).toLocaleString() }} ms</span>
          <span>{{ Math.round(totalWindowMs * 0.75).toLocaleString() }} ms</span>
          <span>{{ totalWindowMs.toLocaleString() }} ms</span>
        </div>
        <div class="col-metrics">耗时 · Token</div>
      </div>

      <div class="waterfall-rows">
        <div
          v-for="row in flattenedRows"
          :key="row.span.spanId"
          :class="[
            'waterfall-row',
            {
              'is-active': selectedSpanId === row.span.spanId,
              'is-node-highlight': highlightedNodeId && row.span.nodeId === highlightedNodeId,
            },
          ]"
          @click="handleSelectRow(row.span)"
        >
          <div class="col-name" :style="{ paddingLeft: `${8 + row.depth * 14}px` }">
            <span v-if="row.depth > 0" class="tree-elbow" aria-hidden="true" />
            <span :class="['span-kind-tag', row.span.spanType]">
              {{ getSpanBadge(row.span.spanType) }}
            </span>
            <span class="span-name" :title="row.span.name">{{ row.span.name }}</span>
          </div>

          <div class="col-timeline">
            <div class="bar-track">
              <span class="grid-tick tick-25" aria-hidden="true" />
              <span class="grid-tick tick-50" aria-hidden="true" />
              <span class="grid-tick tick-75" aria-hidden="true" />
              <div
                :class="['bar-fill', `status-${row.span.status}`, `kind-${row.span.spanType}`]"
                :style="{
                  left: `${row.leftPct}%`,
                  width: `${row.widthPct}%`,
                }"
              />
            </div>
          </div>

          <div class="col-metrics">
            <span class="metric-ms">{{ row.span.durationMs.toLocaleString() }} ms</span>
            <span
              v-if="row.span.promptTokens + row.span.completionTokens > 0"
              class="metric-tok"
            >
              {{ row.span.promptTokens + row.span.completionTokens }} tok
            </span>
          </div>
        </div>
      </div>

      <!-- 选中 Span 载荷脱敏检视区 -->
      <div v-if="selectedSpan" class="span-detail-card">
        <div class="detail-head">
          <div class="detail-title-line">
            <span :class="['span-kind-tag', selectedSpan.spanType]">
              {{ getSpanBadge(selectedSpan.spanType) }}
            </span>
            <strong class="detail-name">{{ selectedSpan.name }}</strong>
            <span v-if="selectedSpan.modelId" class="detail-model">{{ selectedSpan.modelId }}</span>
          </div>
          <div class="detail-telemetry">
            <span>Span: {{ selectedSpan.spanId }}</span>
            <span>耗时: {{ selectedSpan.durationMs.toLocaleString() }} ms</span>
            <span v-if="selectedSpan.estimatedCredits > 0">
              估算积分: {{ Number(selectedSpan.estimatedCredits).toFixed(4) }}
            </span>
          </div>
        </div>

        <div class="detail-io-grid">
          <div class="io-box">
            <div class="io-label">Input 脱敏摘要</div>
            <pre class="io-pre">{{ selectedSpan.inputSummary || '（无入参快照）' }}</pre>
          </div>
          <div class="io-box">
            <div class="io-label">Output 脱敏摘要</div>
            <pre class="io-pre">{{ selectedSpan.outputSummary || '（无出参快照）' }}</pre>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { AgentSpanItem, AgentSpanType } from '@/api/trace'

const props = defineProps<{
  spans: AgentSpanItem[]
  traceDurationMs: number
  highlightedNodeId?: string | null
}>()

const emit = defineEmits<{
  (e: 'select-node', nodeId: string | null): void
}>()

const selectedSpanId = ref<string | null>(null)

watch(
  () => props.spans,
  (list) => {
    const first = list[0]
    if (first && !list.some((s) => s.spanId === selectedSpanId.value)) {
      selectedSpanId.value = first.spanId
    } else if (!first) {
      selectedSpanId.value = null
    }
  },
  { immediate: true },
)

const selectedSpan = computed(() =>
  props.spans.find((s) => s.spanId === selectedSpanId.value) || null,
)

const minStartedAt = computed(() => {
  if (props.spans.length === 0) return 0
  return Math.min(...props.spans.map((s) => Number(s.startedAt || 0)))
})

const totalWindowMs = computed(() => {
  if (props.spans.length === 0) return Math.max(1, props.traceDurationMs)
  const origin = minStartedAt.value
  const maxEndOffset = Math.max(
    props.traceDurationMs,
    ...props.spans.map((s) => Number(s.startedAt || origin) - origin + Number(s.durationMs || 0)),
  )
  return Math.max(1, maxEndOffset)
})

interface FlattenedSpanRow {
  span: AgentSpanItem
  depth: number
  leftPct: number
  widthPct: number
}

const flattenedRows = computed<FlattenedSpanRow[]>(() => {
  const byParent = new Map<string | null, AgentSpanItem[]>()
  const spanIdSet = new Set(props.spans.map((s) => s.spanId))

  for (const span of props.spans) {
    const parentKey =
      span.parentSpanId && spanIdSet.has(span.parentSpanId)
        ? span.parentSpanId
        : null
    const list = byParent.get(parentKey) || []
    list.push(span)
    byParent.set(parentKey, list)
  }

  for (const list of byParent.values()) {
    list.sort((a, b) => Number(a.startedAt) - Number(b.startedAt))
  }

  const ordered: Array<{ span: AgentSpanItem; depth: number }> = []
  const visited = new Set<string>()

  const walk = (parentId: string | null, depth: number) => {
    for (const item of byParent.get(parentId) || []) {
      if (visited.has(item.spanId)) continue
      visited.add(item.spanId)
      ordered.push({ span: item, depth: Math.min(5, depth) })
      walk(item.spanId, depth + 1)
    }
  }
  walk(null, 0)

  // 兜底补全潜在孤立节点
  for (const span of props.spans) {
    if (!visited.has(span.spanId)) {
      ordered.push({ span, depth: 0 })
    }
  }

  const origin = minStartedAt.value
  const total = totalWindowMs.value

  return ordered.map(({ span, depth }) => {
    const offsetMs = Math.max(0, Number(span.startedAt || origin) - origin)
    const leftPct = Math.min(98, (offsetMs / total) * 100)
    const rawWidthPct = (Math.max(1, Number(span.durationMs || 0)) / total) * 100
    const widthPct = Math.max(1.5, Math.min(100 - leftPct, rawWidthPct))
    return { span, depth, leftPct, widthPct }
  })
})

const getSpanBadge = (spanType: AgentSpanType) => {
  switch (spanType) {
    case 'workflow':
      return 'FLOW'
    case 'dag_node':
      return 'NODE'
    case 'llm':
      return 'LLM'
    case 'tool':
      return 'TOOL'
    case 'rag':
      return 'RAG'
    case 'memory':
      return 'MEM'
    case 'swarm_handoff':
      return 'SWARM'
    case 'channel_dispatch':
      return 'CHAN'
    default:
      return 'SPAN'
  }
}

const handleSelectRow = (span: AgentSpanItem) => {
  selectedSpanId.value = span.spanId
  emit('select-node', span.nodeId || null)
}
</script>

<style scoped>
.trace-waterfall {
  display: flex;
  flex-direction: column;
  gap: 10px;
  font-family: var(--erj-font-body);
}

.waterfall-empty {
  padding: 28px;
  text-align: center;
  color: var(--erj-ink-muted);
  font-size: 13px;
  border: 1px dashed var(--erj-border-strong);
  border-radius: var(--erj-radius-md);
}

.waterfall-ruler {
  display: grid;
  grid-template-columns: 232px minmax(200px, 1fr) 168px;
  gap: 12px;
  padding: 6px 12px 8px;
  background: transparent;
  border-bottom: 1px solid #e6ecf4;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--erj-ink-muted);
}

.waterfall-ruler .col-timeline {
  display: flex;
  justify-content: space-between;
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-weight: 500;
}

.waterfall-ruler .col-metrics {
  text-align: right;
}

.waterfall-rows {
  border-bottom: 1px solid #eef2f7;
  background: var(--erj-surface);
  overflow: hidden;
}

.waterfall-row {
  display: grid;
  grid-template-columns: 232px minmax(200px, 1fr) 168px;
  gap: 12px;
  align-items: center;
  min-height: 40px;
  padding: 6px 12px;
  border-bottom: 1px solid #f1f5f9;
  cursor: pointer;
  transition: background-color 0.14s ease;
}

.waterfall-row:last-child {
  border-bottom: none;
}

.waterfall-row:hover {
  background: #f8fafc;
}

.waterfall-row.is-active {
  background: #eff6ff;
  box-shadow: inset 3px 0 0 var(--erj-accent);
}

.waterfall-row.is-active .bar-fill {
  box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.2), inset 0 1px 0 rgba(255, 255, 255, 0.85);
}

.waterfall-row.is-node-highlight:not(.is-active) {
  background: #f0f9ff;
}

.col-name {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.tree-elbow {
  width: 8px;
  height: 8px;
  border-left: 1.5px solid var(--erj-border-strong);
  border-bottom: 1.5px solid var(--erj-border-strong);
  flex-shrink: 0;
  margin-top: -3px;
}

.span-kind-tag {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 5px;
  border-radius: 4px;
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-secondary);
}

.span-kind-tag.llm {
  background: var(--erj-accent-soft);
  color: var(--erj-accent);
}

.span-kind-tag.rag {
  background: var(--erj-mint-soft);
  color: var(--erj-mint-ink);
}

.span-kind-tag.tool {
  background: #ecfeff;
  color: #0e7490;
}

.span-kind-tag.dag_node,
.span-kind-tag.workflow {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.span-kind-tag.swarm_handoff {
  background: var(--erj-amber-soft);
  color: #92400e;
}

.span-name {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--erj-ink-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.bar-track {
  position: relative;
  height: 26px;
  display: flex;
  align-items: center;
  border-left: 1px dashed #e2e8f0;
  border-right: 1px dashed #e2e8f0;
}

.grid-tick {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 0;
  border-left: 1px dashed #e2e8f0;
  pointer-events: none;
}

.grid-tick.tick-25 {
  left: 25%;
}

.grid-tick.tick-50 {
  left: 50%;
}

.grid-tick.tick-75 {
  left: 75%;
}

.bar-fill {
  position: absolute;
  top: 4px;
  height: 18px;
  border-radius: 5px;
  background: linear-gradient(180deg, #e2e8f0 0%, #cbd5e1 100%);
  border: 1px solid #94a3b8;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.78), 0 1px 2px rgba(15, 23, 42, 0.05);
  box-sizing: border-box;
}

.bar-fill.kind-llm {
  background: linear-gradient(180deg, #dbeafe 0%, #bfdbfe 100%);
  border-color: #60a5fa;
}

.bar-fill.kind-rag {
  background: linear-gradient(180deg, #d1fae5 0%, #a7f3d0 100%);
  border-color: #34d399;
}

.bar-fill.kind-tool {
  background: linear-gradient(180deg, #cffafe 0%, #a5f3fc 100%);
  border-color: #22d3ee;
}

.bar-fill.kind-swarm_handoff {
  background: linear-gradient(180deg, #fef3c7 0%, #fde68a 100%);
  border-color: #f59e0b;
}

.bar-fill.status-failed {
  background: linear-gradient(180deg, #fee2e2 0%, #fecaca 100%);
  border-color: #f87171;
}

.bar-fill.status-skipped {
  background: #f1f5f9;
  border-color: #cbd5e1;
  border-style: dashed;
}

.col-metrics {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: nowrap;
  white-space: nowrap;
  gap: 8px;
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11.5px;
}

.metric-ms {
  color: var(--erj-ink-primary);
  font-weight: 600;
  white-space: nowrap;
  flex-shrink: 0;
}

.metric-tok {
  color: var(--erj-ink-muted);
  background: #f1f5f9;
  padding: 1px 5px;
  border-radius: 4px;
  white-space: nowrap;
  flex-shrink: 0;
}

.span-detail-card {
  margin-top: 8px;
  padding: 14px 16px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
}

.detail-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 10px;
  border-bottom: 1px solid #e6ecf4;
}

.detail-title-line {
  display: flex;
  align-items: center;
  gap: 8px;
}

.detail-name {
  font-size: 13px;
  color: var(--erj-ink-primary);
}

.detail-model {
  font-size: 11px;
  font-family: var(--erj-font-mono);
  color: var(--erj-ink-secondary);
  background: #ffffff;
  border: 1px solid var(--erj-border);
  padding: 1px 6px;
  border-radius: 4px;
}

.detail-telemetry {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  font-size: 11px;
  color: var(--erj-ink-muted);
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
}

.detail-io-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin-top: 10px;
}

.io-box {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.io-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--erj-ink-secondary);
}

.io-pre {
  margin: 0;
  padding: 10px 12px;
  max-height: 140px;
  overflow: auto;
  font-size: 11px;
  line-height: 1.5;
  font-family: var(--erj-font-mono);
  color: var(--erj-ink-secondary);
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  white-space: pre-wrap;
  word-break: break-word;
}

@media (max-width: 768px) {
  .waterfall-ruler,
  .waterfall-row {
    grid-template-columns: 1fr 90px;
  }

  .waterfall-ruler .col-timeline,
  .waterfall-row .col-timeline {
    display: none;
  }

  .detail-io-grid {
    grid-template-columns: 1fr;
  }
}
</style>
