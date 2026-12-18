<template>
  <section class="panel-root">
    <header class="section-header">
      <div class="header-copy">
        <h2 class="section-title">MCP 服务</h2>
        <p class="section-subtitle">
          挂载 stdio 或远端 HTTP / SSE 服务，动态注册工具并受审批保护。
        </p>
      </div>
      <div class="header-actions">
        <button
          type="button"
          class="ghost-btn"
          @click="toggleMode('import')"
        >
          <FileJson :size="13" :stroke-width="1.6" />
          <span>导入 JSON</span>
        </button>
        <button
          type="button"
          class="primary-btn"
          @click="openCreateForm"
        >
          <Plus :size="13" :stroke-width="1.8" />
          <span>新增服务</span>
        </button>
      </div>
    </header>

    <div class="telemetry-strip mono-num">
      <span>已连接 {{ ecosystemStore.connectedServerCount }} / {{ ecosystemStore.mcpServers.length }}</span>
      <span class="strip-sep">·</span>
      <span>工具 {{ ecosystemStore.connectedMcpToolCount }}</span>
      <span class="strip-sep">·</span>
      <span>资源 {{ ecosystemStore.connectedMcpResourceCount }}</span>
      <span class="strip-sep">·</span>
      <span>提示词 {{ ecosystemStore.connectedMcpPromptCount }}</span>
    </div>

    <!-- 新增 / 编辑 MCP 服务表单 -->
    <form v-if="panelMode === 'form'" class="editor-box" @submit.prevent="handleSubmitForm">
      <div class="editor-head">
        <span class="editor-title">{{ editingId ? '编辑 MCP 服务' : '新增 MCP 服务' }}</span>
        <button type="button" class="text-btn" @click="closeEditor">取消</button>
      </div>

      <div class="form-grid">
        <label class="field-group">
          <span class="field-label">服务名称</span>
          <input
            v-model="form.name"
            type="text"
            class="field-input"
            placeholder="例如 context7 / postgres-ro"
            required
          />
        </label>

        <div class="field-group">
          <span class="field-label">传输协议</span>
          <div class="seg-group">
            <button
              v-for="opt in TRANSPORT_OPTIONS"
              :key="opt.value"
              type="button"
              :class="['seg-btn', { active: form.transport === opt.value }]"
              @click="form.transport = opt.value"
            >
              {{ opt.label }}
            </button>
          </div>
        </div>
      </div>

      <template v-if="form.transport === 'stdio'">
        <div class="form-grid">
          <label class="field-group">
            <span class="field-label">可执行命令 (command)</span>
            <input
              v-model="form.command"
              type="text"
              class="field-input mono-num"
              placeholder="如 npx / node / uvx"
              required
            />
          </label>
          <label class="field-group">
            <span class="field-label">启动参数（空格分隔，含空格路径请加引号）</span>
            <input
              v-model="form.argsText"
              type="text"
              class="field-input mono-num"
              placeholder="-y @upstash/context7-mcp"
            />
          </label>
        </div>

        <label class="field-group">
          <span class="field-label">工作目录 cwd（可选，默认当前项目根目录）</span>
          <input
            v-model="form.cwd"
            type="text"
            class="field-input mono-num"
            placeholder="留空则使用当前工作区目录"
          />
        </label>

        <div class="field-group">
          <div class="kv-header">
            <span class="field-label">子进程环境变量（敏感键自动掩码，仅存于本机应用数据目录）</span>
            <button type="button" class="text-btn" @click="addKvRow(form.envRows)">+ 添加变量</button>
          </div>
          <div v-if="form.envRows.length > 0" class="kv-list">
            <div v-for="row in form.envRows" :key="row.id" class="kv-row">
              <input
                v-model="row.key"
                type="text"
                class="field-input kv-key mono-num"
                placeholder="例如 API_KEY"
                @input="autoDetectRowMask(row)"
              />
              <div class="kv-val-wrap">
                <input
                  v-model="row.value"
                  :type="row.masked ? 'password' : 'text'"
                  class="field-input kv-val mono-num"
                  placeholder="变量值"
                  autocomplete="off"
                />
                <button
                  type="button"
                  class="kv-icon-btn"
                  :title="row.masked ? '显示明文' : '掩码隐藏'"
                  @click="toggleRowMask(row)"
                >
                  <EyeOff v-if="row.masked" :size="12.5" :stroke-width="1.6" />
                  <Eye v-else :size="12.5" :stroke-width="1.6" />
                </button>
              </div>
              <button
                type="button"
                class="kv-icon-btn danger"
                title="删除此项"
                @click="removeKvRow(form.envRows, row.id)"
              >
                <Trash2 :size="12.5" :stroke-width="1.6" />
              </button>
            </div>
          </div>
        </div>
      </template>

      <template v-else>
        <label class="field-group">
          <span class="field-label">服务端点 URL（仅支持 http:// 或 https://）</span>
          <input
            v-model="form.url"
            type="url"
            class="field-input mono-num"
            :placeholder="
              form.transport === 'streamable-http'
                ? 'https://mcp.example.com/mcp'
                : 'https://mcp.example.com/sse'
            "
            required
          />
        </label>

        <div class="field-group">
          <div class="kv-header">
            <span class="field-label">自定义请求头（例如 Authorization，敏感值自动掩码）</span>
            <button type="button" class="text-btn" @click="addKvRow(form.headerRows)">+ 添加请求头</button>
          </div>
          <div v-if="form.headerRows.length > 0" class="kv-list">
            <div v-for="row in form.headerRows" :key="row.id" class="kv-row">
              <input
                v-model="row.key"
                type="text"
                class="field-input kv-key mono-num"
                placeholder="例如 Authorization"
                @input="autoDetectRowMask(row)"
              />
              <div class="kv-val-wrap">
                <input
                  v-model="row.value"
                  :type="row.masked ? 'password' : 'text'"
                  class="field-input kv-val mono-num"
                  placeholder="Bearer sk-..."
                  autocomplete="off"
                />
                <button
                  type="button"
                  class="kv-icon-btn"
                  :title="row.masked ? '显示明文' : '掩码隐藏'"
                  @click="toggleRowMask(row)"
                >
                  <EyeOff v-if="row.masked" :size="12.5" :stroke-width="1.6" />
                  <Eye v-else :size="12.5" :stroke-width="1.6" />
                </button>
              </div>
              <button
                type="button"
                class="kv-icon-btn danger"
                title="删除此项"
                @click="removeKvRow(form.headerRows, row.id)"
              >
                <Trash2 :size="12.5" :stroke-width="1.6" />
              </button>
            </div>
          </div>
        </div>
      </template>

      <div class="form-footer-row">
        <label class="check-label">
          <input v-model="form.autoApproveReadOnly" type="checkbox" />
          <span>自动放行该服务标注为 readOnlyHint 的只读工具（不建议对未信任第三方开启）</span>
        </label>

        <div class="form-submit-group">
          <label class="timeout-field">
            <span>超时(ms)</span>
            <input
              v-model.number="form.timeoutMs"
              type="number"
              min="3000"
              max="120000"
              step="1000"
              class="timeout-input mono-num"
            />
          </label>
          <button type="submit" class="primary-btn" :disabled="submitting">
            {{ submitting ? '连接中...' : '保存并连接' }}
          </button>
        </div>
      </div>

      <div v-if="formError" class="inline-error">{{ formError }}</div>
    </form>

    <!-- 标准 mcpServers JSON 导入面板 -->
    <div v-else-if="panelMode === 'import'" class="editor-box">
      <div class="editor-head">
        <span class="editor-title">导入标准 mcpServers JSON</span>
        <button type="button" class="text-btn" @click="closeEditor">取消</button>
      </div>
      <textarea
        v-model="importText"
        rows="7"
        class="field-textarea mono-num"
        placeholder='{"mcpServers":{"context7":{"command":"npx","args":["-y","@upstash/context7-mcp"]}}}'
      />
      <div v-if="formError" class="inline-error">{{ formError }}</div>
      <div class="import-actions">
        <span class="import-hint">
          远程 URL 条目须显式指定 "transport": "streamable-http" 或 "sse"；导入后保存至本机用户配置。
        </span>
        <button
          type="button"
          class="primary-btn"
          :disabled="submitting || !importText.trim()"
          @click="handleImportJson"
        >
          {{ submitting ? '导入并连接中...' : '确认导入' }}
        </button>
      </div>
    </div>

    <!-- MCP 服务实时列表 -->
    <div v-if="ecosystemStore.mcpServers.length > 0" class="server-list">
      <div
        v-for="srv in ecosystemStore.mcpServers"
        :key="srv.config.id"
        class="server-block"
      >
        <div class="server-row" @click="toggleExpand(srv.config.id)">
          <div class="server-left">
            <span :class="['status-dot', `st-${srv.status}`]" />
            <div class="server-copy">
              <div class="server-title-line">
                <span class="server-name">{{ srv.config.name }}</span>
                <span class="meta-tag mono-num">{{ srv.config.transport }}</span>
                <span class="meta-text mono-num">
                  {{ statusLabel(srv.status) }}
                  <template v-if="srv.status === 'connected'">
                    · {{ formatCapabilityCounts(srv) }}
                  </template>
                </span>
              </div>
              <div class="server-endpoint mono-num">
                {{ formatEndpointSummary(srv) }}
              </div>
            </div>
          </div>

          <div class="server-actions" @click.stop>
            <button
              type="button"
              class="row-icon-btn"
              :disabled="ecosystemStore.isServerBusy(srv.config.id)"
              title="重新连接并刷新工具列表"
              @click="handleReconnect(srv.config.id)"
            >
              <RefreshCw :size="13" :stroke-width="1.6" />
            </button>
            <button
              type="button"
              class="row-icon-btn"
              title="编辑服务配置"
              @click="openEditForm(srv)"
            >
              <Pencil :size="13" :stroke-width="1.6" />
            </button>
            <button
              type="button"
              class="row-icon-btn danger"
              :disabled="ecosystemStore.isServerBusy(srv.config.id)"
              title="移除服务"
              @click="handleRemove(srv.config.id, srv.config.name)"
            >
              <Trash2 :size="13" :stroke-width="1.6" />
            </button>
            <button
              type="button"
              role="switch"
              :aria-checked="srv.config.enabled"
              :disabled="ecosystemStore.isServerBusy(srv.config.id)"
              :class="['toggle-switch', { 'is-on': srv.config.enabled }]"
              :title="srv.config.enabled ? '停用此 MCP 服务' : '启用此 MCP 服务'"
              @click="handleToggle(srv)"
            >
              <span class="switch-thumb" />
            </button>
          </div>

          <ChevronRight
            :size="13"
            :stroke-width="1.6"
            :class="['expand-chevron', { open: expandedIds.has(srv.config.id) }]"
          />
        </div>

        <div v-if="srv.error" class="server-error-bar">
          {{ srv.error }}
        </div>

        <div v-if="expandedIds.has(srv.config.id)" class="server-detail">
          <div class="detail-shortcut-bar">
            <button
              v-if="srv.status === 'connected'"
              type="button"
              class="row-btn"
              :disabled="ecosystemStore.isServerBusy(srv.config.id)"
              @click="handleRefreshCapabilities(srv.config.id)"
            >
              <RefreshCw :size="11.5" :stroke-width="1.6" />
              <span>刷新能力</span>
            </button>
            <button
              v-if="srv.status === 'connected'"
              type="button"
              class="row-btn"
              @click="emit('open-resources', srv.config.id)"
            >
              <span>查看资源与提示词 ({{ countServerResPrompts(srv) }})</span>
            </button>
            <button
              type="button"
              class="row-btn"
              @click="emit('open-logs', srv.config.id)"
            >
              <span>查看完整日志 →</span>
            </button>
          </div>

          <div v-if="srv.tools.length > 0" class="tool-sublist">
            <div
              v-for="tool in srv.tools"
              :key="tool.qualifiedName"
              class="mcp-tool-row"
            >
              <div class="mcp-tool-head">
                <span class="mcp-tool-name mono-num">{{ tool.originalName }}</span>
                <span class="mcp-tool-qual mono-num">{{ tool.qualifiedName }}</span>
                <span
                  v-if="tool.annotations?.readOnlyHint"
                  class="hint-pill readonly"
                >
                  只读提示
                </span>
                <span
                  v-else-if="tool.annotations?.destructiveHint"
                  class="hint-pill destructive"
                >
                  写/破坏性
                </span>
              </div>
              <p class="mcp-tool-desc" :title="tool.description">{{ tool.description }}</p>
            </div>
          </div>

          <div v-else class="detail-empty">
            {{ srv.status === 'connected' ? '该服务已连接，未声明可用工具。' : '连接成功后将实时列出该服务暴露的工具。' }}
          </div>

          <div v-if="srv.stderrTail.length > 0" class="stderr-box">
            <div class="stderr-label mono-num">stderr 诊断日志</div>
            <pre class="stderr-pre mono-num">{{ srv.stderrTail.join('\n') }}</pre>
          </div>
        </div>
      </div>
    </div>

    <div v-else-if="panelMode === 'none'" class="empty-state">
      <div class="empty-title">尚未挂载外部 MCP 服务</div>
      <p class="empty-desc">
        点击右上角「新增服务」或「导入 JSON」挂载本地 stdio / 远端 Streamable HTTP / SSE 服务。为防恶意仓库自动执行命令，ERJ Code 仅启动你显式确认的本机服务配置。
      </p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue'
