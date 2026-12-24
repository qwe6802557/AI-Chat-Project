<template>
  <div class="composer-wrap" :class="{ 'is-compact': compact }">
    <div class="composer-inner">
      <div
        v-if="plusMenuOpen"
        ref="plusPopoverRef"
        class="mention-popover plus-popover"
        role="menu"
        aria-label="快捷技能指令与上下文引用"
      >
        <template v-if="discoveredSlashOptions.length > 0">
          <button
            v-for="skill in discoveredSlashOptions"
            :key="`ws:${skill.command}`"
            type="button"
            :class="['match-row', 'plus-item', { active: plusActiveKey === `ws:${skill.command}` }]"
            role="menuitem"
            :title="`${skill.command} — ${skill.description}`"
            @mouseenter="plusActiveKey = `ws:${skill.command}`"
            @mousedown.prevent="selectPlusSkill(skill)"
          >
            <component
              :is="resolveSlashIcon(skill)"
              :size="15"
              :stroke-width="1.6"
              class="match-icon"
            />
            <span class="match-name">{{ formatSlashName(skill.command) }}</span>
            <span class="match-desc">{{ skill.description }}</span>
          </button>
          <div class="plus-popover-divider" role="separator" />
        </template>

        <button
          v-for="skill in builtinSlashOptions"
          :key="`builtin:${skill.command}`"
          type="button"
          :class="['match-row', 'plus-item', { active: plusActiveKey === `builtin:${skill.command}` }]"
          role="menuitem"
          :title="`${skill.command} — ${skill.description}`"
          @mouseenter="plusActiveKey = `builtin:${skill.command}`"
          @mousedown.prevent="selectPlusSkill(skill)"
        >
          <component
            :is="resolveSlashIcon(skill)"
            :size="15"
            :stroke-width="1.6"
            class="match-icon"
          />
          <span class="match-name">{{ formatSlashName(skill.command) }}</span>
          <span class="match-desc">{{ skill.description }}</span>
        </button>

        <div class="plus-popover-divider" role="separator" />

        <button
          type="button"
          :class="['match-row', 'plus-item', { active: plusActiveKey === 'action:image' }]"
          role="menuitem"
          title="选择表格、文档、文本、代码或截图（支持混合多选、拖拽与 Ctrl+V 粘贴）"
          @mouseenter="plusActiveKey = 'action:image'"
          @mousedown.prevent="selectPlusImage()"
        >
          <Paperclip :size="15" :stroke-width="1.6" class="match-icon" />
          <span class="match-name">添加文件或图片</span>
          <span class="match-desc">支持 xlsx/csv/pdf/docx/pptx/txt/代码 与图片（支持拖拽、粘贴）</span>
        </button>

        <button
          type="button"
          :class="['match-row', 'plus-item', { active: plusActiveKey === 'action:mention' }]"
          role="menuitem"
          title="插入 @ 引用文件、目录、符号、Diff 或终端"
          @mouseenter="plusActiveKey = 'action:mention'"
          @mousedown.prevent="selectPlusMention()"
        >
          <AtSign :size="15" :stroke-width="1.6" class="match-icon" />
          <span class="match-name">引用上下文</span>
          <span class="match-desc">插入 @ 附加文件、目录、符号、Diff 或终端</span>
        </button>
      </div>

      <div
        v-else-if="visibleSlashMatches.length > 0"
        ref="popoverRef"
        class="mention-popover"
        role="listbox"
        aria-label="技能与斜杠指令匹配"
      >
        <button
          v-for="(skill, idx) in visibleSlashMatches"
          :key="`${skill.source}:${skill.command}`"
          type="button"
          :class="['match-row', 'slash-item', { active: idx === activePopoverIndex }]"
          role="option"
          :aria-selected="idx === activePopoverIndex"
          :title="`${skill.command} — ${skill.description}`"
          @mouseenter="activePopoverIndex = idx"
          @mousedown.prevent="selectSlashSkill(skill)"
        >
          <component
            :is="resolveSlashIcon(skill)"
            :size="15"
            :stroke-width="1.6"
            class="match-icon"
          />
          <span :class="['match-name', { 'is-prefix-hit': isSlashPrefixMatch(skill) }]">
            {{ formatSlashName(skill.command) }}
          </span>
          <span class="match-desc">{{ skill.description }}</span>
        </button>
      </div>

      <div
        v-else-if="visibleMentionOptions.length > 0"
        ref="popoverRef"
        class="mention-popover"
        role="listbox"
        aria-label="上下文引用匹配"
      >
        <button
          v-for="(item, idx) in visibleMentionOptions"
          :key="`${item.kind}:${item.value}`"
          type="button"
          :class="['match-row', 'mention-item', { active: idx === activePopoverIndex }]"
          role="option"
          :aria-selected="idx === activePopoverIndex"
          :title="`${item.label}${item.hint ? ` — ${item.hint}` : ''}`"
          @mouseenter="activePopoverIndex = idx"
          @mousedown.prevent="selectMentionOption(item)"
        >
          <component
            :is="resolveMentionIcon(item)"
            :size="15"
            :stroke-width="1.6"
            class="match-icon"
          />
          <span class="match-name">{{ formatMentionName(item) }}</span>
          <span v-if="formatMentionDesc(item)" class="match-desc">
            {{ formatMentionDesc(item) }}
          </span>
        </button>
      </div>

      <div v-if="contextMentions.length > 0" class="mentioned-strip">
        <span
          v-for="item in contextMentions"
          :key="`${item.kind}:${item.value}`"
          class="mention-chip mono-num"
        >
          <span>{{ item.label }}</span>
          <button
            type="button"
            class="chip-rm"
            @click="removeMention(item.kind, item.value)"
          >
            <X :size="11" :stroke-width="1.6" />
          </button>
        </span>
      </div>

      <input
        ref="fileInputRef"
        type="file"
        :accept="UNIVERSAL_FILE_ACCEPT"
        multiple
        class="hidden-file-input"
        tabindex="-1"
        aria-hidden="true"
        @change="handleFileInputChange"
      />

      <div
        ref="composerShellRef"
        :class="[
          'composer-shell',
          {
            'is-new-session': isNewSession,
            'is-drag-over': isDragOver,
            'is-compact': compact,
            'is-tight': isTightBar,
            'is-ultra-tight': isUltraTightBar,
          },
        ]"
        @dragenter="handleDragEnter"
        @dragover="handleDragOver"
        @dragleave="handleDragLeave"
        @drop="handleDrop"
      >
        <NewSessionContextBar v-if="isNewSession" />

        <div
          v-if="isVisionBlocked"
          class="vision-gate-banner"
          role="alert"
        >
          <AlertTriangle :size="14" :stroke-width="1.8" class="vision-gate-icon" />
          <span class="vision-gate-text">
            当前模型「{{ activeModelLabel }}」不支持视觉输入，需切换视觉模型后发送图片
          </span>
          <button
            v-if="recommendedVisionLabel"
            type="button"
            class="vision-switch-btn"
            @click="handleSwitchToVisionModel"
          >
            切换至 {{ recommendedVisionLabel }}
          </button>
          <button
            v-else
            type="button"
            class="vision-switch-btn"
            @click="appearanceStore.openSettings('models')"
          >
            配置视觉模型
          </button>
        </div>

        <div v-if="isDragOver" class="drop-overlay" aria-hidden="true">
          <Paperclip :size="18" :stroke-width="1.7" />
          <span>松开即可添加文件或图片（表格 / PDF / Word / PPT / 文本 / 代码 / 截图）</span>
        </div>

        <div class="composer-box">
          <ImageAttachmentStrip
            v-if="draftImages.length > 0"
            :images="draftImages"
            @remove="removeDraftImage"
            @preview="openComposerLightbox"
          />

          <FileAttachmentStrip
            v-if="draftFiles.length > 0"
            :files="draftFiles"
            @remove="removeDraftFile"
            @preview="openDraftFilePreview"
          />

          <textarea
            ref="textareaRef"
            v-model="draft"
            class="composer-textarea"
            :placeholder="composerPlaceholder"
            :rows="1"
            @input="syncCaretPosition"
            @click="syncCaretPosition"
            @keyup="syncCaretPosition"
            @select="syncCaretPosition"
            @focus="syncCaretPosition"
            @keydown="handleKeydown"
            @paste="handlePaste"
          />

        <!-- 单行极简幽灵控制条（零嵌套边框，对齐 Antigravity 底部输入栏） -->
        <div class="composer-bar">
          <div class="bar-left">
            <button
              ref="plusBtnRef"
              type="button"
              :class="['ghost-plus-btn', { 'is-open': plusMenuOpen }]"
              title="插入快捷技能指令或上下文引用"
              aria-haspopup="menu"
              :aria-expanded="plusMenuOpen"
              @click="togglePlusMenu"
            >
              <Plus :size="14" :stroke-width="1.6" />
            </button>

            <!-- 独立执行模式选择器：统一光学双行浮层 -->
            <ErjPopover
              v-model:open="modeMenuOpen"
              placement="top-start"
              :min-width="268"
              :max-width="296"
              :disabled="agentStore.isRunning"
              plain
            >
              <template #trigger>
                <button
                  type="button"
                  :class="['ghost-mode-btn', `mode-${agentStore.mode}`, { 'is-open': modeMenuOpen }]"
                  :disabled="agentStore.isRunning"
                  title="切换执行模式（Agent / Plan / Ask）"
                >
                  <component
                    :is="activeModeOption.icon"
                    :size="12.5"
                    :stroke-width="1.5"
                    class="mode-icon"
                  />
                  <span v-if="!isUltraTightBar" class="mode-word">{{ activeModeOption.label }}</span>
                  <ChevronDown :size="11" :stroke-width="1.5" class="caret" />
                </button>
              </template>
              <div class="erj-stacked-menu is-mode-menu" role="menu" aria-label="执行模式">
                <div class="erj-sm-head">执行模式</div>
                <div class="erj-sm-list">
                  <button
                    v-for="item in MODE_OPTIONS"
                    :key="`mode-${item.value}`"
                    type="button"
                    :class="['erj-sm-item', { active: agentStore.mode === item.value }]"
                    role="menuitemradio"
                    :aria-checked="agentStore.mode === item.value"
                    @click="selectModeOption(item.value)"
                  >
                    <component
                      :is="item.icon"
                      :size="15"
                      :stroke-width="1.5"
                      class="erj-sm-icon"
                    />
                    <span class="erj-sm-copy">
                      <span class="erj-sm-title">{{ item.label }}</span>
                      <span class="erj-sm-desc">{{ item.desc }}</span>
                    </span>
                    <Check
                      v-if="agentStore.mode === item.value"
                      :size="14"
                      :stroke-width="1.5"
                      class="erj-sm-check"
                    />
                  </button>
                </div>
              </div>
            </ErjPopover>

            <span class="bar-sep" aria-hidden="true" />

            <!-- 独立模型选择器：支持长列表滚动与双模型标识 -->
            <ErjPopover
              placement="top-start"
              :min-width="216"
              :max-width="288"
              :max-height="300"
              :disabled="agentStore.isRunning"
              shrinkable
            >
              <template #trigger>
                <button
                  type="button"
                  class="ghost-model-btn"
                  :disabled="agentStore.isRunning"
                  title="切换对话模型或配置自有 API Key"
                >
                  <span class="model-word">{{ activeModelLabel }}</span>
                  <ChevronDown :size="11" :stroke-width="1.5" class="caret" />
                </button>
              </template>
              <template v-if="layoutStore.dualModelConfig.enabled && !layoutStore.isByokActive">
                <button
                  type="button"
                  class="erj-pop-item"
                  role="menuitem"
                  @click="appearanceStore.openSettings('models')"
                >
                  <span class="erj-pop-desc">
                    双模型联动 · 当前编辑{{ agentStore.mode === 'plan' ? '规划模型' : '执行模型' }}
                  </span>
                </button>
                <div class="erj-pop-divider" />
              </template>
              <button
                v-for="m in modelOptions"
                :key="m.value"
                type="button"
                :class="[
                  'erj-pop-item',
                  { 'is-active': !layoutStore.isByokActive && agentStore.effectiveModelId === m.value },
                ]"
                role="menuitem"
                @click="selectCloudModel(m.value)"
              >
                <span class="erj-pop-row erj-pop-row-full">
                  <span class="erj-pop-title">{{ m.label }}</span>
                  <span class="erj-pop-meta-right">
                    <Eye
                      v-if="m.supportsVision"
                      :size="12.5"
                      :stroke-width="1.5"
                      class="erj-pop-vision"
                      title="支持图像视觉输入"
                    />
                    <span
                      v-if="dualRoleHint(m.value)"
                      class="erj-pop-desc mono-num"
                    >
                      {{ dualRoleHint(m.value) }}
                    </span>
                    <Check
                      v-if="!layoutStore.isByokActive && agentStore.effectiveModelId === m.value"
                      :size="13"
                      :stroke-width="1.5"
                      class="erj-pop-check"
                    />
                  </span>
                </span>
              </button>
              <div class="erj-pop-divider" />
              <button
                type="button"
                class="erj-pop-item"
                role="menuitem"
                @click="appearanceStore.openSettings('models')"
              >
                <span class="erj-pop-row erj-pop-row-full">
                  <span class="erj-pop-title">配置双模型编排 / 自有 Key...</span>
                  <Check
                    v-if="layoutStore.isByokActive"
                    :size="13"
                    :stroke-width="1.5"
                    class="erj-pop-check"
                  />
                </span>
              </button>
            </ErjPopover>

            <ContextRingMeter
              :percent="effectiveContextPercent"
              :estimated-tokens="effectiveContextTokens"
              :instructions-tokens="agentStore.contextBreakdown.instructionsTokens"
              :conversation-tokens="agentStore.contextBreakdown.conversationTokens + draftFilesEstimatedTokens"
              :max-tokens="agentStore.contextBreakdown.maxTokens"
              :can-compact="agentStore.messages.length > 2 && !agentStore.isRunning"
              @compact="handleCompactSession"
            />

            <button
              v-if="telemetryText && !isTightBar"
              type="button"
              class="telemetry-inline mono-num"
              title="点击查看工具观测请求明细"
              @click="telemetryStore.openPanel('requests')"
            >
              {{ telemetryText }}
            </button>
          </div>

          <div class="bar-right">
            <ErjPopover
              v-model:open="policyMenuOpen"
              placement="top-end"
              :min-width="268"
              :max-width="296"
              plain
            >
              <template #trigger>
                <button
                  type="button"
                  :class="['ghost-policy-btn', { 'is-open': policyMenuOpen, 'is-icon-only': isPolicyCompact }]"
                  :title="`执行权限：${sandboxLabel}（点击切换严格确认 / 受控审批 / 完全访问）`"
                >
                  <component
                    :is="activePermissionOption.icon"
                    :size="12.5"
                    :stroke-width="1.5"
                    class="policy-icon"
                  />
                  <span v-if="!isPolicyCompact">{{ sandboxLabel }}</span>
                  <ChevronDown :size="isPolicyCompact ? 10 : 11" :stroke-width="1.5" class="caret" />
                </button>
              </template>
              <div class="erj-stacked-menu is-policy-menu" role="menu" aria-label="本地权限">
                <div class="erj-sm-head">本地权限</div>
                <div class="erj-sm-list">
                  <button
                    v-for="opt in PERMISSION_OPTIONS"
                    :key="`perm-${opt.value}`"
                    type="button"
                    :class="['erj-sm-item', { active: agentStore.permissionMode === opt.value }]"
                    role="menuitemradio"
                    :aria-checked="agentStore.permissionMode === opt.value"
                    @click="selectPermissionOption(opt.value)"
                  >
                    <component
                      :is="opt.icon"
                      :size="15"
                      :stroke-width="1.5"
                      class="erj-sm-icon"
                    />
                    <span class="erj-sm-copy">
                      <span class="erj-sm-title">{{ opt.label }}</span>
                      <span class="erj-sm-desc">{{ opt.desc }}</span>
                    </span>
                    <Check
                      v-if="agentStore.permissionMode === opt.value"
                      :size="14"
                      :stroke-width="1.5"
                      class="erj-sm-check"
                    />
                  </button>
                </div>
                <div class="erj-sm-foot">
                  <button
                    type="button"
                    class="erj-sm-foot-btn"
                    @click="openTerminalPermissionSettings"
                  >
                    <SlidersHorizontal :size="13.5" :stroke-width="1.5" class="erj-sm-foot-icon" />
                    <span>打开完整终端与安全设置...</span>
                  </button>
                </div>
              </div>
            </ErjPopover>

            <template v-if="agentStore.isRunning">
              <button
                v-if="draft.trim()"
                type="button"
                class="steer-inline-btn"
                title="发送即时干预指令"
                @click="handleSteer"
              >
                <Zap :size="12.5" :stroke-width="1.7" />
                <span>即时干预</span>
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
              :disabled="!canSend"
              :title="
                isVisionBlocked
                  ? '当前模型不支持视觉输入，请先切换视觉模型'
                  : agentStore.isActiveSessionStandalone
                    ? '发送消息 (Enter)'
                    : '发送编码任务 (Enter)'
              "
              @click="handleSend"
            >
              <ArrowRight :size="14" :stroke-width="2" />
            </button>
          </div>
        </div>
        </div>
      </div>
    </div>

    <ImageLightboxModal
      :open="composerLightboxOpen"
      :items="composerLightboxItems"
      :initial-index="composerLightboxIndex"
      @close="composerLightboxOpen = false"
    />

    <FileAttachmentPreviewModal
      :open="draftPreviewOpen"
      :title="draftPreviewTarget?.name || ''"
      :loading="draftPreviewLoading"
      :error="draftPreviewError"
      :preview="draftPreviewPayload"
      @close="draftPreviewOpen = false"
      @switch-sheet="handleSwitchDraftPreviewSheet"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import {
  AlertTriangle,
  ArrowRight,
  AtSign,
  BookOpen,
  Braces,
  Check,
  ChevronDown,
  ChevronsDownUp,
  ClipboardList,
  Code2,
  Compass,
  Database,
  Eye,
  FileCode2,
  FileText,
  Folder,
  GitCompare,
  Globe,
  Image as ImageIcon,
  Lock,
  MessageSquare,
  Palette,
  Paperclip,
  Plus,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  SquareTerminal,
  Terminal,
  Wrench,
  X,
  Zap,
} from 'lucide-vue-next'
import ErjPopover from '@/components/ErjPopover.vue'
import type {
  ContextMentionKind,
  ContextMentionPayload,
  ExecutionPermissionMode,
  LocalFilePreviewPayload,
  WorkspaceImageFilePayload,
  WorkspaceSymbolMatch,
} from '../../../../../electron/ipc/protocol'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAppearanceStore } from '@/stores/appearance'
import { useAuthStore } from '@/stores/auth'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useDiffReviewStore } from '@/stores/diffReview'
import { useEcosystemStore } from '@/stores/ecosystem'
import { useTelemetryStore } from '@/stores/telemetry'
import { useTerminalStore } from '@/stores/terminal'
import {
  BUILTIN_SLASH_SKILLS,
  type SlashSkillItem,
  useWorkbenchLayoutStore,
} from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'
import {
  buildDraftFileFromBrowserFile,
  MAX_FILES_PER_TURN,
  mergeInspectionIntoDraft,
  partitionIncomingFiles,
  toRuntimeFileInput,
  UNIVERSAL_FILE_ACCEPT,
  validateDraftFileQuota,
  type DraftFileAttachment,
} from '@/utils/file-attachment'
import {
  isWorkspaceImagePath,
  MAX_IMAGES_PER_TURN,
  processImageBlobToAttachment,
  processWorkspaceImagePayload,
  toRuntimeImageInput,
  validateDraftImageQuota,
  type DraftImageAttachment,
} from '@/utils/image-attachment'
import { parseErjClipboardPayload } from '@/utils/message-clipboard'
import ContextRingMeter from './ContextRingMeter.vue'
import FileAttachmentPreviewModal from './FileAttachmentPreviewModal.vue'
import FileAttachmentStrip from './FileAttachmentStrip.vue'
import ImageAttachmentStrip from './ImageAttachmentStrip.vue'
import ImageLightboxModal from './ImageLightboxModal.vue'
import type { LightboxImageItem } from './MessageImageGallery.vue'
import NewSessionContextBar from './NewSessionContextBar.vue'

