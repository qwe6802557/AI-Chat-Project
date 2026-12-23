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
                @open-diff="(p) => emit('open-diff', p)"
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
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { Check, ChevronRight, Copy } from 'lucide-vue-next'
import brandLogoUrl from '@/assets/logo.png'
import type {
  FileDiffRecord,
  LocalAgentMessage,
  LocalFileAttachmentMeta,
  LocalFilePreviewPayload,
  LocalGeneratedArtifact,
  LocalToolStep,
  ProposedExecutionPlan,
} from '../../../../../electron/ipc/protocol'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAppearanceStore } from '@/stores/appearance'
import { useAuthStore } from '@/stores/auth'
import { useDiffReviewStore } from '@/stores/diffReview'
import type { DraftFileAttachment } from '@/utils/file-attachment'
import type { DraftImageAttachment } from '@/utils/image-attachment'
import { writeMessageToClipboard } from '@/utils/message-clipboard'
import FileAttachmentPreviewModal from './FileAttachmentPreviewModal.vue'
import FileAttachmentStrip from './FileAttachmentStrip.vue'
import ImageAttachmentStrip from './ImageAttachmentStrip.vue'
import InlineDiffPreviewCard from './InlineDiffPreviewCard.vue'
import ImageLightboxModal from './ImageLightboxModal.vue'
import MarkdownSegmentView from './MarkdownSegmentView.vue'
import MessageFileAttachments from './MessageFileAttachments.vue'
import MessageImageGallery, { type LightboxImageItem } from './MessageImageGallery.vue'
import PlanApprovalCard, { type PlanModelOption } from './PlanApprovalCard.vue'
import ReasoningCollapseCard from './ReasoningCollapseCard.vue'
import StreamingCueBar from './StreamingCueBar.vue'
import ToolStepCard from './ToolStepCard.vue'
import UserMessageActions from './UserMessageActions.vue'

const GENERAL_GREETINGS = [
  '今天想从哪个问题开始？',
  '有什么需要一起梳理或实现的代码吗？',
  '随时告诉我你的想法，我们直接开始。',
  '新会话已就绪，输入需求即可出发。',
  '遇到棘手的 Bug 或新需求了吗？交给我吧。',
]

function buildGreetingPool(username: string): string[] {
  const named = username
    ? [
        `欢迎回来，${username}。要从哪里继续？`,
        `你好，${username}。今天想推进什么任务？`,
        `准备就绪，${username}。随时开始吧。`,
      ]
    : []
  return [...named, ...GENERAL_GREETINGS]
}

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

export interface MessageFileOpenOptions {
  line?: number
  endLine?: number
  column?: number
  hintPaths?: string[]
}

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

const agentStore = useAgentTaskStore()
const appearanceStore = useAppearanceStore()
const authStore = useAuthStore()
const diffStore = useDiffReviewStore()
const lastGreetingIndex = ref(-1)
const greetingSeedKey = ref('')
const emptyGreeting = ref('')

// 按会话与用户维度缓存抽取结果，避免重渲染跳词且保证新建会话不连续撞句
const pickNextGreeting = () => {
  const username = authStore.user?.username?.trim() || ''
  const key = `${props.sessionId}::${username}`
  if (key === greetingSeedKey.value && emptyGreeting.value) return
  greetingSeedKey.value = key
  const pool = buildGreetingPool(username)
  let nextIdx = Math.floor(Math.random() * pool.length)
  if (pool.length > 1 && nextIdx === lastGreetingIndex.value) {
    nextIdx = (nextIdx + 1) % pool.length
  }
  lastGreetingIndex.value = nextIdx
  emptyGreeting.value = pool[nextIdx]
}

watch(
  () => [props.sessionId, authStore.user?.username ?? ''] as const,
  () => {
    pickNextGreeting()
  },
  { immediate: true },
)
const scrollRef = ref<HTMLElement | null>(null)
const runStartedAt = ref<number>(0)
const stickToBottom = ref(true)
const expandedToolGroups = ref<Record<string, boolean>>({})
const lightboxOpen = ref(false)
const lightboxItems = ref<LightboxImageItem[]>([])
const lightboxIndex = ref(0)
const editingMessageId = ref<string | null>(null)
const editingDraft = ref('')
const editingImages = ref<DraftImageAttachment[]>([])
const editingInitialImageIds = ref<string[]>([])
const editingFiles = ref<DraftFileAttachment[]>([])
const editingInitialFileIds = ref<string[]>([])
const filePreviewOpen = ref(false)
const filePreviewTitle = ref('')
const filePreviewLoading = ref(false)
const filePreviewError = ref('')
const filePreviewPayload = ref<LocalFilePreviewPayload | null>(null)
const filePreviewParams = ref<{
  sessionId?: string
  workspaceRoot?: string
  attachmentFileName?: string
  sourcePath?: string
  name?: string
} | null>(null)
const copiedAssistantId = ref<string | null>(null)
const editTextareaRef = ref<HTMLTextAreaElement | HTMLTextAreaElement[] | null>(null)
let scrollRafId: number | null = null
let copiedAssistantTimer: ReturnType<typeof setTimeout> | null = null

