<template>
  <section class="panel-root">
    <header class="section-header">
      <div class="header-copy">
        <h2 class="section-title">作用域规则</h2>
        <p class="section-subtitle">
          扫描工作区与全局工程规范（兼容 AGENTS.md / CLAUDE.md），支持常驻与路径按需注入。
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
          <span>重新扫描</span>
        </button>
        <button
          type="button"
          class="primary-btn"
          @click="openCreateForm"
        >
          <Plus :size="13.5" :stroke-width="1.8" />
          <span>新建规则</span>
        </button>
      </div>
    </header>

    <!-- 筛选分段条与常驻字符预算指示 -->
    <div class="toolbar-row">
      <div class="filter-chips" role="tablist" aria-label="按触发模式筛选规则">
        <button
          v-for="tab in TRIGGER_FILTERS"
          :key="tab.value"
          type="button"
          role="tab"
          :aria-selected="activeFilter === tab.value"
          :class="['filter-chip', { active: activeFilter === tab.value }]"
          @click="activeFilter = tab.value"
        >
          <span>{{ tab.label }}</span>
          <span class="chip-num mono-num">{{ countByFilter(tab.value) }}</span>
        </button>
      </div>

      <span
        class="budget-pill mono-num"
        title="已启用常驻规则的总字符占用（运行时单条上限 6K，总预算上限 18K）"
      >
        常驻预算 {{ formatCompactChars(ecosystemStore.totalEnabledAlwaysRuleChars) }} / 18K
      </span>
    </div>

    <!-- Frontmatter 语法或符号链接越权诊断 -->
    <div v-if="ecosystemStore.ruleDiagnostics.length > 0" class="diag-list">
      <div
        v-for="diag in ecosystemStore.ruleDiagnostics"
        :key="`${diag.scope}:${diag.relativePath}`"
        class="diag-row"
      >
        <span class="diag-path mono-num">{{ diag.relativePath }}</span>
        <span class="diag-reason">{{ diag.reason }}</span>
      </div>
    </div>

    <!-- 新建 / 编辑内联表单 -->
    <form
      v-if="editorOpen"
      class="rule-editor-card"
      @submit.prevent="handleSaveForm"
    >
      <div class="editor-head">
        <span class="editor-title">{{ editingRuleId ? '编辑作用域规则' : '新建作用域规则' }}</span>
        <button type="button" class="icon-close" title="取消" @click="closeEditor">
          <X :size="14" :stroke-width="1.65" />
        </button>
      </div>

      <div class="form-grid">
        <label class="field-group">
          <span class="field-label">作用域</span>
          <select
            v-model="form.scope"
            class="field-input"
            :disabled="Boolean(editingRuleId)"
          >
            <option
              value="workspace"
              :disabled="!workspaceStore.workspaceRoot"
            >
              工作区 (.agents/rules/) {{ workspaceStore.workspaceRoot ? '' : '· 未打开项目' }}
            </option>
            <option value="global">全局 (~/.erj-code/rules/)</option>
          </select>
        </label>

        <label class="field-group">
          <span class="field-label">文件名（自动补 .md）</span>
          <input
            v-model="form.fileName"
            type="text"
            class="field-input mono-num"
            placeholder="例如 vue-style-guide"
            required
          />
        </label>
      </div>

      <div class="form-grid">
        <label class="field-group">
          <span class="field-label">规则标题</span>
          <input
            v-model="form.title"
            type="text"
            class="field-input"
            placeholder="例如 Vue 组件双主题样式约束"
            required
          />
        </label>

        <label class="field-group">
          <span class="field-label">简短说明</span>
          <input
            v-model="form.description"
            type="text"
            class="field-input"
            placeholder="简述适用场景与核心规范"
          />
        </label>
      </div>

      <div class="field-group">
        <span class="field-label">触发模式</span>
        <div class="trigger-seg">
          <button
            v-for="opt in TRIGGER_OPTIONS"
            :key="opt.value"
            type="button"
            :class="['seg-btn', { active: form.trigger === opt.value }]"
            @click="form.trigger = opt.value"
          >
            <span class="seg-name">{{ opt.label }}</span>
            <span class="seg-hint">{{ opt.hint }}</span>
          </button>
        </div>
      </div>

      <!-- Glob 路径模式与实时命中测试器 -->
      <div v-if="form.trigger === 'glob'" class="glob-section">
        <label class="field-group">
          <span class="field-label">路径 Glob 模式（每行一条，支持 **、*、{a,b} 与 ! 排除）</span>
          <textarea
            v-model="form.globsText"
            rows="2"
            class="field-textarea mono-num"
            placeholder="src/**/*.vue&#10;aiChatCode/src/**/*.ts"
          />
        </label>

        <div class="glob-tester">
          <input
            v-model="globTestPath"
            type="text"
            class="field-input mono-num tester-input"
            placeholder="输入相对路径实时验证，如 src/views/Login.vue"
            @input="runGlobTest"
          />
          <span
            v-if="globTestPath.trim()"
            :class="['tester-badge', 'mono-num', globTestMatched ? 'is-hit' : 'is-miss']"
          >
            {{ globTestMatched ? '命中' : '未命中' }}
          </span>
        </div>
      </div>

      <label class="field-group">
        <span class="field-label">规则正文（Markdown）</span>
        <textarea
          v-model="form.body"
          rows="6"
          class="field-textarea mono-num"
          placeholder="使用简洁祈使句列出必须遵守的架构、风格或安全红线..."
          required
        />
      </label>

      <div class="editor-foot">
        <span class="char-counter mono-num">{{ form.body.trim().length }} / 6000 字符</span>
        <div class="foot-btns">
          <button type="button" class="ghost-btn" @click="closeEditor">取消</button>
          <button type="submit" class="primary-btn" :disabled="saving">
            {{ saving ? '保存中...' : '保存规则' }}
          </button>
        </div>
      </div>
    </form>

    <!-- 规则列表 -->
    <div v-if="filteredRules.length > 0" class="rules-list">
      <article
        v-for="rule in filteredRules"
        :key="rule.id"
        :class="[
          'rule-block',
          `rail-${rule.trigger}`,
          { 'is-disabled': !rule.enabled },
        ]"
      >
        <div class="rule-row">
          <div class="rule-copy">
            <div class="rule-head">
              <span class="rule-title">{{ rule.title }}</span>
              <span :class="['trigger-tag', 'mono-num', `t-${rule.trigger}`]">
                {{ triggerLabel(rule.trigger) }}
              </span>
              <span class="meta-inline">
                {{ rule.legacy ? '兼容规范' : rule.scope === 'workspace' ? '工作区' : '全局' }}
                <span class="meta-dot">·</span>
                <span class="mono-num">{{ formatCompactChars(rule.charCount) }} 字</span>
              </span>
            </div>

            <p class="rule-desc">{{ rule.description }}</p>

            <div class="rule-meta mono-num">
              <span class="rule-path">{{ rule.relativePath }}</span>
              <template v-if="rule.trigger === 'glob' && rule.globs.length > 0">
                <span class="meta-sep">·</span>
                <span class="glob-preview">{{ rule.globs.join(', ') }}</span>
              </template>
            </div>
          </div>

          <div class="rule-actions">
            <button
              v-if="rule.trigger === 'manual' && rule.enabled"
              type="button"
              :class="[
                'session-pin-btn',
                { active: ecosystemStore.manualActiveRuleIds.includes(rule.id) },
              ]"
              title="勾选后将在本会话发送任务时注入此规则"
              @click="ecosystemStore.toggleManualRuleForSession(rule.id)"
            >
              {{ ecosystemStore.manualActiveRuleIds.includes(rule.id) ? '本会话已启用' : '本会话启用' }}
            </button>

            <button
              type="button"
              class="row-btn"
              @click="toggleInspect(rule.id)"
            >
              {{ inspectedId === rule.id ? '收起' : '查看' }}
            </button>

            <button
              v-if="!rule.readonly"
              type="button"
              class="row-btn"
              @click="openEditForm(rule)"
            >
              编辑
            </button>

            <button
              v-if="!rule.readonly"
              type="button"
              class="row-icon-btn danger"
              title="删除规则文件"
              @click="handleDelete(rule)"
            >
              <Trash2 :size="13" :stroke-width="1.6" />
            </button>

            <button
              type="button"
              role="switch"
              :aria-checked="rule.enabled"
              :class="['toggle-switch', { 'is-on': rule.enabled }]"
              :title="rule.enabled ? '本地禁用此规则（不改动仓库文件）' : '启用此规则'"
              @click="handleToggle(rule)"
            >
              <span class="switch-thumb" />
            </button>
          </div>
        </div>

        <div
          v-if="inspectedId === rule.id && ecosystemStore.inspectedRule"
          class="rule-preview"
        >
          <pre class="preview-pre mono-num">{{ ecosystemStore.inspectedRule.body }}</pre>
        </div>
      </article>
    </div>

    <div v-else class="empty-state">
      <p class="empty-title">
        {{
          ecosystemStore.rules.length === 0
            ? '尚未配置作用域规则'
            : '当前筛选条件下暂无规则'
        }}
      </p>
      <p class="empty-sub">
        可将规范放入工作区 <code class="mono-num">.agents/rules/*.md</code> 或全局 <code class="mono-num">~/.erj-code/rules/*.md</code>，或点击右上角「新建规则」可视化创建。
      </p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { message } from 'ant-design-vue'
import { Plus, RefreshCw, Trash2, X } from 'lucide-vue-next'
import type {
  DiscoveredRuleSummary,
  RuleScope,
  RuleTriggerMode,
} from '../../../../../electron/ipc/protocol'
import { useEcosystemStore } from '@/stores/ecosystem'
import { useWorkspaceStore } from '@/stores/workspace'

const ecosystemStore = useEcosystemStore()
const workspaceStore = useWorkspaceStore()

type FilterValue = 'all' | RuleTriggerMode

const TRIGGER_FILTERS: Array<{ value: FilterValue; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'always_on', label: '常驻' },
  { value: 'glob', label: '路径匹配' },
  { value: 'manual', label: '手动' },
]

const TRIGGER_OPTIONS: Array<{ value: RuleTriggerMode; label: string; hint: string }> = [
  { value: 'always_on', label: '常驻生效', hint: '每轮自动注入系统提示词' },
  { value: 'glob', label: '路径 Glob', hint: '读写或引用命中文件时按需激活' },
  { value: 'manual', label: '手动勾选', hint: '仅在当前会话手动开启后生效' },
]

const activeFilter = ref<FilterValue>('all')
const inspectedId = ref<string>('')
const editorOpen = ref(false)
const editingRuleId = ref<string>('')
const saving = ref(false)
const globTestPath = ref('')
const globTestMatched = ref(false)

const form = reactive<{
  scope: RuleScope
  fileName: string
  title: string
  description: string
  trigger: RuleTriggerMode
  globsText: string
  body: string
}>({
  scope: 'workspace',
  fileName: '',
  title: '',
  description: '',
  trigger: 'glob',
  globsText: '',
  body: '',
})

const filteredRules = computed(() => {
  if (activeFilter.value === 'all') return ecosystemStore.rules
  return ecosystemStore.rules.filter((r) => r.trigger === activeFilter.value)
})

const countByFilter = (filter: FilterValue): number => {
  if (filter === 'all') return ecosystemStore.rules.length
  return ecosystemStore.rules.filter((r) => r.trigger === filter).length
}

const triggerLabel = (trigger: RuleTriggerMode): string => {
  if (trigger === 'always_on') return 'ALWAYS'
  if (trigger === 'glob') return 'GLOB'
  return 'MANUAL'
}

const formatCompactChars = (count: number): string => {
  if (count >= 1000) return `${(count / 1000).toFixed(1).replace(/\.0$/, '')}K`
  return `${count}`
}

const parseGlobsInput = (): string[] =>
  form.globsText
    .split(/[\r\n,]+/)
    .map((line) => line.trim())
    .filter(Boolean)

const runGlobTest = async () => {
  const sample = globTestPath.value.trim()
  if (!sample) {
    globTestMatched.value = false
    return
  }
  globTestMatched.value = await ecosystemStore.testRuleGlob(parseGlobsInput(), sample)
}

const openCreateForm = () => {
  editingRuleId.value = ''
  form.scope = workspaceStore.workspaceRoot ? 'workspace' : 'global'
  form.fileName = ''
  form.title = ''
  form.description = ''
  form.trigger = workspaceStore.workspaceRoot ? 'glob' : 'always_on'
  form.globsText = workspaceStore.workspaceRoot ? 'src/**/*.vue' : ''
  form.body = ''
  globTestPath.value = ''
  globTestMatched.value = false
  editorOpen.value = true
}

