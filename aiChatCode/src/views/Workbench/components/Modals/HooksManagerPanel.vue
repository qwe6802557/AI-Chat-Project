<template>
  <section class="panel-root">
    <header class="section-header">
      <div class="header-copy">
        <h2 class="section-title">生命周期 Hooks</h2>
        <p class="section-subtitle">
          在会话与工具节点挂载本地钩子，退出码 2 可自动拦截高危操作。
        </p>
      </div>
      <div class="header-actions">
        <button
          type="button"
          class="ghost-btn"
          :disabled="ecosystemStore.loading"
          @click="handleRefresh"
        >
          <RefreshCw :size="13" :stroke-width="1.6" />
          <span>刷新</span>
        </button>
        <button
          type="button"
          class="primary-btn"
          @click="openCreateForm()"
        >
          <Plus :size="13.5" :stroke-width="1.8" />
          <span>新建 Hook</span>
        </button>
      </div>
    </header>

    <!-- SSH 远程工作区作用域说明 -->
    <div
      v-if="workspaceStore.isRemoteWorkspace"
      class="remote-scope-note"
      role="note"
    >
      远程工作区仅执行受信任的远端 <code class="mono-num">.agents/hooks.json</code>，本机全局 Hooks 已自动跳过。
    </div>

    <!-- 仓库级 .agents/hooks.json 供应链安全信任横幅 -->
    <div
      v-if="ecosystemStore.hasUntrustedWorkspaceHooks"
      class="trust-banner"
      role="alert"
    >
      <div class="trust-copy">
        <div class="trust-head">
          <ShieldAlert :size="15" :stroke-width="1.75" class="trust-icon" />
          <span class="trust-title">检测到未信任或已变动的工作区 Hooks 配置 (.agents/hooks.json)</span>
        </div>
        <p class="trust-desc">
          为防止未知仓库在后台静默执行命令，当前工作区 Hooks 已暂停运行。请审阅下列命令后再信任启用：
        </p>
        <ul class="trust-cmd-list mono-num">
          <li
            v-for="item in ecosystemStore.workspaceHookTrust.pendingHooks"
            :key="item.id"
          >
            <span class="trust-ev">[{{ item.event }}]</span>
            <span class="trust-name">{{ item.name }}：</span>
            <code>{{ item.command }}</code>
          </li>
        </ul>
      </div>
      <button
        type="button"
        class="trust-confirm-btn"
        :disabled="trustBusy"
        @click="handleTrustWorkspace"
      >
        {{ trustBusy ? '授权中...' : '信任并启用' }}
      </button>
    </div>

    <!-- 配置语法诊断提示 -->
    <div v-if="ecosystemStore.hookDiagnostics.length > 0" class="diag-list">
      <div
        v-for="diag in ecosystemStore.hookDiagnostics"
        :key="`${diag.scope}:${diag.sourcePath}`"
        class="diag-row"
      >
        <span class="diag-path mono-num">{{ diag.sourcePath }}</span>
        <span class="diag-reason">{{ diag.reason }}</span>
      </div>
    </div>

    <!-- 双视图切换与预设模板快捷栏 -->
    <div class="subtab-bar">
      <div class="subtab-group" role="tablist" aria-label="Hooks 子视图">
        <button
          type="button"
          role="tab"
          :aria-selected="subView === 'config'"
          :class="['subtab-btn', { active: subView === 'config' }]"
          @click="subView = 'config'"
        >
          <span>钩子配置</span>
          <span class="tab-num mono-num">{{ ecosystemStore.allHooks.length }}</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="subView === 'logs'"
          :class="['subtab-btn', { active: subView === 'logs' }]"
          @click="subView = 'logs'"
        >
          <span>执行轨迹</span>
          <span class="tab-num mono-num">{{ ecosystemStore.hookLogs.length }}</span>
        </button>
      </div>

      <div v-if="subView === 'config'" ref="presetHostRef" class="preset-dropdown-host">
        <button
          type="button"
          class="preset-trigger"
          :aria-expanded="presetMenuOpen"
          @click="presetMenuOpen = !presetMenuOpen"
        >
          <span>从模板添加</span>
          <ChevronDown :size="12" :stroke-width="1.6" />
        </button>
        <div v-show="presetMenuOpen" class="preset-menu" role="menu">
          <button
            v-for="tpl in HOOK_PRESETS"
            :key="tpl.key"
            type="button"
            class="preset-chip"
            role="menuitem"
            :title="tpl.description"
            @click="handleSelectPreset(tpl)"
          >
            <span class="preset-item-title">{{ tpl.label }}</span>
            <span class="preset-item-desc">{{ tpl.description }}</span>
          </button>
        </div>
      </div>

      <button
        v-else
        type="button"
        class="ghost-btn danger"
        :disabled="ecosystemStore.hookLogs.length === 0"
        @click="handleClearLogs"
      >
        <Trash2 :size="12.5" :stroke-width="1.6" />
        <span>清空轨迹</span>
      </button>
    </div>

    <!-- 新建 / 编辑 Hook 表单 -->
    <form
      v-if="editorOpen"
      class="hook-editor-card"
      @submit.prevent="handleSaveForm"
    >
      <div class="editor-head">
        <span class="editor-title">{{ editingId ? '编辑生命周期 Hook' : '新建生命周期 Hook' }}</span>
        <button type="button" class="icon-close" title="取消" @click="closeEditor">
          <X :size="14" :stroke-width="1.65" />
        </button>
      </div>

      <div class="form-grid">
        <label class="field-group">
          <span class="field-label">Hook 名称</span>
          <input
            v-model="form.name"
            type="text"
            class="field-input"
            placeholder="例如 敏感文件写入防线"
            required
          />
        </label>

        <label class="field-group">
          <span class="field-label">作用域</span>
          <select
            v-model="form.scope"
            class="field-input"
            :disabled="Boolean(editingId)"
          >
            <option value="global">全局 (~/.erj-code/hooks.json)</option>
            <option
              value="workspace"
              :disabled="!workspaceStore.workspaceRoot"
            >
              工作区 (.agents/hooks.json) {{ workspaceStore.workspaceRoot ? '' : '· 未打开项目' }}
            </option>
          </select>
        </label>
      </div>

      <div class="form-grid">
        <label class="field-group">
          <span class="field-label">生命周期阶段</span>
          <select v-model="form.event" class="field-input mono-num">
            <option value="SessionStart">SessionStart（回合启动前）</option>
            <option value="PreToolUse">PreToolUse（工具执行前 · 可阻断）</option>
            <option value="PostToolUse">PostToolUse（工具执行后 · 可反馈）</option>
            <option value="Stop">Stop（回合结束后）</option>
          </select>
        </label>

        <label class="field-group">
          <span class="field-label">超时上限（秒，1-60）</span>
          <input
            v-model.number="form.timeoutSec"
            type="number"
            min="1"
            max="60"
            class="field-input mono-num"
          />
        </label>
      </div>

      <div
        v-if="form.event === 'PreToolUse' || form.event === 'PostToolUse'"
        class="form-grid"
      >
        <label class="field-group">
          <span class="field-label">工具匹配器（正则或 | 分隔，留空匹配全部）</span>
          <input
            v-model="form.toolMatcher"
            type="text"
            class="field-input mono-num"
            placeholder="edit_file|write_file 或 run_command"
          />
        </label>

        <label class="field-group">
          <span class="field-label">路径 Glob 过滤（可选，逗号分隔）</span>
          <input
            v-model="form.pathGlob"
            type="text"
            class="field-input mono-num"
            placeholder="**/*.{ts,vue} 或 **/.env*"
          />
        </label>
      </div>

      <label class="field-group">
        <span class="field-label">
          执行命令（通过 stdin 接收 JSON 上下文，环境变量含 ERJ_TOOL_NAME / ERJ_TARGET_PATH）
        </span>
        <textarea
          v-model="form.command"
          rows="3"
          class="field-textarea mono-num"
          placeholder="node -e &quot;...&quot;"
          required
        />
      </label>

      <div class="form-grid">
        <label class="field-group">
          <span class="field-label">说明（可选）</span>
          <input
            v-model="form.description"
            type="text"
            class="field-input"
            placeholder="简述触发目的与预期行为"
          />
        </label>

        <label class="checkbox-field">
          <input v-model="form.failOpen" type="checkbox" />
          <span>超时或脚本异常时放行告警（取消勾选则在 PreToolUse 阶段严格闭合阻断）</span>
        </label>
      </div>

      <div class="editor-foot">
        <span class="hint-text">返回退出码 2 或 JSON &#123;"decision":"block"&#125; 将确定性阻断工具</span>
        <div class="foot-btns">
          <button type="button" class="ghost-btn" @click="closeEditor">取消</button>
          <button type="submit" class="primary-btn" :disabled="saving">
            {{ saving ? '保存中...' : '保存 Hook' }}
          </button>
        </div>
      </div>
    </form>

    <!-- 视图 1：按生命周期分组的钩子配置列表 -->
    <template v-if="subView === 'config'">
      <div v-if="groupedHooks.length > 0" class="stage-groups">
        <div
          v-for="group in groupedHooks"
          :key="group.event"
          class="stage-group"
        >
          <div class="stage-head">
            <span class="stage-name mono-num">{{ group.event }}</span>
            <span class="stage-desc">{{ group.label }}</span>
          </div>

          <div class="hooks-list">
            <article
              v-for="hook in group.items"
              :key="`${hook.scope}:${hook.id}`"
              :class="[
                'hook-row',
                `rail-${hook.event}`,
                {
                  'is-disabled':
                    !hook.enabled ||
                    (hook.scope === 'workspace' && !ecosystemStore.workspaceHookTrust.trusted),
                },
              ]"
            >
              <div class="hook-copy">
                <div class="hook-head">
                  <span class="hook-name">{{ hook.name }}</span>
                  <span class="meta-inline">
                    {{ hook.scope === 'workspace' ? '工作区' : '全局' }}
                    <span class="meta-dot">·</span>
                    <span class="mono-num">{{ Math.round((hook.timeoutMs || 15000) / 1000) }}s</span>
                  </span>
                  <span
                    v-if="hook.scope === 'workspace' && !ecosystemStore.workspaceHookTrust.trusted"
                    class="untrusted-tag"
                  >
                    待信任
                  </span>
                </div>

                <div v-if="hook.toolMatcher || hook.pathGlob" class="hook-matchers mono-num">
                  <span v-if="hook.toolMatcher" class="matcher-tag">
                    {{ hook.toolMatcher }}
                  </span>
                  <span v-if="hook.pathGlob" class="glob-tag">
                    {{ hook.pathGlob }}
                  </span>
                </div>

                <p v-if="hook.description" class="hook-desc">{{ hook.description }}</p>
                <div class="hook-cmd mono-num" :title="hook.command">{{ hook.command }}</div>
              </div>

              <div class="hook-actions">
                <button
                  type="button"
                  class="row-btn"
                  :disabled="dryRunningId === hook.id"
                  title="模拟输入样本试运行一次并记录轨迹"
                  @click="handleDryRun(hook)"
                >
                  <Play :size="11.5" :stroke-width="1.8" />
                  <span>{{ dryRunningId === hook.id ? '运行中' : '试运行' }}</span>
                </button>
                <button
                  type="button"
                  class="row-btn"
                  @click="openEditForm(hook)"
                >
                  编辑
                </button>
                <button
                  type="button"
                  class="row-icon-btn danger"
                  title="删除 Hook"
                  @click="handleDelete(hook)"
                >
                  <Trash2 :size="13" :stroke-width="1.6" />
                </button>
                <button
                  type="button"
                  role="switch"
                  :aria-checked="hook.enabled"
                  :class="['toggle-switch', { 'is-on': hook.enabled }]"
                  @click="handleToggle(hook)"
                >
                  <span class="switch-thumb" />
                </button>
              </div>
            </article>
          </div>
        </div>
      </div>

      <div v-else class="empty-state">
        <p class="empty-title">尚未配置生命周期 Hooks</p>
        <p class="empty-sub">
          点击上方快捷「模板」即可一键创建敏感文件防线或写后检查钩子，也可点击「新建 Hook」自定义命令。
        </p>
      </div>
    </template>

    <!-- 视图 2：Hooks 执行轨迹观测台 -->
    <template v-else>
      <div class="log-filter-row">
        <div class="filter-chips" role="group" aria-label="按状态筛选执行轨迹">
          <button
            v-for="st in LOG_STATUS_FILTERS"
            :key="st.value"
            type="button"
            :class="['filter-chip', { active: logStatusFilter === st.value }]"
            @click="logStatusFilter = st.value"
          >
            {{ st.label }}
          </button>
        </div>
      </div>

      <div v-if="filteredLogs.length > 0" class="logs-list mono-num" role="log">
        <div
          v-for="entry in filteredLogs"
          :key="entry.id"
          :class="['log-item', `st-${entry.status}`]"
          @click="toggleLogExpand(entry.id)"
        >
          <div class="log-main">
            <span class="log-time">{{ formatClock(entry.timestamp) }}</span>
            <span :class="['log-status', `s-${entry.status}`]">
              {{ statusLabel(entry.status) }}
            </span>
            <span class="log-event">{{ entry.event }}</span>
            <span class="log-name">{{ entry.hookName }}</span>
            <span v-if="entry.toolName" class="log-tool">
              {{ entry.toolName }}{{ entry.targetPath ? ` · ${entry.targetPath}` : '' }}
            </span>
            <span class="log-ms">{{ entry.durationMs }}ms</span>
          </div>

          <div
            v-if="expandedLogIds.has(entry.id)"
            class="log-detail"
          >
            <div v-if="entry.reason" class="detail-line">原因: {{ entry.reason }}</div>
            <div v-if="entry.exitCode !== undefined" class="detail-line">
              退出码: {{ entry.exitCode }}
            </div>
            <pre v-if="entry.stdout" class="detail-pre">stdout: {{ entry.stdout }}</pre>
            <pre v-if="entry.stderr" class="detail-pre is-err">stderr: {{ entry.stderr }}</pre>
          </div>
        </div>
      </div>

      <div v-else class="empty-state">
        <p class="empty-title">暂无 Hook 执行轨迹</p>
        <p class="empty-sub">在对话执行工具或点击配置项中的「试运行」后，将在此实时记录脱敏输出与耗时。</p>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { message } from 'ant-design-vue'
