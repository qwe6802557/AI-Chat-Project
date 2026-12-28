<template>
  <div class="plugins-stage">
    <div class="plugins-scroll">
      <div class="plugins-inner">
        <!-- 顶栏：标题 + 市场 / 已安装 分段切换 -->
        <header class="stage-head">
          <div class="head-left">
            <button
              v-if="activeDetailPlugin || layoutStore.pluginManageTab"
              type="button"
              class="back-btn"
              title="返回插件列表"
              @click="handleBack"
            >
              <ArrowLeft :size="15" :stroke-width="1.65" />
            </button>
            <h1 class="stage-title">{{ stageTitle }}</h1>
          </div>

          <div v-if="!activeDetailPlugin && !layoutStore.pluginManageTab" class="head-right">
            <div class="segment-pill" role="tablist" aria-label="插件视图切换">
              <button
                type="button"
                role="tab"
                :aria-selected="layoutStore.pluginViewSegment === 'marketplace'"
                :class="['seg-btn', { active: layoutStore.pluginViewSegment === 'marketplace' }]"
                @click="switchSegment('marketplace')"
              >
                市场
              </button>
              <button
                type="button"
                role="tab"
                :aria-selected="layoutStore.pluginViewSegment === 'installed'"
                :class="['seg-btn', { active: layoutStore.pluginViewSegment === 'installed' }]"
                @click="switchSegment('installed')"
              >
                已安装
              </button>
            </div>
          </div>
        </header>

        <!-- 子视图 1：插件详情 -->
        <section v-if="activeDetailPlugin" class="detail-view">
          <div class="detail-hero">
            <PluginIconTile :icon="activeDetailPlugin.icon" size="lg" />
            <div class="detail-copy">
              <div class="detail-title-row">
                <h2 class="detail-title">{{ activeDetailPlugin.name }}</h2>
                <span v-if="activeDetailPlugin.builtin" class="micro-badge">内置</span>
              </div>
              <p class="detail-desc">{{ activeDetailPlugin.description }}</p>
              <p v-if="activeDetailPlugin.creditHint" class="detail-credit mono-num">
                {{ activeDetailPlugin.creditHint }}
              </p>
              <div class="detail-acts">
                <button
                  v-if="pluginsStore.isPluginInstalled(activeDetailPlugin)"
                  type="button"
                  class="cta-primary"
                  @click="openManageForPlugin(activeDetailPlugin)"
                >
                  {{ activeDetailPlugin.id === 'erj-ppt' ? '打开 PPT 工作室' : '打开管理面板' }}
                </button>
                <button
                  v-else
                  type="button"
                  class="cta-primary"
                  @click="installDetailPlugin(activeDetailPlugin)"
                >
                  添加并启用
                </button>
                <button
                  v-if="activeDetailPlugin.id === 'erj-ppt' && pluginsStore.isPluginEnabled('erj-ppt')"
                  type="button"
                  class="cta-ghost"
                  @click="togglePpt(false)"
                >
                  停用
                </button>
              </div>
            </div>
          </div>

          <div class="detail-caps">
            <h3 class="caps-title">核心能力</h3>
            <ul class="caps-list">
              <li v-for="cap in activeDetailPlugin.capabilities" :key="cap">{{ cap }}</li>
            </ul>
          </div>
        </section>

        <!-- 子视图 2：具体插件 / 工程治理管理面板 -->
        <div v-else-if="layoutStore.pluginManageTab" class="manage-view">
          <PptEnginePanel
            v-if="layoutStore.pluginManageTab === 'ppt-studio'"
            @apply-skill="(p) => emit('apply-skill', p)"
          />

          <McpServerPanel
            v-else-if="layoutStore.pluginManageTab === 'mcp'"
            @open-logs="jumpToLogs"
            @open-resources="jumpToResources"
          />

          <McpResourcesPromptsPanel
            v-else-if="layoutStore.pluginManageTab === 'resources'"
            :initial-server-id="focusedServerId"
            @attach-resource="handleAttachResource"
            @apply-prompt="handleApplyMcpPrompt"
          />

          <McpLogsPanel
            v-else-if="layoutStore.pluginManageTab === 'logs'"
            :initial-server-id="focusedServerId"
          />

          <WorkspaceSkillsPanel
            v-else-if="layoutStore.pluginManageTab === 'skills'"
            @apply-builtin-skill="handleApplyBuiltinSkill"
            @apply-discovered-skill="handleApplyDiscoveredSkill"
          />

          <WorkspaceRulesPanel v-else-if="layoutStore.pluginManageTab === 'rules'" />

          <HooksManagerPanel v-else-if="layoutStore.pluginManageTab === 'hooks'" />

          <CloudKnowledgePanel
            v-else-if="layoutStore.pluginManageTab === 'cloud-kb'"
            @attach-context="(m) => emit('attach-context', m)"
          />

          <CloudMemoryPanel v-else-if="layoutStore.pluginManageTab === 'cloud-memory'" />

          <section v-else class="builtin-panel">
            <header class="builtin-head">
              <h2 class="caps-title">本地运行底座工具（{{ BUILTIN_RUNTIME_TOOLS.length }}）</h2>
              <p class="builtin-sub">
                由独立 Electron UtilityProcess 原生提供，受工作区边界与三级权限策略管控。
              </p>
            </header>
            <div class="builtin-list">
              <article
                v-for="tool in BUILTIN_RUNTIME_TOOLS"
                :key="tool.name"
                class="builtin-row"
              >
                <div class="builtin-copy">
                  <div class="builtin-name-line">
                    <span class="tool-name mono-num">{{ tool.name }}</span>
                    <span class="tool-title">{{ tool.title }}</span>
                  </div>
                  <p class="tool-desc">{{ tool.description }}</p>
                </div>
                <span :class="['cat-pill', `cat-${tool.category}`]">
                  {{ categoryLabel(tool.category) }}
                </span>
              </article>
            </div>
          </section>
        </div>

        <!-- 子视图 3：市场货架 -->
        <PluginMarketplaceView
          v-else-if="layoutStore.pluginViewSegment === 'marketplace'"
          @open-manage="openManageTab"
          @open-detail="(id) => (detailPluginId = id)"
        />

        <!-- 子视图 4：已安装清单 -->
        <PluginInstalledView
          v-else
          @open-manage="openManageTab"
          @switch-marketplace="switchSegment('marketplace')"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { message } from 'ant-design-vue'
