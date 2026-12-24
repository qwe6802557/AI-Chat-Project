<template>
  <div class="trace-waterfall">
    <div v-if="spans.length === 0" class="waterfall-empty">
      暂无 Span 时序明细数据
    </div>

    <template v-else>
      <!-- 极简时间轴刻度尺：5 档刻度直接居中对齐贯穿垂直参考线 -->
      <div class="waterfall-ruler">
        <div class="col-name" aria-hidden="true" />
        <div class="col-timeline">
          <span class="ruler-tick tick-0">0ms</span>
          <span class="ruler-tick tick-25">{{ Math.round(totalWindowMs * 0.25).toLocaleString() }}ms</span>
          <span class="ruler-tick tick-50">{{ Math.round(totalWindowMs * 0.5).toLocaleString() }}ms</span>
          <span class="ruler-tick tick-75">{{ Math.round(totalWindowMs * 0.75).toLocaleString() }}ms</span>
          <span class="ruler-tick tick-100">{{ totalWindowMs.toLocaleString() }}ms</span>
        </div>
        <div class="col-metrics" aria-hidden="true" />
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
          <div class="col-name" :style="{ paddingLeft: `${4 + row.depth * 14}px` }">
            <span v-if="row.depth > 0" class="child-span-dot" aria-hidden="true" />
            <span class="span-name" :title="row.span.name">{{ formatSpanName(row.span.name) }}</span>
          </div>

          <div class="col-timeline">
            <div class="bar-track">
              <span class="grid-tick tick-25" aria-hidden="true" />
              <span class="grid-tick tick-50" aria-hidden="true" />
              <span class="grid-tick tick-75" aria-hidden="true" />
              <div
                :class="['bar-fill', `status-${row.span.status}`]"
                :style="{
                  left: `${row.leftPct}%`,
                  width: `${row.widthPct}%`,
                }"
              />
            </div>
          </div>

          <div
            class="col-metrics"
            :title="
              row.span.promptTokens + row.span.completionTokens > 0
                ? `${(row.span.promptTokens + row.span.completionTokens).toLocaleString()} tok`
                : undefined
            "
          >
            <span class="metric-ms">{{ row.span.durationMs.toLocaleString() }} ms</span>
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
            <strong class="detail-name">{{ formatSpanName(selectedSpan.name) }}</strong>
            <span v-if="selectedSpan.modelId" class="detail-model">{{ selectedSpan.modelId }}</span>
          </div>
          <div class="detail-telemetry">
            <span>Span: {{ selectedSpan.spanId }}</span>
            <span>耗时: {{ selectedSpan.durationMs.toLocaleString() }} ms</span>
            <span v-if="selectedSpan.promptTokens + selectedSpan.completionTokens > 0">
              Token: {{ (selectedSpan.promptTokens + selectedSpan.completionTokens).toLocaleString() }} ({{ selectedSpan.promptTokens }} + {{ selectedSpan.completionTokens }})
            </span>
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
import { useTraceWaterfallView, type TraceWaterfallViewProps } from './TraceWaterfallView'

defineOptions({
  name: 'TraceWaterfallView',
})

const props = defineProps<TraceWaterfallViewProps>()

const emit = defineEmits<{
  (e: 'select-node', nodeId: string | null): void
}>()

const {
  selectedSpanId,
  selectedSpan,
  totalWindowMs,
  flattenedRows,
  getSpanBadge,
  formatSpanName,
  handleSelectRow,
} = useTraceWaterfallView(props, emit)
</script>

<style scoped lang="scss" src="./TraceWaterfallView.scss"></style>
