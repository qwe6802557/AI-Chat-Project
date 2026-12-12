<template>
  <Teleport to="body">
    <div
      v-if="layoutStore.mcpModalOpen"
      class="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="MCP 与工程技能中心"
      @click.self="layoutStore.closeMcpModal()"
    >
      <div class="mcp-dialog">
        <header class="dialog-head">
          <div class="head-copy">
            <h2 class="dialog-title">MCP 与技能中心</h2>
            <p class="dialog-sub">
              管理本地 Runtime 内置编码工具、快捷工程技能指令与自定义 MCP 服务登记。
            </p>
          </div>
          <button
            type="button"
            class="close-btn"
            title="关闭"
            @click="layoutStore.closeMcpModal()"
          >
            <X :size="15" :stroke-width="1.7" />
          </button>
        </header>

        <div class="dialog-tabs">
          <button
            type="button"
            :class="['tab-pill', { active: activeTab === 'tools' }]"
            @click="activeTab = 'tools'"
          >
            内置工具 ({{ BUILTIN_RUNTIME_TOOLS.length }})
          </button>
          <button
            type="button"
            :class="['tab-pill', { active: activeTab === 'skills' }]"
            @click="activeTab = 'skills'"
          >
            快捷技能 ({{ BUILTIN_SLASH_SKILLS.length }})
          </button>
          <button
            type="button"
            :class="['tab-pill', { active: activeTab === 'mcp' }]"
            @click="activeTab = 'mcp'"
          >
            MCP 服务登记 ({{ layoutStore.mcpServers.length }})
          </button>
        </div>

        <div class="dialog-body">
          <!-- 内置 7 大本地 Runtime 工具 -->
          <div v-if="activeTab === 'tools'" class="card-grid">
            <article
              v-for="tool in BUILTIN_RUNTIME_TOOLS"
              :key="tool.name"
              class="item-card"
            >
              <div class="card-top">
                <span class="tool-name mono-num">{{ tool.name }}</span>
                <span :class="['cat-pill', `cat-${tool.category}`]">
                  {{ categoryLabel(tool.category) }}
                </span>
              </div>
              <div class="card-title">{{ tool.title }}</div>
              <p class="card-desc">{{ tool.description }}</p>
            </article>
          </div>

          <!-- 快捷工程技能（可一键注入指挥舱） -->
          <div v-else-if="activeTab === 'skills'" class="skills-list">
            <article
              v-for="skill in BUILTIN_SLASH_SKILLS"
              :key="skill.command"
              class="skill-row"
            >
              <div class="skill-copy">
                <div class="skill-head">
                  <span class="skill-cmd mono-num">{{ skill.command }}</span>
                  <span class="skill-name">{{ skill.title }}</span>
                  <span v-if="skill.recommendedMode" class="mode-tag">
                    {{ skill.recommendedMode.toUpperCase() }}
                  </span>
                </div>
                <p class="card-desc">{{ skill.description }}</p>
              </div>
              <button
                type="button"
                class="apply-skill-btn"
                @click="handleApplySkill(skill)"
              >
                载入指令舱
              </button>
            </article>
          </div>

          <!-- 自定义 MCP 服务登记 -->
          <div v-else class="mcp-pane">
            <form class="mcp-add-form" @submit.prevent="handleAddServer">
              <input
                v-model="newName"
                type="text"
                class="mcp-input"
                placeholder="服务名称，如 context7 / postgres-readonly"
                required
              />
              <select v-model="newTransport" class="mcp-select">
                <option value="stdio">stdio 命令</option>
                <option value="sse">SSE 地址</option>
              </select>
              <input
                v-model="newEndpoint"
                type="text"
                class="mcp-input mono-num"
                placeholder="命令或 URL，如 npx -y @upstash/context7-mcp"
                required
              />
              <button type="submit" class="add-btn">
                <Plus :size="13" :stroke-width="1.8" />
                <span>登记</span>
              </button>
            </form>

            <div v-if="layoutStore.mcpServers.length > 0" class="mcp-list">
              <div
                v-for="srv in layoutStore.mcpServers"
                :key="srv.id"
                class="mcp-row"
              >
                <div class="mcp-meta">
                  <div class="mcp-name-line">
                    <span class="mcp-name">{{ srv.name }}</span>
                    <span class="transport-badge mono-num">{{ srv.transport }}</span>
                    <span :class="['state-badge', { enabled: srv.enabled }]">
                      {{ srv.enabled ? '已启用配置' : '已停用' }}
                    </span>
                  </div>
                  <div class="mcp-endpoint mono-num">{{ srv.endpoint }}</div>
                </div>
                <div class="mcp-actions">
                  <button
                    type="button"
                    class="mini-btn"
                    @click="layoutStore.toggleMcpServer(srv.id)"
                  >
                    {{ srv.enabled ? '停用' : '启用' }}
                  </button>
                  <button
                    type="button"
                    class="mini-btn danger"
                    @click="layoutStore.removeMcpServer(srv.id)"
                  >
                    移除
                  </button>
                </div>
              </div>
            </div>

            <div v-else class="empty-mcp">
              尚未登记自定义 MCP Server。配置将持久化保存在本地，供后续扩展接入。
            </div>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { message } from 'ant-design-vue'
import { Plus, X } from 'lucide-vue-next'
import { useAgentTaskStore } from '@/stores/agentTask'
import {
  BUILTIN_RUNTIME_TOOLS,
  BUILTIN_SLASH_SKILLS,
  type SlashSkillItem,
  useWorkbenchLayoutStore,
} from '@/stores/workbenchLayout'

