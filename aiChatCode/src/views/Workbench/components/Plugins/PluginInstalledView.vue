<template>
  <div class="installed-root">
    <!-- 搜索框 -->
    <label class="search-box">
      <Search :size="14.5" :stroke-width="1.6" class="search-icon" />
      <input
        v-model="pluginsStore.searchQuery"
        type="text"
        class="search-input"
        placeholder="搜索已安装插件、技能、规则或 MCP 服务..."
        aria-label="搜索已安装项"
      />
      <button
        v-if="pluginsStore.searchQuery"
        type="button"
        class="clear-btn"
        title="清空搜索"
        @click="pluginsStore.searchQuery = ''"
      >
        <X :size="13" :stroke-width="1.6" />
      </button>
    </label>

    <!-- 分区 1：核心插件（含 ERJ PPT 引擎） -->
    <section class="group-section">
      <header class="group-head">
        <button
          type="button"
          class="group-toggle"
          @click="openSections.plugins = !openSections.plugins"
        >
          <span class="group-title">插件</span>
          <span class="count-chip mono-num">{{ pluginsCountLabel }}</span>
          <ChevronDown
            :size="13.5"
            :stroke-width="1.6"
            :class="['chev', { collapsed: !openSections.plugins }]"
          />
        </button>

        <button type="button" class="head-action-btn" @click="emit('switch-marketplace')">
          <Plus :size="13" :stroke-width="1.7" />
          <span>添加</span>
        </button>
      </header>

      <div v-show="openSections.plugins" class="plugin-grid">
        <article
          v-for="item in installedPlugins"
          :key="item.id"
          class="plugin-row"
          @click="handleOpenPlugin(item)"
        >
          <PluginIconTile :icon="item.icon" size="md" />
          <div class="row-copy">
            <div class="row-name-line">
              <span class="row-name">{{ item.name }}</span>
              <span class="micro-badge">
                <span
                  :class="['micro-dot', pluginsStore.isPluginEnabled(item.id) ? 'dot-ok' : 'dot-off']"
                />
                <span>{{ pluginsStore.isPluginEnabled(item.id) ? '已启用' : '已停用' }}</span>
              </span>
              <span v-if="item.builtin" class="source-label">内置</span>
            </div>
            <p class="row-desc">{{ item.tagline }}</p>
          </div>
          <div @click.stop>
            <ErjPopover placement="bottom-end" :min-width="156">
              <template #trigger>
                <button type="button" class="row-icon-btn" title="操作" aria-label="插件操作">
                  <MoreVertical :size="15" :stroke-width="1.6" />
                </button>
              </template>
              <button
                type="button"
                class="erj-pop-item"
                role="menuitem"
                @click="handleOpenPlugin(item)"
              >
                <span>{{ item.id === 'erj-ppt' ? '打开 PPT 工作室' : '打开管理面板' }}</span>
              </button>
              <button
                v-if="item.id === 'erj-ppt'"
                type="button"
                class="erj-pop-item"
                role="menuitem"
                @click="togglePptPlugin"
              >
                <span>{{ pluginsStore.isPluginEnabled('erj-ppt') ? '停用插件' : '启用插件' }}</span>
              </button>
            </ErjPopover>
          </div>
        </article>
      </div>
    </section>

    <!-- 分区 2：技能与规则 -->
    <section class="group-section">
      <header class="group-head">
        <button
          type="button"
          class="group-toggle"
          @click="openSections.skillsRules = !openSections.skillsRules"
        >
          <span class="group-title">技能与规则</span>
          <span class="count-chip mono-num">{{ skillsAndRulesCountLabel }}</span>
          <ChevronDown
            :size="13.5"
            :stroke-width="1.6"
            :class="['chev', { collapsed: !openSections.skillsRules }]"
          />
        </button>

        <div class="head-links">
          <button type="button" class="head-link" @click="emit('open-manage', 'skills')">
            管理技能
          </button>
          <button type="button" class="head-link" @click="emit('open-manage', 'rules')">
            管理规则
          </button>
        </div>
      </header>

      <div v-show="openSections.skillsRules" class="flat-list">
        <div
          v-for="entry in visibleSkillsAndRules"
          :key="entry.key"
          class="flat-row"
          @click="emit('open-manage', entry.targetTab)"
        >
          <span class="flat-name mono-num">{{ entry.label }}</span>
          <span class="micro-badge">{{ entry.scopeLabel }}</span>
          <span class="flat-desc">{{ entry.description }}</span>
        </div>

        <div v-if="filteredSkillsAndRules.length === 0" class="empty-line">
          暂无匹配的技能或规则
        </div>

        <button
          v-if="filteredSkillsAndRules.length > SKILLS_LIMIT"
          type="button"
          class="see-more-btn"
          @click="skillsExpanded = !skillsExpanded"
        >
          {{
            skillsExpanded
              ? '收起'
              : `+ 查看更多 ${filteredSkillsAndRules.length - SKILLS_LIMIT} 项`
          }}
        </button>
      </div>
    </section>

    <!-- 分区 3：生命周期 Hooks -->
    <section class="group-section">
      <header class="group-head">
        <button
          type="button"
          class="group-toggle"
          @click="openSections.hooks = !openSections.hooks"
        >
          <span class="group-title">生命周期 Hooks</span>
          <span class="count-chip mono-num">{{ filteredHooks.length }}</span>
          <ChevronDown
            :size="13.5"
            :stroke-width="1.6"
            :class="['chev', { collapsed: !openSections.hooks }]"
          />
        </button>

        <button type="button" class="head-link" @click="emit('open-manage', 'hooks')">
          管理
        </button>
      </header>

      <div v-show="openSections.hooks" class="flat-list">
        <div
          v-for="hook in filteredHooks"
          :key="hook.id"
          class="flat-row"
          @click="emit('open-manage', 'hooks')"
        >
          <span class="flat-name">{{ hook.name }}</span>
          <span class="micro-badge mono-num">{{ hook.event }}</span>
          <span class="flat-desc">{{ hook.description || hook.command }}</span>
          <span :class="['status-dot', hook.enabled ? 'dot-ok' : 'dot-off']" />
        </div>
        <div v-if="filteredHooks.length === 0" class="empty-line">
          暂无配置生命周期 Hooks
        </div>
      </div>
    </section>

    <!-- 分区 4：MCP 服务器 -->
    <section class="group-section">
      <header class="group-head">
        <button
          type="button"
          class="group-toggle"
          @click="openSections.mcp = !openSections.mcp"
        >
          <span class="group-title">MCP 服务器</span>
          <span class="count-chip mono-num">{{ filteredServers.length }}</span>
          <ChevronDown
            :size="13.5"
            :stroke-width="1.6"
            :class="['chev', { collapsed: !openSections.mcp }]"
          />
        </button>

        <div class="head-links">
          <button type="button" class="head-link" @click="emit('open-manage', 'resources')">
            资源
          </button>
          <button type="button" class="head-link" @click="emit('open-manage', 'logs')">
            日志
          </button>
          <button
            type="button"
            class="head-icon-btn"
            title="新增或管理 MCP 服务器"
            @click="emit('open-manage', 'mcp')"
          >
            <Plus :size="14" :stroke-width="1.7" />
          </button>
        </div>
      </header>

      <div v-show="openSections.mcp" class="flat-list">
        <div
          v-for="srv in filteredServers"
          :key="srv.config.id"
          class="flat-row"
          @click="emit('open-manage', 'mcp')"
        >
          <span class="flat-name">{{ srv.config.name }}</span>
          <span :class="['status-dot', serverDotClass(srv.status)]" />
          <span class="flat-meta mono-num">
            {{
              srv.status === 'connected'
                ? `${srv.tools.length} tools enabled`
                : serverStatusText(srv.status)
            }}
          </span>
        </div>

        <div v-if="filteredServers.length === 0" class="empty-line">
          暂无已配置的 MCP 服务器，可前往「市场」一键添加。
        </div>
      </div>
    </section>

    <!-- 底座工具入口 -->
    <div class="footer-tools-row">
      <span class="footer-tools-label">本地运行底座工具（{{ BUILTIN_RUNTIME_TOOLS.length }} 项原生工具）</span>
      <button type="button" class="head-link" @click="emit('open-manage', 'tools')">
        查看清单
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { message } from 'ant-design-vue'
import { ChevronDown, MoreVertical, Plus, Search, X } from 'lucide-vue-next'
import ErjPopover from '@/components/ErjPopover.vue'
import { useEcosystemStore } from '@/stores/ecosystem'
import { type PluginCatalogEntry, usePluginsStore } from '@/stores/plugins'
import {
  BUILTIN_RUNTIME_TOOLS,
  BUILTIN_SLASH_SKILLS,
  type PluginManageTab,
} from '@/stores/workbenchLayout'
import PluginIconTile from './PluginIconTile.vue'

