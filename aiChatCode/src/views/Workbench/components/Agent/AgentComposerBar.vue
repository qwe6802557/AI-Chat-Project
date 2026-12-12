<template>
  <div class="composer-wrap" :class="{ 'is-compact': compact }">
    <div class="composer-inner">
      <div v-if="slashMatches.length > 0" class="mention-popover">
        <button
          v-for="skill in slashMatches"
          :key="skill.command"
          type="button"
          class="slash-item"
          @click="selectSlashSkill(skill)"
        >
          <span class="slash-cmd mono-num">{{ skill.command }}</span>
          <span class="slash-title">{{ skill.title }}</span>
          <span class="slash-desc">{{ skill.description }}</span>
        </button>
      </div>

      <div v-else-if="mentionMatches.length > 0" class="mention-popover">
        <button
          v-for="file in mentionMatches"
          :key="file"
          type="button"
          class="mention-item mono-num"
          @click="selectMention(file)"
        >
          @{{ file }}
        </button>
      </div>

      <div v-if="mentionedFiles.length > 0" class="mentioned-strip">
        <span
          v-for="file in mentionedFiles"
          :key="file"
          class="mention-chip mono-num"
        >
          <span>@{{ file }}</span>
          <button type="button" class="chip-rm" @click="removeMention(file)">
            <X :size="11" :stroke-width="1.6" />
          </button>
        </span>
      </div>

      <div class="composer-box">
        <textarea
          ref="textareaRef"
          v-model="draft"
          class="composer-textarea"
          :placeholder="
            agentStore.isRunning
              ? '输入消息，运行中可即时 Steer 干预...'
              : '输入消息，@ 引用文件，/ 选择技能指令'
          "
          :rows="1"
          @keydown="handleKeydown"
        />

        <!-- 单行极简幽灵控制条（零嵌套边框，对齐 Antigravity 底部输入栏） -->
        <div class="composer-bar">
          <div class="bar-left">
            <a-dropdown :trigger="['click']" placement="topLeft">
              <button type="button" class="ghost-plus-btn" title="插入快捷技能或 @ 引用">
                <Plus :size="14" :stroke-width="1.6" />
              </button>
              <template #overlay>
                <a-menu>
                  <a-menu-item
                    v-for="skill in BUILTIN_SLASH_SKILLS"
                    :key="skill.command"
                    @click="selectSlashSkill(skill)"
                  >
                    <span class="mono-num">{{ skill.command }}</span> · {{ skill.title }}
                  </a-menu-item>
                </a-menu>
              </template>
            </a-dropdown>

            <!-- 独立执行模式选择器：Agent / Plan / Ask 单独展示与切换 -->
            <a-dropdown :trigger="['click']" placement="topLeft">
              <button
                type="button"
                :class="['ghost-mode-btn', `mode-${agentStore.mode}`]"
                :disabled="agentStore.isRunning"
                title="切换执行模式（Agent / Plan / Ask）"
              >
                <component
                  :is="activeModeOption.icon"
                  :size="12.5"
                  :stroke-width="1.6"
                  class="mode-icon"
                />
                <span class="mode-word">{{ activeModeOption.label }}</span>
                <ChevronDown :size="11" :stroke-width="1.6" class="caret" />
              </button>
              <template #overlay>
                <a-menu class="erj-composer-pop-menu">
                  <a-menu-item
                    v-for="item in MODE_OPTIONS"
                    :key="`mode-${item.value}`"
                    @click="agentStore.mode = item.value"
                  >
                    <div class="erj-pop-row">
                      <span class="erj-pop-main">
                        <component :is="item.icon" :size="13" :stroke-width="1.55" />
                        <span class="erj-pop-title">{{ item.label }}</span>
                        <span class="erj-pop-desc">{{ item.desc }}</span>
                      </span>
                      <Check
                        v-if="agentStore.mode === item.value"
                        :size="12.5"
                        :stroke-width="1.8"
                        class="erj-pop-check"
                      />
                    </div>
                  </a-menu-item>
                </a-menu>
              </template>
            </a-dropdown>

            <span class="bar-sep" aria-hidden="true" />

            <!-- 独立模型选择器：仅展示模型列表与 BYOK 入口，支持长列表滚动 -->
            <a-dropdown :trigger="['click']" placement="topLeft">
              <button
                type="button"
                class="ghost-model-btn"
                :disabled="agentStore.isRunning"
                title="切换对话模型或配置自有 API Key"
              >
                <span class="model-word">{{ activeModelLabel }}</span>
                <ChevronDown :size="11" :stroke-width="1.6" class="caret" />
              </button>
              <template #overlay>
                <a-menu class="erj-composer-pop-menu erj-model-scroll-menu">
                  <a-menu-item
                    v-for="m in modelOptions"
                    :key="m.value"
                    @click="selectCloudModel(m.value)"
                  >
                    <div class="erj-pop-row">
                      <span class="erj-pop-title">{{ m.label }}</span>
                      <Check
                        v-if="!layoutStore.isByokActive && agentStore.selectedModelId === m.value"
                        :size="12.5"
                        :stroke-width="1.8"
                        class="erj-pop-check"
                      />
                    </div>
                  </a-menu-item>
                  <a-menu-divider />
                  <a-menu-item key="byok-config" @click="appearanceStore.openSettings('models')">
                    <div class="erj-pop-row">
                      <span class="erj-pop-title">配置自有 API Key (BYOK)...</span>
                      <Check
                        v-if="layoutStore.isByokActive"
                        :size="12.5"
                        :stroke-width="1.8"
                        class="erj-pop-check"
                      />
                    </div>
                  </a-menu-item>
                </a-menu>
              </template>
            </a-dropdown>

            <ContextRingMeter
              :percent="agentStore.contextUsagePercent"
              :estimated-tokens="agentStore.estimatedContextTokens"
              :max-tokens="agentStore.maxContextWindow"
            />

            <span
              v-if="telemetryText && !compact"
              class="telemetry-inline mono-num"
              title="最近一轮 Token 与积分消耗"
            >
              {{ telemetryText }}
            </span>
          </div>

          <div class="bar-right">
            <button
              v-if="!compact"
              type="button"
              class="ghost-policy-btn"
              title="查看或调整本地 HITL 沙箱审批策略"
              @click="appearanceStore.openSettings('terminal')"
            >
              <Shield :size="12" :stroke-width="1.55" />
              <span>{{ sandboxLabel }}</span>
            </button>

            <template v-if="agentStore.isRunning">
              <button
                v-if="draft.trim()"
                type="button"
                class="steer-inline-btn"
                title="发送即时干预指令"
                @click="handleSteer"
              >
                <Zap :size="12.5" :stroke-width="1.7" />
                <span>Steer</span>
              </button>
              <button
                type="button"
                class="circle-stop-btn"
                title="停止当前任务"
                @click="agentStore.stopTask()"
              >
                <Square :size="11" :stroke-width="2" />
              </button>
            </template>

            <button
              v-else
              type="button"
              class="circle-send-btn"
              :disabled="!draft.trim()"
              title="发送编码任务 (Enter)"
              @click="handleSend"
            >
              <ArrowRight :size="14" :stroke-width="2" />
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import {
  ArrowRight,
  Check,
  ChevronDown,
  Code2,
  Compass,
  MessageSquare,
  Plus,
  Shield,
  Square,
  X,
  Zap,
} from 'lucide-vue-next'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAppearanceStore } from '@/stores/appearance'
import { useAuthStore } from '@/stores/auth'
import {
  BUILTIN_SLASH_SKILLS,
  type SlashSkillItem,
  useWorkbenchLayoutStore,
} from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'
import ContextRingMeter from './ContextRingMeter.vue'

