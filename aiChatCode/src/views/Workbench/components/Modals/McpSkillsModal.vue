<template>
  <Teleport to="body">
    <div
      v-if="layoutStore.mcpModalOpen"
      class="eco-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="插件与工程技能中心"
      @click.self="layoutStore.closeMcpModal()"
    >
      <div class="eco-window">
        <aside class="eco-rail">
          <div class="rail-header">插件与工程治理</div>
          <nav class="rail-scroll" aria-label="插件与治理分类">
            <div class="rail-group-label">生态连接</div>
            <button
              type="button"
              :class="['rail-item', { active: activeTab === 'mcp' }]"
              @click="activeTab = 'mcp'"
            >
              <span>MCP 服务</span>
              <span class="rail-count mono-num">{{ ecosystemStore.mcpServers.length }}</span>
            </button>
            <button
              type="button"
              :class="['rail-item', { active: activeTab === 'resources' }]"
              @click="activeTab = 'resources'"
            >
              <span>资源与提示词</span>
              <span class="rail-count mono-num">
                {{ ecosystemStore.connectedMcpResourceCount + ecosystemStore.connectedMcpPromptCount }}
              </span>
            </button>
            <button
              type="button"
              :class="['rail-item', { active: activeTab === 'logs' }]"
              @click="activeTab = 'logs'"
            >
              <span>运行日志</span>
              <span
                :class="[
                  'rail-count',
                  'mono-num',
                  { 'has-error': ecosystemStore.mcpErrorLogCount > 0 },
                ]"
              >
                {{ ecosystemStore.mcpLogs.length }}
              </span>
            </button>

            <div class="rail-group-label">工程治理</div>
            <button
              type="button"
              :class="['rail-item', { active: activeTab === 'skills' }]"
              @click="activeTab = 'skills'"
            >
              <span>工程技能</span>
              <span class="rail-count mono-num">
                {{ ecosystemStore.workspaceSkills.length + BUILTIN_SLASH_SKILLS.length }}
              </span>
            </button>
            <button
              type="button"
              :class="['rail-item', { active: activeTab === 'rules' }]"
              @click="activeTab = 'rules'"
            >
              <span>作用域规则</span>
              <span class="rail-count mono-num">{{ ecosystemStore.enabledRuleCount }}</span>
            </button>
            <button
              type="button"
              :class="['rail-item', { active: activeTab === 'hooks' }]"
              @click="activeTab = 'hooks'"
            >
              <span>生命周期 Hooks</span>
              <span
                :class="[
                  'rail-count',
                  'mono-num',
                  { 'has-warn': ecosystemStore.hasUntrustedWorkspaceHooks },
                ]"
              >
                {{ ecosystemStore.allHooks.length }}
              </span>
            </button>

            <div class="rail-group-label">云端协同</div>
            <button
              type="button"
              :class="['rail-item', { active: activeTab === 'cloud-kb' }]"
              @click="activeTab = 'cloud-kb'"
            >
              <span>知识库挂载</span>
              <span class="rail-count mono-num">
                {{ cloudSyncStore.boundKbIds.length }}
              </span>
            </button>
            <button
              type="button"
              :class="['rail-item', { active: activeTab === 'cloud-memory' }]"
              @click="activeTab = 'cloud-memory'"
            >
              <span>记忆库管理</span>
              <span class="rail-count mono-num">
                {{ cloudSyncStore.memoryTotal }}
              </span>
            </button>

            <div class="rail-group-label">运行底座</div>
            <button
              type="button"
              :class="['rail-item', { active: activeTab === 'tools' }]"
              @click="activeTab = 'tools'"
            >
              <span>内置工具</span>
              <span class="rail-count mono-num">{{ BUILTIN_RUNTIME_TOOLS.length }}</span>
            </button>
          </nav>
        </aside>

        <section class="eco-main">
          <button
            type="button"
            class="close-btn"
            title="关闭 (Esc)"
            @click="layoutStore.closeMcpModal()"
          >
            <X :size="15.5" :stroke-width="1.55" />
          </button>

          <div class="main-scroll">
            <div class="main-inner">
              <McpServerPanel
                v-if="activeTab === 'mcp'"
                @open-logs="handleJumpToLogs"
                @open-resources="handleJumpToResources"
              />

              <McpResourcesPromptsPanel
                v-else-if="activeTab === 'resources'"
                :initial-server-id="focusedServerId"
                @attach-resource="handleAttachResource"
                @apply-prompt="handleApplyMcpPrompt"
              />

              <McpLogsPanel
                v-else-if="activeTab === 'logs'"
                :initial-server-id="focusedServerId"
              />

              <WorkspaceSkillsPanel
                v-else-if="activeTab === 'skills'"
                @apply-builtin-skill="handleApplyBuiltinSkill"
                @apply-discovered-skill="handleApplyDiscoveredSkill"
              />

              <WorkspaceRulesPanel v-else-if="activeTab === 'rules'" />

              <HooksManagerPanel v-else-if="activeTab === 'hooks'" />

              <CloudKnowledgePanel
                v-else-if="activeTab === 'cloud-kb'"
                @attach-context="handleAttachCloudContext"
              />

              <CloudMemoryPanel v-else-if="activeTab === 'cloud-memory'" />

              <section v-else class="builtin-panel">
                <header class="section-header">
                  <h2 class="section-title">内置工具</h2>
                  <p class="section-subtitle">
                    本地独立运行引擎原生提供，受工作区路径边界与三级权限策略管控。
                  </p>
                </header>

                <div class="builtin-list">
                  <article
                    v-for="tool in BUILTIN_RUNTIME_TOOLS"
                    :key="tool.name"
                    class="builtin-row"
                  >
                    <div class="builtin-copy">
                      <div class="builtin-head">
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
          </div>
        </section>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { X } from 'lucide-vue-next'
