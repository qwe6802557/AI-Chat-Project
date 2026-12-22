import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useTerminalStore } from './terminal'

export type ThemePreference = 'system' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'
export type ContrastMode = 'default' | 'high'
export type SessionDetailMode = 'default' | 'detailed'
export type UiFontPreset = 'Plus Jakarta Sans' | 'Instrument Sans' | 'System UI'
export type CodeFontSize = 12 | 14 | 16

export interface PersistedAppearanceState {
  themePreference: ThemePreference
  contrast: ContrastMode
  sessionDetailMode: SessionDetailMode
  uiFontPreset: UiFontPreset
  codeFontSize: CodeFontSize
  fontScaleVersion?: number
  lightAccent: string
  darkAccent: string
}

const STORAGE_KEY = 'erj_code_appearance_v1'
const FONT_SCALE_VERSION = 2

export const LIGHT_ACCENT_PRESETS = ['#2563EB', '#2F75C3', '#0284C7', '#059669'] as const
export const DARK_ACCENT_PRESETS = ['#3B82F6', '#2F71E3', '#38BDF8', '#10B981'] as const

const UI_FONT_STACKS: Record<UiFontPreset, string> = {
  'Plus Jakarta Sans':
    "'Plus Jakarta Sans', 'PingFang SC', 'Microsoft YaHei UI', 'Microsoft YaHei', -apple-system, BlinkMacSystemFont, sans-serif",
  'Instrument Sans':
    "'Instrument Sans', 'PingFang SC', 'Microsoft YaHei UI', 'Microsoft YaHei', -apple-system, BlinkMacSystemFont, sans-serif",
  'System UI':
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei UI', 'Microsoft YaHei', sans-serif",
}

const DEFAULT_STATE: PersistedAppearanceState = {
  themePreference: 'system',
  contrast: 'default',
  sessionDetailMode: 'default',
  uiFontPreset: 'Instrument Sans',
  codeFontSize: 14,
  fontScaleVersion: FONT_SCALE_VERSION,
  lightAccent: '#2563EB',
  darkAccent: '#3B82F6',
}

function readPersistedAppearance(): PersistedAppearanceState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_STATE }
    const parsed = JSON.parse(raw) as Partial<PersistedAppearanceState>
    return {
      themePreference:
        parsed.themePreference === 'light' ||
        parsed.themePreference === 'dark' ||
        parsed.themePreference === 'system'
          ? parsed.themePreference
          : DEFAULT_STATE.themePreference,
      contrast: parsed.contrast === 'high' ? 'high' : 'default',
      sessionDetailMode:
        parsed.sessionDetailMode === 'detailed' ? 'detailed' : 'default',
      uiFontPreset:
        parsed.uiFontPreset && parsed.uiFontPreset in UI_FONT_STACKS
          ? parsed.uiFontPreset
          : DEFAULT_STATE.uiFontPreset,
      codeFontSize:
        parsed.fontScaleVersion === FONT_SCALE_VERSION &&
        (parsed.codeFontSize === 12 ||
          parsed.codeFontSize === 14 ||
          parsed.codeFontSize === 16)
          ? parsed.codeFontSize
          : DEFAULT_STATE.codeFontSize,
      fontScaleVersion: FONT_SCALE_VERSION,
      lightAccent:
        typeof parsed.lightAccent === 'string' && parsed.lightAccent.startsWith('#')
          ? parsed.lightAccent
          : DEFAULT_STATE.lightAccent,
      darkAccent:
        typeof parsed.darkAccent === 'string' && parsed.darkAccent.startsWith('#')
          ? parsed.darkAccent
          : DEFAULT_STATE.darkAccent,
    }
  } catch {
    return { ...DEFAULT_STATE }
  }
}

function detectSystemDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

/**
 * 全局外观与双主题状态引擎（支持系统/浅色/深色三态、对比度、字号、强调色与 Antigravity 设置面板）
 */