import { message } from 'ant-design-vue'
import { ChevronRight, Eye, EyeOff, FileJson, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-vue-next'
import type {
  McpServerRuntimeState,
  McpServerSaveInput,
  McpTransportType,
} from '../../../../../electron/ipc/protocol'
import { useEcosystemStore } from '@/stores/ecosystem'

const emit = defineEmits<{
  'open-logs': [serverId: string]
  'open-resources': [serverId: string]
}>()

interface SecretKeyValueRow {
  id: string
  key: string
  value: string
  masked: boolean
  touchedMask: boolean
}

const SENSITIVE_ENTRY_KEY_RE = /(api[-_]?key|token|secret|password|authorization|auth|^key$)/i
let kvSeq = 0

function createKvRow(key = '', value = ''): SecretKeyValueRow {
  kvSeq += 1
  return {
    id: `kv-${kvSeq}`,
    key,
    value,
    masked: SENSITIVE_ENTRY_KEY_RE.test(key.trim()),
    touchedMask: false,
  }
}

const TRANSPORT_OPTIONS: Array<{ value: McpTransportType; label: string }> = [
  { value: 'stdio', label: 'stdio' },
  { value: 'streamable-http', label: 'Streamable HTTP' },
  { value: 'sse', label: 'SSE' },
]

const ecosystemStore = useEcosystemStore()

const panelMode = ref<'none' | 'form' | 'import'>('none')
const editingId = ref<string | undefined>(undefined)
const submitting = ref(false)
const formError = ref('')
const importText = ref('')
const expandedIds = ref<Set<string>>(new Set())

const form = reactive({
  name: '',
  transport: 'stdio' as McpTransportType,
  command: '',
  argsText: '',
  cwd: '',
  envRows: [] as SecretKeyValueRow[],
  url: '',
  headerRows: [] as SecretKeyValueRow[],
  autoApproveReadOnly: false,
  timeoutMs: 30_000,
})

const addKvRow = (rows: SecretKeyValueRow[]) => {
  rows.push(createKvRow())
}

const removeKvRow = (rows: SecretKeyValueRow[], id: string) => {
  const idx = rows.findIndex((item) => item.id === id)
  if (idx !== -1) rows.splice(idx, 1)
}

const autoDetectRowMask = (row: SecretKeyValueRow) => {
  if (!row.touchedMask) {
    row.masked = SENSITIVE_ENTRY_KEY_RE.test(row.key.trim())
  }
}

const toggleRowMask = (row: SecretKeyValueRow) => {
  row.touchedMask = true
  row.masked = !row.masked
}

const resetForm = () => {
  editingId.value = undefined
  form.name = ''
  form.transport = 'stdio'
  form.command = ''
  form.argsText = ''
  form.cwd = ''
  form.envRows = []
  form.url = ''
  form.headerRows = []
  form.autoApproveReadOnly = false
  form.timeoutMs = 30_000
  formError.value = ''
}

const openCreateForm = () => {
  resetForm()
  panelMode.value = 'form'
}

const openEditForm = (srv: McpServerRuntimeState) => {
  resetForm()
  editingId.value = srv.config.id
  form.name = srv.config.name
  form.transport = srv.config.transport
  form.command = srv.config.command || ''
  form.argsText = (srv.config.args || [])
    .map((arg) => (/\s/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg))
    .join(' ')
  form.cwd = srv.config.cwd || ''
  form.envRows = srv.config.env
    ? Object.entries(srv.config.env).map(([k, v]) => createKvRow(k, v))
    : []
  form.url = srv.config.url || ''
  form.headerRows = srv.config.headers
    ? Object.entries(srv.config.headers).map(([k, v]) => createKvRow(k, v))
    : []
  form.autoApproveReadOnly = Boolean(srv.config.autoApproveReadOnly)
  form.timeoutMs = srv.config.timeoutMs || 30_000
  panelMode.value = 'form'
}

const toggleMode = (mode: 'import') => {
  formError.value = ''
  panelMode.value = panelMode.value === mode ? 'none' : mode
}

const closeEditor = () => {
  panelMode.value = 'none'
  formError.value = ''
}

const parseArgsInput = (raw: string): string[] | undefined => {
  const tokens: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]
    if (quote) {
      if (ch === quote) quote = null
      else current += ch
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current)
        current = ''
      }
    } else {
      current += ch
    }
  }
  if (current) tokens.push(current)
  return tokens.length > 0 ? tokens : undefined
}