const openEditForm = async (rule: DiscoveredRuleSummary) => {
  try {
    const detail = await ecosystemStore.readRuleDetail(rule.id)
    editingRuleId.value = rule.id
    form.scope = rule.scope
    form.fileName = rule.name
    form.title = rule.title
    form.description = rule.description
    form.trigger = rule.trigger
    form.globsText = rule.globs.join('\n')
    form.body = detail.body
    globTestPath.value = ''
    globTestMatched.value = false
    editorOpen.value = true
  } catch (err) {
    message.error(err instanceof Error ? err.message : '读取规则正文失败')
  }
}

const closeEditor = () => {
  editorOpen.value = false
  editingRuleId.value = ''
}

const handleSaveForm = async () => {
  if (saving.value) return
  const globs = parseGlobsInput()
  if (form.trigger === 'glob' && globs.length === 0) {
    message.warning('路径匹配模式至少需要填写一条 Glob 规则')
    return
  }
  saving.value = true
  try {
    await ecosystemStore.saveRule({
      id: editingRuleId.value || undefined,
      scope: form.scope,
      fileName: form.fileName,
      title: form.title,
      description: form.description,
      trigger: form.trigger,
      globs: form.trigger === 'glob' ? globs : [],
      body: form.body,
    })
    message.success(editingRuleId.value ? '规则已更新' : '规则已创建并生效')
    closeEditor()
  } catch (err) {
    message.error(err instanceof Error ? err.message : '保存规则失败')
  } finally {
    saving.value = false
  }
}