import { ArrowLeft } from 'lucide-vue-next'
import type {
  ContextMentionPayload,
  DiscoveredSkillSummary,
} from '../../../../../electron/ipc/protocol'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useEcosystemStore } from '@/stores/ecosystem'
import { type PluginCatalogEntry, usePluginsStore } from '@/stores/plugins'
import {
  BUILTIN_RUNTIME_TOOLS,
  type PluginManageTab,
  type SlashSkillItem,
  useWorkbenchLayoutStore,
} from '@/stores/workbenchLayout'
import CloudKnowledgePanel from '../Modals/CloudKnowledgePanel.vue'
import CloudMemoryPanel from '../Modals/CloudMemoryPanel.vue'
import HooksManagerPanel from '../Modals/HooksManagerPanel'
import McpLogsPanel from '../Modals/McpLogsPanel.vue'
import McpResourcesPromptsPanel from '../Modals/McpResourcesPromptsPanel'
import McpServerPanel from '../Modals/McpServerPanel'
import WorkspaceRulesPanel from '../Modals/WorkspaceRulesPanel'
import WorkspaceSkillsPanel from '../Modals/WorkspaceSkillsPanel.vue'
import PluginIconTile from './PluginIconTile.vue'
import PluginInstalledView from './PluginInstalledView.vue'
import PluginMarketplaceView from './PluginMarketplaceView.vue'
import PptEnginePanel from './PptEnginePanel.vue'

const emit = defineEmits<{
  'apply-skill': [prompt: string]
  'attach-context': [mention: ContextMentionPayload]
}>()

