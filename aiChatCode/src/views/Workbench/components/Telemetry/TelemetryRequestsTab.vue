<template>
  <div class="req-root">
    <!-- 胶囊搜索与筛选条 -->
    <div class="req-toolbar">
        <label class="req-search">
        <Search :size="12.5" :stroke-width="1.6" class="req-search-icon" />
        <input
          v-model="telemetryStore.searchQuery"
          type="text"
          placeholder="搜索事件、模型或会话"
          @compositionstart="isComposing = true"
          @compositionend="handleCompositionEnd"
          @input="handleSearchInput"
        />
        <button
          v-if="telemetryStore.searchQuery"
          type="button"
          class="req-clear-btn"
          aria-label="清空搜索"
          @click="clearSearch"
        >
          <X :size="11.5" :stroke-width="1.75" />
        </button>
      </label>

      <div class="req-select-group">
          <TelemetrySelect
            v-model="telemetryStore.range"
            :options="TELEMETRY_TIME_RANGE_OPTIONS"
            aria-label="时间范围"
            :min-menu-width="156"
            max-width="112px"
            @change="handleFilterChange"
          />

          <TelemetrySelect
            v-model="telemetryStore.sourceFilter"
            :options="SOURCE_OPTIONS"
            aria-label="调用来源筛选"
            :min-menu-width="136"
            max-width="104px"
            @change="handleFilterChange"
          />

          <TelemetrySelect
            v-model="telemetryStore.projectFilter"
            :options="projectOptions"
            aria-label="项目筛选"
            :min-menu-width="180"
            max-width="118px"
            @change="handleFilterChange"
          />

          <TelemetrySelect
            v-model="telemetryStore.modelFilter"
            :options="modelOptions"
            aria-label="模型筛选"
            :min-menu-width="196"
            max-width="124px"
            @change="handleFilterChange"
          />

          <TelemetrySelect
            v-model="telemetryStore.sessionFilter"
            :options="sessionOptions"
            aria-label="会话筛选"
            :min-menu-width="196"
            max-width="116px"
            @change="handleFilterChange"
          />

          <TelemetrySelect
            v-model="telemetryStore.statusFilter"
            :options="STATUS_OPTIONS"
            aria-label="结果筛选"
            :min-menu-width="126"
            max-width="96px"
            @change="handleFilterChange"
          />
      </div>
    </div>

    <!-- 明细表格 -->
    <div v-if="events.length === 0" class="req-empty">
      <span>暂无符合条件的请求事件</span>
      <button
        v-if="hasActiveFilter"
        type="button"
        class="req-reset-btn"
        @click="telemetryStore.resetDetailFilters()"
      >
        重置筛选
      </button>
    </div>

    <div v-else class="req-table-wrap">
      <table class="req-table">
        <thead>
          <tr>
            <th>时间</th>
            <th>模型</th>
            <th>结果</th>
            <th class="is-num">速度 / 延迟</th>
            <th class="is-num">输入</th>
            <th class="is-num">缓存读取</th>
            <th class="is-num">缓存命中率</th>
            <th class="is-num">输出</th>
            <th class="is-num">积分</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="evt in events" :key="evt.id">
            <tr
              :class="['req-row', { 'is-expanded': expandedEventId === evt.id }]"
              tabindex="0"
              :aria-expanded="expandedEventId === evt.id"
              @click="toggleEventDetail(evt.id)"
              @keydown.enter.prevent="toggleEventDetail(evt.id)"
              @keydown.space.prevent="toggleEventDetail(evt.id)"
            >
              <td class="mono-num col-time" :title="formatEventTime(evt.timestamp)">
                {{ formatEventTime(evt.timestamp) }}
              </td>
              <td
                class="col-model"
                :title="`${evt.modelId}${evt.failoverFromModelId ? `（降级自 ${evt.failoverFromModelId}）` : ''} · ${evt.projectName || '未归属项目'} · ${evt.sessionTitle}`"
              >
                <div class="model-cell">
                  <ChevronRight
                    :size="11.5"
                    :stroke-width="1.8"
                    :class="['row-chevron', { 'is-open': expandedEventId === evt.id }]"
                  />
                  <span class="model-text mono-num">{{ formatShortModelId(evt.modelId) }}</span>
                  <span class="step-chip mono-num">#{{ evt.stepIndex }}</span>
                  <span
                    v-if="evt.failoverFromModelId"
                    class="failover-chip"
                    :title="`原请求模型：${evt.failoverFromModelId}`"
                  >
                    降级自 {{ formatShortModelId(evt.failoverFromModelId) }}
                  </span>
                </div>
                <div class="model-sub">
                  {{ evt.projectName || '未归属项目' }} · {{ evt.sessionTitle }}
                </div>
              </td>
              <td class="col-status">
                <span :class="['status-pill', `st-${evt.status}`]">
                  <i class="status-dot" />
                  {{ statusLabel(evt.status) }}
                </span>
              </td>
              <td
                class="mono-num is-num col-speed"
                :title="evt.ttftMs !== null ? `总耗时 ${formatDurationCompact(evt.durationMs)} · 首字 ${formatDurationCompact(evt.ttftMs)}` : `总耗时 ${formatDurationCompact(evt.durationMs)}`"
              >
                <div v-if="evt.outputTokensPerSec !== null" class="speed-top">
                  {{ evt.outputTokensPerSec.toFixed(1) }} tok/s
                </div>
                <div v-else class="speed-dash">—</div>
                <div class="speed-sub">
                  {{ formatDurationCompact(evt.durationMs) }}
                </div>
              </td>
              <td class="mono-num is-num">{{ formatTokensCompact(evt.promptTokens) }}</td>
              <td class="mono-num is-num">{{ formatTokensCompact(evt.cachedPromptTokens) }}</td>
              <td
                :class="[
                  'mono-num',
                  'is-num',
                  evt.cachedPromptTokens > 0 ? 'col-hit' : 'col-hit-zero',
                ]"
              >
                {{ formatCacheHit(evt.promptTokens, evt.cachedPromptTokens) }}
              </td>
              <td class="mono-num is-num">{{ formatTokensCompact(evt.completionTokens) }}</td>
              <td class="mono-num is-num col-credits">
                {{ formatCreditsCell(evt) }}
              </td>
            </tr>

            <tr v-if="expandedEventId === evt.id" class="req-detail-tr">
              <td :colspan="9" class="req-detail-td">
                <div class="req-detail-card">
                  <div class="req-detail-grid mono-num">
                    <div>
                      <span class="rd-k">首字延迟 (TTFT)</span>
                      <span class="rd-v">{{ evt.ttftMs !== null ? formatDurationCompact(evt.ttftMs) : '—' }}</span>
                    </div>
                    <div>
                      <span class="rd-k">总耗时 / 解码耗时</span>
                      <span class="rd-v">
                        {{ formatDurationCompact(evt.durationMs) }} / {{ formatDecodeDuration(evt) }}
                      </span>
                    </div>
                    <div>
                      <span class="rd-k">结束原因</span>
                      <span class="rd-v">{{ formatFinishReason(evt.finishReason) }}</span>
                    </div>
                    <div>
                      <span class="rd-k">来源 / 步序</span>
                      <span class="rd-v">
                        {{ evt.source === 'byok' ? 'BYOK 自有 Key' : '云端代理' }} · Step #{{ evt.stepIndex }}
                      </span>
                    </div>
                    <div class="rd-wide">
                      <span class="rd-k">完整模型</span>
                      <span class="rd-v">
                        {{ evt.modelId }}
                        <template v-if="evt.failoverFromModelId">
                          （降级自 {{ evt.failoverFromModelId }}）
                        </template>
                      </span>
                    </div>
                    <div class="rd-wide">
                      <span class="rd-k">项目 / 会话</span>
                      <span class="rd-v">{{ evt.projectName || '未归属项目' }} · {{ evt.sessionTitle }}</span>
                    </div>
                    <div v-if="evt.errorMessage" class="rd-full">
                      <span class="rd-k">错误摘要</span>
                      <span class="rd-v is-err">{{ evt.errorMessage }}</span>
                    </div>
                  </div>
                  <div class="req-detail-actions">
                    <button
                      v-if="evt.sessionId"
                      type="button"
                      class="rd-jump-btn"
                      @click.stop="handleLocateSession(evt)"
                    >
                      <ExternalLink :size="11.5" :stroke-width="1.7" />
                      <span>定位会话</span>
                    </button>
                  </div>
                </div>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>

    <footer class="req-footer mono-num">
      <template v-if="filteredEventsTotal > events.length">
        <span>显示最近 {{ events.length }} 条 / 匹配 {{ filteredEventsTotal }} 条</span>
        <span v-if="telemetryStore.snapshot.summary.totalRequests > filteredEventsTotal">
          （当前时间窗共 {{ telemetryStore.snapshot.summary.totalRequests }} 条）
        </span>
      </template>
      <template v-else-if="telemetryStore.snapshot.summary.totalRequests > filteredEventsTotal">
        <span>匹配 {{ filteredEventsTotal }} 条（当前时间窗共 {{ telemetryStore.snapshot.summary.totalRequests }} 条）</span>
      </template>
      <span v-else>共 {{ events.length }} 条</span>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { message } from 'ant-design-vue'