import { ChevronDown, Play, Plus, RefreshCw, ShieldAlert, Trash2, X } from 'lucide-vue-next'
import type {
  HookDefinition,
  HookEventType,
  HookExecutionStatus,
  HookScope,
} from '../../../../../electron/ipc/protocol'
import { useEcosystemStore } from '@/stores/ecosystem'
import { useWorkspaceStore } from '@/stores/workspace'

interface HookPresetTemplate {
  key: string
  label: string
  name: string
  event: HookEventType
  toolMatcher?: string
  pathGlob?: string
  command: string
  timeoutSec: number
  failOpen: boolean
  description: string
}

const HOOK_PRESETS: HookPresetTemplate[] = [
  {
    key: 'secret-guard',
    label: '敏感文件防线',
    name: '敏感文件写入防线',
    event: 'PreToolUse',
    toolMatcher: 'edit_file|write_file',
    pathGlob: '**/.env*,**/*.pem,**/id_rsa*',
    command: 'node -e "console.error(\'安全拦截：禁止直接修改敏感凭证文件\'); process.exit(2)"',
    timeoutSec: 10,
    failOpen: false,
    description: '在写入 .env / 私钥等敏感文件前以退出码 2 确定性阻断',
  },
  {
    key: 'no-force-push',
    label: '禁强制 Push',
    name: '禁止强制 git push',
    event: 'PreToolUse',
    toolMatcher: 'run_command',
    command:
      'node -e "const d=JSON.parse(require(\'fs\').readFileSync(0,\'utf8\')); const c=String(d.toolArgs?.command||\'\'); if(/git\\s+push\\b[^\\n]*(--force|\\s-f\\b)/i.test(c)){console.error(\'已阻断强制推送 git push --force\'); process.exit(2)}"',
    timeoutSec: 10,
    failOpen: false,
    description: '检测并拦截包含 --force / -f 的破坏性 Git 推送命令',
  },
  {
    key: 'post-edit-hint',
    label: '写后静态提示',
    name: '写后变更提示',
    event: 'PostToolUse',
    toolMatcher: 'edit_file|write_file',
    pathGlob: '**/*.{ts,tsx,vue}',
    command:
      'node -e "console.log(\'已修改代码文件：\' + (process.env.ERJ_TARGET_PATH || \'unknown\'))"',
    timeoutSec: 15,
    failOpen: true,
    description: '修改 TS/Vue 文件后输出轻量校验或提醒反馈',
  },
  {
    key: 'stop-audit',
    label: '收口日志',
    name: '回合结束审计',
    event: 'Stop',
    command: 'node -e "console.log(\'ERJ Code 回合结束 \' + new Date().toISOString())"',
    timeoutSec: 10,
    failOpen: true,
    description: '每轮任务结束时留存时间戳审计记录',
  },
]

