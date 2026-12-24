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
import { ChevronDown, Play, Plus, RefreshCw, ShieldAlert, Trash2, X } from 'lucide-vue-next'
import { useHooksManagerPanel } from './HooksManagerPanel'

const {
  HOOK_PRESETS,
  LOG_STATUS_FILTERS,
  ecosystemStore,
  workspaceStore,
  subView,
  editorOpen,
  editingId,
  saving,
  trustBusy,
  dryRunningId,
  logStatusFilter,
  expandedLogIds,
  form,
  groupedHooks,
  filteredLogs,
  presetMenuOpen,
  presetHostRef,
  formatClock,
  statusLabel,
  toggleLogExpand,
  handleSelectPreset,
  openCreateForm,
  openEditForm,
  closeEditor,
  handleSaveForm,
  handleToggle,
  handleDelete,
  handleTrustWorkspace,
  handleDryRun,
  handleRefresh,
  handleClearLogs,
} = useHooksManagerPanel()
</script>

<style scoped lang="scss" src="./HooksManagerPanel.scss"></style>
