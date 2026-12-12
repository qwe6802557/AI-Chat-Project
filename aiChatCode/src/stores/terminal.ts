import { ref } from 'vue'
import { defineStore } from 'pinia'

export type TerminalThemeMode = 'ceramic-light' | 'slate-dark'
export type BottomDockTab = 'terminal' | 'changes'

/**
 * 底部集成终端与变更面板状态
 */
export const useTerminalStore = defineStore('terminal', () => {
  const dockVisible = ref(false)
  const dockHeight = ref(216)
  const activeTab = ref<BottomDockTab>('terminal')
  const themeMode = ref<TerminalThemeMode>('ceramic-light')
  const activeTerminalId = ref<string | null>(null)
  const backendLabel = ref<'node-pty' | 'spawn' | ''>('')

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

  return {
    dockVisible,
    dockHeight,
    activeTab,
    themeMode,
    activeTerminalId,
    backendLabel,
    toggleDock,
    toggleTheme,
    setActiveTab,
  }
})