import { ChevronRight, ExternalLink, Search, X } from 'lucide-vue-next'
import type { TelemetryEventRecord, TelemetryStatus } from '../../../../../electron/ipc/protocol'
import { useAgentTaskStore } from '@/stores/agentTask'
import { TELEMETRY_TIME_RANGE_OPTIONS, useTelemetryStore } from '@/stores/telemetry'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import {
  formatCreditNumber,
  formatDurationCompact,
  formatEventTime,
  formatTokensCompact,
} from '@/utils/credit-pricing'
import TelemetrySelect, { type TelemetrySelectOption } from './TelemetrySelect.vue'

const SOURCE_OPTIONS: TelemetrySelectOption[] = [
  { value: 'all', label: '全部来源' },
  { value: 'cloud', label: '云端代理' },
  { value: 'byok', label: 'BYOK' },
]

const STATUS_OPTIONS: TelemetrySelectOption[] = [
  { value: 'all', label: '全部结果' },
  { value: 'success', label: '成功' },
  { value: 'error', label: '错误' },
  { value: 'stopped', label: '已中止' },
]

const agentStore = useAgentTaskStore()
const layoutStore = useWorkbenchLayoutStore()
const telemetryStore = useTelemetryStore()
const events = computed(() => telemetryStore.snapshot.events)
const filteredEventsTotal = computed(() => telemetryStore.snapshot.filteredEventsTotal)
const expandedEventId = ref<string | null>(null)