const collectKvRows = (
  rows: SecretKeyValueRow[],
  fieldLabel: string,
): Record<string, string> | undefined => {
  const out: Record<string, string> = {}
  for (const row of rows) {
    const key = row.key.trim()
    const val = row.value.trim()
    if (!key && !val) continue
    if (!key) {
      throw new Error(`${fieldLabel} 存在未填写键名的项`)
    }
    out[key] = val
  }
  return Object.keys(out).length > 0 ? out : undefined
}

const handleSubmitForm = async () => {
  formError.value = ''
  submitting.value = true
  try {
    const payload: McpServerSaveInput =
      form.transport === 'stdio'
        ? {
            id: editingId.value,
            name: form.name.trim(),
            transport: 'stdio',
            command: form.command.trim(),
            args: parseArgsInput(form.argsText),
            cwd: form.cwd.trim() || undefined,
            env: collectKvRows(form.envRows, '环境变量'),
            enabled: true,
            autoApproveReadOnly: form.autoApproveReadOnly,
            timeoutMs: Number(form.timeoutMs) || 30_000,
          }
        : {
            id: editingId.value,
            name: form.name.trim(),
            transport: form.transport,
            url: form.url.trim(),
            headers: collectKvRows(form.headerRows, '请求头'),
            enabled: true,
            autoApproveReadOnly: form.autoApproveReadOnly,
            timeoutMs: Number(form.timeoutMs) || 30_000,
          }

    const state = await ecosystemStore.saveMcpServer(payload)
    panelMode.value = 'none'
    const nextExpanded = new Set(expandedIds.value)
    nextExpanded.add(state.config.id)
    expandedIds.value = nextExpanded

    if (state.status === 'connected') {
      message.success(`MCP 服务 ${state.config.name} 已连接（${state.tools.length} 项工具）`)
    } else if (state.error) {
      message.warning(`配置已保存，但连接失败：${state.error}`)
    }
  } catch (err) {
    formError.value = err instanceof Error ? err.message : String(err)
  } finally {
    submitting.value = false
  }
}

