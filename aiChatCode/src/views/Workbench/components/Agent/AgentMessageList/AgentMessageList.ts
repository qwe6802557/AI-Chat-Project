import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import type {
  FileDiffRecord,
  LocalAgentMessage,
  LocalFileAttachmentMeta,
  LocalFilePreviewPayload,
  LocalGeneratedArtifact,
  LocalToolStep,
  ProposedExecutionPlan,
} from '../../../../../../electron/ipc/protocol'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAppearanceStore } from '@/stores/appearance'
import { useAuthStore } from '@/stores/auth'
import { useDiffReviewStore } from '@/stores/diffReview'
import type { DraftFileAttachment } from '@/utils/file-attachment'
import type { DraftImageAttachment } from '@/utils/image-attachment'
import { writeMessageToClipboard } from '@/utils/message-clipboard'
import type { LightboxImageItem } from '../MessageImageGallery.vue'
import type { PlanModelOption } from '../PlanApprovalCard.vue'

/** 点击消息内联文件路径跳转时的定位参数与消歧候选路径 */
export interface MessageFileOpenOptions {
  line?: number
  endLine?: number
  column?: number
  hintPaths?: string[]
}

/** AgentMessageList 组件 Props 契约 */
export interface AgentMessageListProps {
  messages: LocalAgentMessage[]
  sessionId: string
  centered: boolean
  showInlineDiff: boolean
  defaultExecutorModelId: string
  modelOptions: PlanModelOption[]
  isRunning: boolean
  isAwaitingApproval: boolean
  currentStepIndex: number
  allowUserMutations: boolean
}

/** AgentMessageList 组件事件回调签名 */
export interface AgentMessageListEmit {
  (e: 'open-diff', relativePath: string): void
  (e: 'open-file', relativePath: string, options?: MessageFileOpenOptions): void
  (e: 'approve-plan', messageId: string, executorModelId?: string): void
  (e: 'revise-plan', plan: ProposedExecutionPlan): void
  (e: 'rewind-message', messageId: string): void
  (
    e: 'edit-message',
    messageId: string,
    content: string,
    keptImageIds?: string[],
    keptFileIds?: string[],
  ): void
}

/** 按时间顺序交错呈现的渲染分段 */
export type RenderTimelineSegment =
  | {
      key: string
      kind: 'reasoning'
      content: string
      status: 'thinking' | 'done' | 'stopped'
    }
  | { key: string; kind: 'text'; content: string }
  | { key: string; kind: 'tools'; steps: LocalToolStep[] }

const GENERAL_GREETINGS = [
  '今天想从哪个问题开始？',
  '有什么需要一起梳理或实现的代码吗？',
  '随时告诉我你的想法，我们直接开始。',
  '新会话已就绪，输入需求即可出发。',
  '遇到棘手的 Bug 或新需求了吗？交给我吧。',
]

const TOOL_COLLAPSE_THRESHOLD = 3
const STICKY_BOTTOM_THRESHOLD_PX = 48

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

/**
 * 将消息解析为按时间顺序交错渲染的分段序列：
 * - 新会话优先按 msg.segments 真实发生顺序交替呈现思考、旁白与工具批；
 * - 历史无 reasoning 分段或无 segments 的持久化消息保持兼容展示。
 */
export function getRenderSegments(msg: LocalAgentMessage): RenderTimelineSegment[] {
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

/** 聚合多步工具调用的紧凑摘要 */
export function formatToolGroupSummary(steps: LocalToolStep[]): string {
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

/** 收集该消息工具调用涉及的真实文件路径，作为简写文件名消歧上下文 */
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

const formatAge = (timestamp: number): string => {
  const diffMin = Math.max(1, Math.round((Date.now() - timestamp) / 60_000))
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.round(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  return `${Math.round(diffHr / 24)}d ago`
}

/**
 * Agent 消息流列表核心逻辑
 * 涵盖分段渲染、工具批折叠、内联编辑重发、图片灯箱、附件/产物预览、Markdown 代码复制与自动粘底滚动
 */
export function useAgentMessageList(
  props: AgentMessageListProps,
  emit: AgentMessageListEmit,
) {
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
  const expandedCompactedDigests = ref<Record<string, boolean>>({})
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

  const isCompactedDigestExpanded = (msgId: string): boolean =>
    Boolean(expandedCompactedDigests.value[msgId])

  const toggleCompactedDigest = (msgId: string) => {
    expandedCompactedDigests.value = {
      ...expandedCompactedDigests.value,
      [msgId]: !expandedCompactedDigests.value[msgId],
    }
  }

  const formatCompactedDigestTitle = (msg: LocalAgentMessage): string => {
    const meta = msg.compactedMeta
    const modeLabel = meta?.reason === 'auto' ? '自动压缩检查点' : '上下文压缩检查点'
    const parts: string[] = [modeLabel]
    if (meta?.compressedMessageCount) {
      parts.push(`已压缩 ${meta.compressedMessageCount} 条`)
    }
    if (meta?.focus) {
      const clean = meta.focus.trim()
      parts.push(`聚焦：${clean.length > 36 ? `${clean.slice(0, 36)}…` : clean}`)
    }
    return parts.join(' · ')
  }

  /** 折叠状态下仍保持正在执行、等待审批或含浏览器视觉截屏成果的步骤可见，避免遮挡实时进度与可视化结果 */
  const getVisibleToolSteps = (segKey: string, steps: LocalToolStep[]): LocalToolStep[] => {
    if (!isToolGroupCollapsed(segKey, steps)) return steps
    return steps.filter(
      (s) =>
        s.status === 'calling' ||
        s.status === 'executing' ||
        s.status === 'pending_approval' ||
        Boolean(s.browserScreenshot),
    )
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

  /** 代理处理 Markdown 代码块一键复制与工作区文件路径点击跳转 */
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
        msg.segments?.some((seg) => seg.kind === 'reasoning' && seg.status === 'thinking'),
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

  /** 进入历史用户消息的内联编辑模式并回填原图与原附件 */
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

  return {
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
  }
}