withDefaults(
  defineProps<{
    compact?: boolean
  }>(),
  {
    compact: false,
  },
)

const authStore = useAuthStore()
const appearanceStore = useAppearanceStore()
const agentStore = useAgentTaskStore()
const workspaceStore = useWorkspaceStore()
const layoutStore = useWorkbenchLayoutStore()

const textareaRef = ref<HTMLTextAreaElement | null>(null)
const draft = ref('')
const mentionedFiles = ref<string[]>([])

watch(
  () => agentStore.activeSessionId,
  () => {
    draft.value = ''
    mentionedFiles.value = []
  },
)

const applyStarterPrompt = (prompt: string) => {
  draft.value = prompt
  textareaRef.value?.focus()
}

defineExpose({
  applyStarterPrompt,
})

const MODE_OPTIONS: Array<{
  value: 'agent' | 'plan' | 'ask'
  label: string
  desc: string
  icon: typeof Code2
}> = [
  { value: 'agent', label: 'Agent', desc: '自主读写与终端验证', icon: Code2 },
  { value: 'plan', label: 'Plan', desc: '只读架构规划方案', icon: Compass },
  { value: 'ask', label: 'Ask', desc: '只读代码检索问答', icon: MessageSquare },
]

const activeModeOption = computed(
  () => MODE_OPTIONS.find((item) => item.value === agentStore.mode) || MODE_OPTIONS[0],
)

const modelOptions = computed(() =>
  agentStore.models.map((m) => ({
    label: m.plazaMeta?.shortName || m.modelName || m.modelId,
    value: m.modelId,
  })),
)