const handleImportJson = async () => {
  formError.value = ''
  submitting.value = true
  try {
    const states = await ecosystemStore.importMcpJson(importText.value)
    importText.value = ''
    panelMode.value = 'none'
    message.success(`已同步 ${states.length} 项本地 MCP 服务配置`)
  } catch (err) {
    formError.value = err instanceof Error ? err.message : String(err)
  } finally {
    submitting.value = false
  }
}

const handleReconnect = async (serverId: string) => {
  try {
    const state = await ecosystemStore.reconnectMcpServer(serverId)
    if (state.status === 'connected') {
      message.success(`已重连 ${state.config.name}（${state.tools.length} 项工具）`)
    } else if (state.error) {
      message.error(state.error)
    }
  } catch (err) {
    message.error(err instanceof Error ? err.message : '重连失败')
  }
}

const handleToggle = async (srv: McpServerRuntimeState) => {
  try {
    const nextEnabled = !srv.config.enabled
    const state = await ecosystemStore.toggleMcpServer(srv.config.id, nextEnabled)
    if (nextEnabled && state.status === 'error' && state.error) {
      message.error(state.error)
    }
  } catch (err) {
    message.error(err instanceof Error ? err.message : '切换服务状态失败')
  }
}

const handleRemove = async (serverId: string, name: string) => {
  try {
    await ecosystemStore.removeMcpServer(serverId)
    message.success(`已移除 MCP 服务 ${name}`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '移除服务失败')
  }
}