const openLightbox = (items: LightboxImageItem[], activeIndex: number) => {
  lightboxItems.value = items
  lightboxIndex.value = activeIndex
  lightboxOpen.value = true
}

const TOOL_COLLAPSE_THRESHOLD = 3

type RenderTimelineSegment =
  | {
      key: string
      kind: 'reasoning'
      content: string
      status: 'thinking' | 'done' | 'stopped'
    }
  | { key: string; kind: 'text'; content: string }
  | { key: string; kind: 'tools'; steps: LocalToolStep[] }

/**
 * 将消息解析为按时间顺序交错渲染的分段序列：
 * - 新会话优先按 msg.segments 真实发生顺序交替呈现思考、旁白与工具批；
 * - 历史无 reasoning 分段或无 segments 的持久化消息保持兼容展示。
 */
const getRenderSegments = (msg: LocalAgentMessage): RenderTimelineSegment[] => {
  const allSteps = msg.toolSteps || []
  if (msg.segments && msg.segments.length > 0) {
    const stepMap = new Map<string, LocalToolStep>()
    for (const step of allSteps) {
      stepMap.set(step.id, step)
    }

    const result: RenderTimelineSegment[] = []
    const seenStepIds = new Set<string>()
    let hasReasoningSegment = false

    for (const seg of msg.segments) {
      if (seg.kind === 'reasoning') {
        if (seg.content.trim()) {
          hasReasoningSegment = true
          result.push({
            key: `${msg.id}:${seg.id}`,
            kind: 'reasoning',
            content: seg.content,
            status: seg.status || 'done',
          })
        }
      } else if (seg.kind === 'text') {
        if (seg.content.trim()) {
          result.push({
            key: `${msg.id}:${seg.id}`,
            kind: 'text',
            content: seg.content,
          })
        }
      } else {
        const steps: LocalToolStep[] = []
        for (const id of seg.stepIds) {
          const found = stepMap.get(id)
          if (found && !seenStepIds.has(id)) {
            seenStepIds.add(id)
            steps.push(found)
          }
        }
        if (steps.length > 0) {
          result.push({
            key: `${msg.id}:${seg.id}`,
            kind: 'tools',
            steps,
          })
        }
      }
    }

    const orphanSteps = allSteps.filter((s) => !seenStepIds.has(s.id))
    if (orphanSteps.length > 0) {
      result.push({
        key: `${msg.id}:orphan-tools`,
        kind: 'tools',
        steps: orphanSteps,
      })
    }

    if (!hasReasoningSegment && msg.reasoning?.trim()) {
      result.unshift({
        key: `${msg.id}:legacy-reasoning`,
        kind: 'reasoning',
        content: msg.reasoning,
        status: msg.reasoningStatus || 'done',
      })
    }

    if (result.length > 0) return result
  }

  const legacy: RenderTimelineSegment[] = []
  if (msg.reasoning?.trim()) {
    legacy.push({
      key: `${msg.id}:legacy-reasoning`,
      kind: 'reasoning',
      content: msg.reasoning,
      status: msg.reasoningStatus || 'done',
    })
  }
  if (allSteps.length > 0) {
    legacy.push({ key: `${msg.id}:legacy-tools`, kind: 'tools', steps: allSteps })
  }
  if (msg.content) {
    legacy.push({ key: `${msg.id}:legacy-text`, kind: 'text', content: msg.content })
  }
  return legacy
}

/**
 * 判断单个工具分段是否需要展示折叠摘要条（>3 步且非详细展开模式）
 */
const shouldShowToolGroupToggle = (steps: LocalToolStep[]): boolean =>
  steps.length > TOOL_COLLAPSE_THRESHOLD

const isToolGroupCollapsed = (segKey: string, steps: LocalToolStep[]): boolean => {
  if (!shouldShowToolGroupToggle(steps)) return false
  if (appearanceStore.sessionDetailMode === 'detailed') return false
  return !expandedToolGroups.value[segKey]
}

const toggleToolGroup = (segKey: string) => {
  expandedToolGroups.value = {
    ...expandedToolGroups.value,
    [segKey]: !expandedToolGroups.value[segKey],
  }
}

/**
 * 折叠状态下仍保持正在执行或等待审批的工具步骤可见，避免遮挡实时进度与人工确认
 */
const getVisibleToolSteps = (segKey: string, steps: LocalToolStep[]): LocalToolStep[] => {
  if (!isToolGroupCollapsed(segKey, steps)) return steps
  return steps.filter(
    (s) =>
      s.status === 'calling' ||
      s.status === 'executing' ||
      s.status === 'pending_approval',
  )
}

/**
 * 聚合多步工具调用的紧凑摘要（对齐 Antigravity 折叠条样式）
 */