const projectOptions = computed<TelemetrySelectOption[]>(() => [
  { value: 'all', label: '全部项目' },
  ...telemetryStore.snapshot.facets.projects.map((p) => ({
    value: p.key,
    label: p.name,
    title: p.name,
  })),
])

const modelOptions = computed<TelemetrySelectOption[]>(() => [
  { value: 'all', label: '全部模型' },
  ...telemetryStore.snapshot.facets.models.map((m) => ({ value: m, label: m, title: m })),
])

const sessionOptions = computed<TelemetrySelectOption[]>(() => [
  { value: 'all', label: '全部会话' },
  ...telemetryStore.snapshot.facets.sessions.map((s) => ({
    value: s.id,
    label: s.title,
    title: s.title,
  })),
])

const hasActiveFilter = computed(
  () =>
    telemetryStore.sourceFilter !== 'all' ||
    telemetryStore.projectFilter !== 'all' ||
    telemetryStore.modelFilter !== 'all' ||
    telemetryStore.sessionFilter !== 'all' ||
    telemetryStore.statusFilter !== 'all' ||
    Boolean(telemetryStore.searchQuery.trim()),
)

const isComposing = ref(false)

const handleFilterChange = () => {
  telemetryStore.cancelFilterRefresh()
  void telemetryStore.refreshSnapshot({ silent: true })
}

const handleSearchInput = () => {
  if (isComposing.value) return
  telemetryStore.scheduleFilterRefresh(200)
}

const handleCompositionEnd = () => {
  isComposing.value = false
  telemetryStore.scheduleFilterRefresh(200)
}

const clearSearch = () => {
  telemetryStore.searchQuery = ''
  handleFilterChange()
}

const statusLabel = (status: TelemetryStatus) => {
  if (status === 'success') return '成功'
  if (status === 'error') return '错误'
  return '已中止'
}

const formatCacheHit = (promptTokens: number, cachedPromptTokens: number) => {
  if (promptTokens <= 0 || cachedPromptTokens <= 0) return '0.0%'
  return `${((cachedPromptTokens / promptTokens) * 100).toFixed(1)}%`
}