const STAGE_META: Array<{ event: HookEventType; label: string }> = [
  { event: 'SessionStart', label: '会话启动前' },
  { event: 'PreToolUse', label: '工具执行前（可阻断）' },
  { event: 'PostToolUse', label: '工具执行后（可反馈）' },
  { event: 'Stop', label: '回合结束后' },
]

const LOG_STATUS_FILTERS: Array<{ value: 'all' | HookExecutionStatus; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'passed', label: '通过' },
  { value: 'blocked', label: '已阻断' },
  { value: 'error', label: '异常' },
  { value: 'timeout', label: '超时' },
]

const ecosystemStore = useEcosystemStore()
const workspaceStore = useWorkspaceStore()

const subView = ref<'config' | 'logs'>('config')
const editorOpen = ref(false)
const editingId = ref('')
const saving = ref(false)
const trustBusy = ref(false)
const dryRunningId = ref('')
const logStatusFilter = ref<'all' | HookExecutionStatus>('all')
const expandedLogIds = ref<Set<string>>(new Set())

const form = reactive<{
  name: string
  scope: HookScope
  event: HookEventType
  toolMatcher: string
  pathGlob: string
  command: string
  timeoutSec: number
  failOpen: boolean
  description: string
}>({
  name: '',
  scope: 'global',
  event: 'PreToolUse',
  toolMatcher: 'edit_file|write_file',
  pathGlob: '',
  command: '',
  timeoutSec: 15,
  failOpen: true,
  description: '',
})

