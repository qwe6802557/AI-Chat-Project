<template>
  <section class="panel-root">
    <header class="section-header">
      <div class="header-copy">
        <h2 class="section-title">运行日志</h2>
        <p class="section-subtitle">
          实时观测 MCP 握手生命周期、工具/资源调用耗时、服务端协议日志与 stdio stderr，自动脱敏敏感凭证。
        </p>
      </div>
      <div class="header-actions">
        <button
          type="button"
          class="ghost-btn"
          :disabled="filteredLogs.length === 0"
          title="复制当前筛选结果"
          @click="handleCopyFiltered"
        >
          <Copy :size="12.5" :stroke-width="1.6" />
          <span>复制</span>
        </button>
        <button
          type="button"
          class="ghost-btn"
          :disabled="filteredLogs.length === 0"
          title="导出文本日志 (.log)"
          @click="handleExport('text')"
        >
          <Download :size="12.5" :stroke-width="1.6" />
          <span>.log</span>
        </button>
        <button
          type="button"
          class="ghost-btn"
          :disabled="filteredLogs.length === 0"
          title="导出结构化日志 (.jsonl)"
          @click="handleExport('jsonl')"
        >
          <Download :size="12.5" :stroke-width="1.6" />
          <span>.jsonl</span>
        </button>
        <button
          type="button"
          class="ghost-btn danger"
          :disabled="ecosystemStore.mcpLogs.length === 0"
          title="清空当前服务或全部日志"
          @click="handleClearLogs"
        >
          <Trash2 :size="12.5" :stroke-width="1.6" />
          <span>清空</span>
        </button>
      </div>
    </header>

    <div class="filter-stack">
      <div class="filter-row">
        <select
          v-model="selectedServerId"
          class="filter-select"
          aria-label="按 MCP 服务筛选日志"
        >
          <option value="all">全部服务 ({{ ecosystemStore.mcpLogs.length }})</option>
          <option
            v-for="srv in serverOptions"
            :key="srv.id"
            :value="srv.id"
          >
            {{ srv.name }}
          </option>
        </select>

        <div class="search-wrap">
          <Search :size="13" :stroke-width="1.6" class="search-icon" />
          <input
            v-model="keyword"
            type="text"
            class="search-input"
            placeholder="过滤日志消息、调用名或错误详情..."
          />
        </div>

        <label class="auto-scroll-toggle">
          <input v-model="autoScroll" type="checkbox" />
          <span>自动滚动</span>
        </label>
      </div>

      <div class="chip-row">
        <div class="chip-group" role="group" aria-label="日志级别过滤">
          <button
            v-for="lv in LEVEL_OPTIONS"
            :key="lv.value"
            type="button"
            :class="['filter-chip', { active: selectedLevel === lv.value }]"
            @click="selectedLevel = lv.value"
          >
            {{ lv.label }}
          </button>
        </div>

        <span class="chip-sep" aria-hidden="true" />

        <div class="chip-group" role="group" aria-label="日志来源过滤">
          <button
            v-for="src in SOURCE_OPTIONS"
            :key="src.value"
            type="button"
            :class="['filter-chip', { active: selectedSource === src.value }]"
            @click="selectedSource = src.value"
          >
            {{ src.label }}
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="filteredLogs.length > 0"
      ref="logStreamRef"
      class="log-stream mono-num"
      role="log"
      aria-live="polite"
    >
      <div
        v-for="entry in filteredLogs"
        :key="entry.id"
        :class="['log-item', `lv-${entry.level}`, { expandable: Boolean(entry.detail) }]"
        @click="entry.detail ? toggleDetail(entry.id) : undefined"
      >
        <div class="log-main-line">
          <span class="log-time">{{ formatClockTime(entry.timestamp) }}</span>
          <span :class="['level-badge', `lv-${entry.level}`]">
            {{ entry.level.toUpperCase() }}
          </span>
          <span class="log-server">{{ entry.serverName }}</span>
          <span class="source-tag">{{ sourceLabel(entry.source) }}</span>
          <span class="log-msg">{{ entry.message }}</span>
          <span v-if="entry.durationMs !== undefined" class="log-dur">
            {{ entry.durationMs }}ms
          </span>
        </div>
        <pre
          v-if="entry.detail && expandedIds.has(entry.id)"
          class="log-detail"
        >{{ entry.detail }}</pre>
      </div>
    </div>

    <div v-else class="empty-state">
      <div class="empty-title">暂无匹配的 MCP 运行日志</div>
      <p class="empty-desc">
        连接、重连 MCP 服务，或触发工具调用、资源读取与提示词渲染后，结构化时间轴日志会实时显示在此处。
      </p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { Copy, Download, Search, Trash2 } from 'lucide-vue-next'