const formatCreditsCell = (evt: TelemetryEventRecord) => {
  if (evt.source === 'byok') return 'BYOK'
  if (evt.creditsCharged === null) return '-'
  return formatCreditNumber(evt.creditsCharged)
}

const formatShortModelId = (modelId: string) => {
  const slashIdx = modelId.indexOf('/')
  return slashIdx > 0 ? modelId.slice(slashIdx + 1) : modelId
}

const toggleEventDetail = (id: string) => {
  expandedEventId.value = expandedEventId.value === id ? null : id
}

const formatDecodeDuration = (evt: TelemetryEventRecord) => {
  if (evt.ttftMs === null) return '—'
  return formatDurationCompact(Math.max(0, evt.durationMs - evt.ttftMs))
}

const formatFinishReason = (reason: string | null) => {
  if (!reason) return '—'
  if (reason === 'stop') return '正常结束 (stop)'
  if (reason === 'tool_calls') return '工具调用 (tool_calls)'
  if (reason === 'length') return '达到长度上限 (length)'
  return reason
}

const handleLocateSession = async (evt: TelemetryEventRecord) => {
  try {
    await agentStore.selectSession(evt.sessionId, evt.workspaceRoot || undefined)
    if (layoutStore.viewMode === 'plugins') {
      layoutStore.switchToOverview()
    }
    telemetryStore.closePanel()
  } catch (err) {
    message.error(err instanceof Error ? err.message : '定位会话失败')
  }
}
</script>

<style scoped>
.req-root {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
}

.req-toolbar {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.req-search {
  flex: 1;
  min-width: 132px;
  height: 30px;
  padding: 0 10px 0 12px;
  border-radius: var(--erj-radius-full);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-elevated);
  display: inline-flex;
  align-items: center;
  gap: 7px;
  transition: border-color 0.14s var(--erj-ease-fast), box-shadow 0.14s var(--erj-ease-fast);
}

:root[data-theme='dark'] .req-search {
  border-color: rgba(255, 255, 255, 0.11);
  background: rgba(255, 255, 255, 0.035);
}

.req-search:focus-within {
  border-color: var(--erj-accent-border);
  box-shadow: 0 0 0 2px var(--erj-focus-ring);
}

.req-search-icon {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.req-search input {
  width: 100%;
  border: none;
  background: transparent;
  color: var(--erj-ink-primary);
  font-size: 12px;
  outline: none;
}

.req-clear-btn {
  width: 18px;
  height: 18px;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--erj-ink-subtle);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
}

.req-clear-btn:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.req-select-group {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.req-empty {
  padding: 46px 16px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-well);
  color: var(--erj-ink-muted);
  font-size: 12.5px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.req-reset-btn {
  height: 25px;
  padding: 0 12px;
  border-radius: var(--erj-radius-full);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-elevated);
  color: var(--erj-ink-primary);
  font-size: 11.5px;
  cursor: pointer;
}

.req-table-wrap {
  border-radius: 10px;
  border: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-well);
  overflow: auto;
  max-height: 500px;
}

:root[data-theme='dark'] .req-table-wrap {
  border-color: rgba(255, 255, 255, 0.075);
  background: #131217;
}

.usage-tools-card.is-expanded .req-table-wrap {
  max-height: 610px;
}

.req-table {
  width: 100%;
  min-width: 680px;
  border-collapse: collapse;
  font-size: 12px;
}

.req-table th {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 10px 6px;
  text-align: left;
  font-size: 11.5px;
  font-weight: 500;
  color: #526071;
  background: var(--erj-bg-well);
  border-bottom: 1px solid var(--erj-border-subtle);
  white-space: nowrap;
}

:root[data-theme='dark'] .req-table th {
  color: var(--erj-ink-muted);
  background: #131217;
  border-bottom-color: rgba(255, 255, 255, 0.07);
}

.req-table th:first-child,
.req-table td:first-child {
  padding-left: 12px;
}

.req-table th:last-child,
.req-table td:last-child {
  padding-right: 12px;
}

.req-table td {
  padding: 10.5px 6px;
  color: var(--erj-ink-primary);
  border-bottom: 1px solid var(--erj-border-subtle);
  vertical-align: middle;
}

:root[data-theme='dark'] .req-table td {
  border-bottom-color: rgba(255, 255, 255, 0.055);
}

