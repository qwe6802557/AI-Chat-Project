<template>
  <a-drawer
    :open="open"
    :width="760"
    placement="right"
    :closable="true"
    :destroy-on-close="false"
    class="slide-visual-studio-drawer"
    :body-style="{ padding: '0' }"
    @close="handleClose"
  >
    <template #title>
      <div class="studio-drawer-head">
        <div class="head-title-group">
          <PictureOutlined class="head-icon" />
          <span class="head-title">单页配图精修工作室</span>
          <span v-if="summary" class="version-pill mono">v{{ summary.version }}</span>
        </div>
        <span class="head-subtitle">仅开放视觉页精修，数据与图表页自动保持纯净</span>
      </div>
    </template>

    <div v-if="loadingSummary" class="studio-loading-grid">
      <div class="skeleton-sidebar">
        <div v-for="n in 3" :key="n" class="skeleton-thumb shimmer-box" />
      </div>
      <div class="skeleton-stage">
        <div class="skeleton-hero shimmer-box" />
        <div class="skeleton-line shimmer-box" />
        <div class="skeleton-line short shimmer-box" />
      </div>
    </div>

    <div v-else-if="summary && summary.slides.length === 0" class="studio-empty">
      <p class="empty-title">当前演示文稿暂无可精修配图页</p>
      <p class="empty-desc">仅封面（cover）、章节过渡页（section_divider）与图文聚焦页（image_text_split）开放配图。</p>
    </div>

    <div v-else-if="summary" class="studio-layout">
      <!-- 左侧视觉页索引带 -->
      <aside class="studio-index-col">
        <div class="index-head">
          <span>可精修页面</span>
          <span class="mono">{{ summary.slides.length }} 页</span>
        </div>

        <div class="index-list">
          <button
            v-for="sl in summary.slides"
            :key="sl.slideIndex"
            type="button"
            :data-studio-slide="sl.slideIndex"
            :class="['index-card', { 'is-active': sl.slideIndex === activeSlideIndex }]"
            :disabled="submitting"
            @click="selectSlide(sl.slideIndex)"
          >
            <div class="index-thumb">
              <img
                v-if="sl.previewDataUri"
                :src="sl.previewDataUri"
                :alt="sl.title"
                class="thumb-img"
              />
              <span v-else class="thumb-vector-badge mono">VECTOR</span>
            </div>
            <div class="index-meta">
              <div class="index-top-row">
                <span class="slide-num mono">P{{ String(sl.slideIndex + 1).padStart(2, '0') }}</span>
                <span class="layout-tag">{{ formatLayoutLabel(sl.layout) }}</span>
              </div>
              <div class="index-title" :title="sl.title">{{ sl.title }}</div>
            </div>
          </button>
        </div>

        <p class="index-guard-note">
          其余数据指标、图表与明细表页已自动保护，不参与配图替换。
        </p>
      </aside>

      <!-- 右侧单页精修操作台 -->
      <section v-if="activeSlide" class="studio-editor-col">
        <div class="preview-stage-card">
          <div v-if="submitting" class="preview-skeleton-stage">
            <div class="shimmer-box preview-shimmer-fill" />
            <span class="shimmer-caption">{{ submittingHint }}</span>
          </div>
          <div v-else-if="activeSlide.previewDataUri" class="preview-image-frame">
            <img
              :src="activeSlide.previewDataUri"
              :alt="activeSlide.title"
              :class="[
                'preview-photo',
                activeSlide.aspectRatio === '16:9' ? 'ratio-wide' : 'ratio-portrait',
              ]"
            />
          </div>
          <div v-else class="preview-vector-empty">
            <span class="vector-kicker mono">PURE VECTOR MODE</span>
            <span class="vector-title">当前页使用纯净几何矢量排版</span>
            <span class="vector-hint">可填写画面描述点击重绘，或直接上传本地图片置入该页</span>
          </div>

          <div class="preview-meta-bar mono">
            <span>P{{ String(activeSlide.slideIndex + 1).padStart(2, '0') }} · {{ formatLayoutLabel(activeSlide.layout) }}</span>
            <span>
              {{
                activeSlide.provider === 'upload'
                  ? '用户上传图片'
                  : activeSlide.modelId || '未挂载配图'
              }}
            </span>
          </div>
        </div>

        <div class="form-field">
          <label class="field-label" for="revisualPromptInput">
            画面场景描述（支持中英文，留空将按页面标题智能构图）
          </label>
          <textarea
            id="revisualPromptInput"
            v-model="draftPrompt"
            class="field-textarea"
            rows="3"
            maxlength="280"
            :disabled="submitting"
            placeholder="例如：极简深炭大理石展厅中悬浮的拉丝香槟金几何雕塑，柔和顶光，无文字无水印"
            data-testid="revisual-prompt-input"
          />
        </div>

        <div v-if="activeSlide.layout === 'image_text_split'" class="form-field">
          <label class="field-label" for="revisualCaptionInput">
            右侧图片底部图注（可选）
          </label>
          <input
            id="revisualCaptionInput"
            v-model="draftCaption"
            type="text"
            class="field-input"
            maxlength="80"
            :disabled="submitting"
            placeholder="简短中文图注，留空则不显示图注"
            data-testid="revisual-caption-input"
          />
        </div>

        <div class="provider-row">
          <span class="field-label">生图引擎偏好</span>
          <div class="provider-segmented" role="radiogroup" aria-label="生图引擎偏好">
            <button
              v-for="opt in PROVIDER_OPTIONS"
              :key="opt.id"
              type="button"
              role="radio"
              :aria-checked="providerPreference === opt.id"
              :data-provider-pref="opt.id"
              :class="['provider-btn', { 'is-active': providerPreference === opt.id }]"
              :disabled="submitting"
              @click="providerPreference = opt.id"
            >
              {{ opt.label }}
            </button>
          </div>
        </div>

        <div v-if="inlineError" class="inline-error-banner" role="alert">
          {{ inlineError }}
        </div>

        <input
          ref="uploadInputRef"
          type="file"
          class="hidden-file-input"
          accept="image/png,image/jpeg,image/webp"
          @change="handleUploadFileChange"
        />

        <div class="studio-footer-actions">
          <div class="secondary-actions">
            <button
              type="button"
              class="studio-btn is-outline"
              :disabled="submitting"
              data-testid="revisual-upload-btn"
              @click="triggerUploadPick"
            >
              <UploadOutlined />
              <span>上传替换 (0 积分)</span>
            </button>
            <button
              v-if="activeSlide.hasVisual"
              type="button"
              class="studio-btn is-ghost-danger"
              :disabled="submitting"
              data-testid="revisual-remove-btn"
              @click="handleRemoveVisual"
            >
              <DeleteOutlined />
              <span>移除配图</span>
            </button>
          </div>

          <button
            type="button"
            class="studio-btn is-primary"
            :disabled="submitting"
            data-testid="revisual-regenerate-btn"
            @click="handleRegenerate"
          >
            <ReloadOutlined />
            <span>重绘此页 · {{ summary.revisualCreditCost }} 积分</span>
          </button>
        </div>
      </section>
    </div>
  </a-drawer>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  DeleteOutlined,
  PictureOutlined,
  ReloadOutlined,
  UploadOutlined,
} from '@ant-design/icons-vue'
import { message } from 'ant-design-vue'
import {
  fetchPresentationSlidesSummary,
  revisualPresentationSlide,
} from '@/api/presentation'
import type {
  PresentationSlidesSummaryResponse,
  RevisualProviderPreference,
} from '@/interface/presentation'
import type { PresentationDeliveryItem } from '../../utils/presentationPayload'

