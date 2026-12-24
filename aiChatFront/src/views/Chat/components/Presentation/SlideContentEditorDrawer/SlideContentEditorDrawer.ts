import { computed, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import {
  editPresentationSlides,
  fetchPresentationEditorData,
} from '@/api/presentation'
import type { PresentationEditorDataResponse } from '@/interface/presentation'
import type { PresentationDeliveryItem } from '../../../utils/presentationPayload'
import {
  BULLET_FRIENDLY_LAYOUTS,
  type DraftSlide,
  type SlideContentEditorDrawerProps,
} from './SlideContentEditorDrawer.types'

interface SlideContentEditorDrawerCallbacks {
  onUpdateOpen: (open: boolean) => void
  onUpdated: (
    updatedItem: PresentationDeliveryItem,
    messageText: string,
    targetSlideIndex: number,
  ) => void
}

/**
 * 文案与讲稿微调工作室抽屉逻辑
 * 支持大纲排序、页增删、文案/要点/演讲备注微调与 0 积分重渲染同步
 */
export function useSlideContentEditorDrawer(
  props: SlideContentEditorDrawerProps,
  callbacks: SlideContentEditorDrawerCallbacks,
) {
  const loading = ref(false)
  const saving = ref(false)
  const loadError = ref('')
  const editorMeta = ref<PresentationEditorDataResponse | null>(null)
  const deckTitle = ref('')
  const deckSubtitle = ref('')
  const draftSlides = ref<DraftSlide[]>([])
  const activeUid = ref('')
  const activeTab = ref<'content' | 'notes'>('content')
  const initialSnapshot = ref('')

  const serializeDraftState = () =>
    JSON.stringify({
      title: deckTitle.value.trim(),
      subtitle: deckSubtitle.value.trim(),
      slides: draftSlides.value.map((s) => ({
        sourceIndex: s.sourceIndex,
        kicker: s.kicker.trim(),
        title: s.title.trim(),
        subtitle: s.subtitle.trim(),
        bullets: s.bullets.map((b) => b.trim()).filter(Boolean),
        takeaway: s.takeaway.trim(),
        sourceNote: s.sourceNote.trim(),
        quoteAuthor: s.quoteAuthor.trim(),
        visualCaption: s.visualCaption.trim(),
        speakerNotes: s.speakerNotes.trim(),
      })),
    })

  const activeIndex = computed(() =>
    Math.max(
      0,
      draftSlides.value.findIndex((s) => s.uid === activeUid.value),
    ),
  )

  const activeSlide = computed<DraftSlide | null>(() => {
    return (
      draftSlides.value.find((s) => s.uid === activeUid.value) ||
      draftSlides.value[0] ||
      null
    )
  })

  const showBulletsEditor = computed(() => {
    const slide = activeSlide.value
    if (!slide) return false
    return slide.bullets.length > 0 || BULLET_FRIENDLY_LAYOUTS.has(slide.layout)
  })

  const estimatedSpeakSeconds = computed(() => {
    const len = activeSlide.value?.speakerNotes.trim().length || 0
    if (len === 0) return 0
    return Math.max(3, Math.round(len / 3.6))
  })

  const hasUnsavedChanges = computed(() => {
    if (!initialSnapshot.value) return false
    return serializeDraftState() !== initialSnapshot.value
  })

  const hydrateDraftFromResponse = (
    data: PresentationEditorDataResponse,
    preferredSlideIndex?: number,
  ) => {
    editorMeta.value = data
    deckTitle.value = data.title || ''
    deckSubtitle.value = data.subtitle || ''
    draftSlides.value = data.slides.map((s, idx) => ({
      ...s,
      sourceIndex: s.slideIndex,
      bullets: [...(s.bullets || [])],
      uid: `slide_${s.slideIndex}_${idx}`,
    }))

    const safeIdx =
      typeof preferredSlideIndex === 'number' &&
      preferredSlideIndex >= 0 &&
      preferredSlideIndex < draftSlides.value.length
        ? preferredSlideIndex
        : 0
    activeUid.value = draftSlides.value[safeIdx]?.uid || ''
    initialSnapshot.value = serializeDraftState()
  }

  const loadEditorData = async () => {
    if (!props.item?.presentationId) return
    loading.value = true
    loadError.value = ''
    try {
      const res = await fetchPresentationEditorData(props.item.presentationId)
      const data = res?.data
      if (!data || !Array.isArray(data.slides)) {
        throw new Error('服务端未返回有效的页面编辑数据')
      }
      hydrateDraftFromResponse(data, props.initialSlideIndex)
    } catch (err: unknown) {
      loadError.value = err instanceof Error ? err.message : '加载演示文稿编辑数据失败'
    } finally {
      loading.value = false
    }
  }

  // 仅在抽屉打开时拉取最新页面内容，避免保存后因 item 版本递增覆盖用户当前选中的页码
  watch(
    () => props.open,
    (isOpen, prevOpen) => {
      if (isOpen && !prevOpen) {
        activeTab.value = 'content'
        void loadEditorData()
      }
    },
    { immediate: true },
  )

  const handleSelectSlide = (uid: string) => {
    activeUid.value = uid
  }

  const handleMoveUp = (index: number) => {
    if (index <= 0 || index >= draftSlides.value.length) return
    const next = [...draftSlides.value]
    const current = next[index]!
    next[index] = next[index - 1]!
    next[index - 1] = current
    draftSlides.value = next
  }

  const handleMoveDown = (index: number) => {
    if (index < 0 || index >= draftSlides.value.length - 1) return
    const next = [...draftSlides.value]
    const current = next[index]!
    next[index] = next[index + 1]!
    next[index + 1] = current
    draftSlides.value = next
  }

  const handleRemoveSlide = (index: number) => {
    if (draftSlides.value.length <= 1 || index < 0 || index >= draftSlides.value.length) return
    const removed = draftSlides.value[index]
    const next = draftSlides.value.filter((_, idx) => idx !== index)
    draftSlides.value = next
    if (removed?.uid === activeUid.value) {
      const fallbackIdx = Math.min(index, next.length - 1)
      activeUid.value = next[fallbackIdx]?.uid || ''
    }
  }

  const handleAddBullet = () => {
    if (!activeSlide.value || activeSlide.value.bullets.length >= 6) return
    activeSlide.value.bullets.push('')
  }

  const handleRemoveBullet = (bulletIdx: number) => {
    if (!activeSlide.value) return
    activeSlide.value.bullets.splice(bulletIdx, 1)
  }

  const handleClose = () => {
    callbacks.onUpdateOpen(false)
  }

  const handleSave = async () => {
    if (!props.item?.presentationId || draftSlides.value.length === 0) return
    const missingTitle = draftSlides.value.find((s) => !s.title.trim())
    if (missingTitle) {
      activeUid.value = missingTitle.uid
      activeTab.value = 'content'
      message.warning('页面主标题不能为空')
      return
    }

    saving.value = true
    const targetIdx = activeIndex.value
    try {
      const res = await editPresentationSlides(props.item.presentationId, {
        title: deckTitle.value.trim() || props.item.title,
        subtitle: deckSubtitle.value.trim(),
        slides: draftSlides.value.map((s) => ({
          sourceIndex: s.sourceIndex,
          kicker: s.kicker,
          title: s.title.trim(),
          subtitle: s.subtitle,
          bullets: s.bullets.map((b) => b.trim()).filter(Boolean),
          takeaway: s.takeaway,
          sourceNote: s.sourceNote,
          quoteAuthor: s.quoteAuthor,
          visualCaption: s.visualCaption,
          speakerNotes: s.speakerNotes,
        })),
      })

      const pres = res?.data?.presentation
      if (!pres) {
        throw new Error('保存微调后未收到新的演示文稿数据')
      }

      const updatedItem: PresentationDeliveryItem = {
        ...props.item,
        status: 'success',
        presentationId: pres.presentationId,
        artifactId: pres.artifactId || props.item.artifactId,
        version: pres.version || props.item.version + 1,
        title: pres.title || props.item.title,
        subtitle: pres.subtitle,
        theme: pres.theme,
        themeLabel: pres.themeLabel,
        accentColor: pres.accentColor,
        customAccentHex: pres.customAccentHex,
        visualMode: pres.visualMode ?? props.item.visualMode,
        visualCount:
          typeof pres.visualCount === 'number' ? pres.visualCount : props.item.visualCount,
        infographicCount:
          typeof pres.infographicCount === 'number'
            ? pres.infographicCount
            : props.item.infographicCount,
        hasBrandLogo:
          typeof pres.hasBrandLogo === 'boolean' ? pres.hasBrandLogo : props.item.hasBrandLogo,
        brandLogoId: pres.brandLogoId ?? props.item.brandLogoId,
        brandName: pres.brandName ?? props.item.brandName,
        slideCount: pres.slideCount,
        sizeBytes: pres.sizeBytes,
        fileName: pres.fileName,
        downloadUrl: pres.downloadUrl,
        previewUrl: pres.previewUrl,
        creditsCharged: 0,
        freeActionLabel: '免费微调 · 0 积分',
      }

      // 重置源下标基准为新版本页码，确保不关闭抽屉连续二次微调也绝对精准
      draftSlides.value = draftSlides.value.map((s, idx) => ({
        ...s,
        sourceIndex: idx,
        slideIndex: idx,
      }))
      if (editorMeta.value) {
        editorMeta.value = {
          ...editorMeta.value,
          presentationId: pres.presentationId,
          version: pres.version,
          title: pres.title,
          totalSlides: pres.slideCount,
        }
      }
      initialSnapshot.value = serializeDraftState()

      callbacks.onUpdated(
        updatedItem,
        res.data.message || `已保存页面微调（v${updatedItem.version}，消耗 0 积分）`,
        Math.min(targetIdx, Math.max(0, draftSlides.value.length - 1)),
      )
      callbacks.onUpdateOpen(false)
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '保存页面微调失败')
    } finally {
      saving.value = false
    }
  }

  return {
    loading,
    saving,
    loadError,
    editorMeta,
    deckTitle,
    draftSlides,
    activeUid,
    activeTab,
    activeIndex,
    activeSlide,
    showBulletsEditor,
    estimatedSpeakSeconds,
    hasUnsavedChanges,
    loadEditorData,
    handleSelectSlide,
    handleMoveUp,
    handleMoveDown,
    handleRemoveSlide,
    handleAddBullet,
    handleRemoveBullet,
    handleClose,
    handleSave,
  }
}