export const useAppearanceStore = defineStore('appearance', () => {
  const initial = readPersistedAppearance()

  const themePreference = ref<ThemePreference>(initial.themePreference)
  const systemPrefersDark = ref<boolean>(detectSystemDark())
  const contrast = ref<ContrastMode>(initial.contrast)
  const sessionDetailMode = ref<SessionDetailMode>(initial.sessionDetailMode)
  const uiFontPreset = ref<UiFontPreset>(initial.uiFontPreset)
  const codeFontSize = ref<CodeFontSize>(initial.codeFontSize)
  const lightAccent = ref<string>(initial.lightAccent)
  const darkAccent = ref<string>(initial.darkAccent)
  const settingsOpen = ref(false)
  const activeSettingsSection = ref<
    'general' | 'appearance' | 'shortcuts' | 'models' | 'terminal'
  >('appearance')

  let mediaListenerBound = false

  const resolvedTheme = computed<ResolvedTheme>(() => {
    if (themePreference.value === 'system') {
      return systemPrefersDark.value ? 'dark' : 'light'
    }
    return themePreference.value
  })

  const isDark = computed(() => resolvedTheme.value === 'dark')

  const activeAccent = computed(() =>
    isDark.value ? darkAccent.value : lightAccent.value,
  )

  const persist = () => {
    try {
      const payload: PersistedAppearanceState = {
        themePreference: themePreference.value,
        contrast: contrast.value,
        sessionDetailMode: sessionDetailMode.value,
        uiFontPreset: uiFontPreset.value,
        codeFontSize: codeFontSize.value,
        fontScaleVersion: FONT_SCALE_VERSION,
        lightAccent: lightAccent.value,
        darkAccent: darkAccent.value,
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
    } catch {
      // 忽略存储异常
    }
  }

  const applyToDocument = (syncTerminal = true) => {
    if (typeof document !== 'undefined') {
      const root = document.documentElement
      root.dataset.theme = resolvedTheme.value
      root.dataset.contrast = contrast.value
      root.style.colorScheme = resolvedTheme.value
      root.style.setProperty('--erj-accent', activeAccent.value)
      root.style.setProperty('--erj-font-body', UI_FONT_STACKS[uiFontPreset.value])
      root.style.setProperty('--erj-font-size', `${codeFontSize.value}px`)
      root.style.setProperty('--erj-font-size-sm', `${codeFontSize.value - 1}px`)
      root.style.setProperty('--erj-code-font-size', `${codeFontSize.value}px`)
    }
    if (typeof window !== 'undefined' && window.erjCodeAPI?.setWindowTheme) {
      void window.erjCodeAPI.setWindowTheme(resolvedTheme.value).catch(() => undefined)
    }
    if (syncTerminal) {
      try {
        const terminalStore = useTerminalStore()
        terminalStore.themeMode = isDark.value ? 'slate-dark' : 'ceramic-light'
      } catch {
        // Pinia 未挂载或独立测试时忽略
      }
    }
  }

  const initAppearance = () => {
    systemPrefersDark.value = detectSystemDark()
    applyToDocument(true)

    if (
      !mediaListenerBound &&
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function'
    ) {
      mediaListenerBound = true
      const mql = window.matchMedia('(prefers-color-scheme: dark)')
      const onChange = (event: MediaQueryListEvent) => {
        systemPrefersDark.value = event.matches
        if (themePreference.value === 'system') {
          applyToDocument(true)
        }
      }
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', onChange)
      }
    }
  }

  const setThemePreference = (next: ThemePreference) => {
    themePreference.value = next
    persist()
    applyToDocument(true)
  }

  const setContrast = (next: ContrastMode) => {
    contrast.value = next
    persist()
    applyToDocument(false)
  }

  const setSessionDetailMode = (next: SessionDetailMode) => {
    sessionDetailMode.value = next
    persist()
  }

  const setUiFontPreset = (next: UiFontPreset) => {
    uiFontPreset.value = next
    persist()
    applyToDocument(false)
  }

  const setCodeFontSize = (next: CodeFontSize) => {
    codeFontSize.value = next
    persist()
    applyToDocument(false)
  }

  const setAccentColor = (mode: ResolvedTheme, hex: string) => {
    if (mode === 'dark') darkAccent.value = hex
    else lightAccent.value = hex
    persist()
    applyToDocument(false)
  }

  const openSettings = (
    section: 'general' | 'appearance' | 'shortcuts' | 'models' | 'terminal' = 'appearance',
  ) => {
    activeSettingsSection.value = section
    settingsOpen.value = true
  }

  const closeSettings = () => {
    settingsOpen.value = false
  }

  const toggleSettings = () => {
    settingsOpen.value = !settingsOpen.value
  }

  return {
    themePreference,
    systemPrefersDark,
    resolvedTheme,
    isDark,
    contrast,
    sessionDetailMode,
    uiFontPreset,
    codeFontSize,
    lightAccent,
    darkAccent,
    activeAccent,
    settingsOpen,
    activeSettingsSection,
    initAppearance,
    setThemePreference,
    setContrast,
    setSessionDetailMode,
    setUiFontPreset,
    setCodeFontSize,
    setAccentColor,
    openSettings,
    closeSettings,
    toggleSettings,
  }
})
