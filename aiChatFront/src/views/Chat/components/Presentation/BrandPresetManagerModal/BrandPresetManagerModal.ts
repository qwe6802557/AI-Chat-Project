import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { getActivePinia } from 'pinia'
import {
  BRAND_ACCENT_PRESETS,
  getPresentationThemeOption,
  normalizeAccentHex,
  PRESENTATION_THEME_OPTIONS,
} from '@/constants/presentationThemes'
import type {
  BrandLogoInfo,
  BrandPresetItem,
  PresentationThemeId,
} from '@/interface/presentation'
import { usePresentationStyleStore } from '@/stores/presentationStyle'
import type { BrandPresetManagerModalProps } from './BrandPresetManagerModal.types'

interface BrandPresetMutationPayload {
  name: string
  theme: PresentationThemeId
  customAccentHex?: string | null
  brandName?: string | null
  logoId?: string | null
  isDefault?: boolean
}

interface BrandPresetStoreLike {
  brandPresets: BrandPresetItem[]
  maxBrandPresets: number
  currentBrandLogo: BrandLogoInfo | null
  ensureBrandPresetsLoaded: () => Promise<void>
  uploadPresetScopedLogo: (file: File) => Promise<BrandLogoInfo>
  createBrandPresetItem: (payload: BrandPresetMutationPayload) => Promise<BrandPresetItem>
  updateBrandPresetItem: (
    id: string,
    payload: BrandPresetMutationPayload,
  ) => Promise<BrandPresetItem>
  deleteBrandPresetItem: (id: string) => Promise<boolean>
  setDefaultBrandPreset: (id: string) => Promise<BrandPresetItem>
}

interface BrandPresetManagerModalCallbacks {
  onUpdateOpen: (open: boolean) => void
  onApplied: (preset: BrandPresetItem) => void
}

const createFallbackStore = (): BrandPresetStoreLike => ({
  brandPresets: [],
  maxBrandPresets: 8,
  currentBrandLogo: null,
  ensureBrandPresetsLoaded: async () => {},
  uploadPresetScopedLogo: async () => {
    throw new Error('Pinia store 未初始化')
  },
  createBrandPresetItem: async () => {
    throw new Error('Pinia store 未初始化')
  },
  updateBrandPresetItem: async () => {
    throw new Error('Pinia store 未初始化')
  },
  deleteBrandPresetItem: async () => false,
  setDefaultBrandPreset: async () => {
    throw new Error('Pinia store 未初始化')
  },
})

/**
 * 企业品牌方案库弹窗核心状态与 CRUD 逻辑
 */
