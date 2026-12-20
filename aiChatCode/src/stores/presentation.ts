import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type {
  RuntimeEvent,
  SharedBrandLogoInfo,
  SharedBrandPresetSummary,
  SharedBrandPresetsResponse,
  SharedPresentationEditorData,
  SharedPresentationSlidesSummary,
  SharedPresentationSummary,
  SharedPresentationThemeId,
  SharedPresentationThemeSummary,
} from '../../electron/ipc/protocol'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAuthStore } from './auth'

export type PptStudioMode = 'none' | 'preview' | 'retheme' | 'edit' | 'revisual' | 'brand'

const FALLBACK_THEMES: SharedPresentationThemeSummary[] = [
  {
    id: 'editorial_cobalt',
    label: '建筑画廊蓝',
    description: '深海钴蓝撞色封面搭配清爽白底数据页，通用商业复盘首选',
    canvasBg: '#F8FAFC',
    surfaceBg: '#FFFFFF',
    accent: '#2563EB',
    coverBg: '#0F1D3A',
    coverAccent: '#60A5FA',
    isDark: false,
  },
  {
    id: 'obsidian_slate',
    label: '深炭精密商务',
    description: '全片深炭岩灰配天青亮蓝，适合高管战略与架构技术汇报',
    canvasBg: '#0F172A',
    surfaceBg: '#1E293B',
    accent: '#38BDF8',
    coverBg: '#0B1220',
    coverAccent: '#38BDF8',
    isDark: true,
  },
  {
    id: 'emerald_finance',
    label: '翡翠财务研报',
    description: '深森祖母绿封面配纯净浅玉财务页，专精经营利润与预算复盘',
    canvasBg: '#F8FAF9',
    surfaceBg: '#FFFFFF',
    accent: '#059669',
    coverBg: '#062C22',
    coverAccent: '#34D399',
    isDark: false,
  },
  {
    id: 'warm_sand',
    label: '暖砂编辑极简',
    description: '深胡桃棕封面配米白纸感内页，杂志级轻奢品牌与年度复盘',
    canvasBg: '#FAF8F5',
    surfaceBg: '#FFFFFF',
    accent: '#B45309',
    coverBg: '#231C18',
    coverAccent: '#F59E0B',
    isDark: false,
  },
  {
    id: 'obsidian_gold',
    label: '曜石鎏金发布',
    description: '沉稳深岩灰配温润哑光香槟金，适合新品发布会与董事级演讲',
    canvasBg: '#11141B',
    surfaceBg: '#1A1F2B',
    accent: '#D9A05B',
    coverBg: '#0C0F14',
    coverAccent: '#EAB308',
    isDark: true,
  },
  {
    id: 'midnight_ocean',
    label: '深海远航科技',
    description: '深靛蓝底色搭配冰青信号色，适用于云原生与基础设施方案',
    canvasBg: '#0E1726',
    surfaceBg: '#162235',
    accent: '#0EA5E9',
    coverBg: '#08101C',
    coverAccent: '#38BDF8',
    isDark: true,
  },
  {
    id: 'crimson_research',
    label: '绛红学术研报',
    description: '纸白正文搭配克制绛红重点色，适合行业白皮书与研究报告',
    canvasBg: '#FCFAFB',
    surfaceBg: '#FFFFFF',
    accent: '#BE123C',
    coverBg: '#320B17',
    coverAccent: '#FB7185',
    isDark: false,
  },
  {
    id: 'terracotta_atelier',
    label: '赤陶设计工坊',
    description: '温润米灰与赤陶橘棕撞色，适合品牌提案与产品设计评审',
    canvasBg: '#FBF7F4',
    surfaceBg: '#FFFFFF',
    accent: '#C2410C',
    coverBg: '#2B1810',
    coverAccent: '#FB923C',
    isDark: false,
  },
]