const groupedHooks = computed(() =>
  STAGE_META.map((stage) => ({
    ...stage,
    items: ecosystemStore.allHooks.filter((h) => h.event === stage.event),
  })).filter((g) => g.items.length > 0),
)

const filteredLogs = computed(() => {
  const reversed = [...ecosystemStore.hookLogs].reverse()
  if (logStatusFilter.value === 'all') return reversed
  return reversed.filter((item) => item.status === logStatusFilter.value)
})

const formatClock = (ts: number): string => {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

const statusLabel = (st: HookExecutionStatus): string => {
  if (st === 'passed') return 'PASS'
  if (st === 'blocked') return 'BLOCK'
  if (st === 'timeout') return 'TIME'
  return 'ERR'
}

const toggleLogExpand = (id: string) => {
  const next = new Set(expandedLogIds.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  expandedLogIds.value = next
}

const presetMenuOpen = ref(false)
const presetHostRef = ref<HTMLElement | null>(null)

const handlePresetOutsideClick = (e: PointerEvent) => {
  if (!presetMenuOpen.value) return
  if (presetHostRef.value && !presetHostRef.value.contains(e.target as Node)) {
    presetMenuOpen.value = false
  }
}

onMounted(() => {
  window.addEventListener('pointerdown', handlePresetOutsideClick)
})

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', handlePresetOutsideClick)
})

