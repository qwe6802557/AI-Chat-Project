import { computed, nextTick, ref, watch } from 'vue'

/** 沙箱控制台单条日志结构 */
export interface ConsoleEntry {
  id: string
  level: 'log' | 'info' | 'warn' | 'error'
  message: string
  time: number
}

/** 沙箱控制台抽屉 Props */
export interface ArtifactConsoleDrawerProps {
  entries: ConsoleEntry[]
}

/** 格式化日志时间戳为 HH:mm:ss */
export function formatConsoleTime(timestamp: number): string {
  const d = new Date(timestamp)
  const pad = (n: number) => n.toString().padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/** 产物沙箱控制台日志过滤、计数与自动滚底逻辑 */
export function useArtifactConsoleDrawer(props: ArtifactConsoleDrawerProps) {
  const isExpanded = ref(false)
  const activeFilter = ref<'all' | 'error' | 'warn' | 'log'>('all')
  const logContainerRef = ref<HTMLDivElement | null>(null)

  const errorCount = computed(() => props.entries.filter((e) => e.level === 'error').length)
  const warnCount = computed(() => props.entries.filter((e) => e.level === 'warn').length)
  const logCount = computed(
    () => props.entries.filter((e) => e.level === 'log' || e.level === 'info').length,
  )

  const filteredEntries = computed(() => {
    if (activeFilter.value === 'all') return props.entries
    if (activeFilter.value === 'error') return props.entries.filter((e) => e.level === 'error')
    if (activeFilter.value === 'warn') return props.entries.filter((e) => e.level === 'warn')
    return props.entries.filter((e) => e.level === 'log' || e.level === 'info')
  })

  const scrollToBottom = () => {
    nextTick(() => {
      if (logContainerRef.value) {
        logContainerRef.value.scrollTop = logContainerRef.value.scrollHeight
      }
    })
  }

  const toggleExpanded = () => {
    isExpanded.value = !isExpanded.value
    if (isExpanded.value) {
      scrollToBottom()
    }
  }

  watch(
    () => props.entries.length,
    () => {
      if (isExpanded.value) {
        scrollToBottom()
      }
    },
  )

  return {
    isExpanded,
    activeFilter,
    logContainerRef,
    errorCount,
    warnCount,
    logCount,
    filteredEntries,
    toggleExpanded,
    formatTime: formatConsoleTime,
  }
}
