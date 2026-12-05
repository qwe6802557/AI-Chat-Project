import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
  getPresentationThemeOption,
  normalizeAccentHex,
  PRESENTATION_THEME_OPTIONS,
} from '@/constants/presentationThemes'
import {
  createBrandPreset,
  deleteBrandLogo,
  deleteBrandPreset,
  fetchBrandLogo,
  fetchBrandPresets,
  updateBrandPreset,
  uploadBrandLogo,
} from '@/api/presentation'
import type {
  BrandLogoInfo,
  BrandPresetItem,
  CreateBrandPresetPayload,
  PptStylePreference,
  PresentationDensity,
  PresentationThemeId,
  PresentationVisualMode,
  UpdateBrandPresetPayload,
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
  activePresetId?: string | null
}

function loadPersistedStyle(): { data: PersistedPptStyle; hasPersisted: boolean } {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { data: {}, hasPersisted: false }
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return { data: {}, hasPersisted: false }
    const parsed = JSON.parse(raw) as PersistedPptStyle
    return {
      hasPersisted: true,
      data: {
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
        activePresetId:
          typeof parsed.activePresetId === 'string' && parsed.activePresetId.trim()
            ? parsed.activePresetId.trim()
            : null,
      },
    }
  } catch {
    return { data: {}, hasPersisted: false }
  }
}

/**
 * PPT 视觉风格、配图档位与多套企业品牌方案 Store
 */
