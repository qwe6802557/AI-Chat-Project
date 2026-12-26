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

              <!-- 思考力度选择器：按需动态调节推理预算 -->
              <ErjPopover
                v-model:open="effortMenuOpen"
                placement="top-start"
                :min-width="248"
                :max-width="280"
                :disabled="agentStore.isRunning"
                plain
              >
                <template #trigger>
                  <button
                    type="button"
                    :class="[
                      'ghost-effort-btn',
                      `effort-${layoutStore.reasoningEffort}`,
                      { 'is-open': effortMenuOpen },
                    ]"
                    :disabled="agentStore.isRunning"
                    :title="`思考力度：${activeEffortOption.label}（点击切换自动/低/中/高/极深）`"
                  >
                    <component
                      :is="activeEffortOption.icon"
                      :size="12.5"
                      :stroke-width="1.5"
                      class="effort-icon"
                    />
                    <span v-if="!isTightBar" class="effort-word">{{ activeEffortOption.shortLabel }}</span>
                    <ChevronDown :size="10.5" :stroke-width="1.5" class="caret" />
                  </button>
                </template>
                <div class="erj-stacked-menu is-effort-menu" role="menu" aria-label="思考力度">
                  <div class="erj-sm-head">思考力度</div>
                  <div class="erj-sm-list">
                    <button
                      v-for="item in EFFORT_OPTIONS"
                      :key="`effort-${item.value}`"
                      type="button"
                      :class="['erj-sm-item', { active: layoutStore.reasoningEffort === item.value }]"
                      role="menuitemradio"
                      :aria-checked="layoutStore.reasoningEffort === item.value"
                      @click="selectEffortOption(item.value)"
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
                        v-if="layoutStore.reasoningEffort === item.value"
                        :size="14"
                        :stroke-width="1.5"
                        class="erj-sm-check"
                      />
                    </button>
                  </div>
                </div>
              </ErjPopover>

              <ContextRingMeter
                :percent="effectiveContextPercent"
                :estimated-tokens="effectiveContextTokens"
                :instructions-tokens="agentStore.contextBreakdown.instructionsTokens"
                :conversation-tokens="agentStore.contextBreakdown.conversationTokens + draftFilesEstimatedTokens"
                :max-tokens="agentStore.contextBreakdown.maxTokens"
                :cached-prompt-tokens="agentStore.contextBreakdown.cachedPromptTokens"
                :cache-hit-rate="agentStore.contextBreakdown.cacheHitRate"
                :measured="agentStore.contextBreakdown.source === 'measured'"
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
import { ref } from 'vue'
import {
  AlertTriangle,
  ArrowRight,
  AtSign,
  Check,
  ChevronDown,
  Eye,
  Paperclip,
  Plus,
  SlidersHorizontal,
  Square,
  X,
  Zap,
} from 'lucide-vue-next'
import ErjPopover from '@/components/ErjPopover.vue'
import ContextRingMeter from '../ContextRingMeter.vue'
import FileAttachmentPreviewModal from '../FileAttachmentPreviewModal.vue'
import FileAttachmentStrip from '../FileAttachmentStrip.vue'
import ImageAttachmentStrip from '../ImageAttachmentStrip.vue'
import ImageLightboxModal from '../ImageLightboxModal.vue'
import NewSessionContextBar from '../NewSessionContextBar'
import { type AgentComposerBarProps, useAgentComposerBar } from './AgentComposerBar'

const props = withDefaults(defineProps<AgentComposerBarProps>(), {
  compact: false,
})

const composerShellRef = ref<HTMLElement | null>(null)
const textareaRef = ref<HTMLTextAreaElement | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)
const popoverRef = ref<HTMLElement | null>(null)
const plusPopoverRef = ref<HTMLElement | null>(null)
const plusBtnRef = ref<HTMLButtonElement | null>(null)

const {
  UNIVERSAL_FILE_ACCEPT,
  MODE_OPTIONS,
  EFFORT_OPTIONS,
  PERMISSION_OPTIONS,
  appearanceStore,
  agentStore,
  telemetryStore,
  layoutStore,
  draft,
  plusMenuOpen,
  plusActiveKey,
  modeMenuOpen,
  effortMenuOpen,
  policyMenuOpen,
  activePopoverIndex,
  contextMentions,
  isNewSession,
  isTightBar,
  isPolicyCompact,
  isUltraTightBar,
  composerPlaceholder,
  isVisionBlocked,
  recommendedVisionLabel,
  effectiveContextTokens,
  effectiveContextPercent,
  canSend,
  activeModeOption,
  activeEffortOption,
  modelOptions,
  activeModelLabel,
  dualRoleHint,
  activePermissionOption,
  sandboxLabel,
  telemetryText,
  builtinSlashOptions,
  discoveredSlashOptions,
  visibleSlashMatches,
  isSlashPrefixMatch,
  visibleMentionOptions,
  draftImages,
  draftFiles,
  draftPreviewOpen,
  draftPreviewLoading,
  draftPreviewError,
  draftPreviewPayload,
  draftPreviewTarget,
  isDragOver,
  composerLightboxOpen,
  composerLightboxIndex,
  draftFilesEstimatedTokens,
  composerLightboxItems,
  resolveSlashIcon,
  formatSlashName,
  resolveMentionIcon,
  formatMentionName,
  formatMentionDesc,
  syncCaretPosition,
  applyStarterPrompt,
  restoreDraft,
  attachContextMention,
  selectModeOption,
  selectEffortOption,
  selectPermissionOption,
  openTerminalPermissionSettings,
  togglePlusMenu,
  selectPlusSkill,
  selectPlusImage,
  selectPlusMention,
  handleFileInputChange,
  handlePaste,
  handleDragEnter,
  handleDragOver,
  handleDragLeave,
  handleDrop,
  removeDraftImage,
  removeDraftFile,
  openDraftFilePreview,
  handleSwitchDraftPreviewSheet,
  openComposerLightbox,
  handleSwitchToVisionModel,
  selectCloudModel,
  handleCompactSession,
  selectSlashSkill,
  selectMentionOption,
  removeMention,
  handleSend,
  handleSteer,
  handleKeydown,
} = useAgentComposerBar(props, {
  composerShellRef,
  textareaRef,
  fileInputRef,
  popoverRef,
  plusPopoverRef,
  plusBtnRef,
})

defineExpose({
  applyStarterPrompt,
  restoreDraft,
  attachContextMention,
})
</script>

<style scoped lang="scss" src="./AgentComposerBar.scss"></style>
<style lang="scss" src="./AgentComposerBar.global.scss"></style>
