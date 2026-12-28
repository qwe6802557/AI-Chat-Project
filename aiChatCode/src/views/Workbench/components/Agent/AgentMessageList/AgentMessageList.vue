<template>
  <div
    ref="scrollRef"
    class="message-list"
    :class="{ 'is-centered': centered }"
    @scroll.passive="handleListScroll"
  >
    <div class="message-track">
      <div v-if="messages.length === 0" class="empty-agent-state">
        <div class="launch-emblem" aria-hidden="true">
          <img :src="brandLogoUrl" alt="" class="launch-logo-img" />
        </div>
        <h1 class="empty-heading">{{ emptyGreeting }}</h1>
      </div>

      <div
        v-for="msg in messages"
        :key="msg.id"
        :class="['msg-row', `role-${msg.role}`]"
      >
        <div v-if="msg.role === 'user'" class="user-turn-group">
          <div
            v-if="editingMessageId === msg.id"
            class="user-prompt-block is-editing"
          >
            <ImageAttachmentStrip
              v-if="editingImages.length > 0"
              :images="editingImages"
              @remove="removeEditingImage"
              @preview="openEditingImageLightbox"
            />
            <FileAttachmentStrip
              v-if="editingFiles.length > 0"
              :files="editingFiles"
              @remove="removeEditingFile"
              @preview="openEditingFilePreview"
            />
            <textarea
              ref="editTextareaRef"
              v-model="editingDraft"
              class="user-edit-textarea"
              rows="2"
              placeholder="编辑消息内容..."
              @input="syncEditTextareaHeight"
              @keydown="handleEditKeydown($event, msg)"
            />
            <div class="user-edit-footer">
              <span class="edit-hint mono-num">Ctrl+Enter 发送 · Esc 取消</span>
              <div class="edit-btn-group">
                <button
                  type="button"
                  class="edit-act-btn"
                  @click="cancelInlineEdit"
                >
                  取消
                </button>
                <button
                  type="button"
                  class="edit-act-btn is-primary"
                  :disabled="!editingDraft.trim() && editingImages.length === 0 && editingFiles.length === 0"
                  @click="submitInlineEdit(msg)"
                >
                  保存并重发
                </button>
              </div>
            </div>
          </div>
          <div v-else class="user-prompt-block">
            <MessageImageGallery
              v-if="msg.images && msg.images.length > 0"
              :images="msg.images"
              :session-id="sessionId"
              @open-lightbox="openLightbox"
            />
            <MessageFileAttachments
              v-if="msg.files && msg.files.length > 0"
              :files="msg.files"
              @preview-file="openMessageFilePreview"
            />
            <div v-if="msg.content" class="user-prompt-text">{{ msg.content }}</div>
          </div>

          <UserMessageActions
            v-if="editingMessageId !== msg.id"
            :age-label="formatAge(msg.timestamp)"
            :has-copy-text="Boolean(msg.content.trim() || msg.images?.length || msg.files?.length)"
            :allow-mutations="allowUserMutations"
            :busy="isRunning || isAwaitingApproval"
            @copy="copyUserMessage(msg)"
            @rewind="handleRequestRewind(msg)"
            @edit="beginInlineEdit(msg)"
          />
        </div>

        <div v-else-if="msg.compactedDigest" class="compacted-digest-card">
          <button
            type="button"
            class="compacted-digest-head"
            :aria-expanded="isCompactedDigestExpanded(msg.id)"
            @click="toggleCompactedDigest(msg.id)"
          >
            <ChevronsDownUp :size="13.5" :stroke-width="1.6" class="compacted-icon" />
            <span class="compacted-title">{{ formatCompactedDigestTitle(msg) }}</span>
            <span class="compacted-toggle-label">
              {{ isCompactedDigestExpanded(msg.id) ? '收起摘要' : '查看摘要' }}
            </span>
            <ChevronRight
              :size="13"
              :stroke-width="1.6"
              :class="['group-chevron', { rotated: isCompactedDigestExpanded(msg.id) }]"
            />
          </button>
          <div v-if="isCompactedDigestExpanded(msg.id)" class="compacted-digest-body">
            <MarkdownSegmentView
              :content="msg.content"
              :streaming="false"
              @click="handleMarkdownClick($event, msg)"
              @keydown="handleMarkdownKeydown($event, msg)"
            />
          </div>
        </div>

        <div v-else class="assistant-block">
          <template v-for="(seg, segIdx) in getRenderSegments(msg)" :key="seg.key">
            <ReasoningCollapseCard
              v-if="seg.kind === 'reasoning'"
              :content="seg.content"
              :status="seg.status"
            />

            <div v-else-if="seg.kind === 'tools'" class="tool-steps-stack">
              <button
                v-if="shouldShowToolGroupToggle(seg.steps)"
                type="button"
                class="tool-group-toggle"
                @click="toggleToolGroup(seg.key)"
              >
                <ChevronRight
                  :size="13.5"
                  :stroke-width="1.7"
                  :class="['group-chevron', { rotated: !isToolGroupCollapsed(seg.key, seg.steps) }]"
                />
                <span class="group-summary">{{ formatToolGroupSummary(seg.steps) }}</span>
                <span class="group-hint">
                  {{ isToolGroupCollapsed(seg.key, seg.steps) ? '展开明细' : '收起' }}
                </span>
              </button>

              <ToolStepCard
                v-for="step in getVisibleToolSteps(seg.key, seg.steps)"
                :key="step.id"
                :step="step"
                :session-id="sessionId"
                @open-diff="(p) => emit('open-diff', p)"
                @preview-image="(item) => openLightbox([item], 0)"
              />
            </div>

            <MarkdownSegmentView
              v-else
              :content="seg.content"
              :streaming="isStreamingTextSegment(msg, segIdx)"
              @click="handleMarkdownClick($event, msg)"
              @keydown="handleMarkdownKeydown($event, msg)"
            />
          </template>

          <InlineDiffPreviewCard
            v-for="diff in getInlineDiffsForMessage(msg)"
            :key="`${msg.id}-${diff.relativePath}`"
            :diff="diff"
            @open-diff="(p) => emit('open-diff', p)"
          />

          <PlanApprovalCard
            v-if="msg.proposedPlan"
            :plan="msg.proposedPlan"
            :executor-model-id="defaultExecutorModelId"
            :model-options="modelOptions"
            :disabled="isRunning"
            @approve="(execId) => emit('approve-plan', msg.id, execId)"
            @revise="(plan) => emit('revise-plan', plan)"
            @open-file="(p) => emit('open-file', p)"
          />

          <MessageFileAttachments
            v-if="msg.artifacts && msg.artifacts.length > 0"
            :artifacts="msg.artifacts"
            @preview-artifact="openArtifactPreview"
          />

          <div v-if="msg.error" class="msg-error">{{ msg.error }}</div>

          <div v-if="msg.status === 'stopped'" class="msg-stopped-note">
            已停止当前任务生成
          </div>

          <StreamingCueBar
            v-if="getStreamingCueText(msg)"
            :text="getStreamingCueText(msg)"
            :started-at="runStartedAt"
          />

          <div v-if="msg.content && msg.status !== 'streaming'" class="assistant-actions">
            <button
              type="button"
              class="turn-act-btn"
              :title="copiedAssistantId === msg.id ? '已复制' : '复制回复内容'"
              @click="copyAssistantMessage(msg.id, msg.content)"
            >
              <Check v-if="copiedAssistantId === msg.id" :size="13.5" :stroke-width="1.8" class="is-copied" />
              <Copy v-else :size="13.5" :stroke-width="1.6" />
            </button>
            <span class="turn-age mono-num">{{ formatAge(msg.timestamp) }}</span>
          </div>
        </div>
      </div>

      <div
        v-if="showPreStreamCue"
        class="msg-row role-assistant"
      >
        <StreamingCueBar text="正在建立连接并分析任务..." :started-at="runStartedAt" />
      </div>
    </div>

    <ImageLightboxModal
      :open="lightboxOpen"
      :items="lightboxItems"
      :initial-index="lightboxIndex"
      @close="lightboxOpen = false"
    />

    <FileAttachmentPreviewModal
      :open="filePreviewOpen"
      :title="filePreviewTitle"
      :loading="filePreviewLoading"
      :error="filePreviewError"
      :preview="filePreviewPayload"
      @close="filePreviewOpen = false"
      @switch-sheet="handleSwitchFilePreviewSheet"
    />
  </div>