import type { McpLogEntry, McpLogLevel, McpLogSource } from '../../../../../electron/ipc/protocol'
import { useEcosystemStore } from '@/stores/ecosystem'

const props = defineProps<{
  initialServerId?: string
}>()

const ecosystemStore = useEcosystemStore()

const LEVEL_OPTIONS: Array<{ value: 'all' | McpLogLevel; label: string }> = [
  { value: 'all', label: '全部级别' },
  { value: 'debug', label: 'DEBUG' },
  { value: 'info', label: 'INFO' },
  { value: 'warn', label: 'WARN' },
  { value: 'error', label: 'ERROR' },
]

const SOURCE_OPTIONS: Array<{ value: 'all' | McpLogSource; label: string }> = [
  { value: 'all', label: '全部来源' },
  { value: 'lifecycle', label: '连接' },
  { value: 'rpc', label: '调用' },
  { value: 'protocol', label: '协议' },
  { value: 'stderr', label: 'stderr' },
]

const selectedServerId = ref<string>(props.initialServerId || 'all')
const selectedLevel = ref<'all' | McpLogLevel>('all')
const selectedSource = ref<'all' | McpLogSource>('all')
const keyword = ref('')
const autoScroll = ref(true)
const expandedIds = ref<Set<string>>(new Set())
const logStreamRef = ref<HTMLElement | null>(null)

watch(
  () => props.initialServerId,
  (next) => {
    if (next) {
      selectedServerId.value = next
    }
  },
)

const serverOptions = computed(() => {
  const map = new Map<string, string>()
  for (const srv of ecosystemStore.mcpServers) {
    map.set(srv.config.id, srv.config.name)
  }
  for (const log of ecosystemStore.mcpLogs) {
    if (!map.has(log.serverId)) {
      map.set(log.serverId, log.serverName)
    }
  }
  return Array.from(map.entries()).map(([id, name]) => ({ id, name }))
})

const filteredLogs = computed<McpLogEntry[]>(() => {
  const q = keyword.value.trim().toLowerCase()
  return ecosystemStore.mcpLogs.filter((entry) => {
    if (selectedServerId.value !== 'all' && entry.serverId !== selectedServerId.value) {
      return false
    }
    if (selectedLevel.value !== 'all' && entry.level !== selectedLevel.value) {
      return false
    }
    if (selectedSource.value !== 'all' && entry.source !== selectedSource.value) {
      return false
    }
    if (!q) return true
    return `${entry.serverName} ${entry.source} ${entry.message} ${entry.detail || ''}`
      .toLowerCase()
      .includes(q)
  })
})

watch(
  () => filteredLogs.value.length,
  async () => {
    if (!autoScroll.value) return
    await nextTick()
    if (logStreamRef.value) {
      logStreamRef.value.scrollTop = logStreamRef.value.scrollHeight
    }
  },
)