const PREVIEW_PRESENTATIONS: SharedPresentationSummary[] = [
  {
    presentationId: 'preview-ppt-arch',
    artifactId: 'preview-ppt-arch',
    version: 2,
    title: 'ERJ Code 双主题工作台架构评审',
    subtitle: 'Electron UtilityProcess × 云边协同 RAG × 插件生态',
    theme: 'editorial_cobalt',
    themeLabel: '建筑画廊蓝',
    accentColor: '#2563EB',
    slideCount: 10,
    sizeBytes: 342_180,
    fileName: 'ERJ-Code-双主题工作台架构评审.pptx',
    downloadUrl: '',
    previewUrl: '',
    creditsCharged: 30,
    createdAt: '2026-12-18T08:30:00.000Z',
    updatedAt: '2026-12-18T09:12:00.000Z',
  },
  {
    presentationId: 'preview-ppt-q4',
    artifactId: 'preview-ppt-q4',
    version: 1,
    title: 'Q4 全栈性能与体验优化复盘',
    subtitle: '首屏延迟、流式吞吐与双端一致性治理',
    theme: 'obsidian_slate',
    themeLabel: '深炭精密商务',
    accentColor: '#38BDF8',
    slideCount: 8,
    sizeBytes: 281_440,
    fileName: 'Q4-全栈性能与体验优化复盘.pptx',
    downloadUrl: '',
    previewUrl: '',
    creditsCharged: 30,
    createdAt: '2026-12-16T06:10:00.000Z',
    updatedAt: '2026-12-16T06:10:00.000Z',
  },
]

/**
 * ERJ PPT 引擎资产库、主题色板、品牌 Kit 与工作室抽屉状态
 */