const handleSelectPreset = (tpl: HookPresetTemplate) => {
  presetMenuOpen.value = false
  openCreateForm(tpl)
}

const openCreateForm = (preset?: HookPresetTemplate) => {
  subView.value = 'config'
  editingId.value = ''
  form.scope = workspaceStore.workspaceRoot ? 'workspace' : 'global'
  if (preset) {
    form.name = preset.name
    form.event = preset.event
    form.toolMatcher = preset.toolMatcher || ''
    form.pathGlob = preset.pathGlob || ''
    form.command = preset.command
    form.timeoutSec = preset.timeoutSec
    form.failOpen = preset.failOpen
    form.description = preset.description
  } else {
    form.name = ''
    form.event = 'PreToolUse'
    form.toolMatcher = 'edit_file|write_file'
    form.pathGlob = ''
    form.command = ''
    form.timeoutSec = 15
    form.failOpen = true
    form.description = ''
  }
  editorOpen.value = true
}

const openEditForm = (hook: HookDefinition) => {
  subView.value = 'config'
  editingId.value = hook.id
  form.name = hook.name
  form.scope = hook.scope
  form.event = hook.event
  form.toolMatcher = hook.toolMatcher || ''
  form.pathGlob = hook.pathGlob || ''
  form.command = hook.command
  form.timeoutSec = Math.round((hook.timeoutMs || 15000) / 1000)
  form.failOpen = hook.failOpen !== false
  form.description = hook.description || ''
  editorOpen.value = true
}