export function useBrandPresetManagerModal(
  props: BrandPresetManagerModalProps,
  callbacks: BrandPresetManagerModalCallbacks,
) {
  const styleStore: BrandPresetStoreLike = getActivePinia()
    ? (usePresentationStyleStore() as unknown as BrandPresetStoreLike)
    : createFallbackStore()

  const themeOptions = PRESENTATION_THEME_OPTIONS
  const accentPresets = BRAND_ACCENT_PRESETS

  const presets = computed<BrandPresetItem[]>(() => styleStore.brandPresets || [])
  const maxPresets = computed<number>(() => styleStore.maxBrandPresets || 8)
  const currentQuickLogo = computed<BrandLogoInfo | null>(() => styleStore.currentBrandLogo || null)
  const isAtLimit = computed(() => presets.value.length >= maxPresets.value)

  const isCreating = ref(false)
  const selectedPresetId = ref<string | null>(null)
  const draftName = ref('')
  const draftTheme = ref<PresentationThemeId>('editorial_cobalt')
  const draftCustomAccentHex = ref('')
  const hexInputDraft = ref('')
  const draftBrandName = ref('')
  const draftLogo = ref<BrandLogoInfo | null>(null)
  const draftIsDefault = ref(false)

  const fileInputRef = ref<HTMLInputElement | null>(null)
  const uploadingLogo = ref(false)
  const saving = ref(false)
  const saveAndApplyMode = ref(false)
  const confirmingDelete = ref(false)

  const selectedPreset = computed<BrandPresetItem | null>(() => {
    if (!selectedPresetId.value) return null
    return presets.value.find((item) => item.id === selectedPresetId.value) || null
  })

  const previewTheme = computed(() => getPresentationThemeOption(draftTheme.value))
  const normalizedDraftAccent = computed(() => normalizeAccentHex(draftCustomAccentHex.value))
  const effectiveAccent = computed(
    () => normalizedDraftAccent.value || previewTheme.value.accent,
  )
  const canSave = computed(() => draftName.value.trim().length > 0 && !uploadingLogo.value)

  const populateFromPreset = (item: BrandPresetItem) => {
    isCreating.value = false
    selectedPresetId.value = item.id
    draftName.value = item.name
    draftTheme.value = item.theme
    draftCustomAccentHex.value = normalizeAccentHex(item.customAccentHex)
    hexInputDraft.value = draftCustomAccentHex.value
    draftBrandName.value = item.brandName || ''
    draftLogo.value = item.logo || null
    draftIsDefault.value = Boolean(item.isDefault)
    confirmingDelete.value = false
  }

  const startCreateDraft = (useInitialDraft: boolean) => {
    if (isAtLimit.value) {
      message.warning(`最多保存 ${maxPresets.value} 套企业品牌方案`)
      return
    }
    isCreating.value = true
    selectedPresetId.value = null
    confirmingDelete.value = false
    const seed = useInitialDraft ? props.initialDraft : null
    draftName.value = seed?.brandName?.trim() ? `${seed.brandName.trim().slice(0, 14)}方案` : ''
    draftTheme.value = seed?.theme || 'editorial_cobalt'
    draftCustomAccentHex.value = normalizeAccentHex(seed?.customAccentHex)
    hexInputDraft.value = draftCustomAccentHex.value
    draftBrandName.value = seed?.brandName || ''
    draftLogo.value = seed?.logo || null
    draftIsDefault.value = presets.value.length === 0
  }

  const selectExistingPreset = (item: BrandPresetItem) => {
    if (saving.value) return
    populateFromPreset(item)
  }

  const selectCustomAccent = (hex: string) => {
    const normalized = normalizeAccentHex(hex)
    draftCustomAccentHex.value = normalized
    hexInputDraft.value = normalized
  }

  const clearCustomAccent = () => {
    draftCustomAccentHex.value = ''
    hexInputDraft.value = ''
  }

  const handleNativeColorInput = (event: Event) => {
    const val = (event.target as HTMLInputElement)?.value || ''
    selectCustomAccent(val)
  }

  const commitHexInput = () => {
    const raw = hexInputDraft.value.trim()
    if (!raw) {
      clearCustomAccent()
      return
    }
    const normalized = normalizeAccentHex(raw)
    if (normalized) {
      selectCustomAccent(normalized)
    } else {
      hexInputDraft.value = draftCustomAccentHex.value
    }
  }

  const triggerLogoPick = () => {
    if (uploadingLogo.value || saving.value) return
    fileInputRef.value?.click()
  }

  const handleLogoFileChange = async (event: Event) => {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    if (file.size > 2 * 1024 * 1024) {
      message.warning('Logo 图片体积不能超过 2 MB')
      return
    }
    uploadingLogo.value = true
    try {
      const uploaded = await styleStore.uploadPresetScopedLogo(file)
      draftLogo.value = uploaded
      message.success('专属 Logo 已清洗就绪，保存方案即可绑定')
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '专属 Logo 上传失败')
    } finally {
      uploadingLogo.value = false
    }
  }

  const handleQuickSetDefault = async (item: BrandPresetItem) => {
    if (saving.value) return
    saving.value = true
    try {
      const updated = await styleStore.setDefaultBrandPreset(item.id)
      if (selectedPresetId.value === updated.id) {
        draftIsDefault.value = true
      }
      message.success(`已将「${updated.name}」设为默认品牌方案`)
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '设置默认方案失败')
    } finally {
      saving.value = false
    }
  }

  const handleSave = async (applyAndClose: boolean) => {
    const name = draftName.value.trim()
    if (!name) {
      message.warning('请输入品牌方案名称')
      return
    }
    if (saving.value || uploadingLogo.value) return

    commitHexInput()
    saving.value = true
    saveAndApplyMode.value = applyAndClose

    try {
      const payload: BrandPresetMutationPayload = {
        name,
        theme: draftTheme.value,
        customAccentHex: normalizedDraftAccent.value || null,
        brandName: draftBrandName.value.trim() || null,
        logoId: draftLogo.value?.logoId || null,
        isDefault: draftIsDefault.value,
      }

      let saved: BrandPresetItem
      if (isCreating.value || !selectedPresetId.value) {
        saved = await styleStore.createBrandPresetItem(payload)
        message.success(`已创建品牌方案「${saved.name}」`)
      } else {
        saved = await styleStore.updateBrandPresetItem(selectedPresetId.value, payload)
        message.success(`已更新品牌方案「${saved.name}」`)
      }

      populateFromPreset(saved)
      if (applyAndClose) {
        callbacks.onApplied(saved)
        callbacks.onUpdateOpen(false)
      }
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '保存品牌方案失败')
    } finally {
      saving.value = false
      saveAndApplyMode.value = false
    }
  }

  const handleDeleteSelected = async () => {
    if (!selectedPreset.value || saving.value) return
    const target = selectedPreset.value
    saving.value = true
    try {
      await styleStore.deleteBrandPresetItem(target.id)
      message.success(`已删除品牌方案「${target.name}」`)
      confirmingDelete.value = false
      const nextFirst = presets.value[0]
      if (nextFirst) {
        populateFromPreset(nextFirst)
      } else {
        startCreateDraft(false)
      }
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '删除品牌方案失败')
    } finally {
      saving.value = false
    }
  }

  const handleClose = () => {
    if (saving.value) return
    confirmingDelete.value = false
    callbacks.onUpdateOpen(false)
  }

  const handleKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && props.open) {
      handleClose()
    }
  }

  watch(
    () => props.open,
    async (opened) => {
      if (opened) {
        window.addEventListener('keydown', handleKeydown)
        await styleStore.ensureBrandPresetsLoaded()
        if (props.initialMode === 'create' && !isAtLimit.value) {
          startCreateDraft(true)
          return
        }
        const preferred =
          (props.activePresetId && presets.value.find((p) => p.id === props.activePresetId)) ||
          presets.value[0]
        if (preferred) {
          populateFromPreset(preferred)
        } else {
          startCreateDraft(true)
        }
      } else {
        window.removeEventListener('keydown', handleKeydown)
        confirmingDelete.value = false
      }
    },
    { immediate: true },
  )

  onBeforeUnmount(() => {
    window.removeEventListener('keydown', handleKeydown)
  })

  return {
    themeOptions,
    accentPresets,
    presets,
    maxPresets,
    currentQuickLogo,
    isAtLimit,
    isCreating,
    selectedPresetId,
    draftName,
    draftTheme,
    hexInputDraft,
    draftBrandName,
    draftLogo,
    draftIsDefault,
    fileInputRef,
    uploadingLogo,
    saving,
    saveAndApplyMode,
    confirmingDelete,
    selectedPreset,
    previewTheme,
    normalizedDraftAccent,
    effectiveAccent,
    canSave,
    startCreateDraft,
    selectExistingPreset,
    selectCustomAccent,
    clearCustomAccent,
    handleNativeColorInput,
    commitHexInput,
    triggerLogoPick,
    handleLogoFileChange,
    handleQuickSetDefault,
    handleSave,
    handleDeleteSelected,
    handleClose,
  }
}