interface ProviderOption {
  id: RevisualProviderPreference
  label: string
}

const PROVIDER_OPTIONS: ProviderOption[] = [
  { id: 'auto', label: '自动双源' },
  { id: 'siliconflow', label: 'Kolors 写实' },
  { id: 'zhipu', label: 'CogView 氛围' },
]

defineOptions({
  name: 'SlideVisualStudioDrawer',
})

const props = defineProps<{
  open: boolean
  item: PresentationDeliveryItem | null
  initialSlideIndex?: number
}>()

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
  (
    e: 'updated',
    updated: PresentationDeliveryItem,
    msg: string,
    slideIndex: number,
  ): void
}>()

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

const formatLayoutLabel = (layout: string) => {
  if (layout === 'cover') return '封面'
  if (layout === 'section_divider') return '章节底图'
  if (layout === 'image_text_split') return '图文聚焦'
  return layout
}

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
      typeof requested === 'number' &&
      data.slides.some((s) => s.slideIndex === requested)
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

const applyRevisualSuccess = (
  resData: {
    presentation: any
    updatedSlide: any
    message: string
  },
  targetSlideIndex: number,
) => {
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
      typeof pres.hasBrandLogo === 'boolean'
        ? pres.hasBrandLogo
        : props.item.hasBrandLogo,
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

  emit('updated', updatedItem, resData.message, targetSlideIndex)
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
  emit('update:open', false)
}
</script>