const emit = defineEmits<{
  'open-manage': [tab: PluginManageTab]
  'switch-marketplace': []
}>()

const pluginsStore = usePluginsStore()
const ecosystemStore = useEcosystemStore()

const SKILLS_LIMIT = 8
const skillsExpanded = ref(false)
const openSections = reactive({
  plugins: true,
  skillsRules: true,
  hooks: true,
  mcp: true,
})

const needle = computed(() => pluginsStore.searchQuery.trim().toLowerCase())

const installedPlugins = computed(() => pluginsStore.installedBuiltinPlugins)

const pluginsCountLabel = computed(() => {
  const total = installedPlugins.value.length
  if (needle.value) return String(total)
  const enabled = pluginsStore.enabledBuiltinPluginCount
  return enabled === total ? String(total) : `${enabled}/${total}`
})

const skillsAndRulesCountLabel = computed(() => {
  if (needle.value) return String(filteredSkillsAndRules.value.length)
  const externalCount = ecosystemStore.workspaceSkills.length + ecosystemStore.rules.length
  return `${externalCount} + ${BUILTIN_SLASH_SKILLS.length} 内置`
})

const filteredSkillsAndRules = computed(() => {
  const rows: Array<{
    key: string
    label: string
    scopeLabel: string
    description: string
    targetTab: PluginManageTab
  }> = [
    ...BUILTIN_SLASH_SKILLS.map((skill) => ({
      key: `builtin:${skill.command}`,
      label: skill.command,
      scopeLabel: '内置',
      description: skill.description,
      targetTab: 'skills' as const,
    })),
    ...ecosystemStore.workspaceSkills.map((skill) => ({
      key: `skill:${skill.relativePath}`,
      label: `/${skill.name}`,
      scopeLabel: skill.scope === 'global' ? '全局' : '工作区',
      description: skill.description,
      targetTab: 'skills' as const,
    })),
    ...ecosystemStore.rules.map((rule) => ({
      key: `rule:${rule.id}`,
      label: rule.title || rule.name,
      scopeLabel: rule.scope === 'global' ? '全局' : '规则',
      description: rule.description,
      targetTab: 'rules' as const,
    })),
  ]
  if (!needle.value) return rows
  return rows.filter((r) =>
    `${r.label} ${r.scopeLabel} ${r.description}`.toLowerCase().includes(needle.value),
  )
})

