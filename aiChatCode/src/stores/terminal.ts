import { ref } from 'vue'
import { defineStore } from 'pinia'

export type TerminalThemeMode = 'ceramic-light' | 'slate-dark'
export type BottomDockTab = 'terminal' | 'changes'

const MAX_RECENT_LINES = 120
const ANSI_ESC_RE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[ -/]*[@-~]`, 'g')

/**
 * 底部集成终端、最近输出缓冲（供 @terminal 引用）与变更面板状态
 */
export const useTerminalStore = defineStore('terminal', () => {
  const dockVisible = ref(false)
  const dockHeight = ref(216)
  const activeTab = ref<BottomDockTab>('terminal')
  const themeMode = ref<TerminalThemeMode>('ceramic-light')
  const activeTerminalId = ref<string | null>(null)
  const backendLabel = ref<'node-pty' | 'spawn' | ''>('')
  const sshHostId = ref<string | null>(null)
  const boundWorkspaceRoot = ref<string>('')
  const exited = ref(false)
  const recentLines = ref<string[]>([])

  const toggleDock = () => {
    dockVisible.value = !dockVisible.value
  }

  const toggleTheme = () => {
    themeMode.value =
      themeMode.value === 'ceramic-light' ? 'slate-dark' : 'ceramic-light'
  }

  const setActiveTab = (tab: BottomDockTab) => {
    activeTab.value = tab
    dockVisible.value = true
  }

  /**
   * 剥离 ANSI 控制序列并将终端增量输出写入环形行缓冲
   */
  const appendTerminalOutput = (rawChunk: string) => {
    if (!rawChunk) return
    const clean = rawChunk.replace(ANSI_ESC_RE, '').replace(/\r/g, '')
    const incoming = clean.split('\n').filter((line) => line.trim().length > 0)
    if (incoming.length === 0) return
    recentLines.value = [...recentLines.value, ...incoming].slice(-MAX_RECENT_LINES)
  }

  const clearRecentOutput = () => {
    recentLines.value = []
  }

  const getRecentTerminalSnapshot = (): string => {
    if (recentLines.value.length === 0) {
      return '[终端当前无输出记录]'
    }
    return recentLines.value.join('\n')
  }

  return {
    dockVisible,
    dockHeight,
    activeTab,
    themeMode,
    activeTerminalId,
    backendLabel,
    sshHostId,
    boundWorkspaceRoot,
    exited,
    recentLines,
    toggleDock,
    toggleTheme,
    setActiveTab,
    appendTerminalOutput,
    clearRecentOutput,
    getRecentTerminalSnapshot,
  }
})
