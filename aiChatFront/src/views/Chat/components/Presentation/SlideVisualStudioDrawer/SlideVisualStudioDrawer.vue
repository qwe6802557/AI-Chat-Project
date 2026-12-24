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
                <span class="layout-tag">{{ formatVisualLayoutLabel(sl.layout) }}</span>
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
            <span>P{{ String(activeSlide.slideIndex + 1).padStart(2, '0') }} · {{ formatVisualLayoutLabel(activeSlide.layout) }}</span>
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
import {
  DeleteOutlined,
  PictureOutlined,
  ReloadOutlined,
  UploadOutlined,
} from '@ant-design/icons-vue'
import type { PresentationDeliveryItem } from '../../../utils/presentationPayload'
import {
  PROVIDER_OPTIONS,
  type SlideVisualStudioDrawerProps,
  formatVisualLayoutLabel,
} from './SlideVisualStudioDrawer.types'
import { useSlideVisualStudioDrawer } from './SlideVisualStudioDrawer'

defineOptions({
  name: 'SlideVisualStudioDrawer',
})

const props = defineProps<SlideVisualStudioDrawerProps>()

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
  (
    e: 'updated',
    updated: PresentationDeliveryItem,
    msg: string,
    slideIndex: number,
  ): void
}>()

const {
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
} = useSlideVisualStudioDrawer(props, {
  onUpdateOpen: (val) => emit('update:open', val),
  onUpdated: (updated, msg, slideIndex) => emit('updated', updated, msg, slideIndex),
})
</script>

<style scoped lang="scss" src="./SlideVisualStudioDrawer.scss"></style>