const visibleSkillsAndRules = computed(() => {
  if (skillsExpanded.value || needle.value) return filteredSkillsAndRules.value
  return filteredSkillsAndRules.value.slice(0, SKILLS_LIMIT)
})

const filteredHooks = computed(() => {
  if (!needle.value) return ecosystemStore.allHooks
  return ecosystemStore.allHooks.filter((h) =>
    `${h.name} ${h.event} ${h.description || ''} ${h.command}`
      .toLowerCase()
      .includes(needle.value),
  )
})

const filteredServers = computed(() => {
  if (!needle.value) return ecosystemStore.mcpServers
  return ecosystemStore.mcpServers.filter((s) =>
    `${s.config.name} ${s.config.command || ''} ${s.config.url || ''}`
      .toLowerCase()
      .includes(needle.value),
  )
})

const serverDotClass = (status: string) => {
  if (status === 'connected') return 'dot-ok'
  if (status === 'error') return 'dot-err'
  return 'dot-warn'
}

const serverStatusText = (status: string) => {
  if (status === 'connecting') return '连接中'
  if (status === 'error') return '连接异常'
  return '未启用'
}

const handleOpenPlugin = (item: PluginCatalogEntry) => {
  if (item.manageTab) {
    emit('open-manage', item.manageTab)
  }
}

