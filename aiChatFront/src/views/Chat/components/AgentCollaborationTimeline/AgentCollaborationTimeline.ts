import { computed, ref, watch } from 'vue'
import type { SwarmTimelineEvent } from '@/interface/chat'

/** 多智能体协同编排时间线 Props */
export interface AgentCollaborationTimelineProps {
  timeline: SwarmTimelineEvent[]
  /** 当前消息是否仍处于流式生成中 */
  streaming?: boolean
  /** 初始是否展开，对话场景历史态默认收起为单行轻量条 */
  defaultExpanded?: boolean
  /** 流式或运行结束收敛后是否自动折叠为单行轻量条 */
  autoCollapseOnComplete?: boolean
}

/** 将协同节点状态码映射为中文展示文案 */
export function getCollaborationStatusText(status: SwarmTimelineEvent['status']): string {
  switch (status) {
    case 'running':
      return '执行中'
    case 'completed':
      return '已就绪'
    case 'failed':
      return '异常阻断'
    case 'skipped':
      return '分支跳过'
    default:
      return status
  }
}

/** 多智能体协同时间线展开折叠与状态汇总逻辑 */
export function useAgentCollaborationTimeline(props: AgentCollaborationTimelineProps) {
  const hasRunningNode = computed(() =>
    props.timeline.some((evt) => evt.status === 'running'),
  )
  const isActiveFlow = computed(() => Boolean(props.streaming || hasRunningNode.value))
  const isAnyFailed = computed(() =>
    props.timeline.some((evt) => evt.status === 'failed'),
  )

  const summaryDurationLabel = computed(() => {
    const maxDuration = props.timeline.reduce((acc, evt) => {
      const val = Number(evt.durationMs || 0)
      return val > acc ? val : acc
    }, 0)
    if (maxDuration <= 0) return ''
    return maxDuration >= 1000 ? `${(maxDuration / 1000).toFixed(1)}s` : `${maxDuration}ms`
  })

  const summaryStatusClass = computed(() => {
    if (isActiveFlow.value) return 'is-running'
    if (isAnyFailed.value) return 'is-failed'
    return 'is-completed'
  })

  const userToggled = ref(false)
  const isExpanded = ref((props.defaultExpanded ?? true) || isActiveFlow.value)

  watch(isActiveFlow, (active, prevActive) => {
    if (!props.autoCollapseOnComplete || userToggled.value) return
    if (active) {
      isExpanded.value = true
    } else if (prevActive && !active) {
      isExpanded.value = false
    }
  })

  const toggleExpand = () => {
    userToggled.value = true
    isExpanded.value = !isExpanded.value
  }

  const resetCollapseStyles = (el: Element) => {
    const htmlEl = el as HTMLElement
    htmlEl.style.height = ''
    htmlEl.style.opacity = ''
  }

  const onCollapseBeforeEnter = (el: Element) => {
    const htmlEl = el as HTMLElement
    htmlEl.style.height = '0px'
    htmlEl.style.opacity = '0'
  }

  const onCollapseEnter = (el: Element) => {
    const htmlEl = el as HTMLElement
    // 强制触发重排，确保浏览器从 0px 起点平滑过渡到实际高度
    void htmlEl.offsetHeight
    htmlEl.style.height = `${htmlEl.scrollHeight}px`
    htmlEl.style.opacity = '1'
  }

  const onCollapseAfterEnter = (el: Element) => {
    resetCollapseStyles(el)
  }

  const onCollapseBeforeLeave = (el: Element) => {
    const htmlEl = el as HTMLElement
    const currentHeight = htmlEl.getBoundingClientRect().height || htmlEl.scrollHeight
    htmlEl.style.height = `${currentHeight}px`
    htmlEl.style.opacity = '1'
  }

  const onCollapseLeave = (el: Element) => {
    const htmlEl = el as HTMLElement
    void htmlEl.offsetHeight
    htmlEl.style.height = '0px'
    htmlEl.style.opacity = '0'
  }

  const onCollapseAfterLeave = (el: Element) => {
    resetCollapseStyles(el)
  }

  return {
    isActiveFlow,
    isAnyFailed,
    summaryDurationLabel,
    summaryStatusClass,
    isExpanded,
    toggleExpand,
    resetCollapseStyles,
    onCollapseBeforeEnter,
    onCollapseEnter,
    onCollapseAfterEnter,
    onCollapseBeforeLeave,
    onCollapseLeave,
    onCollapseAfterLeave,
    getStatusText: getCollaborationStatusText,
  }
}
