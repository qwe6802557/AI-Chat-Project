import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import type { SharedPresentationThemeId } from '../../../../../../electron/ipc/protocol'
import { usePresentationStore } from '@/stores/presentation'

/** 单页文案编辑草稿结构 */
export interface EditableSlideDraft {
  sourceIndex: number
  layoutLabel: string
  title: string
  bulletsText: string
  speakerNotes: string
}

/** 将浏览器 File 对象转换为不含 DataURL 前缀的 Base64 字符串 */
const fileToBase64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result || '')
      const idx = result.indexOf(',')
      resolve(idx >= 0 ? result.slice(idx + 1) : result)
    }
    reader.onerror = () => reject(new Error('读取图片文件失败'))
    reader.readAsDataURL(file)
  })

/**
 * PPT 工作室侧滑抽屉核心状态与交互逻辑
 * 涵盖 16:9 放映预览、0 积分换肤、文案与讲稿微调、单页配图精修与企业品牌 Kit 管理
 */
export function usePptStudioDrawer() {
  const presentationStore = usePresentationStore()

  const rethemeTheme = ref<SharedPresentationThemeId>('editorial_cobalt')
  const rethemeAccent = ref('')
  const rethemeBrandName = ref('')
  const rethemeLogoId = ref('')

  const editDeckTitle = ref('')
  const editSlides = ref<EditableSlideDraft[]>([])

  const promptDrafts = reactive<Record<number, string>>({})
  const newPresetName = ref('')
  const newPresetBrandName = ref('')
  const newPresetTheme = ref<SharedPresentationThemeId>('editorial_cobalt')

  const drawerTitle = computed(() => {
    const map = {
      none: '',
      preview: '16:9 交互放映预览',
      retheme: '一键换肤与品牌加印',
      edit: '在线文案与讲稿微调',
      revisual: '单页配图精修工作室',
      brand: '企业品牌 Kit 管理',
    }
    return map[presentationStore.studioMode]
  })

  const previewIframeUrl = computed(() => {
    const item = presentationStore.activePresentation
    return item?.previewUrl ? presentationStore.resolveAbsoluteUrl(item.previewUrl) : ''
  })

  const selectedRethemePalette = computed(
    () =>
      presentationStore.themes.find((t) => t.id === rethemeTheme.value) ??
      presentationStore.themes[0],
  )

  const rethemePreviewAccent = computed(() => {
    const raw = rethemeAccent.value.trim()
    if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw
    return selectedRethemePalette.value?.accent || '#2563EB'
  })

  watch(
    () => presentationStore.studioMode,
    (mode) => {
      if (mode === 'retheme' && presentationStore.activePresentation) {
        rethemeTheme.value = presentationStore.activePresentation.theme
        rethemeAccent.value = presentationStore.activePresentation.customAccentHex || ''
        rethemeBrandName.value = ''
        rethemeLogoId.value = ''
      }
    },
  )

  watch(
    () => presentationStore.editorData,
    (data) => {
      if (!data) {
        editDeckTitle.value = ''
        editSlides.value = []
        return
      }
      editDeckTitle.value = data.title
      editSlides.value = data.slides.map((s) => ({
        sourceIndex: s.slideIndex,
        layoutLabel: s.layoutLabel,
        title: s.title,
        bulletsText: (s.bullets || []).join('\n'),
        speakerNotes: s.speakerNotes || '',
      }))
    },
  )

  watch(
    () => presentationStore.slidesSummary,
    (summary) => {
      if (!summary) return
      for (const s of summary.slides) {
        promptDrafts[s.slideIndex] = s.visualPrompt || ''
      }
    },
  )

  /** 在外部默认浏览器中打开预览或下载链接 */
  const handleOpenExternal = async (url: string) => {
    if (!url) return
    if (window.erjCodeAPI?.openExternalUrl) {
      await window.erjCodeAPI.openExternalUrl(url)
    } else {
      window.open(url, '_blank', 'noopener,noreferrer')
    }
  }

  /** 下载当前演示文稿的 .pptx 成品文件 */
  const handleDownloadPptx = async () => {
    const item = presentationStore.activePresentation
    if (!item?.downloadUrl) return
    await handleOpenExternal(presentationStore.resolveAbsoluteUrl(item.downloadUrl))
  }

  /** 提交 0 积分一键换肤与企业品牌加印 */
  const submitRetheme = async () => {
    const item = presentationStore.activePresentation
    if (!item) return
    try {
      const res = await presentationStore.retheme(item.presentationId, {
        theme: rethemeTheme.value,
        customAccentHex: rethemeAccent.value.trim() || null,
        brandLogoId: rethemeLogoId.value || undefined,
        brandName: rethemeBrandName.value.trim() || undefined,
      })
      message.success(res.message)
      presentationStore.closeStudio()
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '换肤失败')
    }
  }

  /** 上下调整单页幻灯片顺序 */
  const moveSlide = (index: number, delta: -1 | 1) => {
    const target = index + delta
    if (target < 0 || target >= editSlides.value.length) return
    const cloned = [...editSlides.value]
    const [moved] = cloned.splice(index, 1)
    if (!moved) return
    cloned.splice(target, 0, moved)
    editSlides.value = cloned
  }

  /** 保存 0 积分文案与讲稿微调结果 */
  const submitEditSlides = async () => {
    const item = presentationStore.activePresentation
    if (!item) return
    try {
      const res = await presentationStore.saveEditedSlides(item.presentationId, {
        title: editDeckTitle.value.trim() || item.title,
        slides: editSlides.value.map((s) => ({
          sourceIndex: s.sourceIndex,
          title: s.title.trim() || '未命名页面',
          bullets: s.bulletsText
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean),
          speakerNotes: s.speakerNotes,
        })),
      })
      message.success(res.message)
      presentationStore.closeStudio()
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '保存文案微调失败')
    }
  }

  /** 触发单页配图 AI 重绘或移除 */
  const submitRevisual = async (slideIndex: number, action: 'regenerate' | 'remove') => {
    const item = presentationStore.activePresentation
    if (!item) return
    try {
      const res = await presentationStore.revisualSlide(item.presentationId, {
        slideIndex,
        action,
        visualPrompt: promptDrafts[slideIndex] || '',
      })
      message.success(res.message)
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '单页配图操作失败')
    }
  }

  /** 上传本地图片 0 积分替换单页配图 */
  const handleUploadSlideImage = async (slideIndex: number, event: Event) => {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    const item = presentationStore.activePresentation
    if (!file || !item) return
    try {
      const fileBase64 = await fileToBase64(file)
      const res = await presentationStore.revisualSlide(item.presentationId, {
        slideIndex,
        action: 'upload',
        fileBase64,
        fileName: file.name,
        mimeType: file.type,
      })
      message.success(res.message)
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '上传替换配图失败')
    }
  }

  /** 上传默认企业品牌 Logo */
  const handleUploadBrandLogo = async (event: Event) => {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    try {
      const fileBase64 = await fileToBase64(file)
      const res = await presentationStore.uploadBrandLogo({
        fileBase64,
        fileName: file.name,
        mimeType: file.type,
        scope: 'current',
      })
      message.success(res.message)
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '上传 Logo 失败')
    }
  }

  /** 移除默认企业 Logo */
  const handleDeleteLogo = async () => {
    try {
      await presentationStore.deleteBrandLogo()
      message.success('已移除默认企业 Logo')
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '移除 Logo 失败')
    }
  }

  /** 创建企业品牌方案预设 */
  const handleCreatePreset = async () => {
    try {
      const res = await presentationStore.createBrandPreset({
        name: newPresetName.value.trim(),
        theme: newPresetTheme.value,
        brandName: newPresetBrandName.value.trim() || null,
        logoId: presentationStore.currentLogo?.logoId || null,
      })
      newPresetName.value = ''
      newPresetBrandName.value = ''
      message.success(res.message)
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '创建品牌方案失败')
    }
  }

  /** 设为默认企业品牌方案 */
  const handleSetDefaultPreset = async (presetId: string) => {
    try {
      const res = await presentationStore.updateBrandPreset(presetId, { isDefault: true })
      message.success(res.message)
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '设置默认方案失败')
    }
  }

  /** 删除指定企业品牌方案 */
  const handleDeletePreset = async (presetId: string) => {
    try {
      const res = await presentationStore.deleteBrandPreset(presetId)
      message.success(res.message)
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '删除品牌方案失败')
    }
  }

  const handleEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && presentationStore.studioMode !== 'none') {
      presentationStore.closeStudio()
    }
  }

  onMounted(() => window.addEventListener('keydown', handleEsc))
  onBeforeUnmount(() => window.removeEventListener('keydown', handleEsc))

  return {
    presentationStore,
    rethemeTheme,
    rethemeAccent,
    rethemeBrandName,
    rethemeLogoId,
    editDeckTitle,
    editSlides,
    promptDrafts,
    newPresetName,
    newPresetBrandName,
    newPresetTheme,
    drawerTitle,
    previewIframeUrl,
    selectedRethemePalette,
    rethemePreviewAccent,
    handleOpenExternal,
    handleDownloadPptx,
    submitRetheme,
    moveSlide,
    submitEditSlides,
    submitRevisual,
    handleUploadSlideImage,
    handleUploadBrandLogo,
    handleDeleteLogo,
    handleCreatePreset,
    handleSetDefaultPreset,
    handleDeletePreset,
  }
}