const emit = defineEmits<{
  'apply-skill': [prompt: string]
}>()

const layoutStore = useWorkbenchLayoutStore()
const agentStore = useAgentTaskStore()

const activeTab = ref<'tools' | 'skills' | 'mcp'>('tools')
const newName = ref('')
const newTransport = ref<'stdio' | 'sse'>('stdio')
const newEndpoint = ref('')

const categoryLabel = (cat: 'readonly' | 'write' | 'terminal') => {
  if (cat === 'readonly') return '只读安全'
  if (cat === 'write') return 'Checkpoint 写入'
  return 'HITL 审批终端'
}

const handleApplySkill = (skill: SlashSkillItem) => {
  if (skill.recommendedMode && !agentStore.isRunning) {
    agentStore.mode = skill.recommendedMode
  }
  emit('apply-skill', skill.template)
  layoutStore.closeMcpModal()
  message.success(`已载入技能 ${skill.command}`)
}

const handleAddServer = () => {
  if (!newName.value.trim() || !newEndpoint.value.trim()) return
  layoutStore.addMcpServer({
    name: newName.value.trim(),
    transport: newTransport.value,
    endpoint: newEndpoint.value.trim(),
    enabled: true,
  })
  newName.value = ''
  newEndpoint.value = ''
  message.success('已登记本地 MCP 服务配置')
}
</script>

<style scoped>
.modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 1050;
  background: var(--erj-modal-backdrop);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 28px;
}

.mcp-dialog {
  width: min(760px, 100%);
  max-height: min(620px, 84vh);
  border-radius: 16px;
  border: 1px solid var(--erj-border);
  background: var(--erj-stage-bg);
  box-shadow: var(--erj-shadow-modal);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.dialog-head {
  padding: 18px 20px 12px;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
}

.dialog-title {
  margin: 0 0 4px;
  font-family: var(--erj-font-display);
  font-size: 18px;
  font-weight: 700;
  color: var(--erj-ink-primary);
}

.dialog-sub {
  margin: 0;
  font-size: 12.5px;
  color: var(--erj-ink-muted);
}

.close-btn {
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.close-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.dialog-tabs {
  padding: 0 20px 12px;
  border-bottom: 1px solid var(--erj-border-hairline);
  display: flex;
  gap: 6px;
}

.tab-pill {
  height: 28px;
  padding: 0 12px;
  border-radius: 9999px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-muted);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.tab-pill.active {
  background: var(--erj-accent-soft);
  border-color: var(--erj-accent-border);
  color: var(--erj-accent);
}

.dialog-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 20px 20px;
}

.card-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.item-card {
  padding: 12px 13px;
  border-radius: 12px;
  border: 1px solid var(--erj-border);
  background: var(--erj-bento-card-bg);
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.tool-name {
  font-size: 12px;
  font-weight: 700;
  color: var(--erj-accent);
}

.cat-pill {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: 9999px;
}

.cat-readonly {
  background: var(--erj-mint-soft);
  color: var(--erj-mint-ink);
}

.cat-write {
  background: var(--erj-accent-soft);
  color: var(--erj-accent);
}

.cat-terminal {
  background: var(--erj-amber-soft);
  color: var(--erj-amber);
}

.card-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.card-desc {
  margin: 0;
  font-size: 11.5px;
  color: var(--erj-ink-muted);
  line-height: 1.5;
}

.skills-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.skill-row {
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid var(--erj-border);
  background: var(--erj-bento-card-bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.skill-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}

.skill-cmd {
  font-size: 12px;
  font-weight: 700;
  color: var(--erj-accent);
}

.skill-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.mode-tag {
  font-size: 9.5px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 9999px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-muted);
}

.apply-skill-btn {
  height: 28px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid var(--erj-accent-border);
  background: var(--erj-accent-soft);
  color: var(--erj-accent);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.apply-skill-btn:hover {
  background: var(--erj-accent);
  color: #ffffff;
}

.mcp-pane {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.mcp-add-form {
  display: grid;
  grid-template-columns: 160px 104px 1fr auto;
  gap: 8px;
}

.mcp-input,
.mcp-select {
  height: 34px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-code);
  color: var(--erj-ink-primary);
  font-size: 12px;
  outline: none;
}

.add-btn {
  height: 34px;
  padding: 0 12px;
  border: none;
  border-radius: 8px;
  background: var(--erj-accent);
  color: #ffffff;
  font-size: 12px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
}

.mcp-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.mcp-row {
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--erj-border);
  background: var(--erj-bento-card-bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.mcp-name-line {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 3px;
}

.mcp-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.transport-badge,
.state-badge {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 9999px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-muted);
}

.state-badge.enabled {
  background: var(--erj-mint-soft);
  color: var(--erj-mint-ink);
}

.mcp-endpoint {
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.mcp-actions {
  display: flex;
  gap: 6px;
}

.mini-btn {
  height: 26px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);
  font-size: 11.5px;
  cursor: pointer;
}

.mini-btn.danger {
  color: var(--erj-coral);
  border-color: var(--erj-coral-border);
}

.empty-mcp {
  padding: 28px 16px;
  text-align: center;
  font-size: 12px;
  color: var(--erj-ink-subtle);
  border: 1px dashed var(--erj-border);
  border-radius: 12px;
}
</style>