const layoutStore = useWorkbenchLayoutStore()
const pluginsStore = usePluginsStore()
const agentStore = useAgentTaskStore()
const ecosystemStore = useEcosystemStore()
const cloudSyncStore = useCloudSyncStore()

const detailPluginId = ref<string | null>(null)
const focusedServerId = ref('all')

const activeDetailPlugin = computed<PluginCatalogEntry | undefined>(() =>
  detailPluginId.value ? pluginsStore.getPluginById(detailPluginId.value) : undefined,
)

// 内含独立 section-title 的子面板统一收口外层返回标题为「插件」，避免双大标题重复
const TAB_TITLE_MAP: Record<PluginManageTab, string> = {
  'ppt-studio': '插件',
  mcp: '插件',
  resources: '插件',
  logs: '插件',
  skills: '插件',
  rules: '插件',
  hooks: '插件',
  tools: '内置工具',
  'cloud-kb': '知识库挂载',
  'cloud-memory': '记忆库管理',
}

const stageTitle = computed(() => {
  if (activeDetailPlugin.value) return activeDetailPlugin.value.name
  if (layoutStore.pluginManageTab) return TAB_TITLE_MAP[layoutStore.pluginManageTab] || '插件'
  return '插件'
})

const switchSegment = (seg: 'marketplace' | 'installed') => {
  detailPluginId.value = null
  layoutStore.pluginManageTab = null
  layoutStore.pluginViewSegment = seg
}

const openManageTab = (tab: PluginManageTab) => {
  detailPluginId.value = null
  layoutStore.pluginManageTab = tab
}

const openManageForPlugin = (entry: PluginCatalogEntry) => {
  if (entry.manageTab) openManageTab(entry.manageTab)
}

const handleBack = () => {
  if (detailPluginId.value) {
    detailPluginId.value = null
    return
  }
  layoutStore.pluginManageTab = null
}

const installDetailPlugin = async (entry: PluginCatalogEntry) => {
  try {
    if (entry.id === 'erj-ppt') {
      await pluginsStore.setPluginEnabled('erj-ppt', true)
      message.success('已启用 ERJ PPT 引擎')
    } else if (entry.mcpPreset) {
      await pluginsStore.installMcpPreset(entry)
      message.success(`已添加 MCP 服务 ${entry.name}`)
    }
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '操作失败')
  }
}

const togglePpt = async (enabled: boolean) => {
  await pluginsStore.setPluginEnabled('erj-ppt', enabled)
  message.success(enabled ? '已启用 ERJ PPT 引擎' : '已停用 ERJ PPT 引擎')
}

const jumpToLogs = (serverId: string) => {
  focusedServerId.value = serverId
  layoutStore.pluginManageTab = 'logs'
}

const jumpToResources = (serverId: string) => {
  focusedServerId.value = serverId
  layoutStore.pluginManageTab = 'resources'
}

const handleApplyBuiltinSkill = (skill: SlashSkillItem) => {
  if (skill.recommendedMode && !agentStore.isRunning) {
    agentStore.mode = skill.recommendedMode
  }
  emit('apply-skill', skill.template)
  message.success(`已载入技能 ${skill.command}`)
}

const handleApplyDiscoveredSkill = (skill: DiscoveredSkillSummary) => {
  if (skill.mode && !agentStore.isRunning) {
    agentStore.mode = skill.mode
  }
  emit('apply-skill', `/${skill.name} `)
  message.success(`已载入工程技能 /${skill.name}`)
}

const handleAttachResource = (mention: ContextMentionPayload) => {
  emit('attach-context', mention)
  message.success(`已引用 MCP 资源 ${mention.label}`)
}

const handleApplyMcpPrompt = (promptText: string, promptName: string) => {
  emit('apply-skill', promptText)
  message.success(`已载入 MCP 提示词 ${promptName}`)
}

const categoryLabel = (cat: 'readonly' | 'write' | 'terminal' | 'browser') => {
  if (cat === 'readonly') return '只读安全'
  if (cat === 'write') return '快照保护写入'
  if (cat === 'browser') return '内置调试浏览器'
  return '人工审批终端'
}