interface MentionOptionItem extends ContextMentionPayload {
  hint?: string
}

interface UnifiedSlashOption extends SlashSkillItem {
  source: 'builtin' | 'skill'
  skillName?: string
}

const props = withDefaults(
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
const cloudSyncStore = useCloudSyncStore()
const workspaceStore = useWorkspaceStore()
const diffStore = useDiffReviewStore()
const ecosystemStore = useEcosystemStore()
const telemetryStore = useTelemetryStore()
const terminalStore = useTerminalStore()
const layoutStore = useWorkbenchLayoutStore()

const composerShellRef = ref<HTMLElement | null>(null)
const shellWidth = ref(560)
const textareaRef = ref<HTMLTextAreaElement | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)
const popoverRef = ref<HTMLElement | null>(null)
const plusPopoverRef = ref<HTMLElement | null>(null)
const plusBtnRef = ref<HTMLButtonElement | null>(null)
const draft = ref('')
const caretIndex = ref<number | null>(null)
const draftImages = ref<DraftImageAttachment[]>([])
const draftFiles = ref<DraftFileAttachment[]>([])
const draftPreviewOpen = ref(false)
const draftPreviewLoading = ref(false)
const draftPreviewError = ref('')
const draftPreviewPayload = ref<LocalFilePreviewPayload | null>(null)
const draftPreviewTarget = ref<DraftFileAttachment | null>(null)
const isDragOver = ref(false)
let dragDepth = 0
const composerLightboxOpen = ref(false)
const composerLightboxIndex = ref(0)
const plusMenuOpen = ref(false)
const plusActiveKey = ref('')
const modeMenuOpen = ref(false)
const policyMenuOpen = ref(false)
const activePopoverIndex = ref(0)
const popoverDismissed = ref(false)
const contextMentions = ref<ContextMentionPayload[]>([])
const symbolMatches = ref<WorkspaceSymbolMatch[]>([])
let symbolSearchTimer: ReturnType<typeof setTimeout> | null = null