const closeEditor = () => {
  editorOpen.value = false
  editingId.value = ''
}

const handleSaveForm = async () => {
  if (saving.value) return
  saving.value = true
  try {
    const isToolStage = form.event === 'PreToolUse' || form.event === 'PostToolUse'
    await ecosystemStore.saveHook({
      id: editingId.value || undefined,
      name: form.name,
      scope: form.scope,
      event: form.event,
      enabled: true,
      toolMatcher: isToolStage ? form.toolMatcher : undefined,
      pathGlob: isToolStage ? form.pathGlob : undefined,
      command: form.command,
      timeoutMs: Math.min(60, Math.max(1, form.timeoutSec || 15)) * 1000,
      failOpen: form.failOpen,
      description: form.description,
    })
    message.success(editingId.value ? 'Hook 已更新' : 'Hook 已创建并启用')
    closeEditor()
  } catch (err) {
    message.error(err instanceof Error ? err.message : '保存 Hook 失败')
  } finally {
    saving.value = false
  }
}

const handleToggle = async (hook: HookDefinition) => {
  try {
    await ecosystemStore.toggleHook(hook.id, hook.scope, !hook.enabled)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '切换 Hook 状态失败')
  }
}

const handleDelete = async (hook: HookDefinition) => {
  try {
    await ecosystemStore.deleteHook(hook.id, hook.scope)
    message.success(`已删除 Hook「${hook.name}」`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '删除 Hook 失败')
  }
}

const handleTrustWorkspace = async () => {
  if (trustBusy.value) return
  trustBusy.value = true
  try {
    await ecosystemStore.trustWorkspaceHooks()
    message.success('已信任并启用当前工作区 Hooks')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '信任工作区 Hooks 失败')
  } finally {
    trustBusy.value = false
  }
}

const handleDryRun = async (hook: HookDefinition) => {
  if (dryRunningId.value) return
  dryRunningId.value = hook.id
  try {
    const sampleTool = hook.toolMatcher?.split('|')[0]?.trim() || 'edit_file'
    const samplePath = hook.pathGlob?.includes('.env') ? '.env.local' : 'src/App.vue'
    const log = await ecosystemStore.dryRunHook({
      hookId: hook.id,
      toolName: sampleTool === '*' ? 'edit_file' : sampleTool,
      targetPath: samplePath,
    })
    subView.value = 'logs'
    expandedLogIds.value = new Set([log.id])
    message.info(`试运行完成：${statusLabel(log.status)} (${log.durationMs}ms)`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '试运行失败')
  } finally {
    dryRunningId.value = ''
  }
}

const handleRefresh = async () => {
  try {
    await ecosystemStore.refreshHooks()
    message.success('已刷新 Hooks 配置')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '刷新 Hooks 失败')
  }
}

const handleClearLogs = async () => {
  await ecosystemStore.clearHookLogs()
  expandedLogIds.value = new Set()
  message.success('已清空执行轨迹')
}
</script>

<style scoped>
.panel-root {
  display: flex;
  flex-direction: column;
  gap: 15px;
}

.section-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
}

