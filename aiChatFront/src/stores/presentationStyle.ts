import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
  getPresentationThemeOption,
  normalizeAccentHex,
  PRESENTATION_THEME_OPTIONS,
} from '@/constants/presentationThemes'
import {
  deleteBrandLogo,
  fetchBrandLogo,
  uploadBrandLogo,
} from '@/api/presentation'
import type {
  BrandLogoInfo,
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
  brandName?: string
  brandLogoEnabled?: boolean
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
      brandName: typeof parsed.brandName === 'string' ? parsed.brandName.trim().slice(0, 32) : '',
      brandLogoEnabled:
        typeof parsed.brandLogoEnabled === 'boolean' ? parsed.brandLogoEnabled : true,
    }
  } catch {
    return {}
  }
}

/**
 * PPT 视觉风格、配图档位与企业品牌套件 Store
 */
export const usePresentationStyleStore = defineStore('presentationStyle', () => {
  const initial = loadPersistedStyle()

  const theme = ref<PresentationThemeId>(initial.theme || 'editorial_cobalt')
  const customAccentHex = ref<string>(initial.customAccentHex || '')
  const density = ref<PresentationDensity>(initial.density || 'executive')
  const includeSpeakerNotes = ref<boolean>(initial.includeSpeakerNotes ?? false)
  const visualMode = ref<PresentationVisualMode>(initial.visualMode || 'editorial')
  const brandName = ref<string>(initial.brandName || '')
  const brandLogoEnabled = ref<boolean>(initial.brandLogoEnabled ?? true)
  const brandLogo = ref<BrandLogoInfo | null>(null)
  const brandLogoLoaded = ref<boolean>(false)
  const brandLogoLoading = ref<boolean>(false)

  const persist = () => {
    if (typeof window === 'undefined' || !window.localStorage) return
    try {
      const payload: PersistedPptStyle = {
        theme: theme.value,
        customAccentHex: customAccentHex.value || undefined,
        density: density.value,
        includeSpeakerNotes: includeSpeakerNotes.value,
        visualMode: visualMode.value,
        brandName: brandName.value.trim() || undefined,
        brandLogoEnabled: brandLogoEnabled.value,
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

  const ensureBrandLogoLoaded = async (force = false) => {
    if (brandLogoLoading.value || (brandLogoLoaded.value && !force)) return
    brandLogoLoading.value = true
    try {
      const res = await fetchBrandLogo()
      brandLogo.value = res?.data?.brandLogo || null
      brandLogoLoaded.value = true
    } catch {
      // 未登录或网络波动时静默跳过，避免阻断风格面板打开
    } finally {
      brandLogoLoading.value = false
    }
  }

  const uploadUserLogo = async (file: File) => {
    brandLogoLoading.value = true
    try {
      const res = await uploadBrandLogo(file)
      const uploaded = res?.data?.brandLogo
      if (!uploaded) {
        throw new Error('服务端未返回有效 Logo 信息')
      }
      brandLogo.value = uploaded
      brandLogoLoaded.value = true
      brandLogoEnabled.value = true
      persist()
      return uploaded
    } finally {
      brandLogoLoading.value = false
    }
  }

  const removeUserLogo = async () => {
    brandLogoLoading.value = true
    try {
      await deleteBrandLogo()
      brandLogo.value = null
      brandLogoLoaded.value = true
      persist()
    } finally {
      brandLogoLoading.value = false
    }
  }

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

  const setBrandName = (raw: string) => {
    brandName.value = (raw || '').slice(0, 32)
    persist()
  }

  const setBrandLogoEnabled = (enabled: boolean) => {
    brandLogoEnabled.value = Boolean(enabled)
    persist()
  }

  const reset = () => {
    theme.value = 'editorial_cobalt'
    customAccentHex.value = ''
    density.value = 'executive'
    includeSpeakerNotes.value = false
    visualMode.value = 'editorial'
    brandName.value = ''
    brandLogoEnabled.value = true
    persist()
  }

  const toRequestPayload = (): PptStylePreference => {
    const normalizedHex = normalizeAccentHex(customAccentHex.value)
    const trimmedBrandName = brandName.value.trim()
    const activeLogoId =
      brandLogoEnabled.value && brandLogo.value?.logoId ? brandLogo.value.logoId : undefined
    return {
      theme: theme.value,
      ...(normalizedHex ? { customAccentHex: normalizedHex } : {}),
      density: density.value,
      includeSpeakerNotes: includeSpeakerNotes.value,
      visualMode: visualMode.value,
      ...(activeLogoId ? { brandLogoId: activeLogoId } : {}),
      ...(trimmedBrandName ? { brandName: trimmedBrandName } : {}),
    }
  }

  return {
    theme,
    customAccentHex,
    density,
    includeSpeakerNotes,
    visualMode,
    visualModeLabel,
    brandName,
    brandLogoEnabled,
    brandLogo,
    brandLogoLoaded,
    brandLogoLoading,
    activeThemeOption,
    effectiveAccentColor,
    ensureBrandLogoLoaded,
    uploadUserLogo,
    removeUserLogo,
    setTheme,
    setCustomAccentHex,
    setDensity,
    setIncludeSpeakerNotes,
    setVisualMode,
    setBrandName,
    setBrandLogoEnabled,
    reset,
    toRequestPayload,
  }
})