const isNewSession = computed(() => agentStore.messages.length === 0)
const isTightBar = computed(() => props.compact || shellWidth.value < 460)
const isPolicyCompact = computed(() => props.compact || shellWidth.value < 380)
const isUltraTightBar = computed(() => shellWidth.value < 296)
const composerPlaceholder = computed(() => {
  if (agentStore.isRunning) {
    return '输入即时干预指令，将在下一步骤生效...'
  }
  if (isTightBar.value) {
    return '输入消息、@ 引用文件或 / 技能'
  }
  return agentStore.isActiveSessionStandalone
    ? '输入消息，/ 选择技能，拖拽或粘贴图片/文件'
    : '输入消息，@ 引用文件，/ 选择技能，拖拽或粘贴图片/文件'
})

/** 是否被非视觉模型硬门控拦截（仅在含图且走云端非视觉模型时生效） */
const isVisionBlocked = computed(
  () =>
    draftImages.value.length > 0 &&
    !layoutStore.isByokActive &&
    !agentStore.activeModelSupportsVision,
)

const recommendedVisionLabel = computed(() => {
  const rec = agentStore.recommendedVisionModel
  if (!rec) return ''
  return rec.plazaMeta?.shortName || rec.modelName || rec.modelId
})

const draftFilesEstimatedTokens = computed(() =>
  draftFiles.value.reduce((sum, item) => sum + (item.estimatedTokens || 0), 0),
)

const effectiveContextTokens = computed(
  () => agentStore.contextBreakdown.totalUsedTokens + draftFilesEstimatedTokens.value,
)

const effectiveContextPercent = computed(() => {
  const max = agentStore.contextBreakdown.maxTokens || 1
  return Math.min(100, Math.round((effectiveContextTokens.value / max) * 100))
})

const canSend = computed(
  () =>
    (Boolean(draft.value.trim()) ||
      draftImages.value.length > 0 ||
      draftFiles.value.length > 0) &&
    !isVisionBlocked.value,
)

const composerLightboxItems = computed<LightboxImageItem[]>(() =>
  draftImages.value.map((img) => ({
    id: img.id,
    name: img.name,
    src: img.previewDataUrl,
    width: img.width,
    height: img.height,
    sizeBytes: img.sizeBytes,
    workspaceRelativePath: img.workspaceRelativePath,
  })),
)

watch(
  () => agentStore.activeSessionId,
  () => {
    draft.value = ''
    draftImages.value = []
    draftFiles.value = []
    composerLightboxOpen.value = false
    draftPreviewOpen.value = false
    isDragOver.value = false
    dragDepth = 0
    plusMenuOpen.value = false
    contextMentions.value = []
    symbolMatches.value = []
  },
)

const TEXTAREA_MIN_HEIGHT = 28
const TEXTAREA_MAX_HEIGHT = 280
const TEXTAREA_COMPACT_MAX_HEIGHT = 200
let lastTextareaWidth = 0
let textareaResizeObserver: ResizeObserver | null = null
let shellResizeObserver: ResizeObserver | null = null

const resolveTextareaMaxHeight = (): number => {
  const baseCap = props.compact ? TEXTAREA_COMPACT_MAX_HEIGHT : TEXTAREA_MAX_HEIGHT
  if (typeof window === 'undefined' || !window.innerHeight) return baseCap
  const viewportCap = Math.round(window.innerHeight * (props.compact ? 0.3 : 0.36))
  return Math.max(120, Math.min(baseCap, viewportCap))
}

// 依据真实内容高度在单行与最大可视上限间平滑伸缩；测量前保留 scrollTop 避免长文本编辑跳滚
const syncTextareaHeight = () => {
  const el = textareaRef.value
  if (!el) return
  const maxHeight = resolveTextareaMaxHeight()
  const prevScrollTop = el.scrollTop
  el.style.height = 'auto'
  const contentHeight = el.scrollHeight
  const nextHeight = Math.min(Math.max(contentHeight, TEXTAREA_MIN_HEIGHT), maxHeight)
  el.style.height = `${nextHeight}px`
  const overflows = contentHeight > maxHeight + 1
  el.style.overflowY = overflows ? 'auto' : 'hidden'
  if (overflows) {
    el.scrollTop = prevScrollTop
  }
}

onMounted(() => {
  syncTextareaHeight()
  if (composerShellRef.value) {
    shellWidth.value = Math.round(composerShellRef.value.getBoundingClientRect().width) || 560
    if (typeof ResizeObserver !== 'undefined') {
      shellResizeObserver = new ResizeObserver((entries) => {
        const width = entries[0]?.contentRect.width
        if (typeof width === 'number' && width > 0) {
          shellWidth.value = Math.round(width)
        }
      })
      shellResizeObserver.observe(composerShellRef.value)
    }
  }
  if (textareaRef.value && typeof ResizeObserver !== 'undefined') {
    lastTextareaWidth = textareaRef.value.clientWidth
    textareaResizeObserver = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0
      if (Math.abs(width - lastTextareaWidth) > 1) {
        lastTextareaWidth = width
        syncTextareaHeight()
      }
    })
    textareaResizeObserver.observe(textareaRef.value)
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', syncTextareaHeight)
  }
})

onBeforeUnmount(() => {
  if (symbolSearchTimer) clearTimeout(symbolSearchTimer)
  shellResizeObserver?.disconnect()
  shellResizeObserver = null
  textareaResizeObserver?.disconnect()
  textareaResizeObserver = null
  if (typeof window !== 'undefined') {
    window.removeEventListener('resize', syncTextareaHeight)
  }
  detachPlusMenuListeners()
})

const syncCaretPosition = () => {
  const el = textareaRef.value
  if (!el) return
  const pos = el.selectionStart
  if (typeof pos === 'number') {
    // 未聚焦下的程序赋值（如单测 setValue）若光标停在 0，按末尾处理以兼容尾部触发
    if (document.activeElement !== el && pos === 0 && el.value.length > 0) {
      caretIndex.value = el.value.length
    } else {
      caretIndex.value = pos
    }
  }
}

const restoreCaret = (pos: number) => {
  const clamped = Math.max(0, Math.min(pos, draft.value.length))
  caretIndex.value = clamped
  void nextTick(() => {
    const el = textareaRef.value
    if (!el) return
    el.focus()
    if (typeof el.setSelectionRange === 'function') {
      el.setSelectionRange(clamped, clamped)
    }
  })
}

const applyStarterPrompt = (prompt: string) => {
  draft.value = prompt
  restoreCaret(prompt.length)
}