const handleToggle = async (rule: DiscoveredRuleSummary) => {
  try {
    await ecosystemStore.toggleRule(rule.id, !rule.enabled)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '切换规则状态失败')
  }
}

const handleDelete = async (rule: DiscoveredRuleSummary) => {
  try {
    await ecosystemStore.deleteRule(rule.id)
    if (inspectedId.value === rule.id) {
      inspectedId.value = ''
      ecosystemStore.clearInspectedRule()
    }
    message.success(`已删除规则「${rule.title}」`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '删除规则失败')
  }
}

const toggleInspect = async (ruleId: string) => {
  if (inspectedId.value === ruleId) {
    inspectedId.value = ''
    ecosystemStore.clearInspectedRule()
    return
  }
  try {
    await ecosystemStore.readRuleDetail(ruleId)
    inspectedId.value = ruleId
  } catch (err) {
    message.error(err instanceof Error ? err.message : '加载规则详情失败')
  }
}

const handleRefresh = async () => {
  try {
    await ecosystemStore.refreshRules()
    message.success('已完成规则重新扫描')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '重新扫描规则失败')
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
.primary-btn {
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
  transition: transform 0.12s ease, opacity 0.14s ease, background-color 0.14s ease, border-color 0.14s ease;
}

.ghost-btn {
  border: 1px solid var(--erj-border);
  background: transparent;
  color: var(--erj-ink-secondary);
}

.ghost-btn:hover:not(:disabled) {
  border-color: var(--erj-border-strong);
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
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
.primary-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.toolbar-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.filter-chips {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.filter-chip {
  height: 26px;
  padding: 0 9px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}

.filter-chip:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.filter-chip.active {
  background: var(--erj-pill-active);
  border-color: var(--erj-border);
  color: var(--erj-ink-primary);
  font-weight: 500;
}

.chip-num {
  font-size: 11px;
  opacity: 0.72;
}

.budget-pill {
  font-size: 11px;
  color: var(--erj-ink-subtle);
  padding: 2px 8px;
  border-radius: 9999px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-surface-subtle);
}

.diag-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-amber-border);
  background: var(--erj-amber-soft);
}