const activeModelLabel = computed(() => {
  if (layoutStore.isByokActive) {
    return `${layoutStore.byokConfig.modelId} (BYOK)`
  }
  const hit = modelOptions.value.find((m) => m.value === agentStore.selectedModelId)
  return hit?.label || '选择模型'
})

const sandboxLabel = computed(() => {
  if (agentStore.requireEditApproval) return '严格审批'
  if (agentStore.trustReadonlyCommands) return '只读免批'
  return '受控审批'
})

const telemetryText = computed(() => {
  const t = agentStore.latestTurnTelemetry
  if (!t.totalTokens && t.credits === null) return ''
  const tokStr =
    t.totalTokens >= 1000
      ? `${(t.totalTokens / 1000).toFixed(1)}k tok`
      : `${t.totalTokens} tok`
  if (t.isByok) return `${tokStr} · BYOK`
  if (t.credits !== null) return `${tokStr} · ${t.credits} 积分`
  return tokStr
})

const activeSlashQuery = computed(() => {
  const trimmed = draft.value.trimStart()
  if (!trimmed.startsWith('/') || trimmed.includes(' ')) return null
  return trimmed.toLowerCase()
})

const slashMatches = computed(() => {
  if (activeSlashQuery.value === null) return []
  return BUILTIN_SLASH_SKILLS.filter(
    (s) =>
      s.command.toLowerCase().includes(activeSlashQuery.value!) ||
      s.title.toLowerCase().includes(activeSlashQuery.value!),
  )
})

const activeMentionQuery = computed(() => {
  const match = draft.value.match(/@([^\s@]*)$/)
  return match ? match[1] : null
})

const mentionMatches = computed(() => {
  if (activeMentionQuery.value === null) return []
  const q = activeMentionQuery.value.toLowerCase()
  return workspaceStore.flattenedFiles
    .filter((f) => !mentionedFiles.value.includes(f) && f.toLowerCase().includes(q))
    .slice(0, 6)
})

const selectCloudModel = (modelId: string) => {
  if (layoutStore.byokConfig.enabled) {
    layoutStore.updateByokConfig({ enabled: false })
  }
  agentStore.selectedModelId = modelId
}

const selectSlashSkill = (skill: SlashSkillItem) => {
  if (skill.recommendedMode && !agentStore.isRunning) {
    agentStore.mode = skill.recommendedMode
  }
  draft.value = skill.template
  textareaRef.value?.focus()
}

const selectMention = (file: string) => {
  mentionedFiles.value.push(file)
  draft.value = draft.value.replace(/@[^\s@]*$/, '')
}

const removeMention = (file: string) => {
  mentionedFiles.value = mentionedFiles.value.filter((f) => f !== file)
}

const handleSend = async () => {
  const text = draft.value.trim()
  if (!text) return
  if (authStore.isUiPreviewMode) {
    message.info('当前为离线 UI 预览沙盒，登录后或配置 BYOK 即可在桌面端执行真实编码任务')
    return
  }
  const files = [...mentionedFiles.value]
  draft.value = ''
  mentionedFiles.value = []
  try {
    await agentStore.startTask(text, files)
  } catch (err) {
    draft.value = text
    mentionedFiles.value = files
    message.error(err instanceof Error ? err.message : '启动编码任务失败')
  }
}

const handleSteer = async () => {
  const text = draft.value.trim()
  if (!text) return
  draft.value = ''
  try {
    await agentStore.steerTask(text)
    message.success('已发送即时干预指令，将在下一步骤生效')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '发送干预指令失败')
  }
}

const handleKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    if (agentStore.isRunning) {
      if (draft.value.trim()) void handleSteer()
    } else {
      void handleSend()
    }
  }
}
</script>

<style scoped>
.composer-wrap {
  padding: 4px 24px 10px;
  flex-shrink: 0;
}

.composer-wrap.is-compact {
  padding: 4px 12px 10px;
}

.composer-inner {
  position: relative;
  max-width: 680px;
  margin: 0 auto;
  width: 100%;
}

.composer-wrap.is-compact .composer-inner {
  max-width: none;
}

.mention-popover {
  position: absolute;
  left: 0;
  right: 0;
  bottom: calc(100% + 6px);
  padding: 5px;
  border-radius: 10px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  box-shadow: var(--erj-shadow-floating);
  display: flex;
  flex-direction: column;
  gap: 2px;
  z-index: 30;
}

.mention-item,
.slash-item {
  border: none;
  background: transparent;
  padding: 6px 9px;
  border-radius: 7px;
  text-align: left;
  font-size: 11.5px;
  color: var(--erj-ink-secondary);
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 8px;
}

