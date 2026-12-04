import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
  getPresentationThemeOption,
  normalizeAccentHex,
  PRESENTATION_THEME_OPTIONS,
} from '@/constants/presentationThemes'
import type {
  PptStylePreference,
  PresentationDensity,
  PresentationThemeId,
  PresentationVisualMode,
} from '@/interface/presentation'

const STORAGE_KEY = 'erj_ppt_style_preference_v1'
const VALID_THEME_IDS = new Set<string>(PRESENTATION_THEME_OPTIONS.map((t) => t.id))
const VALID_VISUAL_MODES = new Set<PresentationVisualMode>(['none', 'editorial', 'showcase'])

const VISUAL_MODE_LABELS: Record<PresentationVisualMode, string> = {
  none: '纯矢量',
  editorial: '精装配图',
  showcase: '画报配图',
}

interface PersistedPptStyle {
  theme?: PresentationThemeId
  customAccentHex?: string
  density?: PresentationDensity
  includeSpeakerNotes?: boolean
  visualMode?: PresentationVisualMode
}

function loadPersistedStyle(): PersistedPptStyle {
  if (typeof window === 'undefined' || !window.localStorage) return {}
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as PersistedPptStyle
    return {
      theme: parsed.theme && VALID_THEME_IDS.has(parsed.theme) ? parsed.theme : undefined,
      customAccentHex: normalizeAccentHex(parsed.customAccentHex),
      density:
        parsed.density === 'executive' || parsed.density === 'detailed'
          ? parsed.density
          : undefined,
      includeSpeakerNotes: Boolean(parsed.includeSpeakerNotes),
      visualMode:
        parsed.visualMode && VALID_VISUAL_MODES.has(parsed.visualMode)
          ? parsed.visualMode
          : undefined,
    }
  } catch {
    return {}
  }
}

/**
 * PPT 视觉风格与排版偏好 Store（持久化到 localStorage，随聊天请求按需透传）
 */
export const usePresentationStyleStore = defineStore('presentationStyle', () => {
  const initial = loadPersistedStyle()

  const theme = ref<PresentationThemeId>(initial.theme || 'editorial_cobalt')
  const customAccentHex = ref<string>(initial.customAccentHex || '')
  const density = ref<PresentationDensity>(initial.density || 'executive')
  const includeSpeakerNotes = ref<boolean>(initial.includeSpeakerNotes ?? false)
  const visualMode = ref<PresentationVisualMode>(initial.visualMode || 'editorial')

  const persist = () => {
    if (typeof window === 'undefined' || !window.localStorage) return
    try {
      const payload: PersistedPptStyle = {
        theme: theme.value,
        customAccentHex: customAccentHex.value || undefined,
        density: density.value,
        includeSpeakerNotes: includeSpeakerNotes.value,
        visualMode: visualMode.value,
      }
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
    } catch {
      // 忽略无痕模式或存储配额异常
    }
  }

  const activeThemeOption = computed(() => getPresentationThemeOption(theme.value))
  const effectiveAccentColor = computed(
    () => normalizeAccentHex(customAccentHex.value) || activeThemeOption.value.accent,
  )
  const visualModeLabel = computed(() => VISUAL_MODE_LABELS[visualMode.value] || '精装配图')

  const setTheme = (next: PresentationThemeId) => {
    if (!VALID_THEME_IDS.has(next)) return
    theme.value = next
    persist()
  }

  const setCustomAccentHex = (raw?: string | null) => {
    customAccentHex.value = normalizeAccentHex(raw)
    persist()
  }

  const setDensity = (next: PresentationDensity) => {
    density.value = next
    persist()
  }

  const setIncludeSpeakerNotes = (next: boolean) => {
    includeSpeakerNotes.value = Boolean(next)
    persist()
  }

  const setVisualMode = (next: PresentationVisualMode) => {
    if (!VALID_VISUAL_MODES.has(next)) return
    visualMode.value = next
    persist()
  }

  const reset = () => {
    theme.value = 'editorial_cobalt'
    customAccentHex.value = ''
    density.value = 'executive'
    includeSpeakerNotes.value = false
    visualMode.value = 'editorial'
    persist()
  }

  const toRequestPayload = (): PptStylePreference => {
    const normalizedHex = normalizeAccentHex(customAccentHex.value)
    return {
      theme: theme.value,
      ...(normalizedHex ? { customAccentHex: normalizedHex } : {}),
      density: density.value,
      includeSpeakerNotes: includeSpeakerNotes.value,
      visualMode: visualMode.value,
    }
  }

  return {
    theme,
    customAccentHex,
    density,
    includeSpeakerNotes,
    visualMode,
    visualModeLabel,
    activeThemeOption,
    effectiveAccentColor,
    setTheme,
    setCustomAccentHex,
    setDensity,
    setIncludeSpeakerNotes,
    setVisualMode,
    reset,
    toRequestPayload,
  }
})