export const usePresentationStyleStore = defineStore('presentationStyle', () => {
  const loadedState = loadPersistedStyle()
  const initial = loadedState.data
  const hadInitialPersisted = ref<boolean>(loadedState.hasPersisted)

  const theme = ref<PresentationThemeId>(initial.theme || 'editorial_cobalt')
  const customAccentHex = ref<string>(initial.customAccentHex || '')
  const density = ref<PresentationDensity>(initial.density || 'executive')
  const includeSpeakerNotes = ref<boolean>(initial.includeSpeakerNotes ?? false)
  const visualMode = ref<PresentationVisualMode>(initial.visualMode || 'editorial')
  const brandName = ref<string>(initial.brandName || '')
  const brandLogoEnabled = ref<boolean>(initial.brandLogoEnabled ?? true)
  const brandLogo = ref<BrandLogoInfo | null>(null)
  const currentBrandLogo = ref<BrandLogoInfo | null>(null)
  const brandLogoLoaded = ref<boolean>(false)
  const brandLogoLoading = ref<boolean>(false)

  // 多套企业品牌方案状态
  const brandPresets = ref<BrandPresetItem[]>([])
  const maxBrandPresets = ref<number>(8)
  const brandPresetsLoaded = ref<boolean>(false)
  const brandPresetsLoading = ref<boolean>(false)
  const activePresetId = ref<string | null>(initial.activePresetId ?? null)

  const persist = () => {
    hadInitialPersisted.value = true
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
        activePresetId: activePresetId.value || null,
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

  const activePreset = computed<BrandPresetItem | null>(() => {
    if (!activePresetId.value) return null
    return brandPresets.value.find((item) => item.id === activePresetId.value) || null
  })

  const activeEffectiveLogoId = computed<string>(() =>
    brandLogoEnabled.value && brandLogo.value?.logoId ? brandLogo.value.logoId : '',
  )

  /** 当前风格配置是否相对所选品牌方案产生了临时微调 */
  const isActivePresetDirty = computed<boolean>(() => {
    const preset = activePreset.value
    if (!preset) return false
    const presetAccent = normalizeAccentHex(preset.customAccentHex)
    const currentAccent = normalizeAccentHex(customAccentHex.value)
    const presetBrandName = (preset.brandName || '').trim()
    const currentBrandName = brandName.value.trim()
    const presetLogoId = preset.logo?.logoId || ''
    return (
      theme.value !== preset.theme ||
      currentAccent !== presetAccent ||
      currentBrandName !== presetBrandName ||
      activeEffectiveLogoId.value !== presetLogoId
    )
  })

  const applyPresetObject = (preset: BrandPresetItem, shouldPersist = true) => {
    activePresetId.value = preset.id
    theme.value = preset.theme
    customAccentHex.value = normalizeAccentHex(preset.customAccentHex)
    brandName.value = preset.brandName || ''
    if (preset.logo) {
      brandLogo.value = preset.logo
      brandLogoEnabled.value = true
    } else {
      brandLogo.value = currentBrandLogo.value
      brandLogoEnabled.value = false
    }
    if (shouldPersist) {
      persist()
    }
  }

  const ensureBrandLogoLoaded = async (force = false) => {
    if (brandLogoLoading.value || (brandLogoLoaded.value && !force)) return
    brandLogoLoading.value = true
    try {
      const res = await fetchBrandLogo()
      const fetched = res?.data?.brandLogo || null
      currentBrandLogo.value = fetched
      if (!activePreset.value?.logo) {
        brandLogo.value = fetched
      }
      brandLogoLoaded.value = true
    } catch {
      // 未登录或网络波动时静默跳过，避免阻断风格面板打开
    } finally {
      brandLogoLoading.value = false
    }
  }

  /**
   * 拉取用户全部企业品牌方案与当前快捷 Logo；新设备无本地缓存时自动应用默认方案
   */
  const ensureBrandPresetsLoaded = async (force = false) => {
    if (brandPresetsLoading.value || (brandPresetsLoaded.value && !force)) return
    brandPresetsLoading.value = true
    try {
      const res = await fetchBrandPresets()
      const payload = res?.data
      const list = Array.isArray(payload?.presets) ? payload.presets : []
      brandPresets.value = list
      maxBrandPresets.value = payload?.maxPresets || 8
      currentBrandLogo.value = payload?.currentLogo || null
      brandLogoLoaded.value = true
      brandPresetsLoaded.value = true

      if (!hadInitialPersisted.value) {
        const defaultPreset = list.find((item) => item.isDefault)
        if (defaultPreset) {
          applyPresetObject(defaultPreset, false)
          return
        }
      }

      if (activePresetId.value) {
        const matched = list.find((item) => item.id === activePresetId.value)
        if (matched) {
          brandLogo.value = matched.logo || currentBrandLogo.value
        } else {
          activePresetId.value = null
          brandLogo.value = currentBrandLogo.value
          persist()
        }
      } else {
        brandLogo.value = currentBrandLogo.value
      }
    } catch {
      // 未登录或接口不可用时降级静默跳过，不影响基础样式切换
    } finally {
      brandPresetsLoading.value = false
    }
  }

  const applyBrandPreset = (presetId: string) => {
    const target = brandPresets.value.find((item) => item.id === presetId)
    if (!target) return null
    applyPresetObject(target, true)
    return target
  }

  const uploadUserLogo = async (file: File) => {
    brandLogoLoading.value = true
    try {
      const res = await uploadBrandLogo(file, 'current')
      const uploaded = res?.data?.brandLogo
      if (!uploaded) {
        throw new Error('服务端未返回有效 Logo 信息')
      }
      currentBrandLogo.value = uploaded
      brandLogo.value = uploaded
      brandLogoLoaded.value = true
      brandLogoEnabled.value = true
      persist()
      return uploaded
    } finally {
      brandLogoLoading.value = false
    }
  }

  /**
   * 仅上传用于品牌方案绑定的独立 Logo（不覆盖快捷槽位）
   */
  const uploadPresetScopedLogo = async (file: File) => {
    const res = await uploadBrandLogo(file, 'preset')
    const uploaded = res?.data?.brandLogo
    if (!uploaded) {
      throw new Error('服务端未返回有效 Logo 信息')
    }
    return uploaded
  }

  const removeUserLogo = async () => {
    brandLogoLoading.value = true
    try {
      const prevQuickId = currentBrandLogo.value?.logoId
      await deleteBrandLogo()
      currentBrandLogo.value = null
      if (!activePreset.value?.logo || brandLogo.value?.logoId === prevQuickId) {
        brandLogo.value = activePreset.value?.logo || null
      }
      brandLogoLoaded.value = true
      persist()
    } finally {
      brandLogoLoading.value = false
    }
  }

  const createBrandPresetItem = async (
    payload: CreateBrandPresetPayload,
    options?: { applyImmediately?: boolean },
  ) => {
    brandPresetsLoading.value = true
    try {
      const res = await createBrandPreset(payload)
      const data = res?.data
      if (!data?.preset) {
        throw new Error('服务端未返回新建品牌方案')
      }
      brandPresets.value = data.presets || []
      brandPresetsLoaded.value = true
      if (options?.applyImmediately) {
        applyPresetObject(data.preset, true)
      }
      return data.preset
    } finally {
      brandPresetsLoading.value = false
    }
  }

  const updateBrandPresetItem = async (
    presetId: string,
    payload: UpdateBrandPresetPayload,
    options?: { applyImmediately?: boolean },
  ) => {
    brandPresetsLoading.value = true
    try {
      const res = await updateBrandPreset(presetId, payload)
      const data = res?.data
      if (!data?.preset) {
        throw new Error('服务端未返回更新后的品牌方案')
      }
      brandPresets.value = data.presets || []
      brandPresetsLoaded.value = true
      if (options?.applyImmediately || activePresetId.value === presetId) {
        applyPresetObject(data.preset, true)
      }
      return data.preset
    } finally {
      brandPresetsLoading.value = false
    }
  }

  const deleteBrandPresetItem = async (presetId: string) => {
    brandPresetsLoading.value = true
    try {
      const res = await deleteBrandPreset(presetId)
      const data = res?.data
      brandPresets.value = data?.presets || []
      if (activePresetId.value === presetId) {
        activePresetId.value = null
        brandLogo.value = currentBrandLogo.value
        persist()
      }
      return Boolean(data?.deleted)
    } finally {
      brandPresetsLoading.value = false
    }
  }

  const setDefaultBrandPreset = async (presetId: string) => {
    return updateBrandPresetItem(presetId, { isDefault: true })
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
    activePresetId.value = null
    theme.value = 'editorial_cobalt'
    customAccentHex.value = ''
    density.value = 'executive'
    includeSpeakerNotes.value = false
    visualMode.value = 'editorial'
    brandName.value = ''
    brandLogo.value = currentBrandLogo.value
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
    currentBrandLogo,
    brandLogoLoaded,
    brandLogoLoading,
    brandPresets,
    maxBrandPresets,
    brandPresetsLoaded,
    brandPresetsLoading,
    activePresetId,
    activePreset,
    isActivePresetDirty,
    activeThemeOption,
    effectiveAccentColor,
    ensureBrandLogoLoaded,
    ensureBrandPresetsLoaded,
    applyBrandPreset,
    uploadUserLogo,
    uploadPresetScopedLogo,
    removeUserLogo,
    createBrandPresetItem,
    updateBrandPresetItem,
    deleteBrandPresetItem,
    setDefaultBrandPreset,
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