const handleRefreshCapabilities = async (serverId: string) => {
  try {
    const state = await ecosystemStore.refreshMcpCapabilities(serverId)
    message.success(`已刷新 ${state.config.name}（${formatCapabilityCounts(state)}）`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '刷新能力失败')
  }
}

const countServerResPrompts = (srv: McpServerRuntimeState): number => {
  return (
    (srv.resources?.length || 0) +
    (srv.resourceTemplates?.length || 0) +
    (srv.prompts?.length || 0)
  )
}

const formatCapabilityCounts = (srv: McpServerRuntimeState): string => {
  const parts = [`${srv.tools.length} 工具`]
  const resCount = (srv.resources?.length || 0) + (srv.resourceTemplates?.length || 0)
  const promptCount = srv.prompts?.length || 0
  if (resCount > 0) parts.push(`${resCount} 资源`)
  if (promptCount > 0) parts.push(`${promptCount} 提示词`)
  return parts.join(' · ')
}

const toggleExpand = (serverId: string) => {
  const next = new Set(expandedIds.value)
  if (next.has(serverId)) next.delete(serverId)
  else next.add(serverId)
  expandedIds.value = next
}

const statusLabel = (status: McpServerRuntimeState['status']): string => {
  switch (status) {
    case 'connected':
      return '已连接'
    case 'connecting':
      return '连接中'
    case 'error':
      return '连接异常'
    default:
      return '未连接'
  }
}