export const usePresentationStore = defineStore('presentation', () => {
  const authStore = useAuthStore()

  const themes = ref<SharedPresentationThemeSummary[]>([...FALLBACK_THEMES])
  const presentations = ref<SharedPresentationSummary[]>([])
  const brandPresets = ref<SharedBrandPresetSummary[]>([])
  const maxBrandPresets = ref(8)
  const currentLogo = ref<SharedBrandLogoInfo | null>(null)

  const loadingList = ref(false)
  const loadingStudio = ref(false)
  const mutating = ref(false)
  const lastError = ref('')

  const studioMode = ref<PptStudioMode>('none')
  const activePresentation = ref<SharedPresentationSummary | null>(null)
  const editorData = ref<SharedPresentationEditorData | null>(null)
  const slidesSummary = ref<SharedPresentationSlidesSummary | null>(null)

  const isOfflineOrPreview = computed(
    () => authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable(),
  )

  const resolveAbsoluteUrl = (rawUrl: string): string => {
    if (!rawUrl) return ''
    if (/^https?:\/\//i.test(rawUrl)) return rawUrl
    const base = authStore.apiBaseUrl.trim().replace(/\/+$/, '')
    return base ? `${base}${rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`}` : rawUrl
  }

  const upsertPresentation = (item: SharedPresentationSummary) => {
    const idx = presentations.value.findIndex(
      (p) => p.presentationId === item.presentationId || p.artifactId === item.artifactId,
    )
    if (idx === -1) {
      presentations.value = [item, ...presentations.value]
      return
    }
    const next = [...presentations.value]
    next[idx] = item
    next.sort((a, b) => {
      const ta = Date.parse(a.updatedAt || a.createdAt || '') || 0
      const tb = Date.parse(b.updatedAt || b.createdAt || '') || 0
      return tb - ta
    })
    presentations.value = next
    if (
      activePresentation.value &&
      (activePresentation.value.presentationId === item.presentationId ||
        activePresentation.value.artifactId === item.artifactId)
    ) {
      activePresentation.value = item
    }
  }

  const refreshAll = async (): Promise<void> => {
    lastError.value = ''
    if (isOfflineOrPreview.value) {
      presentations.value = [...PREVIEW_PRESENTATIONS]
      return
    }
    if (!authStore.token) {
      presentations.value = []
      brandPresets.value = []
      currentLogo.value = null
      return
    }

    loadingList.value = true
    try {
      const [themeList, listRes, brandRes] = await Promise.all([
        runtimeBridge
          .invoke<SharedPresentationThemeSummary[]>({ type: 'ppt:list-themes' })
          .catch(() => FALLBACK_THEMES),
        runtimeBridge.invoke<{ items: SharedPresentationSummary[]; total: number }>({
          type: 'ppt:list',
          limit: 50,
        }),
        runtimeBridge
          .invoke<SharedBrandPresetsResponse>({ type: 'ppt:list-brand-presets' })
          .catch(() => ({ presets: [], maxPresets: 8, currentLogo: null })),
      ])
      if (Array.isArray(themeList) && themeList.length > 0) {
        themes.value = themeList
      }
      presentations.value = Array.isArray(listRes?.items) ? listRes.items : []
      brandPresets.value = Array.isArray(brandRes?.presets) ? brandRes.presets : []
      maxBrandPresets.value = brandRes?.maxPresets ?? 8
      currentLogo.value = brandRes?.currentLogo ?? null
    } catch (err: unknown) {
      lastError.value = err instanceof Error ? err.message : '加载演示文稿列表失败'
    } finally {
      loadingList.value = false
    }
  }

  const deletePresentation = async (presentationId: string): Promise<void> => {
    if (isOfflineOrPreview.value) {
      presentations.value = presentations.value.filter((p) => p.presentationId !== presentationId)
      if (activePresentation.value?.presentationId === presentationId) {
        closeStudio()
      }
      return
    }
    mutating.value = true
    try {
      await runtimeBridge.invoke({ type: 'ppt:delete', presentationId })
      presentations.value = presentations.value.filter((p) => p.presentationId !== presentationId)
      if (activePresentation.value?.presentationId === presentationId) {
        closeStudio()
      }
    } finally {
      mutating.value = false
    }
  }

  const openStudio = async (
    mode: Exclude<PptStudioMode, 'none'>,
    item?: SharedPresentationSummary,
  ): Promise<void> => {
    activePresentation.value = item ?? null
    studioMode.value = mode
    editorData.value = null
    slidesSummary.value = null

    if (!item || isOfflineOrPreview.value) return
    if (mode === 'edit') {
      loadingStudio.value = true
      try {
        editorData.value = await runtimeBridge.invoke<SharedPresentationEditorData>({
          type: 'ppt:get-editor-data',
          presentationId: item.presentationId,
        })
      } finally {
        loadingStudio.value = false
      }
    } else if (mode === 'revisual') {
      loadingStudio.value = true
      try {
        slidesSummary.value = await runtimeBridge.invoke<SharedPresentationSlidesSummary>({
          type: 'ppt:get-slides-summary',
          presentationId: item.presentationId,
        })
      } finally {
        loadingStudio.value = false
      }
    }
  }

  const closeStudio = () => {
    studioMode.value = 'none'
    activePresentation.value = null
    editorData.value = null
    slidesSummary.value = null
  }

  const retheme = async (
    presentationId: string,
    payload: {
      theme: SharedPresentationThemeId
      customAccentHex?: string | null
      brandLogoId?: string | null
      brandName?: string | null
    },
  ): Promise<{ presentation: SharedPresentationSummary; message: string }> => {
    mutating.value = true
    try {
      const res = await runtimeBridge.invoke<{
        presentation: SharedPresentationSummary
        message: string
      }>({
        type: 'ppt:retheme',
        presentationId,
        payload,
      })
      upsertPresentation(res.presentation)
      return res
    } finally {
      mutating.value = false
    }
  }

  const saveEditedSlides = async (
    presentationId: string,
    payload: {
      title?: string
      subtitle?: string
      slides: Array<{
        sourceIndex: number
        title: string
        subtitle?: string
        kicker?: string
        bullets?: string[]
        takeaway?: string
        sourceNote?: string
        quoteAuthor?: string
        visualCaption?: string
        speakerNotes?: string
      }>
    },
  ): Promise<{ presentation: SharedPresentationSummary; message: string }> => {
    mutating.value = true
    try {
      const res = await runtimeBridge.invoke<{
        presentation: SharedPresentationSummary
        message: string
      }>({
        type: 'ppt:edit-slides',
        presentationId,
        payload,
      })
      upsertPresentation(res.presentation)
      return res
    } finally {
      mutating.value = false
    }
  }

  const revisualSlide = async (
    presentationId: string,
    payload: {
      slideIndex: number
      action: 'regenerate' | 'upload' | 'remove'
      visualPrompt?: string
      visualCaption?: string
      providerPreference?: 'auto' | 'zhipu' | 'siliconflow'
      fileBase64?: string
      fileName?: string
      mimeType?: string
    },
  ) => {
    mutating.value = true
    try {
      const res = await runtimeBridge.invoke<{
        presentation: SharedPresentationSummary
        updatedSlide: {
          slideIndex: number
          visualPrompt: string
          visualCaption: string
          hasVisual: boolean
          previewDataUri: string | null
          provider: string | null
          modelId: string | null
        }
        message: string
      }>({
        type: 'ppt:revisual',
        presentationId,
        payload,
      })
      upsertPresentation(res.presentation)
      if (slidesSummary.value) {
        const nextSlides = slidesSummary.value.slides.map((s) =>
          s.slideIndex === res.updatedSlide.slideIndex
            ? { ...s, ...res.updatedSlide }
            : s,
        )
        slidesSummary.value = {
          ...slidesSummary.value,
          presentationId: res.presentation.presentationId,
          version: res.presentation.version,
          slides: nextSlides,
        }
      }
      return res
    } finally {
      mutating.value = false
    }
  }

  const createBrandPreset = async (payload: {
    name: string
    theme?: SharedPresentationThemeId | null
    customAccentHex?: string | null
    brandName?: string | null
    logoId?: string | null
    isDefault?: boolean
  }) => {
    mutating.value = true
    try {
      const res = await runtimeBridge.invoke<{
        preset: SharedBrandPresetSummary
        presets: SharedBrandPresetSummary[]
        message: string
      }>({ type: 'ppt:create-brand-preset', payload })
      brandPresets.value = res.presets
      return res
    } finally {
      mutating.value = false
    }
  }

  const updateBrandPreset = async (
    presetId: string,
    payload: {
      name?: string
      theme?: SharedPresentationThemeId | null
      customAccentHex?: string | null
      brandName?: string | null
      logoId?: string | null
      isDefault?: boolean
    },
  ) => {
    mutating.value = true
    try {
      const res = await runtimeBridge.invoke<{
        preset: SharedBrandPresetSummary
        presets: SharedBrandPresetSummary[]
        message: string
      }>({ type: 'ppt:update-brand-preset', presetId, payload })
      brandPresets.value = res.presets
      return res
    } finally {
      mutating.value = false
    }
  }

  const deleteBrandPreset = async (presetId: string) => {
    mutating.value = true
    try {
      const res = await runtimeBridge.invoke<{
        deleted: boolean
        presets: SharedBrandPresetSummary[]
        message: string
      }>({ type: 'ppt:delete-brand-preset', presetId })
      brandPresets.value = res.presets
      return res
    } finally {
      mutating.value = false
    }
  }

  const uploadBrandLogo = async (params: {
    fileBase64: string
    fileName: string
    mimeType: string
    scope?: 'current' | 'preset'
  }) => {
    mutating.value = true
    try {
      const res = await runtimeBridge.invoke<{
        brandLogo: SharedBrandLogoInfo
        message: string
      }>({
        type: 'ppt:upload-brand-logo',
        ...params,
      })
      if (params.scope !== 'preset') {
        currentLogo.value = res.brandLogo
      }
      return res
    } finally {
      mutating.value = false
    }
  }

  const deleteBrandLogo = async () => {
    mutating.value = true
    try {
      await runtimeBridge.invoke({ type: 'ppt:delete-brand-logo' })
      currentLogo.value = null
    } finally {
      mutating.value = false
    }
  }

  const handleRuntimeEvent = (event: RuntimeEvent) => {
    if (event.type === 'ppt:generated') {
      upsertPresentation(event.presentation)
    }
  }

  return {
    themes,
    presentations,
    brandPresets,
    maxBrandPresets,
    currentLogo,
    loadingList,
    loadingStudio,
    mutating,
    lastError,
    studioMode,
    activePresentation,
    editorData,
    slidesSummary,
    isOfflineOrPreview,
    resolveAbsoluteUrl,
    refreshAll,
    deletePresentation,
    openStudio,
    closeStudio,
    retheme,
    saveEditedSlides,
    revisualSlide,
    createBrandPreset,
    updateBrandPreset,
    deleteBrandPreset,
    uploadBrandLogo,
    deleteBrandLogo,
    handleRuntimeEvent,
  }
})