</template>

<script setup lang="ts">
import { Check, ChevronRight, ChevronsDownUp, Copy } from 'lucide-vue-next'
import brandLogoUrl from '@/assets/logo.png'
import type {
  LocalAgentMessage,
  ProposedExecutionPlan,
} from '../../../../../../electron/ipc/protocol'
import FileAttachmentPreviewModal from '../FileAttachmentPreviewModal.vue'
import FileAttachmentStrip from '../FileAttachmentStrip.vue'
import ImageAttachmentStrip from '../ImageAttachmentStrip.vue'
import InlineDiffPreviewCard from '../InlineDiffPreviewCard.vue'
import ImageLightboxModal from '../ImageLightboxModal.vue'
import MarkdownSegmentView from '../MarkdownSegmentView.vue'
import MessageFileAttachments from '../MessageFileAttachments.vue'
import MessageImageGallery from '../MessageImageGallery.vue'
import PlanApprovalCard, { type PlanModelOption } from '../PlanApprovalCard.vue'
import ReasoningCollapseCard from '../ReasoningCollapseCard.vue'
import StreamingCueBar from '../StreamingCueBar.vue'
import ToolStepCard from '../ToolStepCard.vue'
import UserMessageActions from '../UserMessageActions.vue'
import { type MessageFileOpenOptions, useAgentMessageList } from './AgentMessageList'

