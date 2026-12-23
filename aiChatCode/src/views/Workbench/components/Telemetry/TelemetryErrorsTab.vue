<template>
  <div class="err-root">
    <!-- 胶囊搜索与筛选条 -->
    <div class="err-toolbar">
      <label class="err-search">
        <Search :size="12.5" :stroke-width="1.6" class="err-search-icon" />
        <input
          v-model="telemetryStore.searchQuery"
          type="text"
          placeholder="搜索错误信息、模型或会话"
          @compositionstart="isComposing = true"
          @compositionend="handleCompositionEnd"
          @input="handleSearchInput"
        />
        <button
          v-if="telemetryStore.searchQuery"
          type="button"
          class="err-clear-btn"
          aria-label="清空搜索"
          @click="clearSearch"
        >
          <X :size="11.5" :stroke-width="1.75" />
        </button>
      </label>

      <div class="err-select-group">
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
          max-width="128px"
          @change="handleFilterChange"
        />
      </div>
    </div>

    <div v-if="errorEvents.length === 0" class="err-empty">
      <CheckCircle2 :size="18" :stroke-width="1.5" class="err-empty-icon" />
      <span>当前筛选条件下无错误事件</span>
      <button
        v-if="hasActiveFilter"
        type="button"
        class="err-reset-btn"
        @click="telemetryStore.resetDetailFilters()"
      >
        重置筛选
      </button>
    </div>

    <div v-else class="err-table-wrap">
      <table class="err-table">
        <thead>
          <tr>
            <th>时间</th>
            <th>模型</th>
            <th>错误</th>
            <th class="col-act" aria-label="操作" />
          </tr>
        </thead>
        <tbody>
          <tr v-for="evt in errorEvents" :key="evt.id">
            <td class="mono-num col-time">{{ formatEventTime(evt.timestamp) }}</td>
            <td
              class="mono-num col-model"
              :title="`${evt.modelId}${evt.failoverFromModelId ? `（降级自 ${evt.failoverFromModelId}）` : ''} · ${evt.sessionTitle}`"
            >
              <div>{{ evt.modelId }}</div>
              <span v-if="evt.failoverFromModelId" class="err-failover-chip">
                降级自 {{ formatShortModelId(evt.failoverFromModelId) }}
              </span>
            </td>
            <td class="col-msg">
              <button
                type="button"
                :class="['err-msg-toggle', { 'is-expanded': expandedId === evt.id }]"
                :title="expandedId === evt.id ? '收起完整错误信息' : '点击展开完整错误信息'"
                @click="toggleExpand(evt.id)"
              >
                <span :class="['err-msg-text', { 'is-expanded': expandedId === evt.id }]">
                  {{ evt.errorMessage || '未知推理错误' }}
                </span>
              </button>
            </td>
            <td class="col-act">
              <button
                type="button"
                :class="['err-copy-btn', { 'is-copied': copiedId === evt.id }]"
                :title="copiedId === evt.id ? '已复制' : '复制错误详情'"
                aria-label="复制错误详情"
                @click="handleCopy(evt)"
              >
                <Check v-if="copiedId === evt.id" :size="13" :stroke-width="1.8" />
                <Copy v-else :size="13" :stroke-width="1.6" />
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <footer class="err-footer mono-num">
      <template v-if="filteredErrorEventsTotal > errorEvents.length">
        <span>显示最近 {{ errorEvents.length }} 条 / 匹配 {{ filteredErrorEventsTotal }} 条</span>
        <span v-if="telemetryStore.snapshot.summary.errorRequests > filteredErrorEventsTotal">
          （当前时间窗共 {{ telemetryStore.snapshot.summary.errorRequests }} 条）
        </span>
      </template>
      <template v-else-if="telemetryStore.snapshot.summary.errorRequests > filteredErrorEventsTotal">
        <span>匹配 {{ filteredErrorEventsTotal }} 条（当前时间窗共 {{ telemetryStore.snapshot.summary.errorRequests }} 条）</span>
      </template>
      <span v-else>共 {{ errorEvents.length }} 条</span>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { message } from 'ant-design-vue'
import { Check, CheckCircle2, Copy, Search, X } from 'lucide-vue-next'
import type { TelemetryEventRecord } from '../../../../../electron/ipc/protocol'
import { TELEMETRY_TIME_RANGE_OPTIONS, useTelemetryStore } from '@/stores/telemetry'
import { formatEventTime } from '@/utils/credit-pricing'
import TelemetrySelect, { type TelemetrySelectOption } from './TelemetrySelect.vue'

const SOURCE_OPTIONS: TelemetrySelectOption[] = [
  { value: 'all', label: '全部来源' },
  { value: 'cloud', label: '云端代理' },
  { value: 'byok', label: 'BYOK' },
]

const telemetryStore = useTelemetryStore()
const errorEvents = computed(() => telemetryStore.snapshot.errorEvents)
const filteredErrorEventsTotal = computed(() => telemetryStore.snapshot.filteredErrorEventsTotal)
const expandedId = ref<string | null>(null)
const copiedId = ref<string | null>(null)
const isComposing = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | null = null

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
    Boolean(telemetryStore.searchQuery.trim()),
)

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