const SENSITIVE_ARG_FLAG_RE = /^--(api[-_]?key|token|secret|password|auth)$/i
const SENSITIVE_ARG_ASSIGN_RE = /^(--(?:api[-_]?key|token|secret|password|auth)=)(.+)$/i
const SENSITIVE_QUERY_KEY_RE = /(api[-_]?key|token|secret|password|^key$)/i

/**
 * 脱敏展示 MCP 启动参数与远端 URL，防止界面截屏/录屏泄露 API Key 或 Token
 */
const formatEndpointSummary = (srv: McpServerRuntimeState): string => {
  if (srv.config.transport === 'stdio') {
    const rawArgs = srv.config.args || []
    const maskedArgs: string[] = []
    for (let i = 0; i < rawArgs.length; i += 1) {
      const arg = rawArgs[i]
      const assignMatch = arg.match(SENSITIVE_ARG_ASSIGN_RE)
      if (assignMatch) {
        maskedArgs.push(`${assignMatch[1]}••••••••`)
        continue
      }
      maskedArgs.push(arg)
      if ((SENSITIVE_ARG_FLAG_RE.test(arg) || arg === '-k') && i + 1 < rawArgs.length) {
        maskedArgs.push('••••••••')
        i += 1
      }
    }
    const argsStr = maskedArgs.length ? ` ${maskedArgs.join(' ')}` : ''
    return `${srv.config.command || ''}${argsStr}`
  }
  const rawUrl = srv.config.url || ''
  try {
    const parsed = new URL(rawUrl)
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (SENSITIVE_QUERY_KEY_RE.test(key)) {
        parsed.searchParams.set(key, '••••••••')
      }
    }
    return parsed.toString()
  } catch {
    return rawUrl
  }
}
</script>

