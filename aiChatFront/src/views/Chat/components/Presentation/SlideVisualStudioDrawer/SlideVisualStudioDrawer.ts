import { computed, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import {
  fetchPresentationSlidesSummary,
  revisualPresentationSlide,
} from '@/api/presentation'
import type {
  PresentationSlidesSummaryResponse,
  RevisualProviderPreference,
} from '@/interface/presentation'
import type { PresentationDeliveryItem } from '../../../utils/presentationPayload'
import type { SlideVisualStudioDrawerProps } from './SlideVisualStudioDrawer.types'

type RevisualSuccessData = NonNullable<
  Awaited<ReturnType<typeof revisualPresentationSlide>>['data']
>

interface SlideVisualStudioDrawerCallbacks {
  onUpdateOpen: (value: boolean) => void
  onUpdated: (updated: PresentationDeliveryItem, msg: string, slideIndex: number) => void
}

/**
 * 单页配图精修工作室抽屉逻辑
 * 负责加载可精修页面列表、AI 重绘、本地上传替换与移除配图
 */
export function useSlideVisualStudioDrawer(
  props: SlideVisualStudioDrawerProps,
  callbacks: SlideVisualStudioDrawerCallbacks,
) {
  const loadingSummary = ref(false)
  const submitting = ref(false)
  const submittingHint = ref('正在生成单页定制配图并重渲染...')
  const inlineError = ref('')
  const summary = ref<PresentationSlidesSummaryResponse | null>(null)
  const activeSlideIndex = ref<number>(0)
  const draftPrompt = ref('')
  const draftCaption = ref('')
  const providerPreference = ref<RevisualProviderPreference>('auto')
  const uploadInputRef = ref<HTMLInputElement | null>(null)

  const activeSlide = computed(() => {
    if (!summary.value) return null
    return (
      summary.value.slides.find((s) => s.slideIndex === activeSlideIndex.value) ||
      summary.value.slides[0] ||
      null
    )
  })

  const syncDraftFields = (slideIdx: number) => {
    const target = summary.value?.slides.find((s) => s.slideIndex === slideIdx)
    draftPrompt.value = target?.visualPrompt || ''
    draftCaption.value = target?.visualCaption || ''
    inlineError.value = ''
  }

  const selectSlide = (slideIdx: number) => {
    activeSlideIndex.value = slideIdx
    syncDraftFields(slideIdx)
  }

  const loadSummary = async () => {
    if (!props.item?.presentationId) return
    loadingSummary.value = true
    inlineError.value = ''
    try {
      const res = await fetchPresentationSlidesSummary(props.item.presentationId)
      const data = res?.data
      if (!data) {
        throw new Error('未能读取演示文稿视觉页摘要')
      }
      summary.value = data
      const requested = props.initialSlideIndex
      const matched =
        typeof requested === 'number' && data.slides.some((s) => s.slideIndex === requested)
          ? requested
          : (data.slides[0]?.slideIndex ?? 0)
      activeSlideIndex.value = matched
      syncDraftFields(matched)
    } catch (err: unknown) {
      inlineError.value = err instanceof Error ? err.message : '加载视觉页列表失败'
      message.error(inlineError.value)
    } finally {
      loadingSummary.value = false
    }
  }

  watch(
    () => props.open,
    (isOpen) => {
      if (!isOpen || !props.item?.presentationId) return
      if (summary.value && summary.value.presentationId === props.item.presentationId) {
        if (
          typeof props.initialSlideIndex === 'number' &&
          summary.value.slides.some((s) => s.slideIndex === props.initialSlideIndex)
        ) {
          selectSlide(props.initialSlideIndex)
        }
        return
      }
      void loadSummary()
    },
    { immediate: true },
  )

  watch(
    () => props.initialSlideIndex,
    (reqSlide) => {
      if (!props.open || !summary.value) return
      if (
        typeof reqSlide === 'number' &&
        summary.value.slides.some((s) => s.slideIndex === reqSlide)
      ) {
        selectSlide(reqSlide)
      }
    },
  )

  watch(
    () => props.item?.presentationId,
    (presId) => {
      if (!props.open || !presId) return
      // 若与抽屉内部刚更新的 presentationId 一致则无需重载或重置当前选中页码
      if (summary.value && summary.value.presentationId === presId) {
        return
      }
      void loadSummary()
    },
  )

  const applyRevisualSuccess = (resData: RevisualSuccessData, targetSlideIndex: number) => {
    if (!props.item) return
    const pres = resData.presentation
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
      creditsCharged: pres.creditsCharged,
      freeActionLabel: pres.creditsCharged === 0 ? '免费精修 · 0 积分' : undefined,
    }

    if (summary.value) {
      summary.value = {
        ...summary.value,
        presentationId: pres.presentationId,
        version: pres.version,
        slides: summary.value.slides.map((sl) =>
          sl.slideIndex === targetSlideIndex
            ? {
                ...sl,
                ...resData.updatedSlide,
              }
            : sl,
        ),
      }
    }

    callbacks.onUpdated(updatedItem, resData.message, targetSlideIndex)
  }

  const handleRegenerate = async () => {
    if (!summary.value || !activeSlide.value || submitting.value) return
    submitting.value = true
    submittingHint.value = '正在调用 AI 生图并双轨重渲染（失败将全额退还 5 积分）...'
    inlineError.value = ''
    const targetIdx = activeSlide.value.slideIndex

    try {
      const res = await revisualPresentationSlide(summary.value.presentationId, {
        slideIndex: targetIdx,
        action: 'regenerate',
        visualPrompt: draftPrompt.value.trim() || undefined,
        ...(activeSlide.value.layout === 'image_text_split'
          ? { visualCaption: draftCaption.value }
          : {}),
        providerPreference: providerPreference.value,
      })
      if (!res?.data?.presentation) {
        throw new Error('重绘接口未返回新版本演示文稿')
      }
      applyRevisualSuccess(res.data, targetIdx)
    } catch (err: unknown) {
      inlineError.value = err instanceof Error ? err.message : '单页配图重绘失败'
    } finally {
      submitting.value = false
    }
  }

  const triggerUploadPick = () => {
    if (submitting.value) return
    uploadInputRef.value?.click()
  }

  const handleUploadFileChange = async (e: Event) => {
    const input = e.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file || !summary.value || !activeSlide.value || submitting.value) return

    if (file.size > 8 * 1024 * 1024) {
      inlineError.value = '本地替换图片体积不能超过 8 MB'
      return
    }

    submitting.value = true
    submittingHint.value = '正在居中裁切并压缩替换图片（0 积分）...'
    inlineError.value = ''
    const targetIdx = activeSlide.value.slideIndex

    try {
      const res = await revisualPresentationSlide(summary.value.presentationId, {
        slideIndex: targetIdx,
        action: 'upload',
        ...(activeSlide.value.layout === 'image_text_split'
          ? { visualCaption: draftCaption.value }
          : {}),
        file,
      })
      if (!res?.data?.presentation) {
        throw new Error('图片替换未返回新版本演示文稿')
      }
      applyRevisualSuccess(res.data, targetIdx)
    } catch (err: unknown) {
      inlineError.value = err instanceof Error ? err.message : '本地图片替换失败'
    } finally {
      submitting.value = false
    }
  }

  const handleRemoveVisual = async () => {
    if (!summary.value || !activeSlide.value || submitting.value) return
    submitting.value = true
    submittingHint.value = '正在移除该页配图并恢复矢量版式（0 积分）...'
    inlineError.value = ''
    const targetIdx = activeSlide.value.slideIndex

    try {
      const res = await revisualPresentationSlide(summary.value.presentationId, {
        slideIndex: targetIdx,
        action: 'remove',
      })
      if (!res?.data?.presentation) {
        throw new Error('移除配图未返回新版本演示文稿')
      }
      applyRevisualSuccess(res.data, targetIdx)
    } catch (err: unknown) {
      inlineError.value = err instanceof Error ? err.message : '移除配图失败'
    } finally {
      submitting.value = false
    }
  }

  const handleClose = () => {
    if (submitting.value) return
    callbacks.onUpdateOpen(false)
  }

  return {
    loadingSummary,
    submitting,
    submittingHint,
    inlineError,
    summary,
    activeSlideIndex,
    draftPrompt,
    draftCaption,
    providerPreference,
    uploadInputRef,
    activeSlide,
    selectSlide,
    handleRegenerate,
    triggerUploadPick,
    handleUploadFileChange,
    handleRemoveVisual,
    handleClose,
  }
}