const formatShortModelId = (modelId: string) => {
  const slashIdx = modelId.indexOf('/')
  return slashIdx > 0 ? modelId.slice(slashIdx + 1) : modelId
}

const clearSearch = () => {
  telemetryStore.searchQuery = ''
  handleFilterChange()
}

const toggleExpand = (id: string) => {
  expandedId.value = expandedId.value === id ? null : id
}

const handleCopy = async (evt: TelemetryEventRecord) => {
  const payload = `[${formatEventTime(evt.timestamp)}] ${evt.modelId} (${evt.source})\n${evt.errorMessage || '未知推理错误'}`
  try {
    await navigator.clipboard.writeText(payload)
    copiedId.value = evt.id
    if (copiedTimer) clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => {
      copiedId.value = null
      copiedTimer = null
    }, 1500)
  } catch {
    message.error('复制失败，请检查剪贴板权限')
  }
}

onBeforeUnmount(() => {
  if (copiedTimer) clearTimeout(copiedTimer)
})
</script>

<style scoped>
.err-root {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.err-toolbar {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.err-search {
  flex: 1;
  min-width: 140px;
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

:root[data-theme='dark'] .err-search {
  border-color: rgba(255, 255, 255, 0.11);
  background: rgba(255, 255, 255, 0.035);
}

.err-search:focus-within {
  border-color: var(--erj-accent-border);
  box-shadow: 0 0 0 2px var(--erj-focus-ring);
}

.err-search-icon {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.err-search input {
  width: 100%;
  border: none;
  background: transparent;
  color: var(--erj-ink-primary);
  font-size: 12px;
  outline: none;
}

.err-clear-btn {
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

.err-clear-btn:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.err-select-group {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.err-reset-btn {
  height: 25px;
  margin-top: 2px;
  padding: 0 12px;
  border-radius: var(--erj-radius-full);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-elevated);
  color: var(--erj-ink-primary);
  font-size: 11.5px;
  cursor: pointer;
}

.err-empty {
  padding: 46px 16px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-well);
  color: var(--erj-ink-muted);
  font-size: 12.5px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.err-empty-icon {
  color: var(--erj-mint);
}

.err-table-wrap {
  border-radius: 10px;
  border: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-well);
  overflow: auto;
  max-height: 500px;
}

:root[data-theme='dark'] .err-table-wrap {
  border-color: rgba(255, 255, 255, 0.075);
  background: #131217;
}

.usage-tools-card.is-expanded .err-table-wrap {
  max-height: 620px;
}

.err-table {
  width: 100%;
  min-width: 560px;
  border-collapse: collapse;
  font-size: 11.5px;
}

.err-table th {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 9px 10px;
  text-align: left;
  font-weight: 500;
  color: #526071;
  background: var(--erj-bg-well);
  border-bottom: 1px solid var(--erj-border-subtle);
}

:root[data-theme='dark'] .err-table th {
  color: var(--erj-ink-muted);
  background: #131217;
  border-bottom-color: rgba(255, 255, 255, 0.07);
}

.err-table td {
  padding: 10px;
  border-bottom: 1px solid var(--erj-border-subtle);
  vertical-align: top;
}

:root[data-theme='dark'] .err-table td {
  border-bottom-color: rgba(255, 255, 255, 0.055);
}

.err-table tbody tr:last-child td {
  border-bottom: none;
}

.err-table tbody tr:hover td {
  background: var(--erj-bg-hover);
}

.col-time {
  color: var(--erj-ink-muted);
  white-space: nowrap;
  width: 138px;
}

.col-model {
  color: var(--erj-ink-primary);
  font-weight: 500;
  white-space: nowrap;
  max-width: 168px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.col-msg {
  min-width: 220px;
}

.err-msg-toggle {
  width: 100%;
  padding: 0;
  border: none;
  background: transparent;
  text-align: left;
  color: var(--erj-ink-secondary);
  font-family: var(--erj-font-mono);
  font-size: 11.5px;
  line-height: 1.5;
  cursor: pointer;
}

.err-failover-chip {
  display: inline-block;
  margin-top: 3px;
  padding: 1px 5px;
  border-radius: 4px;
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-hover);
  color: var(--erj-ink-muted);
  font-family: var(--erj-font-body);
  font-size: 10px;
  font-weight: 500;
}

.err-msg-toggle.is-expanded {
  padding: 6px 8px;
  border-radius: var(--erj-radius-xs);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-hover);
}

.err-msg-text {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  word-break: break-word;
}

.err-msg-text.is-expanded {
  display: block;
  -webkit-line-clamp: unset;
  white-space: pre-wrap;
}

.col-act {
  width: 38px;
  text-align: center;
}

.err-copy-btn {
  width: 24px;
  height: 24px;
  border: none;
  border-radius: var(--erj-radius-sm);
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.11s var(--erj-ease-fast), color 0.11s var(--erj-ease-fast);
}

.err-copy-btn:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.err-copy-btn.is-copied {
  color: var(--erj-mint);
}

.err-footer {
  font-size: 11px;
  color: var(--erj-ink-subtle);
  padding: 0 2px;
}
</style>
