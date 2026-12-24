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
import { Plus, RefreshCw, Trash2, X } from 'lucide-vue-next'
import { useWorkspaceRulesPanel } from './WorkspaceRulesPanel'

const {
  TRIGGER_FILTERS,
  TRIGGER_OPTIONS,
  ecosystemStore,
  workspaceStore,
  activeFilter,
  inspectedId,
  editorOpen,
  editingRuleId,
  saving,
  globTestPath,
  globTestMatched,
  form,
  filteredRules,
  countByFilter,
  triggerLabel,
  formatCompactChars,
  runGlobTest,
  openCreateForm,
  openEditForm,
  closeEditor,
  handleSaveForm,
  handleToggle,
  handleDelete,
  toggleInspect,
  handleRefresh,
} = useWorkspaceRulesPanel()
</script>

<style scoped lang="scss" src="./WorkspaceRulesPanel.scss"></style>