.diag-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 12px;
}

.diag-path {
  color: var(--erj-amber-ink);
  font-weight: 600;
}

.diag-reason {
  color: var(--erj-ink-secondary);
}

.rule-editor-card {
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

.icon-close:hover {
  background: var(--erj-surface-subtle);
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
  transition: border-color 0.14s ease;
}

.field-input:focus,
.field-textarea:focus {
  border-color: var(--erj-accent);
}

.field-textarea {
  resize: vertical;
  line-height: 1.55;
}

.trigger-seg {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.seg-btn {
  padding: 7px 9px;
  border-radius: 7px;
  border: 1px solid var(--erj-border);
  background: var(--erj-stage-bg);
  color: var(--erj-ink-secondary);
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.seg-btn.active {
  border-color: var(--erj-accent);
  background: var(--erj-accent-soft);
  color: var(--erj-ink-primary);
}

.seg-name {
  font-size: 12px;
  font-weight: 600;
}

.seg-hint {
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.glob-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.glob-tester {
  display: flex;
  align-items: center;
  gap: 8px;
}

.tester-input {
  flex: 1;
}

.tester-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 3px 9px;
  border-radius: 6px;
  white-space: nowrap;
}

.tester-badge.is-hit {
  background: var(--erj-mint-soft);
  color: var(--erj-mint-ink);
}

.tester-badge.is-miss {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-muted);
}

.editor-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.char-counter {
  font-size: 11.5px;
  color: var(--erj-ink-subtle);
}

.foot-btns {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.rules-list {
  border-top: 1px solid var(--erj-border-hairline);
}

.rule-block {
  border-bottom: 1px solid var(--erj-border-hairline);
  transition: opacity 0.14s ease;
}

.rule-block.is-disabled {
  opacity: 0.56;
}

.rule-row {
  padding: 11px 2px;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.rule-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.rule-head {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.rule-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.trigger-tag {
  font-size: 10px;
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

.trigger-tag::before {
  content: '';
  width: 5px;
  height: 5px;
  border-radius: 50%;
  flex-shrink: 0;
}

.trigger-tag.t-always_on::before {
  background: var(--erj-accent);
}

.trigger-tag.t-glob::before {
  background: var(--erj-mint);
}

.trigger-tag.t-manual::before {
  background: var(--erj-ink-subtle);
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

.rule-desc {
  margin: 0;
  font-size: 12px;
  color: var(--erj-ink-muted);
  line-height: 1.5;
}

.rule-meta {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: var(--erj-ink-subtle);
  flex-wrap: wrap;
}

.glob-preview {
  color: var(--erj-ink-secondary);
}

.rule-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  padding-top: 2px;
}

.row-btn,
.session-pin-btn {
  height: 25px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--erj-border);
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 11.5px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}

.row-btn:hover,
.session-pin-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.session-pin-btn.active {
  border-color: var(--erj-border-strong);
  background: var(--erj-bg-active);
  color: var(--erj-ink-primary);
  font-weight: 500;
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

.rule-preview {
  padding: 0 2px 12px;
}

.preview-pre {
  margin: 0;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-code-well-bg, var(--erj-surface-subtle));
  color: var(--erj-ink-secondary);
  font-size: 11.5px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 220px;
  overflow-y: auto;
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