const restoreDraft = (
  prompt: string,
  images: DraftImageAttachment[] = [],
  files: DraftFileAttachment[] = [],
) => {
  const safePrompt = typeof prompt === 'string' ? prompt : ''
  draft.value = safePrompt
  draftImages.value = Array.isArray(images) ? images.slice(0, MAX_IMAGES_PER_TURN) : []
  draftFiles.value = Array.isArray(files) ? files.slice(0, MAX_FILES_PER_TURN) : []
  restoreCaret(safePrompt.length)
}

const attachContextMention = (mention: ContextMentionPayload) => {
  const key = `${mention.kind}:${mention.value}`
  const exists = contextMentions.value.some((item) => `${item.kind}:${item.value}` === key)
  if (!exists) {
    contextMentions.value.push({ ...mention })
  }
  textareaRef.value?.focus()
}

defineExpose({
  applyStarterPrompt,
  restoreDraft,
  attachContextMention,
})

const MODE_OPTIONS: Array<{
  value: 'agent' | 'plan' | 'ask'
  label: string
  desc: string
  icon: typeof Code2
}> = [
  { value: 'agent', label: 'Agent', desc: '自主读写源码与终端验证。', icon: Code2 },
  { value: 'plan', label: 'Plan', desc: '只读检索并输出架构规划。', icon: Compass },
  { value: 'ask', label: 'Ask', desc: '仅做只读代码检索与问答。', icon: MessageSquare },
]

const selectModeOption = (mode: 'agent' | 'plan' | 'ask') => {
  agentStore.mode = mode
  modeMenuOpen.value = false
}

const activeModeOption = computed(
  () => MODE_OPTIONS.find((item) => item.value === agentStore.mode) || MODE_OPTIONS[0],
)

const modelOptions = computed(() =>
  agentStore.models.map((m) => ({
    label: m.plazaMeta?.shortName || m.modelName || m.modelId,
    value: m.modelId,
    supportsVision: Boolean(m.supportsVision),
  })),
)

const activeModelLabel = computed(() => {
  if (layoutStore.isByokActive) {
    return `${layoutStore.byokConfig.modelId} (BYOK)`
  }
  const hit = modelOptions.value.find((m) => m.value === agentStore.effectiveModelId)
  return hit?.label || agentStore.effectiveModelId || '选择模型'
})

const dualRoleHint = (modelId: string): string => {
  if (!layoutStore.dualModelConfig.enabled || layoutStore.isByokActive) return ''
  const isPlanner = layoutStore.dualModelConfig.plannerModelId === modelId
  const isExecutor = layoutStore.dualModelConfig.executorModelId === modelId
  if (isPlanner && isExecutor) return '规划/执行'
  if (isPlanner) return '规划'
  if (isExecutor) return '执行'
  return ''
}

const PERMISSION_OPTIONS: Array<{
  value: ExecutionPermissionMode
  label: string
  desc: string
  icon: typeof Shield
}> = [
  { value: 'strict', label: '严格确认', desc: '写文件、命令与 MCP 均需批准。', icon: Lock },
  { value: 'balanced', label: '受控审批', desc: '改写与只读自动，高危命令审批。', icon: Shield },
  { value: 'turbo', label: '完全访问', desc: '无限制自动运行常规命令与写入。', icon: ShieldAlert },
]

const activePermissionOption = computed(
  () =>
    PERMISSION_OPTIONS.find((item) => item.value === agentStore.permissionMode) ||
    PERMISSION_OPTIONS[1],
)

const selectPermissionOption = (nextMode: ExecutionPermissionMode) => {
  agentStore.setPermissionMode(nextMode)
  policyMenuOpen.value = false
}

const openTerminalPermissionSettings = () => {
  policyMenuOpen.value = false
  appearanceStore.openSettings('terminal')
}

const sandboxLabel = computed(() => {
  if (agentStore.permissionMode === 'turbo') return '完全访问'
  if (agentStore.permissionMode === 'strict' || agentStore.requireEditApproval) {
    return '严格确认'
  }
  return '受控审批'
})

const telemetryText = computed(() => {
  const t = agentStore.latestTurnTelemetry
  if (!t.totalTokens && t.credits === null) return ''
  const tokStr =
    t.totalTokens >= 1000
      ? `${(t.totalTokens / 1000).toFixed(1).replace(/\.0$/, '')}K tokens`
      : `${t.totalTokens} tokens`
  if (t.isByok) return `${tokStr} · BYOK`
  if (t.credits !== null) return `${tokStr} · ${t.credits} 积分`
  return tokStr
})

/**
 * 支持句首与句中空格后键入 / 触发技能联想，避免文件路径（如 src/views）误触发
 */
interface CaretTriggerToken {
  start: number
  end: number
  query: string
}

const getEffectiveCaret = (): number => {
  const len = draft.value.length
  if (caretIndex.value === null) return len
  return Math.max(0, Math.min(caretIndex.value, len))
}

const activeSlashToken = computed<CaretTriggerToken | null>(() => {
  const caret = getEffectiveCaret()
  const before = draft.value.slice(0, caret)
  // 允许在行首、空白、标点或中文后触发 /，同时排除路径与 URL（前导为 ASCII 路径字符）
  const match = before.match(/(?:^|[^A-Za-z0-9._~:\\/-])(\/[^\s/]*)$/)
  if (!match) return null
  const tokenText = match[1]
  const start = before.length - tokenText.length
  const after = draft.value.slice(caret)
  const tailMatch = after.match(/^[^\s/，。；;!?！？)）]*/)
  const end = caret + (tailMatch ? tailMatch[0].length : 0)
  return {
    start,
    end,
    query: tokenText.toLowerCase(),
  }
})

const activeSlashQuery = computed(() => activeSlashToken.value?.query ?? null)

const builtinSlashOptions = computed<UnifiedSlashOption[]>(() =>
  BUILTIN_SLASH_SKILLS.map((item) => ({
    ...item,
    source: 'builtin',
  })),
)

const discoveredSlashOptions = computed<UnifiedSlashOption[]>(() =>
  ecosystemStore.workspaceSkills
    .filter((skill) =>
      agentStore.isActiveSessionStandalone ? skill.scope === 'global' : true,
    )
    .map((skill) => ({
      command: `/${skill.name}`,
      title: skill.scope === 'workspace' ? '工作区技能' : '全局技能',
      description: skill.description,
      template: `/${skill.name} `,
      recommendedMode: skill.mode,
      source: 'skill',
      skillName: skill.name,
    })),
)

const slashMatches = computed<UnifiedSlashOption[]>(() => {
  if (activeSlashQuery.value === null) return []
  const keyword = activeSlashQuery.value.slice(1)
  const merged = [...discoveredSlashOptions.value, ...builtinSlashOptions.value]
  if (!keyword) {
    return merged
  }
  const scored: Array<{ item: UnifiedSlashOption; score: number }> = []
  for (const item of merged) {
    const name = item.command.slice(1).toLowerCase()
    const title = item.title.toLowerCase()
    const desc = item.description.toLowerCase()
    let score = 0
    if (name === keyword) score = 400
    else if (name.startsWith(keyword)) score = 300
    else if (name.includes(keyword)) score = 200
    else if (title.includes(keyword) || desc.includes(keyword)) score = 100
    if (score > 0) {
      scored.push({ item, score: score + (item.source === 'skill' ? 10 : 0) })
    }
  }
  scored.sort((a, b) => b.score - a.score || a.item.command.localeCompare(b.item.command))
  return scored.map((entry) => entry.item)
})

const isSlashPrefixMatch = (skill: UnifiedSlashOption): boolean => {
  const q = activeSlashQuery.value
  if (!q || q.length <= 1) return false
  return skill.command.slice(1).toLowerCase().startsWith(q.slice(1))
}

const visibleSlashMatches = computed(() =>
  popoverDismissed.value ? [] : slashMatches.value,
)

const activeMentionToken = computed<CaretTriggerToken | null>(() => {
  const caret = getEffectiveCaret()
  const before = draft.value.slice(0, caret)
  const match = before.match(/(?:^|[^A-Za-z0-9._-])@([^\s@]*)$/)
  if (!match) return null
  const query = match[1]
  const start = before.length - query.length - 1
  const after = draft.value.slice(caret)
  const tailMatch = after.match(/^[^\s@，。；;!?！？)）]*/)
  const end = caret + (tailMatch ? tailMatch[0].length : 0)
  return {
    start,
    end,
    query,
  }
})

const activeMentionQuery = computed(() => activeMentionToken.value?.query ?? null)

watch(activeMentionQuery, (query) => {
  if (query !== null && cloudSyncStore.knowledgeBases.length === 0) {
    void cloudSyncStore.loadKnowledgeBases().catch(() => undefined)
  }
  if (symbolSearchTimer) {
    clearTimeout(symbolSearchTimer)
    symbolSearchTimer = null
  }
  if (query === null || agentStore.isActiveSessionStandalone || !workspaceStore.workspaceRoot) {
    symbolMatches.value = []
    return
  }
  const lower = query.toLowerCase()
  const isExplicitSymbol = lower.startsWith('symbol:')
  const symKeyword = isExplicitSymbol ? query.slice(7).trim() : query.trim()
  if (!isExplicitSymbol && symKeyword.length < 2) {
    symbolMatches.value = []
    return
  }
  symbolSearchTimer = setTimeout(() => {
    void workspaceStore
      .searchWorkspaceSymbols(symKeyword)
      .then((res) => {
        symbolMatches.value = res.slice(0, 5)
      })
      .catch(() => {
        symbolMatches.value = []
      })
  }, 160)
})

/**
 * 按技能/内置指令语义解析左侧精致线性图标（对齐 Antigravity 匹配弹层）
 */