onMounted(() => {
  void pluginsStore.syncPrefs()
  void ecosystemStore.syncAll().catch(() => undefined)
  void cloudSyncStore.syncAll().catch(() => undefined)
})
</script>

<style scoped>
.plugins-stage {
  flex: 1;
  min-width: 0;
  min-height: 0;
  height: 100%;
  background: var(--erj-bg-canvas);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.plugins-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 28px 36px 48px;
}

.plugins-inner {
  max-width: 920px;
  width: 100%;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.stage-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.head-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.back-btn {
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

.back-btn:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.stage-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 22px;
  font-weight: 600;
  letter-spacing: -0.025em;
  color: var(--erj-ink-primary);
}

.segment-pill {
  padding: 3px;
  border-radius: 999px;
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-well);
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.seg-btn {
  height: 26px;
  padding: 0 12px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.12s ease, color 0.12s ease;
}

.seg-btn:hover {
  color: var(--erj-ink-primary);
}

.seg-btn.active {
  background: var(--erj-bg-elevated);
  color: var(--erj-ink-primary);
  box-shadow: var(--erj-shadow-subtle);
}

.detail-view {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.detail-hero {
  padding-bottom: 24px;
  border-bottom: 1px solid var(--erj-border-hairline);
  display: flex;
  align-items: flex-start;
  gap: 18px;
}

.detail-copy {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.detail-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.detail-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 20px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.detail-desc {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.6;
  color: var(--erj-ink-secondary);
  max-width: 65ch;
}

.detail-credit {
  margin: 0;
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.detail-acts {
  margin-top: 4px;
  display: flex;
  gap: 8px;
}

.caps-title {
  margin: 0 0 10px;
  font-size: 14px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.caps-list {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  color: var(--erj-ink-secondary);
}

.cta-primary {
  height: 32px;
  padding: 0 14px;
  border: 1px solid var(--erj-cta-bg);
  border-radius: var(--erj-radius-sm);
  background: var(--erj-cta-bg);
  color: var(--erj-cta-ink);
  font-size: 12.5px;
  font-weight: 550;
  cursor: pointer;
}

.cta-ghost {
  height: 32px;
  padding: 0 12px;
  border: 1px solid var(--erj-border-default);
  border-radius: var(--erj-radius-sm);
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 12.5px;
  cursor: pointer;
}

.micro-badge {
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: var(--erj-radius-xs);
  border: 1px solid var(--erj-border-default);
  color: var(--erj-ink-secondary);
}

.builtin-panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.builtin-sub {
  margin: 0;
  font-size: 12.5px;
  color: var(--erj-ink-muted);
}

.builtin-list {
  border-top: 1px solid var(--erj-border-hairline);
}

.builtin-row {
  padding: 11px 2px;
  border-bottom: 1px solid var(--erj-border-hairline);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}

.builtin-copy {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.builtin-name-line {
  display: flex;
  align-items: center;
  gap: 8px;
}

.tool-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.tool-title {
  font-size: 12.5px;
  color: var(--erj-ink-secondary);
}

.tool-desc {
  margin: 0;
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.cat-pill {
  font-size: 10.5px;
  font-weight: 500;
  padding: 2px 7px;
  border-radius: var(--erj-radius-xs);
  border: 1px solid var(--erj-border-default);
  color: var(--erj-ink-secondary);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}

.cat-pill::before {
  content: '';
  width: 5px;
  height: 5px;
  border-radius: 50%;
}

.cat-readonly::before {
  background: var(--erj-mint);
}

.cat-write::before {
  background: var(--erj-accent);
}

.cat-terminal::before {
  background: var(--erj-amber);
}

.cat-browser::before {
  background: var(--erj-link-ink, #3b82f6);
}

@media (max-width: 768px) {
  .plugins-scroll {
    padding: 20px 18px 36px;
  }

  .detail-hero {
    flex-direction: column;
  }
}
</style>