<style scoped lang="scss">
.studio-drawer-head {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.head-title-group {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.head-icon {
  color: var(--erj-accent, #2563eb);
  font-size: 16px;
}

.head-title {
  font-size: 15px;
  font-weight: 700;
  color: var(--erj-ink-primary, #0f172a);
}

.version-pill {
  font-size: 11px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--erj-accent-soft, #eff6ff);
  color: var(--erj-accent, #2563eb);
  border: 1px solid var(--erj-accent-border, #bfdbfe);
}

.head-subtitle {
  font-size: 11.5px;
  font-weight: 400;
  color: var(--erj-ink-muted, #64748b);
}

.mono {
  font-family: var(--erj-font-mono, 'JetBrains Mono', monospace);
  font-variant-numeric: tabular-nums;
}

.studio-layout {
  display: grid;
  grid-template-columns: 214px 1fr;
  min-height: 100%;
  background: var(--erj-surface, #ffffff);
}

.studio-index-col {
  border-right: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface-subtle, #f8fafc);
  padding: 14px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.index-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--erj-ink-secondary, #475569);
  padding: 0 2px;
}

.index-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.index-card {
  width: 100%;
  text-align: left;
  padding: 8px;
  border-radius: 10px;
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  display: flex;
  align-items: center;
  gap: 9px;
  cursor: pointer;
  transition: border-color 0.16s ease, transform 0.16s ease;

  &:hover:not(:disabled) {
    border-color: var(--erj-accent, #2563eb);
  }

  &.is-active {
    border-color: var(--erj-accent, #2563eb);
    box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.12);
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
}

.index-thumb {
  width: 44px;
  height: 52px;
  border-radius: 6px;
  overflow: hidden;
  background: #1e293b;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.thumb-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.thumb-vector-badge {
  font-size: 8.5px;
  color: #cbd5e1;
  letter-spacing: 0.04em;
}

.index-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.index-top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}

.slide-num {
  font-size: 11px;
  font-weight: 700;
  color: var(--erj-accent, #2563eb);
}

.layout-tag {
  font-size: 10px;
  color: var(--erj-ink-muted, #64748b);
  background: var(--erj-surface-subtle, #f1f5f9);
  padding: 1px 5px;
  border-radius: 4px;
}

.index-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.index-guard-note {
  margin: auto 0 0;
  padding-top: 10px;
  border-top: 1px dashed var(--erj-border, #e2e8f0);
  font-size: 11px;
  line-height: 1.5;
  color: var(--erj-ink-muted, #64748b);
}

.studio-editor-col {
  padding: 16px 20px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.preview-stage-card {
  border-radius: 12px;
  border: 1px solid var(--erj-border, #e2e8f0);
  background: #f8fafc;
  overflow: hidden;
}

.preview-image-frame {
  height: 256px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 14px;
  background: #0f172a;
}

.preview-photo {
  max-height: 100%;
  max-width: 100%;
  border-radius: 8px;
  object-fit: cover;
  display: block;
  box-shadow: 0 10px 28px rgba(15, 23, 42, 0.36);

  &.ratio-portrait {
    aspect-ratio: 3 / 4;
    height: 100%;
    width: auto;
  }

  &.ratio-wide {
    aspect-ratio: 16 / 9;
    width: 100%;
    height: auto;
  }
}

.preview-skeleton-stage {
  height: 256px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  background: #f1f5f9;
}

.preview-shimmer-fill {
  width: 68%;
  height: 180px;
  border-radius: 10px;
}

.shimmer-caption {
  font-size: 12px;
  color: var(--erj-ink-secondary, #475569);
}

.preview-vector-empty {
  height: 220px;
  padding: 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  background: #1e293b;
  color: #f8fafc;
  text-align: center;
}

.vector-kicker {
  font-size: 10.5px;
  color: #93c5fd;
  letter-spacing: 0.08em;
}

.vector-title {
  font-size: 14px;
  font-weight: 700;
}

.vector-hint {
  font-size: 11.5px;
  color: #cbd5e1;
}

.preview-meta-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  font-size: 11px;
  color: var(--erj-ink-muted, #64748b);
  background: var(--erj-surface, #ffffff);
  border-top: 1px solid var(--erj-border, #e2e8f0);
}

.form-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
}

.field-textarea,
.field-input {
  width: 100%;
  border-radius: 8px;
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  color: var(--erj-ink-primary, #0f172a);
  font-size: 12.5px;
  line-height: 1.5;
  padding: 8px 10px;
  outline: none;
  transition: border-color 0.14s ease;

  &:focus {
    border-color: var(--erj-accent, #2563eb);
  }
}

.field-textarea {
  resize: vertical;
}

.provider-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.provider-segmented {
  display: inline-flex;
  padding: 2px;
  border-radius: 7px;
  background: var(--erj-surface-subtle, #f1f5f9);
  border: 1px solid var(--erj-border, #e2e8f0);
}

.provider-btn {
  height: 26px;
  padding: 0 10px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--erj-ink-secondary, #475569);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  transition: color 0.14s ease, background-color 0.14s ease;

  &.is-active {
    background: #ffffff;
    color: var(--erj-accent, #2563eb);
    font-weight: 600;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
  }
}

.inline-error-banner {
  padding: 8px 11px;
  border-radius: 8px;
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #b91c1c;
  font-size: 12px;
  line-height: 1.45;
}

.hidden-file-input {
  display: none;
}

.studio-footer-actions {
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px solid var(--erj-border, #e2e8f0);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.secondary-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.studio-btn {
  height: 34px;
  padding: 0 13px;
  border-radius: 8px;
  font-size: 12.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  transition: transform 0.14s ease, opacity 0.14s ease, border-color 0.14s ease;

  &:active:not(:disabled) {
    transform: translateY(-1px);
  }

  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  &.is-primary {
    border: 1px solid var(--erj-accent, #2563eb);
    background: var(--erj-accent, #2563eb);
    color: #ffffff;
  }

  &.is-outline {
    border: 1px solid var(--erj-border, #cbd5e1);
    background: #ffffff;
    color: var(--erj-ink-primary, #0f172a);

    &:hover:not(:disabled) {
      border-color: var(--erj-accent, #2563eb);
      color: var(--erj-accent, #2563eb);
    }
  }

  &.is-ghost-danger {
    border: 1px solid #fecaca;
    background: #fff5f5;
    color: #dc2626;
  }
}

.studio-loading-grid {
  display: grid;
  grid-template-columns: 214px 1fr;
  gap: 16px;
  padding: 18px;
}

.skeleton-sidebar,
.skeleton-stage {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.skeleton-thumb {
  height: 68px;
  border-radius: 10px;
}

.skeleton-hero {
  height: 240px;
  border-radius: 12px;
}

.skeleton-line {
  height: 32px;
  border-radius: 8px;

  &.short {
    width: 60%;
  }
}

.shimmer-box {
  background: linear-gradient(90deg, #e2e8f0 25%, #f1f5f9 50%, #e2e8f0 75%);
  background-size: 200% 100%;
  animation: studioShimmer 1.3s ease infinite;
}

@keyframes studioShimmer {
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}

.studio-empty {
  padding: 48px 24px;
  text-align: center;
}

.empty-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--erj-ink-primary, #0f172a);
}

.empty-desc {
  margin-top: 6px;
  font-size: 12px;
  color: var(--erj-ink-muted, #64748b);
}

@media (max-width: 768px) {
  .studio-layout,
  .studio-loading-grid {
    grid-template-columns: 1fr;
  }

  .studio-index-col {
    border-right: none;
    border-bottom: 1px solid var(--erj-border, #e2e8f0);
  }
}
</style>