const props = withDefaults(
  defineProps<{
    messages: LocalAgentMessage[]
    sessionId?: string
    centered?: boolean
    showInlineDiff?: boolean
    defaultExecutorModelId?: string
    modelOptions?: PlanModelOption[]
    isRunning?: boolean
    isAwaitingApproval?: boolean
    currentStepIndex?: number
    allowUserMutations?: boolean
  }>(),
  {
    sessionId: '',
    centered: false,
    showInlineDiff: true,
    defaultExecutorModelId: '',
    modelOptions: () => [],
    isRunning: false,
    isAwaitingApproval: false,
    currentStepIndex: 0,
    allowUserMutations: true,
  },
)

const emit = defineEmits<{
  'open-diff': [relativePath: string]
  'open-file': [relativePath: string, options?: MessageFileOpenOptions]
  'approve-plan': [messageId: string, executorModelId?: string]
  'revise-plan': [plan: ProposedExecutionPlan]
  'rewind-message': [messageId: string]
  'edit-message': [
    messageId: string,
    content: string,
    keptImageIds?: string[],
    keptFileIds?: string[],
  ]
}>()

const {
  scrollRef,
  editTextareaRef,
  emptyGreeting,
  runStartedAt,
  lightboxOpen,
  lightboxItems,
  lightboxIndex,
  editingMessageId,
  editingDraft,
  editingImages,
  editingFiles,
  filePreviewOpen,
  filePreviewTitle,
  filePreviewLoading,
  filePreviewError,
  filePreviewPayload,
  copiedAssistantId,
  showPreStreamCue,
  openLightbox,
  getRenderSegments,
  shouldShowToolGroupToggle,
  isToolGroupCollapsed,
  toggleToolGroup,
  isCompactedDigestExpanded,
  toggleCompactedDigest,
  formatCompactedDigestTitle,
  getVisibleToolSteps,
  formatToolGroupSummary,
  handleMarkdownClick,
  handleMarkdownKeydown,
  isStreamingTextSegment,
  getStreamingCueText,
  getInlineDiffsForMessage,
  formatAge,
  copyAssistantMessage,
  copyUserMessage,
  removeEditingImage,
  removeEditingFile,
  openMessageFilePreview,
  openEditingFilePreview,
  openArtifactPreview,
  handleSwitchFilePreviewSheet,
  openEditingImageLightbox,
  syncEditTextareaHeight,
  beginInlineEdit,
  cancelInlineEdit,
  submitInlineEdit,
  handleEditKeydown,
  handleRequestRewind,
  handleListScroll,
} = useAgentMessageList(props, emit)
</script>

<style scoped lang="scss" src="./AgentMessageList.scss"></style>