const formatToolGroupSummary = (steps: LocalToolStep[]): string => {
  let reads = 0
  let searches = 0
  let edits = 0
  let commands = 0
  let failed = 0
  for (const s of steps) {
    if (s.status === 'error' || s.status === 'rejected') failed += 1
    if (s.name === 'read_file' || s.name === 'load_skill') reads += 1
    else if (s.name === 'grep_search' || s.name === 'list_dir' || s.name === 'git_inspect') {
      searches += 1
    } else if (s.name === 'edit_file' || s.name === 'write_file') edits += 1
    else if (s.name === 'run_command' || s.name === 'diagnostics_gate') commands += 1
  }
  const parts: string[] = [`已执行 ${steps.length} 步工具`]
  if (reads > 0) parts.push(`读取 ${reads}`)
  if (searches > 0) parts.push(`检索 ${searches}`)
  if (edits > 0) parts.push(`改写 ${edits}`)
  if (commands > 0) parts.push(`命令 ${commands}`)
  if (failed > 0) parts.push(`${failed} 项异常`)
  return parts.join(' · ')
}

/**
 * 收集该消息工具调用涉及的真实文件路径，作为简写文件名消歧上下文
 */
const collectMessageHintPaths = (msg: LocalAgentMessage): string[] => {
  const hints = new Set<string>()
  for (const step of msg.toolSteps || []) {
    if (step.changedFilePath) hints.add(step.changedFilePath)
    for (const key of ['path', 'file_path', 'target_file', 'relativePath']) {
      const val = step.args?.[key]
      if (typeof val === 'string' && val.trim()) {
        hints.add(val.trim())
      }
    }
  }
  return Array.from(hints)
}

const parsePositiveAttr = (el: HTMLElement, attr: string): number | undefined => {
  const raw = el.getAttribute(attr)
  if (!raw) return undefined
  const num = Number.parseInt(raw, 10)
  return Number.isFinite(num) && num > 0 ? num : undefined
}

const emitFileRefOpen = (fileEl: HTMLElement, msg: LocalAgentMessage): void => {
  const rawPath = fileEl.getAttribute('data-erj-file-path')
  if (!rawPath) return
  const line = parsePositiveAttr(fileEl, 'data-erj-file-line')
  const endLine = parsePositiveAttr(fileEl, 'data-erj-file-end-line')
  const column = parsePositiveAttr(fileEl, 'data-erj-file-col')
  const hintPaths = collectMessageHintPaths(msg)
  emit('open-file', rawPath, {
    line,
    endLine,
    column,
    hintPaths: hintPaths.length > 0 ? hintPaths : undefined,
  })
}

/**
 * 代理处理 Markdown 代码块一键复制与工作区文件路径点击跳转
 */
const handleMarkdownClick = async (event: MouseEvent, msg: LocalAgentMessage) => {
  const target = event.target as HTMLElement | null
  if (!target) return

  const copyBtn = target.closest<HTMLButtonElement>('.erj-code-copy-btn')
  if (copyBtn) {
    const block = copyBtn.closest('.erj-md-code-block')
    const codeText = block?.querySelector('pre code')?.textContent || ''
    if (!codeText) return
    try {
      await navigator.clipboard.writeText(codeText)
      const prev = copyBtn.textContent || '复制'
      copyBtn.textContent = '已复制'
      copyBtn.classList.add('copied')
      setTimeout(() => {
        copyBtn.textContent = prev
        copyBtn.classList.remove('copied')
      }, 1500)
    } catch {
      message.error('复制代码失败')
    }
    return
  }

  // 优先命中外层 <a> 文件链接（带完整路径与行号），再命中行内 <code> 文件路径
  const fileEl =
    target.closest<HTMLElement>('a.erj-file-link[data-erj-file-path]') ||
    target.closest<HTMLElement>('.erj-file-ref[data-erj-file-path]')
  if (fileEl) {
    event.preventDefault()
    emitFileRefOpen(fileEl, msg)
  }
}

const handleMarkdownKeydown = (event: KeyboardEvent, msg: LocalAgentMessage) => {
  if (event.key !== 'Enter' && event.key !== ' ') return
  const target = event.target as HTMLElement | null
  const fileEl = target?.closest<HTMLElement>('[data-erj-file-path]')
  if (!fileEl) return
  event.preventDefault()
  emitFileRefOpen(fileEl, msg)
}

const isStreamingTextSegment = (msg: LocalAgentMessage, segIdx: number): boolean => {
  if (msg.status !== 'streaming') return false
  const list = getRenderSegments(msg)
  return segIdx === list.length - 1
}