.header-copy {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.section-title {
  margin: 0;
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
  line-height: 1.5;
}

.header-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.ghost-btn,
.primary-btn,
.trust-confirm-btn {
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
  transition: transform 0.12s ease, opacity 0.14s ease, background-color 0.14s ease;
}

.ghost-btn {
  border: 1px solid var(--erj-border);
  background: transparent;
  color: var(--erj-ink-secondary);
}

.ghost-btn:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.ghost-btn.danger:hover:not(:disabled) {
  border-color: var(--erj-coral);
  color: var(--erj-coral);
}

.primary-btn {
  border: none;
  background: var(--erj-cta-bg);
  color: var(--erj-cta-ink);
}

.primary-btn:hover:not(:disabled) {
  background: var(--erj-cta-hover);
}

.primary-btn:active:not(:disabled),
.ghost-btn:active:not(:disabled) {
  transform: translateY(1px);
}

.ghost-btn:disabled,
.primary-btn:disabled,
.trust-confirm-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.remote-scope-note {
  padding: 8px 12px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-accent-border);
  background: var(--erj-accent-soft);
  color: var(--erj-ink-secondary);
  font-size: 12px;
  line-height: 1.45;
}

.trust-banner {
  padding: 12px 14px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-amber-border);
  background: var(--erj-amber-soft);
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
}

.trust-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.trust-head {
  display: flex;
  align-items: center;
  gap: 6px;
}

.trust-icon {
  color: var(--erj-amber-ink);
  flex-shrink: 0;
}

.trust-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.trust-desc {
  margin: 0;
  font-size: 12px;
  color: var(--erj-ink-secondary);
}

.trust-cmd-list {
  margin: 0;
  padding-left: 16px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 11px;
  color: var(--erj-ink-secondary);
}

.trust-ev {
  color: var(--erj-amber-ink);
  font-weight: 600;
  margin-right: 4px;
}

.trust-name {
  margin-right: 4px;
}

.hook-matchers {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.trust-confirm-btn {
  border: 1px solid var(--erj-amber);
  background: var(--erj-amber);
  color: #11141b;
  font-weight: 600;
  flex-shrink: 0;
}

.diag-list {
  padding: 10px 12px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-coral-border);
  background: var(--erj-coral-soft);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.diag-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 12px;
}

.diag-path {
  color: var(--erj-coral);
  font-weight: 600;
}

.diag-reason {
  color: var(--erj-ink-secondary);
}

.subtab-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.subtab-group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.subtab-btn {
  height: 27px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}

.subtab-btn.active {
  background: var(--erj-pill-active);
  border-color: var(--erj-border);
  color: var(--erj-ink-primary);
  font-weight: 500;
}

.tab-num {
  font-size: 11px;
  opacity: 0.72;
}

.preset-dropdown-host {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.preset-trigger {
  height: 26px;
  padding: 0 9px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border-default);
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 11.5px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.11s var(--erj-ease-fast), color 0.11s var(--erj-ease-fast), border-color 0.11s var(--erj-ease-fast);
}

.preset-trigger:hover {
  border-color: var(--erj-border-strong);
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.preset-menu {
  position: absolute;
  top: calc(100% + 5px);
  right: 0;
  width: 268px;
  padding: 4px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border-strong);
  background: var(--erj-bg-elevated);
  box-shadow: var(--erj-shadow-popover);
  display: flex;
  flex-direction: column;
  gap: 2px;
  z-index: 25;
}

.preset-chip {
  width: 100%;
  padding: 7px 9px;
  border-radius: var(--erj-radius-sm);
  border: none;
  background: transparent;
  color: var(--erj-ink-primary);
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 2px;
  cursor: pointer;
  transition: background-color 0.11s var(--erj-ease-fast);
}

.preset-chip:hover {
  background: var(--erj-bg-hover);
}

.preset-item-title {
  font-size: 12px;
  font-weight: 500;
  color: var(--erj-ink-primary);
}

.preset-item-desc {
  font-size: 11px;
  line-height: 1.4;
  color: var(--erj-ink-muted);
}