const togglePptPlugin = async () => {
  const next = !pluginsStore.isPluginEnabled('erj-ppt')
  try {
    await pluginsStore.setPluginEnabled('erj-ppt', next)
    message.success(next ? '已启用 ERJ PPT 引擎' : '已停用 ERJ PPT 引擎')
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '切换插件状态失败')
  }
}
</script>

<style scoped>
.installed-root {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.search-box {
  height: 38px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-well);
  display: flex;
  align-items: center;
  gap: 8px;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.search-box:focus-within {
  border-color: var(--erj-accent-border);
  background: var(--erj-bg-elevated);
}

.search-icon {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.search-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: var(--erj-ink-primary);
  font-size: 13px;
  outline: none;
}

.search-input::placeholder {
  color: var(--erj-ink-subtle);
}

.clear-btn {
  width: 22px;
  height: 22px;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.group-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--erj-border-hairline);
}

.group-toggle {
  border: none;
  background: transparent;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--erj-ink-primary);
  cursor: pointer;
}

.group-title {
  font-size: 13.5px;
  font-weight: 600;
}

.count-chip {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--erj-bg-hover);
  color: var(--erj-ink-muted);
}

.chev {
  color: var(--erj-ink-subtle);
  transition: transform 0.14s ease;
}

.chev.collapsed {
  transform: rotate(-90deg);
}

.head-action-btn {
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--erj-border-default);
  border-radius: var(--erj-radius-sm);
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
}

.head-action-btn:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.head-links {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.head-link {
  border: none;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 12px;
  cursor: pointer;
}

.head-link:hover {
  color: var(--erj-ink-primary);
}

.head-icon-btn {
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
}

.head-icon-btn:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.plugin-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 24px;
  row-gap: 4px;
}

.plugin-row {
  padding: 10px 8px;
  margin: 0 -8px;
  border-radius: var(--erj-radius-md);
  display: flex;
  align-items: center;
  gap: 12px;
  cursor: pointer;
  transition: background-color 0.12s ease;
}

.plugin-row:hover {
  background: var(--erj-bg-hover);
}

.row-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.row-name-line {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.row-name {
  font-size: 13.5px;
  font-weight: 550;
  color: var(--erj-ink-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.row-desc {
  margin: 0;
  font-size: 12px;
  color: var(--erj-ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.row-icon-btn {
  width: 28px;
  height: 28px;
  border: none;
  border-radius: var(--erj-radius-sm);
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.row-icon-btn:hover {
  background: var(--erj-bg-active);
  color: var(--erj-ink-primary);
}

.flat-list {
  display: flex;
  flex-direction: column;
}

.flat-row {
  min-height: 32px;
  padding: 5px 8px;
  margin: 0 -8px;
  border-radius: var(--erj-radius-sm);
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
  transition: background-color 0.12s ease;
}

.flat-row:hover {
  background: var(--erj-bg-hover);
}

.flat-name {
  font-size: 12.5px;
  font-weight: 550;
  color: var(--erj-ink-primary);
  white-space: nowrap;
  flex-shrink: 0;
}

.flat-desc {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: var(--erj-ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.flat-meta {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
  white-space: nowrap;
}

.micro-badge {
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: var(--erj-radius-xs);
  border: 1px solid var(--erj-border-default);
  color: var(--erj-ink-secondary);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
  flex-shrink: 0;
}

.source-label {
  font-size: 10.5px;
  color: var(--erj-ink-subtle);
  white-space: nowrap;
  flex-shrink: 0;
}

.micro-dot,
.status-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  flex-shrink: 0;
}

.dot-ok {
  background: var(--erj-mint);
}

.dot-warn {
  background: var(--erj-amber);
}

.dot-err {
  background: var(--erj-coral);
}

.dot-off {
  background: var(--erj-ink-subtle);
}

.empty-line {
  padding: 10px 0;
  font-size: 12.5px;
  color: var(--erj-ink-muted);
}

.see-more-btn {
  align-self: flex-start;
  border: none;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 12px;
  padding: 6px 0 2px;
  cursor: pointer;
}

.see-more-btn:hover {
  color: var(--erj-ink-primary);
}

.footer-tools-row {
  padding-top: 12px;
  border-top: 1px solid var(--erj-border-hairline);
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: var(--erj-ink-muted);
}

@media (max-width: 768px) {
  .plugin-grid {
    grid-template-columns: 1fr;
  }
}
</style>