.mention-item:hover,
.slash-item:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.slash-cmd {
  font-weight: 600;
  color: var(--erj-accent);
  min-width: 92px;
}

.slash-title {
  font-weight: 500;
  color: var(--erj-ink-primary);
  white-space: nowrap;
}

.slash-desc {
  color: var(--erj-ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mentioned-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 6px;
}

.mention-chip {
  height: 22px;
  padding: 0 7px;
  border-radius: 6px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-secondary);
  font-size: 11px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.chip-rm {
  border: none;
  background: transparent;
  color: inherit;
  padding: 0;
  cursor: pointer;
  display: inline-flex;
}

.composer-box {
  border-radius: 15px;
  border: 1px solid var(--erj-border);
  background: var(--erj-bento-card-bg);
  padding: 10px 13px 7px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  transition: border-color 0.16s ease;
}

.composer-box:focus-within {
  border-color: var(--erj-border-strong);
}

.composer-textarea {
  width: 100%;
  min-height: 28px;
  border: none;
  background: transparent;
  resize: none;
  outline: none;
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size, 14px);
  line-height: 1.55;
  color: var(--erj-ink-primary);
}

.composer-textarea::placeholder {
  color: var(--erj-ink-subtle);
}

.composer-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: nowrap;
  min-height: 28px;
}

.bar-left,
.bar-right {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.bar-right {
  flex-shrink: 0;
  gap: 8px;
}

.ghost-plus-btn {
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
  flex-shrink: 0;
}

.ghost-plus-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.ghost-mode-btn,
.ghost-model-btn {
  height: 24px;
  padding: 0 7px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  min-width: 0;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.ghost-mode-btn {
  flex-shrink: 0;
  background: var(--erj-surface-subtle);
}

.ghost-model-btn {
  max-width: 196px;
}

.ghost-mode-btn:hover:not(:disabled),
.ghost-model-btn:hover:not(:disabled) {
  background: var(--erj-pill-active);
  color: var(--erj-ink-primary);
}

.ghost-mode-btn:disabled,
.ghost-model-btn:disabled {
  opacity: 0.7;
  cursor: default;
}

.mode-icon {
  color: var(--erj-ink-muted);
  flex-shrink: 0;
}

.mode-agent .mode-icon {
  color: var(--erj-accent);
}

.mode-plan .mode-icon {
  color: var(--erj-amber);
}

.mode-ask .mode-icon {
  color: var(--erj-mint);
}

.bar-sep {
  width: 1px;
  height: 12px;
  background: var(--erj-border);
  flex-shrink: 0;
}

.mode-word {
  color: var(--erj-ink-primary);
  font-weight: 500;
  flex-shrink: 0;
}

.model-word {
  color: var(--erj-ink-secondary);
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ghost-model-btn:hover .model-word {
  color: var(--erj-ink-primary);
}

.caret {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.telemetry-inline {
  font-size: 11px;
  color: var(--erj-ink-muted);
  white-space: nowrap;
}

.ghost-policy-btn {
  height: 24px;
  padding: 0 7px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 11.5px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  white-space: nowrap;
}

.ghost-policy-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.steer-inline-btn {
  height: 24px;
  padding: 0 9px;
  border: none;
  border-radius: 9999px;
  background: var(--erj-accent-soft);
  color: var(--erj-accent);
  font-size: 11px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
}

.circle-send-btn {
  width: 26px;
  height: 26px;
  border: none;
  border-radius: 9999px;
  background: var(--erj-accent);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: opacity 0.14s ease, transform 0.14s var(--erj-ease-spring);
}

.circle-send-btn:hover:not(:disabled) {
  background: var(--erj-accent-hover);
}

.circle-send-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.circle-stop-btn {
  width: 26px;
  height: 26px;
  border: 1px solid var(--erj-border-strong);
  border-radius: 9999px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
}

.circle-stop-btn:hover {
  border-color: var(--erj-coral-border);
  background: var(--erj-coral-soft);
  color: var(--erj-coral);
}
</style>

<style>
.erj-composer-pop-menu {
  min-width: 184px;
}

.erj-model-scroll-menu {
  max-height: 280px;
  overflow-y: auto;
}

.erj-pop-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  min-width: 0;
}

.erj-pop-main {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.erj-pop-title {
  font-weight: 500;
  white-space: nowrap;
}

.erj-pop-desc {
  font-size: 11px;
  opacity: 0.65;
  white-space: nowrap;
}

.erj-pop-check {
  color: var(--erj-accent);
  flex-shrink: 0;
}
</style>