.req-table tbody tr:last-child td {
  border-bottom: none;
}

.req-table tbody tr:hover td {
  background: var(--erj-bg-hover);
}

.req-table th.is-num,
.req-table td.is-num,
.is-num {
  text-align: right;
  white-space: nowrap;
}

.col-time {
  color: var(--erj-ink-muted);
  white-space: nowrap;
  font-size: 11.5px;
}

.col-model {
  max-width: 232px;
  padding-right: 8px;
  white-space: nowrap;
}

.model-cell {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  min-width: 0;
}

.model-text {
  display: inline-block;
  max-width: 168px;
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: middle;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.failover-chip {
  flex-shrink: 0;
  padding: 1px 5px;
  border-radius: 4px;
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-hover);
  color: var(--erj-ink-muted);
  font-size: 10px;
  font-weight: 500;
  line-height: 1.3;
  white-space: nowrap;
}

.usage-tools-card.is-expanded .col-model {
  max-width: 240px;
}

.usage-tools-card.is-expanded .model-text {
  max-width: 228px;
}

.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}

.status-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--erj-ink-subtle);
}

.status-pill.st-success {
  color: var(--erj-mint-ink);
}

.status-pill.st-success .status-dot {
  background: var(--erj-mint);
}

.status-pill.st-error {
  color: var(--erj-coral);
}

.status-pill.st-error .status-dot {
  background: var(--erj-coral);
}

.status-pill.st-stopped {
  color: var(--erj-amber-ink);
}

.status-pill.st-stopped .status-dot {
  background: var(--erj-amber);
}

.speed-top {
  color: var(--erj-ink-primary);
  font-weight: 500;
}

.speed-dash {
  color: var(--erj-ink-subtle);
  font-size: 11px;
  line-height: 1.25;
}

.speed-sub {
  margin-top: 2px;
  font-size: 11px;
  color: var(--erj-ink-muted);
}

/* 提升特异性以覆盖 .req-table td 默认色，确保缓存命中率绿高亮在深/浅主题生效 */
.req-table td.col-hit {
  color: var(--erj-mint-ink);
  font-weight: 600;
}

.req-table td.col-hit-zero {
  color: var(--erj-ink-subtle);
}

.req-table td.col-credits {
  font-weight: 500;
}

.req-row {
  cursor: pointer;
}

.req-row:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 1.5px var(--erj-accent-border);
}

.req-row.is-expanded td {
  border-bottom-color: transparent;
}

.row-chevron {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
  transition: transform 0.14s var(--erj-ease-fast);
}

.row-chevron.is-open {
  transform: rotate(90deg);
  color: var(--erj-ink-primary);
}

.step-chip {
  flex-shrink: 0;
  padding: 0 4px;
  border-radius: 4px;
  border: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-elevated);
  color: var(--erj-ink-muted);
  font-size: 10px;
  line-height: 15px;
}

.model-sub {
  margin-top: 2px;
  padding-left: 17px;
  max-width: 224px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 10.5px;
  color: var(--erj-ink-subtle);
}

.req-table tbody tr.req-detail-tr:hover td {
  background: transparent;
}

.req-detail-td {
  padding: 0 12px 10px !important;
}

.req-detail-card {
  padding: 9px 11px;
  border-radius: 8px;
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-elevated);
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.req-detail-grid {
  flex: 1;
  min-width: 0;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px 12px;
}

.req-detail-grid .rd-wide {
  grid-column: span 2;
}

.req-detail-grid .rd-full {
  grid-column: 1 / -1;
}

.rd-k {
  display: block;
  font-size: 10.5px;
  color: var(--erj-ink-subtle);
}

.rd-v {
  display: block;
  margin-top: 2px;
  font-size: 11.5px;
  color: var(--erj-ink-primary);
  word-break: break-word;
}

.rd-v.is-err {
  color: var(--erj-coral);
}

.req-detail-actions {
  flex-shrink: 0;
}

.rd-jump-btn {
  height: 25px;
  padding: 0 10px;
  border-radius: var(--erj-radius-full);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-well);
  color: var(--erj-ink-primary);
  font-size: 11px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
}

.rd-jump-btn:hover {
  background: var(--erj-bg-hover);
}

.req-footer {
  font-size: 11px;
  color: var(--erj-ink-subtle);
  padding: 0 2px;
}
</style>