import type {
  ContextMentionPayload,
  DiscoveredSkillSummary,
} from '../../../../../electron/ipc/protocol'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useEcosystemStore } from '@/stores/ecosystem'
import {
  BUILTIN_RUNTIME_TOOLS,
  BUILTIN_SLASH_SKILLS,
  type McpModalTab,
  type SlashSkillItem,
  useWorkbenchLayoutStore,
} from '@/stores/workbenchLayout'
import CloudKnowledgePanel from './CloudKnowledgePanel.vue'
import CloudMemoryPanel from './CloudMemoryPanel.vue'
import HooksManagerPanel from './HooksManagerPanel.vue'
import McpLogsPanel from './McpLogsPanel.vue'
import McpResourcesPromptsPanel from './McpResourcesPromptsPanel.vue'
import McpServerPanel from './McpServerPanel.vue'
import WorkspaceRulesPanel from './WorkspaceRulesPanel.vue'
import WorkspaceSkillsPanel from './WorkspaceSkillsPanel.vue'

const emit = defineEmits<{
  'apply-skill': [prompt: string]
  'attach-context': [mention: ContextMentionPayload]
}>()

const layoutStore = useWorkbenchLayoutStore()
const agentStore = useAgentTaskStore()
const ecosystemStore = useEcosystemStore()
const cloudSyncStore = useCloudSyncStore()

const activeTab = ref<McpModalTab>('mcp')
const focusedServerId = ref<string>('all')

const categoryLabel = (cat: 'readonly' | 'write' | 'terminal') => {
  if (cat === 'readonly') return '只读安全'
  if (cat === 'write') return '快照保护写入'
  return '人工审批终端'
}

const handleApplyBuiltinSkill = (skill: SlashSkillItem) => {
  if (skill.recommendedMode && !agentStore.isRunning) {
    agentStore.mode = skill.recommendedMode
  }
  emit('apply-skill', skill.template)
  layoutStore.closeMcpModal()
  message.success(`已载入技能 ${skill.command}`)
}

const handleApplyDiscoveredSkill = (skill: DiscoveredSkillSummary) => {
  if (skill.mode && !agentStore.isRunning) {
    agentStore.mode = skill.mode
  }
  emit('apply-skill', `/${skill.name} `)
  layoutStore.closeMcpModal()
  message.success(`已载入工程技能 /${skill.name}`)
}

const handleAttachResource = (mention: ContextMentionPayload) => {
  emit('attach-context', mention)
  layoutStore.closeMcpModal()
  message.success(`已将 MCP 资源 ${mention.label} 引用到当前对话`)
}

const handleAttachCloudContext = (mention: ContextMentionPayload) => {
  emit('attach-context', mention)
}

