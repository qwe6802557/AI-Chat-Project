import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import { message } from 'ant-design-vue'
import type { CodeReasoningEffort } from '@erj/shared'
import {
  Brain,
  Code2,
  Compass,
  Flame,
  Gauge,
  Lock,
  MessageSquare,
  Shield,
  ShieldAlert,
  Sparkles,
  Zap,
} from 'lucide-vue-next'
import type {
  ContextMentionKind,
  ContextMentionPayload,
  ExecutionPermissionMode,
} from '../../../../../../electron/ipc/protocol'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAppearanceStore } from '@/stores/appearance'
import { useAuthStore } from '@/stores/auth'
import { useEcosystemStore } from '@/stores/ecosystem'
import { useTelemetryStore } from '@/stores/telemetry'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import {
  MAX_FILES_PER_TURN,
  toRuntimeFileInput,
  UNIVERSAL_FILE_ACCEPT,
  type DraftFileAttachment,
} from '@/utils/file-attachment'
import {
  isWorkspaceImagePath,
  MAX_IMAGES_PER_TURN,
  toRuntimeImageInput,
  type DraftImageAttachment,
} from '@/utils/image-attachment'
import { useComposerAttachments } from './composer-attachments'
import {
  type MentionOptionItem,
  type UnifiedSlashOption,
  formatMentionDesc,
  formatMentionName,
  formatSlashName,
  resolveMentionIcon,
  resolveSlashIcon,
  useComposerMentions,
} from './composer-mentions'

export interface AgentComposerBarProps {
  compact?: boolean
}

export interface AgentComposerBarDomRefs {
  composerShellRef: Ref<HTMLElement | null>
  textareaRef: Ref<HTMLTextAreaElement | null>
  fileInputRef: Ref<HTMLInputElement | null>
  popoverRef: Ref<HTMLElement | null>
  plusPopoverRef: Ref<HTMLElement | null>
  plusBtnRef: Ref<HTMLButtonElement | null>
}

interface PlusMenuActionItem {
  key: string
  skill?: UnifiedSlashOption
  action?: 'image' | 'mention'
}

export const MODE_OPTIONS: Array<{
  value: 'agent' | 'plan' | 'ask'
  label: string
  desc: string
  icon: typeof Code2
}> = [
  { value: 'agent', label: 'Agent', desc: '自主读写源码与终端验证。', icon: Code2 },
  { value: 'plan', label: 'Plan', desc: '只读检索并输出架构规划。', icon: Compass },
  { value: 'ask', label: 'Ask', desc: '仅做只读代码检索与问答。', icon: MessageSquare },
]

export const PERMISSION_OPTIONS: Array<{
  value: ExecutionPermissionMode
  label: string
  desc: string
  icon: typeof Shield
}> = [
  { value: 'strict', label: '严格确认', desc: '写文件、命令与 MCP 均需批准。', icon: Lock },
  { value: 'balanced', label: '受控审批', desc: '改写与只读自动，高危命令审批。', icon: Shield },
  { value: 'turbo', label: '完全访问', desc: '无限制自动运行常规命令与写入。', icon: ShieldAlert },
]

export const EFFORT_OPTIONS: Array<{
  value: CodeReasoningEffort
  label: string
  shortLabel: string
  desc: string
  icon: typeof Brain
}> = [
  { value: 'auto', label: '自动', shortLabel: '自动', desc: '跟随当前模型原生默认思考深度。', icon: Sparkles },
  { value: 'low', label: '低', shortLabel: '低', desc: '极速低开销，适合简单改写与查询。', icon: Zap },
  { value: 'medium', label: '中', shortLabel: '中', desc: '速度与推理深度均衡，适合日常开发。', icon: Gauge },
  { value: 'high', label: '高', shortLabel: '高', desc: '深度推理，适合多模块重构与疑难排障。', icon: Brain },
  { value: 'max', label: '极深', shortLabel: '极深', desc: '拉满推理上限，用于复杂架构攻坚。', icon: Flame },
]

const TEXTAREA_MIN_HEIGHT = 28
const TEXTAREA_MAX_HEIGHT = 280
const TEXTAREA_COMPACT_MAX_HEIGHT = 200

