import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { ToolCallItem } from '@/interface/chat'
import type { MessageReasoning } from '@/interface/conversation'
import { partitionToolCalls, summarizeRegularToolCalls } from '../../utils/toolCallSummary'

/** 深度思考与常规工具收纳面板 Props */
export interface ChatReasoningPanelProps {
  messageId: string
  reasoning: MessageReasoning
  toolCalls?: ToolCallItem[] | null
}

/** 深度思考面板计时、展开折叠与流式跟随滚动逻辑 */
export function useChatReasoningPanel(props: ChatReasoningPanelProps) {
  const regularTools = computed(() => partitionToolCalls(props.toolCalls).regularTools)
  const toolSummary = computed(() => summarizeRegularToolCalls(regularTools.value))
  const hasRegularTools = computed(() => toolSummary.value.count > 0)

  const isStreaming = computed(() => props.reasoning.status === 'streaming')
  const isWorking = computed(() => isStreaming.value || toolSummary.value.isRunning)
  const isStopped = computed(() => !isWorking.value && props.reasoning.status === 'stopped')
  const panelHasIssue = computed(() => !isWorking.value && toolSummary.value.hasIssue)
  const shouldRender = computed(
    () => Boolean(props.reasoning.content) || isStreaming.value || hasRegularTools.value,
  )
  const toolTrailingMeta = computed(() => {
    if (!hasRegularTools.value) return ''
    return toolSummary.value.progressText || toolSummary.value.durationText
  })

  const userToggled = ref(false)
  const expanded = ref(isWorking.value)
  const hasMountedBody = ref(expanded.value)
  const reasoningScrollRef = ref<HTMLElement | null>(null)
  const isUserScrolledUp = ref(false)
  const elapsedMs = ref<number | null>(null)

  let thinkingStartedAt = 0
  let durationTimer: ReturnType<typeof setInterval> | null = null

  const startTimer = () => {
    if (durationTimer) return
    thinkingStartedAt = Date.now()
    elapsedMs.value = 0
    durationTimer = setInterval(() => {
      elapsedMs.value = Date.now() - thinkingStartedAt
    }, 100)
  }

  const stopTimer = (freeze: boolean) => {
    if (durationTimer) {
      clearInterval(durationTimer)
      durationTimer = null
    }
    if (freeze && thinkingStartedAt > 0) {
      elapsedMs.value = Math.max(100, Date.now() - thinkingStartedAt)
    }
  }

  if (isStreaming.value) {
    startTimer()
  }

  watch(expanded, (val) => {
    if (val) {
      hasMountedBody.value = true
    }
  })

  watch(isStreaming, (streaming, prevStreaming) => {
    if (streaming) {
      startTimer()
      return
    }
    if (prevStreaming) {
      stopTimer(true)
    }
  })

  watch(isWorking, (working, prevWorking) => {
    if (working) {
      if (!userToggled.value) {
        expanded.value = true
      }
      return
    }
    if (prevWorking && !userToggled.value) {
      expanded.value = false
    }
  })

  // 仅在流式思考展开且用户未主动上滑回看时自动跟随滚动到底部
  watch(
    () => props.reasoning.content,
    () => {
      if (!isStreaming.value || !expanded.value || isUserScrolledUp.value) return
      nextTick(() => {
        const el = reasoningScrollRef.value
        if (el) {
          el.scrollTop = el.scrollHeight
        }
      })
    },
  )

  const handleBodyScroll = () => {
    const el = reasoningScrollRef.value
    if (!el) return
    isUserScrolledUp.value = el.scrollHeight - el.scrollTop - el.clientHeight > 24
  }

  const handleToggle = () => {
    userToggled.value = true
    expanded.value = !expanded.value
  }

  const durationLabel = computed(() => {
    if (elapsedMs.value === null) return ''
    const sec = (elapsedMs.value / 1000).toFixed(1)
    return isStreaming.value ? `${sec}s` : `用时 ${sec}s`
  })

  onBeforeUnmount(() => {
    stopTimer(false)
  })

  return {
    regularTools,
    toolSummary,
    hasRegularTools,
    isStreaming,
    isWorking,
    isStopped,
    panelHasIssue,
    shouldRender,
    toolTrailingMeta,
    expanded,
    hasMountedBody,
    reasoningScrollRef,
    durationLabel,
    handleBodyScroll,
    handleToggle,
  }
}