const resolveSlashIcon = (skill: UnifiedSlashOption) => {
  const key = skill.command.replace(/^\//, '').toLowerCase()
  if (key === 'compact') return ChevronsDownUp
  if (key === 'plan') return ClipboardList
  if (key === 'review-diff') return GitCompare
  if (key === 'fix-tests') return Wrench
  if (key === 'security-audit') return ShieldCheck
  if (key.includes('chrome') || key.includes('browser') || key.includes('devtools')) return Globe
  if (key.includes('design') || key.includes('taste') || key.includes('stitch')) return Palette
  if (key.includes('grill') || key.includes('chat')) return MessageSquare
  if (key.includes('note') || key.includes('read') || key.includes('save')) return FileText
  if (key.includes('guideline') || key.includes('audit') || key.includes('karpathy')) return BookOpen
  return Terminal
}

const formatSlashName = (command: string): string => command.replace(/^\//, '')

const resolveMentionIcon = (item: MentionOptionItem) => {
  switch (item.kind) {
    case 'diff':
      return GitCompare
    case 'terminal':
      return SquareTerminal
    case 'folder':
      return Folder
    case 'symbol':
      return Braces
    case 'mcp-resource':
      return Database
    case 'kb':
      return item.value.startsWith('kbdoc:') ? FileText : Database
    default:
      return isWorkspaceImagePath(item.value) ? ImageIcon : FileCode2
  }
}

const formatMentionName = (item: MentionOptionItem): string => {
  if (item.kind === 'diff') return 'diff'
  if (item.kind === 'terminal') return 'terminal'
  if (item.kind === 'symbol') return item.label.replace(/^@symbol:/, '')
  if (item.kind === 'mcp-resource') return item.label.replace(/^@mcp:/, '')
  if (item.kind === 'kb') return item.label.replace(/^KB:/i, '').replace(/^@kb:/i, '')
  if (item.kind === 'folder') {
    const clean = item.value.replace(/\\/g, '/').replace(/\/+$/, '')
    return clean.split('/').pop() || clean
  }
  const clean = item.value.replace(/\\/g, '/')
  return clean.split('/').pop() || clean
}

const formatMentionDesc = (item: MentionOptionItem): string => {
  if (item.hint) return item.hint
  if (item.kind === 'folder') {
    const clean = item.value.replace(/\\/g, '/').replace(/\/+$/, '')
    return clean ? `${clean}/` : ''
  }
  if (item.kind === 'file') {
    return item.value.replace(/\\/g, '/')
  }
  return ''
}

const mentionOptions = computed<MentionOptionItem[]>(() => {
  if (activeMentionQuery.value === null) return []
  const raw = activeMentionQuery.value.trim()
  const q = raw.toLowerCase()
  const alreadyPicked = new Set(
    contextMentions.value.map((item) => `${item.kind}:${item.value}`),
  )
  const list: MentionOptionItem[] = []
  const hasProjectContext =
    !agentStore.isActiveSessionStandalone && Boolean(workspaceStore.workspaceRoot)

  // 1. 置顶上下文动作：@diff（仅关联项目时可用）与 @terminal
  if (hasProjectContext && (!q || 'diff'.includes(q)) && !alreadyPicked.has('diff:working-tree')) {
    const diffSummary = diffStore.changedFiles
      .map((f) => `${f.relativePath} (+${f.additions}/-${f.deletions})`)
      .join('\n')
    list.push({
      kind: 'diff',
      label: '@diff',
      value: 'working-tree',
      hint:
        diffStore.changedFiles.length > 0
          ? `${diffStore.changedFiles.length} 个未提交变更`
          : '引用当前 Git 工作树差异',
      inlineContent: diffSummary || undefined,
    })
  }
  if ((!q || 'terminal'.includes(q)) && !alreadyPicked.has('terminal:recent')) {
    list.push({
      kind: 'terminal',
      label: '@terminal',
      value: 'recent',
      hint:
        terminalStore.recentLines.length > 0
          ? `最近 ${terminalStore.recentLines.length} 行输出`
          : '引用终端输出日志',
      inlineContent: terminalStore.getRecentTerminalSnapshot(),
    })
  }

  // 2. 目录引用：@folder:<dir>（仅关联项目时可用）
  const folderQuery = q.startsWith('folder:') ? q.slice(7) : q
  if (hasProjectContext && !q.startsWith('symbol:')) {
    for (const dir of workspaceStore.flattenedFolders) {
      if (alreadyPicked.has(`folder:${dir}`)) continue
      if (
        !folderQuery ||
        dir.toLowerCase().includes(folderQuery) ||
        'folder'.startsWith(q)
      ) {
        list.push({
          kind: 'folder',
          label: `@folder:${dir}`,
          value: dir,
        })
        if (list.length >= 5 && !q.startsWith('folder:')) break
      }
    }
  }

  // 3. 符号定义引用：@symbol:<name>（仅关联项目时可用）
  if (hasProjectContext) {
    for (const sym of symbolMatches.value) {
      const val = `${sym.relativePath}:${sym.line}`
      if (alreadyPicked.has(`symbol:${val}`)) continue
      list.push({
        kind: 'symbol',
        label: `@symbol:${sym.name}`,
        value: val,
        hint: `${sym.kind} · ${sym.relativePath}:${sym.line}`,
        inlineContent: sym.preview,
      })
    }
  }

  // 已连接 MCP 服务资源引用：@mcp:<resource>
  if (!q.startsWith('folder:') && !q.startsWith('symbol:')) {
    const mcpQuery = q.startsWith('mcp:') ? q.slice(4) : q
    for (const res of ecosystemStore.allMcpResources) {
      const val = `${res.serverId}::${res.uri}`
      if (alreadyPicked.has(`mcp-resource:${val}`)) continue
      const haystack = `${res.name} ${res.title || ''} ${res.uri} ${res.serverName} ${res.description || ''}`.toLowerCase()
      if (!mcpQuery || 'mcp'.startsWith(q) || haystack.includes(mcpQuery)) {
        list.push({
          kind: 'mcp-resource',
          label: `@mcp:${res.title || res.name}`,
          value: val,
          hint: `${res.serverName} · ${res.uri}`,
        })
      }
    }
  }

  // 云端知识库与文档切片引用：@kb / @kb:<name>
  if (!q.startsWith('folder:') && !q.startsWith('symbol:') && !q.startsWith('mcp:')) {
    const kbQuery = q.startsWith('kb:') ? q.slice(3) : q
    for (const kb of cloudSyncStore.knowledgeBases) {
      const kbVal = `kb:${kb.id}`
      if (!alreadyPicked.has(`kb:${kbVal}`)) {
        const kbHay = `${kb.name} ${kb.description || ''}`.toLowerCase()
        if (!kbQuery || 'kb'.startsWith(q) || kbHay.includes(kbQuery)) {
          list.push({
            kind: 'kb',
            label: `KB:${kb.name}`,
            value: kbVal,
            hint: `知识库 · ${kb.documentCount ?? 0} 文档`,
          })
        }
      }
      const docs = cloudSyncStore.documentsByKb[kb.id] || []
      for (const doc of docs) {
        const docVal = `kbdoc:${kb.id}::${doc.id}`
        if (alreadyPicked.has(`kb:${docVal}`)) continue
        const docLabel = doc.title || doc.fileName
        const docHay = `${kb.name} ${docLabel}`.toLowerCase()
        if (kbQuery && docHay.includes(kbQuery)) {
          list.push({
            kind: 'kb',
            label: `KB:${docLabel}`,
            value: docVal,
            hint: `${kb.name} · 文档`,
          })
        }
      }
    }
  }

  // 4. 文件路径引用（仅关联项目时可用）
  if (hasProjectContext && !q.startsWith('folder:') && !q.startsWith('symbol:')) {
    for (const file of workspaceStore.flattenedFiles) {
      if (alreadyPicked.has(`file:${file}`)) continue
      if (!q || file.toLowerCase().includes(q)) {
        list.push({
          kind: 'file',
          label: `@${file}`,
          value: file,
          hint: isWorkspaceImagePath(file) ? `视觉图片 · ${file}` : undefined,
        })
        if (list.length >= 10) break
      }
    }
  }

  return list.slice(0, 12)
})

const visibleMentionOptions = computed(() =>
  popoverDismissed.value ? [] : mentionOptions.value,
)

watch(draft, () => {
  popoverDismissed.value = false
  plusMenuOpen.value = false
  if (draft.value.length === 0) {
    caretIndex.value = 0
  } else if (caretIndex.value !== null && caretIndex.value > draft.value.length) {
    caretIndex.value = draft.value.length
  }
  void nextTick(syncTextareaHeight)
})

watch(
  () => [activeSlashToken.value?.start ?? -1, activeMentionToken.value?.start ?? -1] as const,
  () => {
    popoverDismissed.value = false
  },
)

watch(
  () => [props.compact, appearanceStore.codeFontSize] as const,
  () => {
    void nextTick(syncTextareaHeight)
  },
)

watch(
  () => [visibleSlashMatches.value.length, visibleMentionOptions.value.length] as const,
  () => {
    activePopoverIndex.value = 0
  },
)

interface PlusMenuActionItem {
  key: string
  skill?: UnifiedSlashOption
  action?: 'image' | 'mention'
}

const plusMenuItems = computed<PlusMenuActionItem[]>(() => [
  ...discoveredSlashOptions.value.map((skill) => ({
    key: `ws:${skill.command}`,
    skill,
  })),
  ...builtinSlashOptions.value.map((skill) => ({
    key: `builtin:${skill.command}`,
    skill,
  })),
  { key: 'action:image', action: 'image' },
  { key: 'action:mention', action: 'mention' },
])

const scrollActivePlusItem = async () => {
  await nextTick()
  const activeEl = plusPopoverRef.value?.querySelector<HTMLElement>('.match-row.active')
  if (activeEl && typeof activeEl.scrollIntoView === 'function') {
    activeEl.scrollIntoView({ block: 'nearest' })
  }
}

const handlePlusOutsideClick = (event: PointerEvent) => {
  const target = event.target as Node | null
  if (!target) return
  if (plusPopoverRef.value?.contains(target) || plusBtnRef.value?.contains(target)) {
    return
  }
  plusMenuOpen.value = false
}

const handlePlusKeydown = (event: KeyboardEvent) => {
  if (!plusMenuOpen.value) return
  const items = plusMenuItems.value
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    plusMenuOpen.value = false
    textareaRef.value?.focus()
    return
  }
  if (items.length === 0) return
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const currentIdx = items.findIndex((item) => item.key === plusActiveKey.value)
    const baseIdx = currentIdx >= 0 ? currentIdx : 0
    const nextIdx =
      event.key === 'ArrowDown'
        ? (baseIdx + 1) % items.length
        : (baseIdx - 1 + items.length) % items.length
    plusActiveKey.value = items[nextIdx].key
    void scrollActivePlusItem()
    return
  }
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    event.stopPropagation()
    const activeItem = items.find((item) => item.key === plusActiveKey.value) || items[0]
    if (activeItem.skill) {
      selectPlusSkill(activeItem.skill)
    } else if (activeItem.action === 'image') {
      selectPlusImage()
    } else if (activeItem.action === 'mention') {
      selectPlusMention()
    }
  }
}