.hook-editor-card {
  padding: 14px 16px;
  border-radius: 10px;
  border: 1px solid var(--erj-border);
  background: var(--erj-bento-card-bg);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.editor-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.editor-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.icon-close {
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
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
  font-weight: 500;
  color: var(--erj-ink-secondary);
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

.field-input:focus,
.field-textarea:focus {
  border-color: var(--erj-accent);
}

.field-textarea {
  resize: vertical;
  line-height: 1.5;
}

.checkbox-field {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 11.5px;
  color: var(--erj-ink-secondary);
  padding-top: 18px;
  cursor: pointer;
}

.editor-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.hint-text {
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.foot-btns {
  display: inline-flex;
  gap: 8px;
}

.stage-groups {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.stage-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.stage-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.stage-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.stage-desc {
  font-size: 11.5px;
  color: var(--erj-ink-subtle);
}

.hooks-list {
  border-top: 1px solid var(--erj-border-hairline);
}

.hook-row {
  padding: 11px 2px;
  border-bottom: 1px solid var(--erj-border-hairline);
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  transition: opacity 0.14s ease;
}

.hook-row.is-disabled {
  opacity: 0.54;
}

.hook-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.hook-head {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.hook-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.meta-inline {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.meta-dot {
  opacity: 0.5;
}

.untrusted-tag {
  font-size: 10.5px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: var(--erj-radius-xs);
  border: 1px solid var(--erj-border-default);
  background: transparent;
  color: var(--erj-ink-secondary);
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.untrusted-tag::before {
  content: '';
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--erj-amber);
}

.matcher-tag,
.glob-tag {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: var(--erj-radius-xs);
  border: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-well);
  color: var(--erj-ink-secondary);
}

.hook-desc {
  margin: 0;
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.hook-cmd {
  font-size: 11px;
  color: var(--erj-ink-subtle);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hook-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.row-btn {
  height: 25px;
  padding: 0 8px;
  border-radius: 6px;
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

.row-btn:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.row-icon-btn {
  width: 25px;
  height: 25px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.row-icon-btn.danger:hover {
  background: rgba(244, 63, 94, 0.12);
  color: var(--erj-coral);
}

.toggle-switch {
  position: relative;
  width: 28px;
  height: 16px;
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

.log-filter-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.filter-chips {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.filter-chip {
  height: 24px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 11.5px;
  cursor: pointer;
}

.filter-chip.active {
  background: var(--erj-pill-active);
  border-color: var(--erj-border);
  color: var(--erj-ink-primary);
  font-weight: 500;
}

.logs-list {
  border-top: 1px solid var(--erj-border-hairline);
  display: flex;
  flex-direction: column;
}

.log-item {
  padding: 8px 6px;
  border-bottom: 1px solid var(--erj-border-hairline);
  cursor: pointer;
  font-size: 11.5px;
}

.log-item:hover {
  background: var(--erj-surface-subtle);
}

.log-main {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.log-time,
.log-ms {
  color: var(--erj-ink-subtle);
}

.log-ms {
  margin-left: auto;
}

.log-status {
  font-size: 10px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: 4px;
}

.log-status.s-passed {
  background: var(--erj-mint-soft);
  color: var(--erj-mint-ink);
}

.log-status.s-blocked {
  background: rgba(244, 63, 94, 0.14);
  color: var(--erj-coral);
}

.log-status.s-error,
.log-status.s-timeout {
  background: var(--erj-amber-soft);
  color: var(--erj-amber-ink);
}

.log-event {
  color: var(--erj-accent);
  font-weight: 500;
}

.log-name {
  color: var(--erj-ink-primary);
  font-weight: 500;
}

.log-tool {
  color: var(--erj-ink-muted);
}

.log-detail {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px dashed var(--erj-border-hairline);
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.detail-line {
  color: var(--erj-ink-secondary);
}

.detail-pre {
  margin: 0;
  padding: 8px 10px;
  border-radius: 6px;
  background: var(--erj-code-well-bg, var(--erj-surface-subtle));
  color: var(--erj-ink-secondary);
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 11px;
}

.detail-pre.is-err {
  color: var(--erj-coral);
}

.empty-state {
  padding: 24px 16px;
  border-radius: 10px;
  border: 1px dashed var(--erj-border);
  text-align: center;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.empty-title {
  margin: 0;
  font-size: 13px;
  font-weight: 500;
  color: var(--erj-ink-primary);
}

.empty-sub {
  margin: 0;
  font-size: 12px;
  color: var(--erj-ink-muted);
}
</style>