const formatClockTime = (ts: number): string => {
  const d = new Date(ts)
  const pad2 = (n: number) => String(n).padStart(2, '0')
  const pad3 = (n: number) => String(n).padStart(3, '0')
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}.${pad3(d.getMilliseconds())}`
}

const sourceLabel = (source: McpLogSource): string => {
  if (source === 'lifecycle') return '连接'
  if (source === 'rpc') return '调用'
  if (source === 'protocol') return '协议'
  return 'stderr'
}

const toggleDetail = (id: string) => {
  const next = new Set(expandedIds.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  expandedIds.value = next
}

const serializeFilteredLogs = (format: 'text' | 'jsonl'): string => {
  if (format === 'jsonl') {
    return filteredLogs.value.map((entry) => JSON.stringify(entry)).join('\n')
  }
  return filteredLogs.value
    .map((entry) => {
      const dur = entry.durationMs !== undefined ? ` (${entry.durationMs}ms)` : ''
      const head = `[${new Date(entry.timestamp).toISOString()}] [${entry.level.toUpperCase()}] [${entry.serverName}] [${entry.source}] ${entry.message}${dur}`
      return entry.detail ? `${head}\n  ${entry.detail.replace(/\r?\n/g, '\n  ')}` : head
    })
    .join('\n')
}

const handleCopyFiltered = async () => {
  try {
    await navigator.clipboard.writeText(serializeFilteredLogs('text'))
    message.success(`已复制 ${filteredLogs.value.length} 条日志`)
  } catch {
    message.error('复制日志失败')
  }
}

const handleExport = (format: 'text' | 'jsonl') => {
  const content = serializeFilteredLogs(format)
  const ext = format === 'jsonl' ? 'jsonl' : 'log'
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const filename = `erj-code-mcp-logs-${stamp}.${ext}`
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
  message.success(`已导出 ${filename}`)
}

const handleClearLogs = async () => {
  const targetServerId = selectedServerId.value === 'all' ? undefined : selectedServerId.value
  await ecosystemStore.clearMcpLogs(targetServerId)
  expandedIds.value = new Set()
  message.success(targetServerId ? '已清空当前服务日志' : '已清空全部 MCP 日志')
}
</script>

<style scoped>
.panel-root {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.section-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.header-copy {
  min-width: 0;
}

.section-title {
  margin: 0 0 4px;
  font-family: var(--erj-font-display);
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--erj-ink-primary);
}

.section-subtitle {
  margin: 0;
  font-size: var(--erj-font-size-sm, 12.5px);
  color: var(--erj-ink-muted);
}

.header-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.ghost-btn {
  height: 28px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px solid var(--erj-border);
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 11.5px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  white-space: nowrap;
}

.ghost-btn:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.ghost-btn.danger:hover:not(:disabled) {
  border-color: var(--erj-coral-border);
  background: var(--erj-coral-soft);
  color: var(--erj-coral);
}

.ghost-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.filter-stack {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--erj-border-hairline);
}

.filter-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.filter-select {
  height: 29px;
  max-width: 175px;
  padding: 0 8px;
  border-radius: 7px;
  border: 1px solid var(--erj-border);
  background: var(--erj-stage-bg);
  color: var(--erj-ink-primary);
  font-size: 12px;
  outline: none;
}

.search-wrap {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
}

.search-icon {
  position: absolute;
  left: 9px;
  color: var(--erj-ink-subtle);
  pointer-events: none;
}

.search-input {
  width: 100%;
  height: 29px;
  padding: 0 10px 0 28px;
  border-radius: 7px;
  border: 1px solid var(--erj-border);
  background: var(--erj-stage-bg);
  color: var(--erj-ink-primary);
  font-size: 12px;
  outline: none;
}

.search-input:focus,
.filter-select:focus {
  border-color: var(--erj-accent);
}

.auto-scroll-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: var(--erj-ink-muted);
  white-space: nowrap;
  cursor: pointer;
}

.chip-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.chip-group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.chip-sep {
  width: 1px;
  height: 14px;
  background: var(--erj-border-hairline);
}

.filter-chip {
  height: 22px;
  padding: 0 8px;
  border-radius: 9999px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 11px;
  cursor: pointer;
}

.filter-chip:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.filter-chip.active {
  border-color: var(--erj-border);
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
  font-weight: 500;
}

.log-stream {
  height: 360px;
  overflow-y: auto;
  border-radius: 8px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-surface-code);
  padding: 6px 0;
  display: flex;
  flex-direction: column;
}

.log-item {
  padding: 4px 10px;
  border-bottom: 1px solid var(--erj-border-hairline);
  font-size: 11.5px;
  line-height: 1.5;
}

.log-item:last-child {
  border-bottom: none;
}

.log-item.expandable {
  cursor: pointer;
}

.log-item.expandable:hover {
  background: var(--erj-surface-subtle);
}

.log-main-line {
  display: flex;
  align-items: baseline;
  gap: 7px;
  min-width: 0;
}

.log-time {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
  font-size: 11px;
}

.level-badge {
  font-size: 10px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: var(--erj-radius-xs);
  border: 1px solid var(--erj-border-default);
  background: transparent;
  color: var(--erj-ink-secondary);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.level-badge::before {
  content: '';
  width: 4.5px;
  height: 4.5px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--erj-ink-subtle);
}

.level-badge.lv-info::before {
  background: var(--erj-mint);
}

.level-badge.lv-warn::before {
  background: var(--erj-amber);
}

.level-badge.lv-error::before {
  background: var(--erj-coral);
}

.log-server {
  color: var(--erj-ink-primary);
  font-weight: 500;
  flex-shrink: 0;
}

.source-tag {
  font-size: 10.5px;
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.log-msg {
  flex: 1;
  min-width: 0;
  color: var(--erj-ink-secondary);
  word-break: break-word;
}

.log-item.lv-error .log-msg {
  color: var(--erj-coral);
}

.log-dur {
  color: var(--erj-ink-subtle);
  font-size: 10.5px;
  flex-shrink: 0;
}

.log-detail {
  margin: 5px 0 2px 72px;
  padding: 6px 8px;
  border-radius: 6px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-stage-bg);
  color: var(--erj-ink-muted);
  font-size: 11px;
  white-space: pre-wrap;
  word-break: break-word;
}

.empty-state {
  padding: 28px 18px;
  border-radius: 10px;
  border: 1px dashed var(--erj-border);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.empty-title {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--erj-ink-primary);
}

.empty-desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--erj-ink-muted);
}
</style>
