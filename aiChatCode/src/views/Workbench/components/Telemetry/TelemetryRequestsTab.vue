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
          @input="handleFilterChange"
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
            v-model="telemetryStore.sourceFilter"
            :options="SOURCE_OPTIONS"
            aria-label="调用来源筛选"
            :min-menu-width="136"
            max-width="124px"
            @change="handleFilterChange"
          />

          <TelemetrySelect
            v-model="telemetryStore.modelFilter"
            :options="modelOptions"
            aria-label="模型筛选"
            :min-menu-width="196"
            max-width="132px"
            @change="handleFilterChange"
          />

          <TelemetrySelect
            v-model="telemetryStore.sessionFilter"
            :options="sessionOptions"
            aria-label="会话筛选"
            :min-menu-width="196"
            max-width="132px"
            @change="handleFilterChange"
          />

          <TelemetrySelect
            v-model="telemetryStore.statusFilter"
            :options="STATUS_OPTIONS"
            aria-label="结果筛选"
            :min-menu-width="126"
            max-width="112px"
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
          <tr v-for="evt in events" :key="evt.id">
            <td class="mono-num col-time" :title="formatEventTime(evt.timestamp)">
              {{ formatEventTime(evt.timestamp) }}
            </td>
            <td class="col-model" :title="`${evt.modelId} · ${evt.projectName || '未归属项目'} · ${evt.sessionTitle}`">
              <span class="model-text mono-num">{{ formatShortModelId(evt.modelId) }}</span>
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
        </tbody>
      </table>
    </div>

    <footer class="req-footer mono-num">
      <span>显示 {{ events.length }} 条</span>
      <span v-if="telemetryStore.snapshot.summary.totalRequests > events.length">
        / 当前时间窗共 {{ telemetryStore.snapshot.summary.totalRequests }} 条
      </span>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { Search, X } from 'lucide-vue-next'
import type { TelemetryEventRecord, TelemetryStatus } from '../../../../../electron/ipc/protocol'
import { useTelemetryStore } from '@/stores/telemetry'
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

const telemetryStore = useTelemetryStore()
const events = computed(() => telemetryStore.snapshot.events)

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
    telemetryStore.modelFilter !== 'all' ||
    telemetryStore.sessionFilter !== 'all' ||
    telemetryStore.statusFilter !== 'all' ||
    Boolean(telemetryStore.searchQuery.trim()),
)

const handleFilterChange = () => {
  void telemetryStore.refreshSnapshot()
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
  min-width: 170px;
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
  gap: 6px;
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

.model-text {
  display: inline-block;
  max-width: 224px;
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: middle;
  font-weight: 600;
  color: var(--erj-ink-primary);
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

.req-footer {
  font-size: 11px;
  color: var(--erj-ink-subtle);
  padding: 0 2px;
}
</style>