/**
 * Agent 输入舱主逻辑编排：整合文本自适应、`/`与`@`联想、附件处理、快捷`+`菜单与任务提交
 */
export function useAgentComposerBar(
  props: AgentComposerBarProps,
  refs: AgentComposerBarDomRefs,
) {
  const authStore = useAuthStore()
  const appearanceStore = useAppearanceStore()
  const agentStore = useAgentTaskStore()
  const ecosystemStore = useEcosystemStore()
  const telemetryStore = useTelemetryStore()
  const layoutStore = useWorkbenchLayoutStore()

  const shellWidth = ref(560)
  const draft = ref('')
  const caretIndex = ref<number | null>(null)
  const plusMenuOpen = ref(false)
  const plusActiveKey = ref('')
  const modeMenuOpen = ref(false)
  const effortMenuOpen = ref(false)
  const policyMenuOpen = ref(false)
  const activePopoverIndex = ref(0)
  const popoverDismissed = ref(false)
  const contextMentions = ref<ContextMentionPayload[]>([])

  const mentions = useComposerMentions({
    draft,
    caretIndex,
    contextMentions,
    popoverDismissed,
  })
  const attachments = useComposerAttachments(refs.textareaRef)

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

  const isVisionBlocked = computed(
    () =>
      attachments.draftImages.value.length > 0 &&
      !layoutStore.isByokActive &&
      !agentStore.activeModelSupportsVision,
  )

  const recommendedVisionLabel = computed(() => {
    const rec = agentStore.recommendedVisionModel
    if (!rec) return ''
    return rec.plazaMeta?.shortName || rec.modelName || rec.modelId
  })

  const effectiveContextTokens = computed(
    () =>
      agentStore.contextBreakdown.totalUsedTokens +
      attachments.draftFilesEstimatedTokens.value,
  )

  const effectiveContextPercent = computed(() => {
    const max = agentStore.contextBreakdown.maxTokens || 1
    return Math.min(100, Math.round((effectiveContextTokens.value / max) * 100))
  })

  const canSend = computed(
    () =>
      (Boolean(draft.value.trim()) ||
        attachments.draftImages.value.length > 0 ||
        attachments.draftFiles.value.length > 0) &&
      !isVisionBlocked.value,
  )

  watch(
    () => agentStore.activeSessionId,
    () => {
      draft.value = ''
      attachments.resetAttachmentState()
      plusMenuOpen.value = false
      contextMentions.value = []
      mentions.resetMentionState()
    },
  )

  let lastTextareaWidth = 0
  let textareaResizeObserver: ResizeObserver | null = null
  let shellResizeObserver: ResizeObserver | null = null

  const resolveTextareaMaxHeight = (): number => {
    const baseCap = props.compact ? TEXTAREA_COMPACT_MAX_HEIGHT : TEXTAREA_MAX_HEIGHT
    if (typeof window === 'undefined' || !window.innerHeight) return baseCap
    const viewportCap = Math.round(window.innerHeight * (props.compact ? 0.3 : 0.36))
    return Math.max(120, Math.min(baseCap, viewportCap))
  }

  const syncTextareaHeight = () => {
    const el = refs.textareaRef.value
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

  const syncCaretPosition = () => {
    const el = refs.textareaRef.value
    if (!el) return
    const pos = el.selectionStart
    if (typeof pos === 'number') {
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
      const el = refs.textareaRef.value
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
    attachments.draftImages.value = Array.isArray(images)
      ? images.slice(0, MAX_IMAGES_PER_TURN)
      : []
    attachments.draftFiles.value = Array.isArray(files)
      ? files.slice(0, MAX_FILES_PER_TURN)
      : []
    restoreCaret(safePrompt.length)
  }

  const attachContextMention = (mention: ContextMentionPayload) => {
    const key = `${mention.kind}:${mention.value}`
    const exists = contextMentions.value.some((item) => `${item.kind}:${item.value}` === key)
    if (!exists) {
      contextMentions.value.push({ ...mention })
    }
    refs.textareaRef.value?.focus()
  }

  const selectModeOption = (mode: 'agent' | 'plan' | 'ask') => {
    agentStore.mode = mode
    modeMenuOpen.value = false
  }

  const activeModeOption = computed(
    () => MODE_OPTIONS.find((item) => item.value === agentStore.mode) || MODE_OPTIONS[0],
  )

  const activeEffortOption = computed(
    () =>
      EFFORT_OPTIONS.find((item) => item.value === layoutStore.reasoningEffort) ||
      EFFORT_OPTIONS[0],
  )

  const selectEffortOption = (effort: CodeReasoningEffort) => {
    layoutStore.setReasoningEffort(effort)
    effortMenuOpen.value = false
  }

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
    () =>
      [mentions.activeSlashToken.value?.start ?? -1, mentions.activeMentionToken.value?.start ?? -1] as const,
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
    () => [mentions.visibleSlashMatches.value.length, mentions.visibleMentionOptions.value.length] as const,
    () => {
      activePopoverIndex.value = 0
    },
  )

  const plusMenuItems = computed<PlusMenuActionItem[]>(() => [
    ...mentions.discoveredSlashOptions.value.map((skill) => ({
      key: `ws:${skill.command}`,
      skill,
    })),
    ...mentions.builtinSlashOptions.value.map((skill) => ({
      key: `builtin:${skill.command}`,
      skill,
    })),
    { key: 'action:image', action: 'image' },
    { key: 'action:mention', action: 'mention' },
  ])

  const scrollActivePlusItem = async () => {
    await nextTick()
    const activeEl = refs.plusPopoverRef.value?.querySelector<HTMLElement>('.match-row.active')
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ block: 'nearest' })
    }
  }

  const handlePlusOutsideClick = (event: PointerEvent) => {
    const target = event.target as Node | null
    if (!target) return
    if (refs.plusPopoverRef.value?.contains(target) || refs.plusBtnRef.value?.contains(target)) {
      return
    }
    plusMenuOpen.value = false
  }

  const handleCompactSession = async (focus?: string) => {
    if (agentStore.isRunning) return
    if (agentStore.messages.length <= 2) {
      message.info('当前会话较短，暂无需压缩上下文')
      return
    }
    try {
      const cleanFocus = focus?.trim() || undefined
      const ok = await agentStore.compactActiveSession(cleanFocus)
      if (ok) {
        message.success(
          cleanFocus
            ? `已完成会话上下文压缩（已聚焦保留：${cleanFocus.slice(0, 32)}）`
            : '已完成会话上下文结构化压缩',
        )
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

    const token = mentions.activeSlashToken.value
    if (token) {
      const before = draft.value.slice(0, token.start)
      const after = draft.value.slice(token.end)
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
      const caret = mentions.getEffectiveCaret()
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

  const insertAtMentionTrigger = () => {
    const caret = mentions.getEffectiveCaret()
    const before = draft.value.slice(0, caret)
    const after = draft.value.slice(caret)
    const needsSpace = before.length > 0 && !/\s$/.test(before)
    const insertion = `${needsSpace ? ' ' : ''}@`
    draft.value = `${before}${insertion}${after}`
    restoreCaret(before.length + insertion.length)
  }

  const selectPlusSkill = (skill: UnifiedSlashOption) => {
    plusMenuOpen.value = false
    selectSlashSkill(skill)
  }

  const selectPlusImage = () => {
    plusMenuOpen.value = false
    refs.fileInputRef.value?.click()
  }

  const selectPlusMention = () => {
    plusMenuOpen.value = false
    insertAtMentionTrigger()
  }

  const handlePlusKeydown = (event: KeyboardEvent) => {
    if (!plusMenuOpen.value) return
    const items = plusMenuItems.value
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      plusMenuOpen.value = false
      refs.textareaRef.value?.focus()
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

  const togglePlusMenu = () => {
    if (plusMenuOpen.value) {
      plusMenuOpen.value = false
      return
    }
    modeMenuOpen.value = false
    effortMenuOpen.value = false
    policyMenuOpen.value = false
    plusMenuOpen.value = true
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
    const activeEl = refs.popoverRef.value?.querySelector<HTMLElement>('.match-row.active')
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

  const selectMentionOption = (item: MentionOptionItem) => {
    contextMentions.value.push({
      kind: item.kind,
      label: item.label,
      value: item.value,
      inlineContent: item.inlineContent,
    })
    const token = mentions.activeMentionToken.value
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
      void attachments.attachWorkspaceImageFromMention(item.value)
    }
  }

  const removeMention = (kind: ContextMentionKind, value: string) => {
    contextMentions.value = contextMentions.value.filter(
      (item) => !(item.kind === kind && item.value === value),
    )
  }

  const handleSend = async () => {
    let text = draft.value.trim()
    const attachedDrafts = [...attachments.draftImages.value]
    const attachedFileDrafts = [...attachments.draftFiles.value]
    if (!text && attachedDrafts.length === 0 && attachedFileDrafts.length === 0) return
    if (isVisionBlocked.value) {
      message.warning('当前模型不支持图像视觉输入，请先点击切换视觉模型或移除图片')
      return
    }
    const compactCmdMatch =
      attachedDrafts.length === 0 && attachedFileDrafts.length === 0
        ? text.match(/^\/compact(?:\s+([\s\S]+))?$/i)
        : null
    if (compactCmdMatch) {
      draft.value = ''
      await handleCompactSession(compactCmdMatch[1])
      return
    }
    const exactBuiltin =
      attachedDrafts.length === 0 && attachedFileDrafts.length === 0
        ? mentions.builtinSlashOptions.value.find(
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
    const currentMentions = [...contextMentions.value]
    const files = currentMentions.filter((m) => m.kind === 'file').map((m) => m.value)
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
    const activatedSkills =
      activatedSet.size > 0 ? Array.from(activatedSet).slice(0, 3) : undefined
    const runtimeImages =
      attachedDrafts.length > 0 ? attachedDrafts.map(toRuntimeImageInput) : undefined
    const runtimeFiles =
      attachedFileDrafts.length > 0 ? attachedFileDrafts.map(toRuntimeFileInput) : undefined

    draft.value = ''
    contextMentions.value = []
    attachments.draftImages.value = []
    attachments.draftFiles.value = []
    try {
      await agentStore.startTask(text, files, {
        contextMentions: currentMentions,
        images: runtimeImages,
        files: runtimeFiles,
        activatedSkills,
      })
    } catch (err) {
      draft.value = text
      contextMentions.value = currentMentions
      attachments.draftImages.value = attachedDrafts
      attachments.draftFiles.value = attachedFileDrafts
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
    const slashList = mentions.visibleSlashMatches.value
    const mentionList = slashList.length === 0 ? mentions.visibleMentionOptions.value : []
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

  onMounted(() => {
    syncTextareaHeight()
    if (refs.composerShellRef.value) {
      shellWidth.value =
        Math.round(refs.composerShellRef.value.getBoundingClientRect().width) || 560
      if (typeof ResizeObserver !== 'undefined') {
        shellResizeObserver = new ResizeObserver((entries) => {
          const width = entries[0]?.contentRect.width
          if (typeof width === 'number' && width > 0) {
            shellWidth.value = Math.round(width)
          }
        })
        shellResizeObserver.observe(refs.composerShellRef.value)
      }
    }
    if (refs.textareaRef.value && typeof ResizeObserver !== 'undefined') {
      lastTextareaWidth = refs.textareaRef.value.clientWidth
      textareaResizeObserver = new ResizeObserver((entries) => {
        const width = entries[0]?.contentRect.width ?? 0
        if (Math.abs(width - lastTextareaWidth) > 1) {
          lastTextareaWidth = width
          syncTextareaHeight()
        }
      })
      textareaResizeObserver.observe(refs.textareaRef.value)
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', syncTextareaHeight)
    }
  })

  onBeforeUnmount(() => {
    mentions.disposeMentions()
    shellResizeObserver?.disconnect()
    shellResizeObserver = null
    textareaResizeObserver?.disconnect()
    textareaResizeObserver = null
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', syncTextareaHeight)
    }
    detachPlusMenuListeners()
  })

  return {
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
    ...mentions,
    ...attachments,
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
    handleSwitchToVisionModel,
    selectCloudModel,
    handleCompactSession,
    selectSlashSkill,
    selectMentionOption,
    removeMention,
    handleSend,
    handleSteer,
    handleKeydown,
  }
}