<style scoped>
.panel-root {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.section-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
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
  gap: 8px;
  flex-shrink: 0;
}

.telemetry-strip {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--erj-border-hairline);
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.strip-sep {
  color: var(--erj-ink-subtle);
}

.primary-btn,
.ghost-btn {
  height: 29px;
  padding: 0 11px;
  border-radius: var(--erj-radius-sm);
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  white-space: nowrap;
}

.primary-btn {
  border: none;
  background: var(--erj-cta-bg);
  color: var(--erj-cta-ink);
}

.primary-btn:hover:not(:disabled) {
  background: var(--erj-cta-hover);
}

.primary-btn:disabled {
  background: var(--erj-cta-disabled-bg);
  color: var(--erj-cta-disabled-ink);
  cursor: not-allowed;
}

.ghost-btn {
  border: 1px solid var(--erj-border);
  background: transparent;
  color: var(--erj-ink-secondary);
}

.ghost-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.editor-box {
  padding: 14px 16px;
  border-radius: 10px;
  border: 1px solid var(--erj-border);
  background: var(--erj-rail-bg);
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.editor-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.editor-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.text-btn {
  border: none;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 12px;
  cursor: pointer;
}

.text-btn:hover {
  color: var(--erj-ink-primary);
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.field-label {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.field-input,
.field-textarea {
  width: 100%;
  padding: 7px 10px;
  border-radius: 7px;
  border: 1px solid var(--erj-border);
  background: var(--erj-stage-bg);
  color: var(--erj-ink-primary);
  font-size: 12.5px;
  outline: none;
}

.field-input {
  height: 32px;
}

.field-textarea {
  resize: vertical;
  line-height: 1.5;
}

.field-input:focus,
.field-textarea:focus {
  border-color: var(--erj-accent);
}

.seg-group {
  height: 32px;
  padding: 2px;
  border-radius: 7px;
  border: 1px solid var(--erj-border);
  background: var(--erj-stage-bg);
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 2px;
}

.seg-btn {
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
}

.seg-btn.active {
  background: var(--erj-pill-active);
  color: var(--erj-ink-primary);
}

.form-footer-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.check-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--erj-ink-muted);
  cursor: pointer;
}

.form-submit-group {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.timeout-field {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.timeout-input {
  width: 76px;
  height: 28px;
  padding: 0 7px;
  border-radius: 6px;
  border: 1px solid var(--erj-border);
  background: var(--erj-stage-bg);
  color: var(--erj-ink-primary);
  font-size: 11.5px;
}

.import-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.import-hint {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.inline-error {
  padding: 8px 10px;
  border-radius: 7px;
  border: 1px solid var(--erj-coral-border);
  background: var(--erj-coral-soft);
  color: var(--erj-coral);
  font-size: 12px;
  line-height: 1.45;
}

.server-list {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--erj-border-hairline);
}

.server-block {
  border-bottom: 1px solid var(--erj-border-hairline);
}

.server-row {
  padding: 12px 4px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  cursor: pointer;
}

.server-row:hover {
  background: var(--erj-surface-subtle);
}

.server-left {
  flex: 1;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-width: 0;
}

.status-dot {
  width: 7px;
  height: 7px;
  margin-top: 6px;
  border-radius: 9999px;
  flex-shrink: 0;
  background: var(--erj-ink-subtle);
}

.status-dot.st-connected {
  background: var(--erj-mint-bright);
}

.status-dot.st-connecting {
  background: var(--erj-amber);
}

.status-dot.st-error {
  background: var(--erj-coral);
}

.server-copy {
  min-width: 0;
}

.server-title-line {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.server-name {
  font-size: var(--erj-font-size, 14px);
  font-weight: 500;
  color: var(--erj-ink-primary);
}

.meta-tag {
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-muted);
}

.meta-text {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.server-endpoint {
  margin-top: 2px;
  font-size: 11.5px;
  color: var(--erj-ink-subtle);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}

.server-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.row-icon-btn {
  width: 26px;
  height: 26px;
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

.row-icon-btn:hover:not(:disabled) {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.row-icon-btn.danger:hover:not(:disabled) {
  background: var(--erj-coral-soft);
  color: var(--erj-coral);
}

.row-icon-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.toggle-switch {
  position: relative;
  width: 28px;
  height: 16px;
  margin-left: 4px;
  padding: 0;
  border: 1px solid var(--erj-border-strong);
  border-radius: 9999px;
  background: var(--erj-surface-subtle);
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.toggle-switch.is-on {
  border-color: var(--erj-cta-bg);
  background: var(--erj-cta-bg);
}

.switch-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--erj-ink-muted);
  transition: transform 0.16s ease, background-color 0.15s ease;
}

.toggle-switch.is-on .switch-thumb {
  transform: translateX(12px);
  background: var(--erj-cta-ink);
}

.toggle-switch:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.row-btn {
  height: 25px;
  padding: 0 8px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border);
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 11.5px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
}

.row-btn:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.row-btn.danger:hover:not(:disabled) {
  color: var(--erj-coral);
  border-color: var(--erj-coral-border);
  background: var(--erj-coral-soft);
}

.row-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.expand-chevron {
  color: var(--erj-ink-subtle);
  transition: transform 0.15s ease;
}

.expand-chevron.open {
  transform: rotate(90deg);
}

.server-error-bar {
  margin: 0 0 10px 17px;
  padding: 7px 10px;
  border-radius: 7px;
  border: 1px solid var(--erj-coral-border);
  background: var(--erj-coral-soft);
  color: var(--erj-coral);
  font-size: 11.5px;
  line-height: 1.45;
}

.server-detail {
  margin: 0 0 12px 17px;
  padding: 10px 12px;
  border-left: 1px solid var(--erj-border);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.detail-shortcut-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.kv-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.kv-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.kv-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.kv-key {
  width: 38%;
  flex-shrink: 0;
}

.kv-val-wrap {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
}

.kv-val {
  width: 100%;
  padding-right: 30px;
}

.kv-val-wrap .kv-icon-btn {
  position: absolute;
  right: 4px;
}

.kv-icon-btn {
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
}

.kv-icon-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.kv-icon-btn.danger:hover {
  background: var(--erj-coral-soft);
  color: var(--erj-coral);
}

.tool-sublist {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.mcp-tool-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.mcp-tool-head {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.mcp-tool-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.mcp-tool-qual {
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.hint-pill {
  font-size: 10px;
  padding: 0 6px;
  border-radius: 4px;
}

.hint-pill.readonly {
  background: var(--erj-mint-soft);
  color: var(--erj-mint-ink);
}

.hint-pill.destructive {
  background: var(--erj-amber-soft);
  color: var(--erj-amber-ink);
}

.mcp-tool-desc {
  margin: 0;
  font-size: 11.5px;
  color: var(--erj-ink-muted);
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.detail-empty {
  font-size: 12px;
  color: var(--erj-ink-subtle);
}

.stderr-box {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.stderr-label {
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.stderr-pre {
  margin: 0;
  padding: 8px 10px;
  border-radius: 7px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-surface-code);
  color: var(--erj-ink-muted);
  font-size: 11px;
  max-height: 120px;
  overflow: auto;
  white-space: pre-wrap;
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