function detachPlusMenuListeners() {
  document.removeEventListener('pointerdown', handlePlusOutsideClick, true)
  window.removeEventListener('keydown', handlePlusKeydown, true)
}

watch(plusMenuOpen, (open) => {
  if (open) {
    plusActiveKey.value = plusMenuItems.value[0]?.key ?? ''
    document.addEventListener('pointerdown', handlePlusOutsideClick, true)
    window.addEventListener('keydown', handlePlusKeydown, true)
  } else {
    detachPlusMenuListeners()
  }
})

/**
 * 切换输入舱正上方的「+」全宽快捷浮层，并与模式/权限弹层互斥
 */
const togglePlusMenu = () => {
  if (plusMenuOpen.value) {
    plusMenuOpen.value = false
    return
  }
  modeMenuOpen.value = false
  policyMenuOpen.value = false
  plusMenuOpen.value = true
}

const selectPlusSkill = (skill: UnifiedSlashOption) => {
  plusMenuOpen.value = false
  selectSlashSkill(skill)
}

const selectPlusImage = () => {
  plusMenuOpen.value = false
  fileInputRef.value?.click()
}

const selectPlusMention = () => {
  plusMenuOpen.value = false
  insertAtMentionTrigger()
}

const appendImageBlobs = async (
  blobs: Array<{ blob: Blob; name?: string }>,
  source: 'paste' | 'drop' | 'picker',
) => {
  for (const entry of blobs) {
    try {
      const processed = await processImageBlobToAttachment(entry.blob, {
        name: entry.name,
        source,
      })
      const quota = validateDraftImageQuota(draftImages.value, processed)
      if (!quota.ok) {
        message.warning(quota.reason)
        break
      }
      draftImages.value = [...draftImages.value, processed]
    } catch (err) {
      message.warning(err instanceof Error ? err.message : '添加图片失败')
    }
  }
}

const appendDocumentFiles = async (
  files: File[],
  source: 'paste' | 'drop' | 'picker',
) => {
  for (const file of files) {
    const quota = validateDraftFileQuota(draftFiles.value, 1)
    if (!quota.ok) {
      message.warning(quota.reason)
      break
    }
    try {
      const initialDraft = await buildDraftFileFromBrowserFile(file, source)
      draftFiles.value = [...draftFiles.value, initialDraft]
      if (runtimeBridge.isElectronRuntimeAvailable()) {
        void agentStore
          .inspectDraftFile({
            sourcePath: initialDraft.sourcePath,
            name: initialDraft.name,
            dataBase64: initialDraft.dataBase64,
          })
          .then((inspected) => {
            if (!inspected) return
            draftFiles.value = draftFiles.value.map((item) =>
              item.id === initialDraft.id ? mergeInspectionIntoDraft(item, inspected) : item,
            )
          })
          .catch((err) => {
            const errText = err instanceof Error ? err.message : '文件解析失败'
            draftFiles.value = draftFiles.value.map((item) =>
              item.id === initialDraft.id
                ? { ...item, inspecting: false, parseError: errText }
                : item,
            )
          })
      } else {
        draftFiles.value = draftFiles.value.map((item) =>
          item.id === initialDraft.id ? { ...item, inspecting: false } : item,
        )
      }
    } catch (err) {
      message.warning(err instanceof Error ? err.message : `添加文件 ${file.name} 失败`)
    }
  }
}

const appendMixedFiles = async (
  files: File[],
  source: 'paste' | 'drop' | 'picker',
) => {
  const { imageFiles, documentFiles, rejected } = partitionIncomingFiles(files)
  if (imageFiles.length > 0) {
    await appendImageBlobs(
      imageFiles.map((file) => ({ blob: file, name: file.name })),
      source,
    )
  }
  if (documentFiles.length > 0) {
    await appendDocumentFiles(documentFiles, source)
  }
  for (const bad of rejected.slice(0, 2)) {
    message.warning(`${bad.name}：${bad.reason}`)
  }
}

const handleFileInputChange = async (event: Event) => {
  const input = event.target as HTMLInputElement | null
  const files = input?.files ? Array.from(input.files) : []
  if (input) input.value = ''
  if (files.length === 0) return
  await appendMixedFiles(files, 'picker')
  textareaRef.value?.focus()
}

const handlePaste = async (event: ClipboardEvent) => {
  const html = event.clipboardData?.getData('text/html') || ''
  const erjPayload = parseErjClipboardPayload(html)
  if (erjPayload && (erjPayload.images.length > 0 || erjPayload.files.length > 0)) {
    const plainText = event.clipboardData?.getData('text/plain') || ''
    if (!plainText.trim()) {
      event.preventDefault()
    }
    // 跳过系统剪贴板自带的 image/png 首图槽位，防止与复合 HTML 里的全部图片/文件重复追加
    for (const img of erjPayload.images) {
      const quota = validateDraftImageQuota(draftImages.value, img)
      if (!quota.ok) {
        message.warning(quota.reason)
        break
      }
      draftImages.value = [...draftImages.value, img]
    }
    for (const fileItem of erjPayload.files) {
      const quota = validateDraftFileQuota(draftFiles.value, 1)
      if (!quota.ok) {
        message.warning(quota.reason)
        break
      }
      draftFiles.value = [...draftFiles.value, fileItem]
    }
    return
  }

  const items = event.clipboardData?.items
  if (!items || items.length === 0) return
  const pastedFiles: File[] = []
  for (const item of Array.from(items)) {
    if (item.kind === 'file') {
      const file = item.getAsFile()
      if (file) {
        pastedFiles.push(file)
      }
    }
  }
  if (pastedFiles.length === 0) return
  const plainText = event.clipboardData?.getData('text/plain') || ''
  if (!plainText.trim()) {
    event.preventDefault()
  }
  await appendMixedFiles(pastedFiles, 'paste')
}

const hasFileTransfer = (event: DragEvent): boolean => {
  const types = event.dataTransfer?.types
  return Boolean(types && Array.from(types).includes('Files'))
}

const handleDragEnter = (event: DragEvent) => {
  if (!hasFileTransfer(event)) return
  event.preventDefault()
  dragDepth += 1
  isDragOver.value = true
}

const handleDragOver = (event: DragEvent) => {
  if (!hasFileTransfer(event)) return
  event.preventDefault()
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'copy'
  }
}

const handleDragLeave = (event: DragEvent) => {
  if (!isDragOver.value) return
  event.preventDefault()
  dragDepth = Math.max(0, dragDepth - 1)
  if (dragDepth === 0) {
    isDragOver.value = false
  }
}

const handleDrop = async (event: DragEvent) => {
  if (!isDragOver.value && !hasFileTransfer(event)) return
  event.preventDefault()
  dragDepth = 0
  isDragOver.value = false

  const files = event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : []
  if (files.length === 0) return
  await appendMixedFiles(files, 'drop')
  textareaRef.value?.focus()
}

const attachWorkspaceImageFromMention = async (relativePath: string) => {
  if (
    draftImages.value.some(
      (img) => img.source === 'workspace' && img.workspaceRelativePath === relativePath,
    )
  ) {
    return
  }
  if (!runtimeBridge.isElectronRuntimeAvailable()) return
  try {
    const raw = await runtimeBridge.invoke<WorkspaceImageFilePayload>({
      type: 'workspace:read-image-file',
      relativePath,
    })
    const processed = await processWorkspaceImagePayload(raw)
    const quota = validateDraftImageQuota(draftImages.value, processed)
    if (!quota.ok) {
      message.warning(quota.reason)
      return
    }
    draftImages.value = [...draftImages.value, processed]
  } catch (err) {
    message.warning(err instanceof Error ? err.message : '加载工作区图片失败')
  }
}

const removeDraftImage = (id: string) => {
  draftImages.value = draftImages.value.filter((item) => item.id !== id)
}

const removeDraftFile = (id: string) => {
  draftFiles.value = draftFiles.value.filter((item) => item.id !== id)
}