const handleApplyMcpPrompt = (promptText: string, promptName: string) => {
  emit('apply-skill', promptText)
  layoutStore.closeMcpModal()
  message.success(`已载入 MCP 提示词 ${promptName}`)
}

const handleJumpToLogs = (serverId: string) => {
  focusedServerId.value = serverId
  activeTab.value = 'logs'
}

const handleJumpToResources = (serverId: string) => {
  focusedServerId.value = serverId
  activeTab.value = 'resources'
}

const handleKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && layoutStore.mcpModalOpen) {
    layoutStore.closeMcpModal()
  }
}

watch(
  () => layoutStore.mcpModalOpen,
  (open) => {
    if (open) {
      activeTab.value = layoutStore.mcpModalInitialTab || 'mcp'
      void ecosystemStore.syncAll().catch(() => undefined)
      void cloudSyncStore.syncAll().catch(() => undefined)
    }
  },
)

onMounted(() => {
  window.addEventListener('keydown', handleKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown)
})
</script>

<style scoped>
.eco-overlay {
  position: fixed;
  inset: 0;
  z-index: 1200;
  background: var(--erj-modal-backdrop);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}

.eco-window {
  width: min(920px, 100%);
  height: min(680px, 88vh);
  border-radius: var(--erj-radius-lg);
  border: 1px solid var(--erj-border-strong);
  background: var(--erj-bg-canvas);
  box-shadow: var(--erj-shadow-modal);
  display: flex;
  overflow: hidden;
}

.eco-rail {
  width: 196px;
  flex-shrink: 0;
  background: var(--erj-bg-chrome);
  border-right: 1px solid var(--erj-border-subtle);
  display: flex;
  flex-direction: column;
  padding: 16px 0 12px;
  gap: 8px;
}

.rail-header {
  padding: 0 18px 6px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--erj-ink-subtle);
}

.rail-scroll {
  flex: 1;
  min-height: 0;
  width: 100%;
  overflow-y: auto;
  padding: 0 10px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.rail-item {
  min-height: 30px;
  padding: 4px 10px;
  border: none;
  border-radius: var(--erj-radius-sm);
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: calc(var(--erj-font-size, 14px) - 0.5px);
  display: flex;
  align-items: center;
  justify-content: space-between;
  cursor: pointer;
  transition: background-color 0.11s var(--erj-ease-fast), color 0.11s var(--erj-ease-fast);
}

.rail-item:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.rail-item.active {
  background: var(--erj-bg-active);
  color: var(--erj-ink-primary);
  font-weight: 550;
}

.rail-item.active .rail-count {
  color: var(--erj-ink-muted);
}

.rail-count {
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.rail-group-label {
  padding: 10px 10px 3px;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.03em;
  color: var(--erj-ink-subtle);
}

.rail-group-label:first-child {
  padding-top: 2px;
}

.rail-count.has-error {
  color: var(--erj-coral);
  font-weight: 600;
}

.rail-count.has-warn {
  color: var(--erj-amber-ink);
  font-weight: 600;
}

.eco-main {
  position: relative;
  flex: 1;
  min-width: 0;
  background: var(--erj-stage-bg);
  display: flex;
  flex-direction: column;
}

.close-btn {
  position: absolute;
  top: 22px;
  right: 16px;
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
  z-index: 5;
}

.close-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.main-scroll {
  flex: 1;
  min-height: 0;
  width: 100%;
  overflow-y: auto;
  padding: 24px 52px 36px 36px;
}

.main-inner {
  max-width: 640px;
  width: 100%;
  margin: 0 auto;
}

.builtin-panel {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding-bottom: 16px;
}

.section-header {
  display: flex;
  flex-direction: column;
  gap: 4px;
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

.builtin-head {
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
  font-weight: 450;
  color: var(--erj-ink-secondary);
}

.tool-desc {
  margin: 0;
  font-size: 12px;
  color: var(--erj-ink-muted);
  line-height: 1.5;
}

.cat-pill {
  font-size: 10.5px;
  font-weight: 500;
  padding: 2px 7px;
  border-radius: var(--erj-radius-xs);
  border: 1px solid var(--erj-border-default);
  background: transparent;
  color: var(--erj-ink-secondary);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
  flex-shrink: 0;
}

.cat-pill::before {
  content: '';
  width: 5px;
  height: 5px;
  border-radius: 50%;
  flex-shrink: 0;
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
</style>