watch(
  () => props.isRunning,
  (running) => {
    if (running) {
      runStartedAt.value = Date.now()
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (scrollRafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(scrollRafId)
    scrollRafId = null
  }
  if (copiedAssistantTimer) {
    clearTimeout(copiedAssistantTimer)
    copiedAssistantTimer = null
  }
})

const showPreStreamCue = computed(() => {
  if (!props.isRunning || props.isAwaitingApproval) return false
  const last = props.messages[props.messages.length - 1]
  return !last || last.role !== 'assistant' || last.status !== 'streaming'
})

const getStreamingCueText = (msg: LocalAgentMessage): string => {
  if (msg.status !== 'streaming' || props.isAwaitingApproval) return ''
  const steps = msg.toolSteps || []
  const hasActiveTool = steps.some(
    (s) =>
      s.status === 'calling' ||
      s.status === 'executing' ||
      s.status === 'pending_approval',
  )
  if (hasActiveTool) return ''
  const hasActiveReasoning =
    Boolean(
      msg.segments?.some(
        (seg) => seg.kind === 'reasoning' && seg.status === 'thinking',
      ),
    ) || (msg.reasoningStatus === 'thinking' && Boolean(msg.reasoning))
  if (hasActiveReasoning) return ''

  if (!msg.content && !msg.reasoning && steps.length === 0) {
    return '正在思考与分析工作区...'
  }
  if (steps.length > 0 && !msg.content) {
    return '分析推理中...'
  }
  return '正在生成回复...'
}

const getInlineDiffsForMessage = (msg: LocalAgentMessage): FileDiffRecord[] => {
  if (!props.showInlineDiff || !msg.toolSteps?.length) return []
  const seen = new Set<string>()
  const result: FileDiffRecord[] = []
  for (const step of msg.toolSteps) {
    if (!step.changedFilePath || seen.has(step.changedFilePath)) continue
    seen.add(step.changedFilePath)
    const rec = diffStore.getTurnFileDiff(msg.turnId, step.changedFilePath)
    if (rec) result.push(rec)
  }
  return result
}

const formatAge = (timestamp: number): string => {
  const diffMin = Math.max(1, Math.round((Date.now() - timestamp) / 60_000))
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.round(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  return `${Math.round(diffHr / 24)}d ago`
}

const copyAssistantMessage = async (msgId: string, content: string) => {
  try {
    await navigator.clipboard.writeText(content)
    copiedAssistantId.value = msgId
    if (copiedAssistantTimer) clearTimeout(copiedAssistantTimer)
    copiedAssistantTimer = setTimeout(() => {
      copiedAssistantId.value = null
      copiedAssistantTimer = null
    }, 1500)
  } catch {
    message.error('复制失败')
  }
}

const copyUserMessage = async (msg: LocalAgentMessage) => {
  try {
    const hydratedImages = msg.images?.length
      ? await agentStore.hydrateMessageImagesToDrafts(msg.images, props.sessionId || undefined)
      : []
    const hydratedFiles = msg.files?.length
      ? agentStore.hydrateMessageFilesToDrafts(msg.files, props.sessionId || undefined)
      : []
    await writeMessageToClipboard({
      text: msg.content,
      images: hydratedImages,
      files: hydratedFiles,
    })
  } catch {
    message.error('复制失败')
  }
}

const removeEditingImage = (id: string) => {
  editingImages.value = editingImages.value.filter((item) => item.id !== id)
}

const removeEditingFile = (id: string) => {
  editingFiles.value = editingFiles.value.filter((item) => item.id !== id)
}

const fetchFilePreview = async (
  params: {
    sessionId?: string
    workspaceRoot?: string
    attachmentFileName?: string
    sourcePath?: string
    name?: string
  },
  sheet?: string,
) => {
  filePreviewParams.value = params
  filePreviewTitle.value = params.name || '文件预览'
  filePreviewOpen.value = true
  filePreviewLoading.value = true
  filePreviewError.value = ''
  try {
    filePreviewPayload.value = await agentStore.resolveFilePreview({
      ...params,
      sheet,
    })
  } catch (err) {
    filePreviewPayload.value = null
    filePreviewError.value = err instanceof Error ? err.message : '预览文件失败'
  } finally {
    filePreviewLoading.value = false
  }
}

const openMessageFilePreview = (file: LocalFileAttachmentMeta) => {
  void fetchFilePreview({
    sessionId: props.sessionId || undefined,
    attachmentFileName: file.attachmentFileName,
    name: file.name,
  })
}

const openEditingFilePreview = (file: DraftFileAttachment) => {
  void fetchFilePreview({
    sessionId: file.existingSessionId || props.sessionId || undefined,
    workspaceRoot: file.existingWorkspaceRoot,
    attachmentFileName: file.existingAttachmentFileName,
    sourcePath: file.sourcePath,
    name: file.name,
  })
}

const openArtifactPreview = (artifact: LocalGeneratedArtifact) => {
  void fetchFilePreview({
    sessionId: props.sessionId || undefined,
    sourcePath: artifact.absolutePath,
    attachmentFileName: artifact.storageFileName,
    name: artifact.name,
  })
}

const handleSwitchFilePreviewSheet = (sheetName: string) => {
  if (!filePreviewParams.value) return
  void fetchFilePreview(filePreviewParams.value, sheetName)
}

const openEditingImageLightbox = (index: number) => {
  const items: LightboxImageItem[] = editingImages.value.map((img) => ({
    id: img.id,
    name: img.name,
    src: img.previewDataUrl,
    width: img.width,
    height: img.height,
    sizeBytes: img.sizeBytes,
    workspaceRelativePath: img.workspaceRelativePath,
  }))
  if (items.length > 0) {
    openLightbox(items, index)
  }
}

const syncEditTextareaHeight = () => {
  const raw = editTextareaRef.value
  const el = Array.isArray(raw) ? raw[0] : raw
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.min(Math.max(el.scrollHeight, 48), 260)}px`
}

const beginInlineEdit = async (msg: LocalAgentMessage) => {
  if (props.isRunning || props.isAwaitingApproval) {
    message.warning('当前任务正在运行，请先停止生成后再编辑')
    return
  }
  editingMessageId.value = msg.id
  editingDraft.value = msg.content
  editingInitialImageIds.value = (msg.images || []).map((img) => img.id)
  editingImages.value = []
  editingInitialFileIds.value = (msg.files || []).map((file) => file.id)
  editingFiles.value = msg.files?.length
    ? agentStore.hydrateMessageFilesToDrafts(msg.files, props.sessionId || undefined)
    : []
  if (msg.images?.length) {
    const loaded = await agentStore.hydrateMessageImagesToDrafts(
      msg.images,
      props.sessionId || undefined,
    )
    if (editingMessageId.value === msg.id) {
      editingImages.value = loaded
    }
  }
  await nextTick()
  const raw = editTextareaRef.value
  const el = Array.isArray(raw) ? raw[0] : raw
  if (el) {
    syncEditTextareaHeight()
    el.focus()
    if (typeof el.setSelectionRange === 'function') {
      el.setSelectionRange(el.value.length, el.value.length)
    }
  }
}

const cancelInlineEdit = () => {
  editingMessageId.value = null
  editingDraft.value = ''
  editingImages.value = []
  editingInitialImageIds.value = []
  editingFiles.value = []
  editingInitialFileIds.value = []
}

const submitInlineEdit = (msg: LocalAgentMessage) => {
  const trimmed = editingDraft.value.trim()
  const hasOriginalImages = editingInitialImageIds.value.length > 0
  const hasOriginalFiles = editingInitialFileIds.value.length > 0
  const keptImageIds = editingImages.value.map((item) => item.id)
  const keptFileIds = editingFiles.value.map((item) => item.id)
  if (!trimmed && keptImageIds.length === 0 && keptFileIds.length === 0) return

  const textChanged = trimmed !== msg.content.trim()
  const imagesChanged =
    editingInitialImageIds.value.length !== keptImageIds.length ||
    editingInitialImageIds.value.some((id, idx) => keptImageIds[idx] !== id)
  const filesChanged =
    editingInitialFileIds.value.length !== keptFileIds.length ||
    editingInitialFileIds.value.some((id, idx) => keptFileIds[idx] !== id)

  cancelInlineEdit()
  if (!textChanged && !imagesChanged && !filesChanged) return
  if (hasOriginalFiles) {
    emit(
      'edit-message',
      msg.id,
      trimmed,
      hasOriginalImages ? keptImageIds : undefined,
      keptFileIds,
    )
  } else if (hasOriginalImages) {
    emit('edit-message', msg.id, trimmed, keptImageIds)
  } else {
    emit('edit-message', msg.id, trimmed)
  }
}

const handleEditKeydown = (event: KeyboardEvent, msg: LocalAgentMessage) => {
  if (event.key === 'Escape') {
    event.preventDefault()
    cancelInlineEdit()
    return
  }
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault()
    submitInlineEdit(msg)
  }
}

const handleRequestRewind = (msg: LocalAgentMessage) => {
  if (props.isRunning || props.isAwaitingApproval) {
    message.warning('当前任务正在运行，请先停止生成后再撤回')
    return
  }
  cancelInlineEdit()
  emit('rewind-message', msg.id)
}

const STICKY_BOTTOM_THRESHOLD_PX = 48

const handleListScroll = () => {
  const el = scrollRef.value
  if (!el) return
  const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
  stickToBottom.value = distanceFromBottom <= STICKY_BOTTOM_THRESHOLD_PX
}

const scheduleStickToBottom = () => {
  if (!stickToBottom.value || !scrollRef.value) return
  if (typeof requestAnimationFrame !== 'function') {
    scrollRef.value.scrollTop = scrollRef.value.scrollHeight
    return
  }
  if (scrollRafId !== null) return
  scrollRafId = requestAnimationFrame(() => {
    scrollRafId = null
    if (stickToBottom.value && scrollRef.value) {
      scrollRef.value.scrollTop = scrollRef.value.scrollHeight
    }
  })
}

watch(
  () => props.sessionId,
  () => {
    cancelInlineEdit()
    stickToBottom.value = true
    void nextTick(scheduleStickToBottom)
  },
)

watch(
  () => {
    const last = props.messages[props.messages.length - 1]
    return `${props.messages.length}:${last?.content.length || 0}:${last?.reasoning?.length || 0}:${last?.toolSteps?.length || 0}:${last?.segments?.length || 0}`
  },
  async () => {
    await nextTick()
    scheduleStickToBottom()
  },
)
</script>

<style scoped>
.message-list {
  flex: 1;
  min-height: 0;
  width: 100%;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-gutter: stable;
  padding: 20px 0 24px;
  container-type: inline-size;
  container-name: msg-list;
}

.message-track {
  display: flex;
  flex-direction: column;
  gap: 18px;
  width: 100%;
  min-width: 0;
  min-height: 100%;
  padding-inline: 28px;
}

.msg-row {
  width: 100%;
  min-width: 0;
  max-width: 100%;
}

.message-list.is-centered .message-track {
  max-width: 740px;
  margin: 0 auto;
}

.empty-agent-state {
  margin: auto;
  width: 100%;
  max-width: 620px;
  padding: 24px 16px 56px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}

.launch-emblem {
  margin-bottom: 18px;
}

/* 浅色通过反相+正片叠底消除黑底方框，深色通过滤色融合画布并呈柔和银灰渐隐 */
.launch-logo-img {
  width: 88px;
  height: 88px;
  object-fit: contain;
  display: block;
  user-select: none;
  pointer-events: none;
  opacity: 0.24;
  filter: invert(1) grayscale(1) brightness(1.08);
  mix-blend-mode: multiply;
  -webkit-mask-image: linear-gradient(180deg, rgba(0, 0, 0, 0.95) 15%, rgba(0, 0, 0, 0.28) 100%);
  mask-image: linear-gradient(180deg, rgba(0, 0, 0, 0.95) 15%, rgba(0, 0, 0, 0.28) 100%);
}

:root[data-theme='dark'] .launch-logo-img {
  opacity: 0.42;
  filter: grayscale(1) brightness(0.78) contrast(1.08);
  mix-blend-mode: screen;
}

.empty-heading {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 24px;
  font-weight: 500;
  letter-spacing: -0.02em;
  line-height: 1.35;
  color: var(--erj-ink-primary);
}

.role-user {
  display: flex;
  justify-content: flex-end;
}

.user-turn-group {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  width: 100%;
  min-width: 0;
  max-width: 100%;
}

.role-user:hover :deep(.user-msg-actions),
.role-user:focus-within :deep(.user-msg-actions) {
  opacity: 1;
  pointer-events: auto;
}

.user-prompt-block {
  width: fit-content;
  max-width: 85%;
  padding: 9px 15px;
  border-radius: 16px;
  background: var(--erj-bg-elevated);
  border: 1px solid var(--erj-border-subtle);
  color: var(--erj-ink-primary);
  font-size: var(--erj-font-size, 14px);
  line-height: 1.62;
  word-break: break-word;
  overflow-wrap: anywhere;
}

.user-prompt-block.is-editing {
  width: min(100%, 620px);
  max-width: 100%;
  padding: 10px 12px 9px;
  border-radius: var(--erj-radius-lg);
  border-color: var(--erj-border-strong);
  box-shadow: var(--erj-shadow-card);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.user-edit-textarea {
  width: 100%;
  min-height: 48px;
  max-height: 260px;
  padding: 2px 4px;
  border: none;
  background: transparent;
  color: var(--erj-ink-primary);
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size, 14px);
  line-height: 1.62;
  resize: none;
  outline: none;
  overflow-y: auto;
}

.user-edit-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 4px;
  border-top: 1px solid var(--erj-border-subtle);
}

.edit-hint {
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.edit-btn-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.edit-act-btn {
  height: 26px;
  padding: 0 10px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-well);
  color: var(--erj-ink-secondary);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition:
    background-color 0.11s var(--erj-ease-fast),
    border-color 0.11s var(--erj-ease-fast),
    color 0.11s var(--erj-ease-fast);
}

.edit-act-btn:not(.is-primary):hover:not(:disabled) {
  border-color: var(--erj-border-strong);
  color: var(--erj-ink-primary);
}

.edit-act-btn.is-primary {
  border-color: var(--erj-cta-bg);
  background: var(--erj-cta-bg);
  color: var(--erj-cta-ink);
}

.edit-act-btn.is-primary:hover:not(:disabled) {
  border-color: var(--erj-cta-hover);
  background: var(--erj-cta-hover);
  color: var(--erj-cta-ink);
}

.edit-act-btn:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}

.user-prompt-text {
  white-space: pre-wrap;
  word-break: break-word;
}

.assistant-block {
  display: flex;
  flex-direction: column;
  gap: 9px;
  width: 100%;
  min-width: 0;
  max-width: 100%;
}

.tool-steps-stack {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  width: 100%;
  min-width: 0;
  max-width: 100%;
}

.tool-group-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 3px 8px 3px 5px;
  margin-left: -5px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid transparent;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 12.5px;
  line-height: 1.4;
  cursor: pointer;
  transition:
    background-color 0.11s var(--erj-ease-fast),
    color 0.11s var(--erj-ease-fast);
}

.tool-group-toggle:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.group-chevron {
  flex-shrink: 0;
  color: var(--erj-ink-muted);
  transition: transform 0.16s ease;
}

.group-chevron.rotated {
  transform: rotate(90deg);
}

.group-summary {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.group-hint {
  flex-shrink: 0;
  font-size: 11.5px;
  color: var(--erj-ink-subtle);
}

.markdown-body {
  width: 100%;
  min-width: 0;
  max-width: 100%;
  font-size: var(--erj-font-size, 14px);
  line-height: 1.72;
  letter-spacing: 0.005em;
  color: var(--erj-ink-primary);
  word-break: break-word;
  overflow-wrap: anywhere;
}

.markdown-body :deep(h1),
.markdown-body :deep(h2),
.markdown-body :deep(h3),
.markdown-body :deep(h4) {
  margin: 18px 0 8px;
  font-weight: 600;
  line-height: 1.42;
  letter-spacing: -0.01em;
  color: var(--erj-ink-primary);
}

.markdown-body :deep(h1:first-child),
.markdown-body :deep(h2:first-child),
.markdown-body :deep(h3:first-child),
.markdown-body :deep(h4:first-child) {
  margin-top: 0;
}

.markdown-body :deep(h1) {
  font-size: calc(var(--erj-font-size, 14px) + 4px);
}

.markdown-body :deep(h2) {
  margin-top: 22px;
  margin-bottom: 10px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--erj-border-hairline);
  font-size: calc(var(--erj-font-size, 14px) + 3px);
}

.markdown-body :deep(h3) {
  font-size: calc(var(--erj-font-size, 14px) + 1px);
}

.markdown-body :deep(h4) {
  font-size: var(--erj-font-size, 14px);
}

.markdown-body :deep(p) {
  margin: 0 0 12px;
}

.markdown-body :deep(p:last-child) {
  margin-bottom: 0;
}

.markdown-body :deep(strong) {
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.markdown-body :deep(a) {
  color: var(--erj-link-ink);
  text-decoration: none;
}

.markdown-body :deep(a:hover) {
  text-decoration: underline;
}

.markdown-body :deep(ul),
.markdown-body :deep(ol) {
  margin: 8px 0 12px;
  padding-left: 20px;
}

.markdown-body :deep(li) {
  margin-bottom: 6px;
  line-height: 1.72;
}

.markdown-body :deep(li:last-child) {
  margin-bottom: 0;
}

.markdown-body :deep(li > ul),
.markdown-body :deep(li > ol) {
  margin: 5px 0 4px;
}

.markdown-body :deep(blockquote) {
  margin: 12px 0;
  padding: 8px 13px;
  border-left: 2.5px solid var(--erj-border-strong);
  border-radius: 0 7px 7px 0;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-secondary);
}

.markdown-body :deep(blockquote > p:last-child) {
  margin-bottom: 0;
}

.markdown-body :deep(hr) {
  margin: 14px 0;
  border: none;
  border-top: 1px solid var(--erj-border-hairline);
}

.markdown-body :deep(.erj-md-table-wrap) {
  margin: 12px 0;
  width: 100%;
  overflow-x: auto;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border-default);
  background: transparent;
}

.markdown-body :deep(table) {
  width: 100%;
  border-collapse: collapse;
  border-spacing: 0;
  font-size: calc(var(--erj-font-size, 14px) - 0.5px);
  line-height: 1.6;
}

.markdown-body :deep(thead) {
  background: var(--erj-bento-card-bg);
}

.markdown-body :deep(th) {
  padding: 9px 13px;
  text-align: left;
  font-weight: 600;
  color: var(--erj-ink-secondary);
  white-space: nowrap;
  border-bottom: 1px solid var(--erj-border);
}

.markdown-body :deep(td) {
  padding: 9px 13px;
  vertical-align: top;
  color: var(--erj-ink-primary);
  border-bottom: 1px solid var(--erj-border-hairline);
  font-variant-numeric: tabular-nums;
}

.markdown-body :deep(td code:not(.hljs)) {
  white-space: nowrap;
}

.markdown-body :deep(tbody tr:last-child td) {
  border-bottom: none;
}

.markdown-body :deep(tbody tr:hover) {
  background: var(--erj-surface-subtle);
}

.markdown-body :deep(.erj-md-code-block) {
  margin: 12px 0;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-well);
  overflow: hidden;
}

.markdown-body :deep(.erj-code-head) {
  height: 30px;
  padding: 0 10px 0 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-chrome);
  user-select: none;
}

.markdown-body :deep(.erj-code-lang) {
  font-family: var(--erj-font-mono);
  font-size: 11.5px;
  font-weight: 500;
  color: var(--erj-ink-muted);
  text-transform: lowercase;
}

.markdown-body :deep(.erj-code-copy-btn) {
  height: 22px;
  padding: 0 8px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 11.5px;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.markdown-body :deep(.erj-code-copy-btn:hover) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.markdown-body :deep(.erj-code-copy-btn.copied) {
  color: var(--erj-mint);
  background: var(--erj-mint-soft);
}

.markdown-body :deep(.erj-md-pre) {
  margin: 0;
  padding: 12px 14px;
  background: transparent;
  overflow-x: auto;
  font-family: var(--erj-font-mono);
  font-size: calc(var(--erj-code-font-size, 14px) - 1px);
  line-height: 1.62;
}

/* 轻量化无边框行内代码：消除中文混排中大量代码块造成的视觉割裂 */
.markdown-body :deep(code:not(.hljs)) {
  padding: 1.5px 5px;
  margin: 0 1.5px;
  border-radius: var(--erj-radius-xs);
  border: none;
  background: var(--erj-inline-code-bg);
  color: var(--erj-inline-code-ink);
  font-family: var(--erj-font-mono);
  font-size: 0.87em;
  font-weight: 450;
  line-height: 1.45;
}

/* 可点击直达分屏编辑器的工作区文件路径引用（纯色无底块轻盈态，悬停柔蓝强调且折行不断裂） */
.markdown-body :deep(code.erj-file-ref) {
  padding: 1px 3px;
  margin: 0;
  background: transparent;
  cursor: pointer;
  color: var(--erj-link-ink);
  -webkit-box-decoration-break: clone;
  box-decoration-break: clone;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.markdown-body :deep(code.erj-file-ref:hover),
.markdown-body :deep(code.erj-file-ref:focus-visible) {
  background: var(--erj-accent-soft);
  color: var(--erj-link-ink);
  text-decoration: underline;
  text-underline-offset: 2px;
  outline: none;
}

.markdown-body :deep(a.erj-file-link) {
  color: var(--erj-link-ink);
  cursor: pointer;
}

.markdown-body :deep(a.erj-file-link code.erj-file-ref) {
  color: inherit;
}

.markdown-body :deep(pre code) {
  padding: 0;
  margin: 0;
  border: none;
  background: transparent;
  font-family: var(--erj-font-mono);
  font-size: inherit;
  font-weight: 400;
  color: inherit;
}

/* 双主题代码语法高亮（由 tokens.css 语义变量按深浅主题实时切换；注释取消斜体避免中文伪斜体锯齿） */
.markdown-body :deep(.hljs-comment),
.markdown-body :deep(.hljs-quote) {
  color: var(--erj-hljs-comment);
  font-style: normal;
}

.markdown-body :deep(.hljs-keyword),
.markdown-body :deep(.hljs-selector-tag),
.markdown-body :deep(.hljs-subst) {
  color: var(--erj-hljs-keyword);
}

.markdown-body :deep(.hljs-string),
.markdown-body :deep(.hljs-doctag),
.markdown-body :deep(.hljs-regexp) {
  color: var(--erj-hljs-string);
}

.markdown-body :deep(.hljs-number),
.markdown-body :deep(.hljs-literal),
.markdown-body :deep(.hljs-variable),
.markdown-body :deep(.hljs-template-variable) {
  color: var(--erj-hljs-number);
}

.markdown-body :deep(.hljs-title),
.markdown-body :deep(.hljs-section),
.markdown-body :deep(.hljs-title.function_) {
  color: var(--erj-hljs-title);
}

.markdown-body :deep(.hljs-type),
.markdown-body :deep(.hljs-built_in),
.markdown-body :deep(.hljs-title.class_) {
  color: var(--erj-hljs-type);
}

.markdown-body :deep(.hljs-attr),
.markdown-body :deep(.hljs-property),
.markdown-body :deep(.hljs-attribute) {
  color: var(--erj-hljs-attr);
}

.markdown-body :deep(.hljs-meta),
.markdown-body :deep(.hljs-symbol) {
  color: var(--erj-hljs-title);
}

.msg-error {
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--erj-coral-soft);
  color: var(--erj-coral);
  font-size: 12px;
}

.msg-stopped-note {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.assistant-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
}

.turn-act-btn {
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.turn-act-btn:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.turn-act-btn .is-copied {
  color: var(--erj-mint);
}

.turn-age {
  font-size: 12px;
  color: var(--erj-ink-subtle);
}

@container msg-list (max-width: 360px) {
  .message-track {
    padding-inline: 12px;
  }

  .user-prompt-block {
    max-width: 95%;
    padding: 8px 12px;
  }
}
</style>
