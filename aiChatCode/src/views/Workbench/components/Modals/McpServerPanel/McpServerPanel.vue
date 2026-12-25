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
          title="预填囧人云笔记官方 MCP 服务配置（仅需粘贴 cn_pat_* 令牌）"
          @click="openCloudNotesPreset"
        >
          <BookOpen :size="13" :stroke-width="1.6" />
          <span>接入云笔记</span>
        </button>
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
import {
  BookOpen,
  ChevronRight,
  Eye,
  EyeOff,
  FileJson,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-vue-next'
import { useMcpServerPanel } from './McpServerPanel'

const emit = defineEmits<{
  'open-logs': [serverId: string]
  'open-resources': [serverId: string]
}>()

const {
  TRANSPORT_OPTIONS,
  ecosystemStore,
  panelMode,
  editingId,
  submitting,
  formError,
  importText,
  expandedIds,
  form,
  addKvRow,
  removeKvRow,
  autoDetectRowMask,
  toggleRowMask,
  openCreateForm,
  openCloudNotesPreset,
  openEditForm,
  toggleMode,
  closeEditor,
  handleSubmitForm,
  handleImportJson,
  handleReconnect,
  handleToggle,
  handleRemove,
  handleRefreshCapabilities,
  countServerResPrompts,
  formatCapabilityCounts,
  toggleExpand,
  statusLabel,
  formatEndpointSummary,
} = useMcpServerPanel()
</script>

<style scoped lang="scss" src="./McpServerPanel.scss"></style>
