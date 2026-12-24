import { computed, onMounted, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { getActivePinia } from 'pinia'
import { PRESENTATION_THEME_OPTIONS } from '@/constants/presentationThemes'
import type { BrandPresetItem } from '@/interface/presentation'
import { useAuthStore } from '@/stores'
import { usePresentationStyleStore } from '@/stores/presentationStyle'
import type { BrandPresetInitialDraft } from '../BrandPresetManagerModal'

/** PPT 风格定制弹层 Props */
export interface PptStylePopoverProps {
  disabled?: boolean
}

/** 风格弹层依赖的 Store 最小接口（兼容无 Pinia 单测环境） */
type RealPresentationStyleStore = ReturnType<typeof usePresentationStyleStore>
type PresentationStyleStoreLike = Pick<
  RealPresentationStyleStore,
  | 'theme'
  | 'customAccentHex'
  | 'density'
  | 'includeSpeakerNotes'
  | 'visualMode'
  | 'visualModeLabel'
  | 'brandName'
  | 'brandLogoEnabled'
  | 'brandLogo'
  | 'brandLogoLoading'
  | 'brandPresets'
  | 'maxBrandPresets'
  | 'brandPresetsLoading'
  | 'activePresetId'
  | 'activePreset'
  | 'isActivePresetDirty'
  | 'activeThemeOption'
  | 'effectiveAccentColor'
  | 'ensureBrandLogoLoaded'
  | 'ensureBrandPresetsLoaded'
  | 'applyBrandPreset'
  | 'removeUserLogo'
  | 'setTheme'
  | 'setCustomAccentHex'
  | 'setDensity'
  | 'setIncludeSpeakerNotes'
  | 'setVisualMode'
  | 'setBrandName'
  | 'setBrandLogoEnabled'
  | 'reset'
> & {
  updateBrandPresetItem: (
    ...args: Parameters<RealPresentationStyleStore['updateBrandPresetItem']>
  ) => Promise<unknown>
  uploadUserLogo: (
    ...args: Parameters<RealPresentationStyleStore['uploadUserLogo']>
  ) => Promise<unknown>
}

const createFallbackStyleStore = (): PresentationStyleStoreLike => ({
  theme: 'editorial_cobalt',
  customAccentHex: '',
  density: 'executive',
  includeSpeakerNotes: false,
  visualMode: 'editorial',
  visualModeLabel: '精装配图',
  brandName: '',
  brandLogoEnabled: true,
  brandLogo: null,
  brandLogoLoading: false,
  brandPresets: [],
  maxBrandPresets: 8,
  brandPresetsLoading: false,
  activePresetId: null,
  activePreset: null,
  isActivePresetDirty: false,
  activeThemeOption: PRESENTATION_THEME_OPTIONS[0]!,
  effectiveAccentColor: '#2563EB',
  ensureBrandLogoLoaded: async () => {},
  ensureBrandPresetsLoaded: async () => {},
  applyBrandPreset: () => null,
  updateBrandPresetItem: async () => null,
  uploadUserLogo: async () => {},
  removeUserLogo: async () => {},
  setTheme: () => {},
  setCustomAccentHex: () => {},
  setDensity: () => {},
  setIncludeSpeakerNotes: () => {},
  setVisualMode: () => {},
  setBrandName: () => {},
  setBrandLogoEnabled: () => {},
  reset: () => {},
})

/** PPT 视觉风格定制弹层与品牌方案联动逻辑 */
export function usePptStylePopover() {
  const isOpen = ref(false)
  const presetModalOpen = ref(false)
  const presetModalMode = ref<'manage' | 'create'>('manage')
  const presetModalDraft = ref<BrandPresetInitialDraft | null>(null)

  const styleStore: PresentationStyleStoreLike = getActivePinia()
    ? usePresentationStyleStore()
    : createFallbackStyleStore()

  const triggerBadgeLabel = computed(() => {
    if (styleStore.activePreset?.name) {
      return styleStore.activePreset.name
    }
    return styleStore.activeThemeOption.shortLabel
  })

  const triggerTooltipTitle = computed(() => {
    const parts: string[] = []
    if (styleStore.activePreset?.name) {
      parts.push(`方案：${styleStore.activePreset.name}`)
    }
    parts.push(styleStore.activeThemeOption.label)
    parts.push(styleStore.visualModeLabel)
    if (styleStore.includeSpeakerNotes) {
      parts.push('含演讲词')
    }
    return `当前 PPT 风格：${parts.join(' · ')}`
  })

  watch(isOpen, (open) => {
    if (open) {
      void styleStore.ensureBrandPresetsLoaded()
    }
  })

  onMounted(() => {
    const authStore = getActivePinia() ? useAuthStore() : null
    if (authStore?.token) {
      void styleStore.ensureBrandPresetsLoaded()
    }
  })

  const openPresetModal = (mode: 'manage' | 'create') => {
    presetModalMode.value = mode
    presetModalDraft.value = {
      theme: styleStore.theme,
      customAccentHex: styleStore.customAccentHex,
      brandName: styleStore.brandName,
      logo: styleStore.brandLogoEnabled ? styleStore.brandLogo : null,
    }
    isOpen.value = false
    presetModalOpen.value = true
  }

  const handleSelectPreset = (preset: BrandPresetItem) => {
    styleStore.applyBrandPreset(preset.id)
    message.success(`已切换品牌方案「${preset.name}」`)
  }

  const handlePresetApplied = (preset: BrandPresetItem) => {
    styleStore.applyBrandPreset(preset.id)
  }

  const handleUpdateActivePreset = async (preset: BrandPresetItem) => {
    try {
      await styleStore.updateBrandPresetItem(
        preset.id,
        {
          theme: styleStore.theme,
          customAccentHex: styleStore.customAccentHex || null,
          brandName: styleStore.brandName.trim() || null,
          logoId:
            styleStore.brandLogoEnabled && styleStore.brandLogo?.logoId
              ? styleStore.brandLogo.logoId
              : null,
        },
        { applyImmediately: true },
      )
      message.success(`已将当前微调同步更新至方案「${preset.name}」`)
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '更新品牌方案失败')
    }
  }

  const handleNotesToggle = (checked: boolean | string | number) => {
    styleStore.setIncludeSpeakerNotes(Boolean(checked))
  }

  const handleUploadLogo = async (file: File) => {
    try {
      await styleStore.uploadUserLogo(file)
      message.success('企业品牌 Logo 已上传并完成对比度适配')
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '企业 Logo 上传失败')
    }
  }

  const handleDeleteLogo = async () => {
    try {
      await styleStore.removeUserLogo()
      message.success('已清除企业品牌 Logo')
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '删除企业 Logo 失败')
    }
  }

  const handleReset = () => {
    styleStore.reset()
  }

  return {
    isOpen,
    presetModalOpen,
    presetModalMode,
    presetModalDraft,
    styleStore,
    triggerBadgeLabel,
    triggerTooltipTitle,
    openPresetModal,
    handleSelectPreset,
    handlePresetApplied,
    handleUpdateActivePreset,
    handleNotesToggle,
    handleUploadLogo,
    handleDeleteLogo,
    handleReset,
  }
}