const loadDraftPreview = async (item: DraftFileAttachment, sheet?: string) => {
  draftPreviewTarget.value = item
  draftPreviewOpen.value = true
  draftPreviewLoading.value = true
  draftPreviewError.value = ''
  try {
    draftPreviewPayload.value = await agentStore.resolveFilePreview({
      sessionId: item.existingSessionId,
      workspaceRoot: item.existingWorkspaceRoot,
      attachmentFileName: item.existingAttachmentFileName,
      sourcePath: item.sourcePath,
      dataBase64: item.dataBase64,
      workspaceRelativePath: item.workspaceRelativePath,
      name: item.name,
      sheet,
    })
  } catch (err) {
    draftPreviewPayload.value = null
    draftPreviewError.value = err instanceof Error ? err.message : '预览文件失败'
  } finally {
    draftPreviewLoading.value = false
  }
}

const openDraftFilePreview = (item: DraftFileAttachment) => {
  void loadDraftPreview(item)
}

const handleSwitchDraftPreviewSheet = (sheetName: string) => {
  if (!draftPreviewTarget.value) return
  void loadDraftPreview(draftPreviewTarget.value, sheetName)
}

const openComposerLightbox = (index: number) => {
  composerLightboxIndex.value = index
  composerLightboxOpen.value = true
}

const handleSwitchToVisionModel = () => {
  const switched = agentStore.switchToRecommendedVisionModel()
  if (switched) {
    message.success(
      `已切换至视觉模型「${switched.plazaMeta?.shortName || switched.modelName || switched.modelId}」`,
    )
  }
}

const scrollActivePopoverItem = async () => {
  await nextTick()
  const activeEl = popoverRef.value?.querySelector<HTMLElement>('.match-row.active')
  if (activeEl && typeof activeEl.scrollIntoView === 'function') {
    activeEl.scrollIntoView({ block: 'nearest' })
  }
}

const selectCloudModel = (modelId: string) => {
  if (layoutStore.byokConfig.enabled) {
    layoutStore.updateByokConfig({ enabled: false })
  }
  if (layoutStore.dualModelConfig.enabled) {
    if (agentStore.mode === 'plan') {
      layoutStore.updateDualModelConfig({ plannerModelId: modelId })
    } else {
      layoutStore.updateDualModelConfig({ executorModelId: modelId })
    }
    return
  }
  agentStore.selectedModelId = modelId
}

const handleCompactSession = async () => {
  if (agentStore.isRunning) return
  if (agentStore.messages.length <= 2) {
    message.info('当前会话较短，暂无需压缩上下文')
    return
  }
  try {
    const ok = await agentStore.compactActiveSession()
    if (ok) {
      message.success('已完成会话上下文结构化压缩')
    } else {
      message.info('当前会话暂无需压缩')
    }
  } catch (err) {
    message.error(err instanceof Error ? err.message : '上下文压缩失败')
  }
}

const selectSlashSkill = (skill: UnifiedSlashOption) => {
  if (skill.command === '/compact') {
    draft.value = ''
    void handleCompactSession()
    return
  }
  if (skill.recommendedMode && !agentStore.isRunning) {
    agentStore.mode = skill.recommendedMode
  }

  const token = activeSlashToken.value
  if (token) {
    const before = draft.value.slice(0, token.start)
    const after = draft.value.slice(token.end)
    // 内置长指令仅在空文本句首完整替换模板；技能或句中补全均原地替换并保留前后正文
    if (skill.source === 'builtin' && before.trim().length === 0 && after.trim().length === 0) {
      draft.value = skill.template
      restoreCaret(skill.template.length)
    } else {
      const hasFollowingSpace = after.length > 0 && /^\s/.test(after)
      const trailingSpace = hasFollowingSpace ? '' : ' '
      const insertion = `${skill.command}${trailingSpace}`
      draft.value = `${before}${insertion}${after}`
      restoreCaret(before.length + insertion.length + (hasFollowingSpace ? 1 : 0))
    }
  } else if (skill.source === 'skill' && draft.value.trim().length > 0) {
    const caret = getEffectiveCaret()
    const before = draft.value.slice(0, caret)
    const after = draft.value.slice(caret)
    const leadingSpace = before.length > 0 && !/\s$/.test(before) ? ' ' : ''
    const trailingSpace = after.length > 0 && /^\s/.test(after) ? '' : ' '
    const insertion = `${leadingSpace}${skill.command}${trailingSpace}`
    draft.value = `${before}${insertion}${after}`
    restoreCaret(before.length + insertion.length)
  } else {
    draft.value = skill.template
    restoreCaret(skill.template.length)
  }
}

const selectMentionOption = (item: MentionOptionItem) => {
  contextMentions.value.push({
    kind: item.kind,
    label: item.label,
    value: item.value,
    inlineContent: item.inlineContent,
  })
  const token = activeMentionToken.value
  if (token) {
    const before = draft.value.slice(0, token.start)
    const after = draft.value.slice(token.end)
    draft.value = `${before}${after}`
    restoreCaret(before.length)
  } else {
    draft.value = draft.value.replace(/@[^\s@]*$/, '')
    restoreCaret(draft.value.length)
  }
  if (item.kind === 'file' && isWorkspaceImagePath(item.value)) {
    void attachWorkspaceImageFromMention(item.value)
  }
}

const insertAtMentionTrigger = () => {
  const caret = getEffectiveCaret()
  const before = draft.value.slice(0, caret)
  const after = draft.value.slice(caret)
  const needsSpace = before.length > 0 && !/\s$/.test(before)
  const insertion = `${needsSpace ? ' ' : ''}@`
  draft.value = `${before}${insertion}${after}`
  restoreCaret(before.length + insertion.length)
}

const removeMention = (kind: ContextMentionKind, value: string) => {
  contextMentions.value = contextMentions.value.filter(
    (item) => !(item.kind === kind && item.value === value),
  )
}

const handleSend = async () => {
  let text = draft.value.trim()
  const attachedDrafts = [...draftImages.value]
  const attachedFileDrafts = [...draftFiles.value]
  if (!text && attachedDrafts.length === 0 && attachedFileDrafts.length === 0) return
  if (isVisionBlocked.value) {
    message.warning('当前模型不支持图像视觉输入，请先点击切换视觉模型或移除图片')
    return
  }
  if (text === '/compact' && attachedDrafts.length === 0 && attachedFileDrafts.length === 0) {
    draft.value = ''
    await handleCompactSession()
    return
  }
  const exactBuiltin =
    attachedDrafts.length === 0 && attachedFileDrafts.length === 0
      ? builtinSlashOptions.value.find(
          (s) => s.command.toLowerCase() === text.toLowerCase(),
        )
      : undefined
  if (exactBuiltin) {
    if (exactBuiltin.recommendedMode && !agentStore.isRunning) {
      agentStore.mode = exactBuiltin.recommendedMode
    }
    text = exactBuiltin.template
  }
  if (authStore.isUiPreviewMode) {
    message.info('当前为离线 UI 预览沙盒，登录后或配置 BYOK 即可在桌面端执行真实编码任务')
    return
  }
  const mentions = [...contextMentions.value]
  const files = mentions.filter((m) => m.kind === 'file').map((m) => m.value)
  const knownSkillNames = new Set(ecosystemStore.workspaceSkills.map((s) => s.name))
  const activatedSet = new Set<string>()
  const slashTokenRe =
    /(?:^|[^A-Za-z0-9._~:\\/-])\/([a-z0-9][a-z0-9_-]{0,63})(?=$|[\s,，。；;!?！？)）\u4e00-\u9fff])/gi
  let skillMatch: RegExpExecArray | null
  while ((skillMatch = slashTokenRe.exec(text)) !== null) {
    const candidate = skillMatch[1].toLowerCase()
    if (knownSkillNames.has(candidate)) {
      activatedSet.add(candidate)
    }
  }
  const activatedSkills = activatedSet.size > 0 ? Array.from(activatedSet).slice(0, 3) : undefined
  const runtimeImages =
    attachedDrafts.length > 0 ? attachedDrafts.map(toRuntimeImageInput) : undefined
  const runtimeFiles =
    attachedFileDrafts.length > 0 ? attachedFileDrafts.map(toRuntimeFileInput) : undefined

  draft.value = ''
  contextMentions.value = []
  draftImages.value = []
  draftFiles.value = []
  try {
    await agentStore.startTask(text, files, {
      contextMentions: mentions,
      images: runtimeImages,
      files: runtimeFiles,
      activatedSkills,
    })
  } catch (err) {
    draft.value = text
    contextMentions.value = mentions
    draftImages.value = attachedDrafts
    draftFiles.value = attachedFileDrafts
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
  const slashList = visibleSlashMatches.value
  const mentionList = slashList.length === 0 ? visibleMentionOptions.value : []
  const activeCount = slashList.length > 0 ? slashList.length : mentionList.length

  if (activeCount > 0) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      activePopoverIndex.value = (activePopoverIndex.value + 1) % activeCount
      void scrollActivePopoverItem()
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      activePopoverIndex.value = (activePopoverIndex.value - 1 + activeCount) % activeCount
      void scrollActivePopoverItem()
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      popoverDismissed.value = true
      return
    }
    if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
      e.preventDefault()
      const pickedIdx = Math.min(activePopoverIndex.value, activeCount - 1)
      if (slashList.length > 0) {
        selectSlashSkill(slashList[pickedIdx])
      } else {
        selectMentionOption(mentionList[pickedIdx])
      }
      return
    }
  }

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
  bottom: calc(100% + 8px);
  padding: 5px;
  max-height: 312px;
  overflow-y: auto;
  border-radius: var(--erj-radius-md);
  background: var(--erj-bg-elevated);
  border: 1px solid var(--erj-border-strong);
  box-shadow: var(--erj-shadow-popover);
  display: flex;
  flex-direction: column;
  gap: 1px;
  z-index: 30;
}

.mention-popover::-webkit-scrollbar {
  width: 5px;
}

.mention-popover::-webkit-scrollbar-track {
  background: transparent;
}

.mention-popover::-webkit-scrollbar-thumb {
  background: color-mix(in srgb, var(--erj-ink-muted) 26%, transparent);
  border-radius: 999px;
}

.mention-popover::-webkit-scrollbar-thumb:hover {
  background: color-mix(in srgb, var(--erj-ink-muted) 46%, transparent);
}

.match-row {
  width: 100%;
  height: 30px;
  padding: 0 9px;
  border: none;
  border-radius: var(--erj-radius-sm);
  background: transparent;
  text-align: left;
  font-family: var(--erj-font-body);
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
  transition: background-color 0.11s var(--erj-ease-fast);
}

.match-row.active {
  background: var(--erj-pill-active);
}

.match-icon {
  color: var(--erj-ink-muted);
  flex-shrink: 0;
}

.match-row.active .match-icon {
  color: var(--erj-ink-secondary);
}

.match-name {
  font-size: 13px;
  font-weight: 500;
  line-height: 1.35;
  color: var(--erj-ink-primary);
  white-space: nowrap;
  flex-shrink: 0;
}

.match-name.is-prefix-hit {
  color: var(--erj-link-ink);
}

.match-desc {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  font-weight: 400;
  line-height: 1.35;
  color: var(--erj-ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.plus-popover {
  max-height: min(368px, 50vh);
}

.plus-popover-divider {
  height: 1px;
  margin: 4px 6px;
  background: var(--erj-border-hairline);
  flex-shrink: 0;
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

.composer-shell {
  position: relative;
  border-radius: var(--erj-radius-lg);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-elevated);
  box-shadow: var(--erj-shadow-card);
  overflow: hidden;
  transition:
    border-color 0.14s var(--erj-ease-fast),
    box-shadow 0.14s var(--erj-ease-fast);
}

.composer-shell:focus-within {
  border-color: var(--erj-border-strong);
  box-shadow: var(--erj-shadow-card);
}

.composer-shell.is-compact .composer-box,
.composer-shell.is-tight .composer-box {
  padding: 9px 11px 7px;
}

.composer-shell.is-compact .composer-bar,
.composer-shell.is-tight .composer-bar {
  gap: 4px;
}

.composer-shell.is-compact .bar-left,
.composer-shell.is-compact .bar-right,
.composer-shell.is-tight .bar-left,
.composer-shell.is-tight .bar-right {
  gap: 4px;
}

.composer-shell.is-compact .bar-sep,
.composer-shell.is-tight .bar-sep {
  display: none;
}

.composer-shell.is-compact .ghost-mode-btn,
.composer-shell.is-tight .ghost-mode-btn {
  padding: 2px 6px;
  gap: 4px;
}

.composer-shell.is-compact .ghost-model-btn,
.composer-shell.is-tight .ghost-model-btn {
  padding: 2px 5px;
  max-width: min(156px, 100%);
}

.composer-shell.is-tight .ghost-policy-btn.is-icon-only {
  padding: 2px 5px;
  gap: 2px;
}

.composer-shell.is-ultra-tight .composer-bar,
.composer-shell.is-ultra-tight .bar-left,
.composer-shell.is-ultra-tight .bar-right {
  gap: 2px;
}

.composer-shell.is-ultra-tight .ghost-plus-btn {
  width: 22px;
  height: 22px;
}

.composer-shell.is-ultra-tight .ghost-mode-btn {
  padding: 2px 4px;
  gap: 2px;
}

.composer-shell.is-ultra-tight .ghost-model-btn {
  padding: 2px 3px;
  gap: 2px;
  font-size: 11.5px;
}

.composer-shell.is-ultra-tight .ghost-policy-btn.is-icon-only {
  padding: 2px 3px;
  gap: 1px;
}

.composer-shell.is-ultra-tight :deep(.erj-popover-trigger-wrap.is-shrinkable) {
  min-width: 44px;
}

.composer-shell.is-ultra-tight :deep(.context-ring-inline) {
  padding: 2px 3px;
  gap: 2px;
  font-size: 11px;
}

.composer-box {
  border: none;
  border-radius: 0;
  background: transparent;
  padding: 11px 14px 9px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.composer-textarea {
  width: 100%;
  min-height: 28px;
  padding: 2px 4px 4px 0;
  border: none;
  background: transparent;
  resize: none;
  outline: none;
  overflow-y: hidden;
  overscroll-behavior: contain;
  word-break: break-word;
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size, 14px);
  line-height: 1.62;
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

.bar-left {
  flex: 1 1 0;
  overflow: hidden;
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

.ghost-plus-btn:hover,
.ghost-plus-btn.is-open {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.ghost-mode-btn,
.ghost-model-btn {
  min-height: 26px;
  padding: 2px 7px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-secondary);
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size-sm, 12.5px);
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
  width: auto;
  max-width: min(196px, 100%);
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
  min-width: 0;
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
  padding: 2px 5px;
  border: none;
  border-radius: var(--erj-radius-xs);
  background: transparent;
  font-size: 11px;
  color: var(--erj-ink-muted);
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.11s var(--erj-ease-fast), color 0.11s var(--erj-ease-fast);
}

.telemetry-inline:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.ghost-policy-btn {
  min-height: 26px;
  padding: 2px 7px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-muted);
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size-sm, 12.5px);
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  white-space: nowrap;
}

.ghost-policy-btn:hover,
.ghost-policy-btn.is-open {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.policy-icon {
  flex-shrink: 0;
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
  width: 28px;
  height: 28px;
  border: none;
  border-radius: var(--erj-radius-pill);
  background: var(--erj-cta-bg);
  color: var(--erj-cta-ink);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  transition:
    background-color 0.12s var(--erj-ease-fast),
    color 0.12s var(--erj-ease-fast);
}

.circle-send-btn:hover:not(:disabled) {
  background: var(--erj-cta-hover);
}

.circle-send-btn:disabled {
  background: var(--erj-cta-disabled-bg);
  color: var(--erj-cta-disabled-ink);
  opacity: 1;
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

.hidden-file-input {
  display: none;
}

.composer-shell.is-drag-over {
  border-color: var(--erj-accent) !important;
  box-shadow: 0 0 0 2px var(--erj-accent-border);
}

.drop-overlay {
  position: absolute;
  inset: 0;
  z-index: 12;
  border-radius: inherit;
  background: var(--erj-surface-elevated);
  border: 1.5px dashed var(--erj-accent);
  color: var(--erj-accent);
  font-size: 12.5px;
  font-weight: 500;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  pointer-events: none;
  backdrop-filter: blur(6px);
}

.vision-gate-banner {
  margin: 0;
  padding: 7px 11px;
  border-bottom: 1px solid var(--erj-amber-border);
  background: var(--erj-amber-soft);
  color: var(--erj-amber-ink);
  font-size: 12px;
  display: flex;
  align-items: center;
  gap: 8px;
}

.vision-gate-icon {
  color: var(--erj-amber);
  flex-shrink: 0;
}

.vision-gate-text {
  flex: 1;
  min-width: 0;
  line-height: 1.35;
}

.vision-switch-btn {
  height: 24px;
  padding: 0 9px;
  border: 1px solid var(--erj-amber-border);
  border-radius: 6px;
  background: var(--erj-surface);
  color: var(--erj-ink-primary);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  flex-shrink: 0;
  transition:
    transform 150ms var(--erj-ease-spring),
    border-color 150ms ease,
    background 150ms ease;
}

.vision-switch-btn:hover {
  border-color: var(--erj-amber);
  background: var(--erj-surface-elevated);
}

.vision-switch-btn:active {
  transform: translateY(1px);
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

.erj-pop-row-full {
  width: 100%;
}

.erj-pop-meta-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

/* 统一光学双行纵排卡片菜单（执行模式 / 本地权限共用） */
.erj-stacked-menu {
  min-width: 268px;
  max-width: 296px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border-strong);
  background: var(--erj-bg-elevated);
  box-shadow: var(--erj-shadow-popover);
  overflow: hidden;
  user-select: none;
}

.erj-sm-head {
  padding: 10px 14px 4px;
  font-size: 12px;
  font-weight: 500;
  color: var(--erj-ink-muted);
  line-height: 1.3;
}

.erj-sm-list {
  padding: 4px 6px 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.erj-sm-item {
  width: 100%;
  padding: 8px 10px;
  border: none;
  border-radius: 8px;
  background: transparent;
  display: flex;
  align-items: center;
  gap: 11px;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.13s ease;
}

.erj-sm-item:hover {
  background: var(--erj-surface-subtle);
}

.erj-sm-item.active {
  background: var(--erj-pill-active);
}

.erj-sm-icon {
  color: var(--erj-ink-secondary);
  flex-shrink: 0;
}

.erj-sm-item.active .erj-sm-icon {
  color: var(--erj-ink-primary);
}

.erj-sm-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.erj-sm-title {
  font-size: 13.5px;
  font-weight: 550;
  line-height: 1.35;
  color: var(--erj-ink-primary);
}

.erj-sm-desc {
  font-size: 12px;
  line-height: 1.4;
  color: var(--erj-ink-muted);
}

.erj-sm-check {
  color: var(--erj-ink-primary);
  flex-shrink: 0;
}

.erj-sm-foot {
  border-top: 1px solid var(--erj-border-hairline);
  padding: 6px;
}

.erj-sm-foot-btn {
  width: 100%;
  padding: 7px 10px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 12px;
  line-height: 1.4;
  display: flex;
  align-items: center;
  gap: 9px;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.13s ease, color 0.13s ease;
}

.erj-sm-foot-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.erj-sm-foot-icon {
  flex-shrink: 0;
}

.erj-pop-vision {
  color: var(--erj-ink-muted);
  flex-shrink: 0;
}
</style>
