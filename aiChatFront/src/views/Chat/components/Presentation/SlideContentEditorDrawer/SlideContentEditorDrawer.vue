<template>
  <a-drawer
    :open="open"
    placement="right"
    :width="780"
    :destroy-on-close="false"
    :body-style="{ padding: 0, display: 'flex', flexDirection: 'column', height: '100%' }"
    @close="handleClose"
  >
    <template #title>
      <div class="drawer-head">
        <div class="head-main">
          <EditOutlined class="head-icon" />
          <span class="head-title">文案与讲稿微调工作室</span>
          <span v-if="editorMeta" class="version-pill mono">v{{ editorMeta.version }}</span>
        </div>
        <span class="free-pill">0 积分 · 即时同步 .pptx 与 .html</span>
      </div>
    </template>

    <div v-if="loading" class="studio-skeleton">
      <div class="skeleton-bar is-lg" />
      <div class="skeleton-bar" />
      <div class="skeleton-bar is-sm" />
    </div>

    <div v-else-if="loadError" class="studio-error">
      <span>{{ loadError }}</span>
      <button type="button" class="retry-btn" @click="loadEditorData">重新加载</button>
    </div>

    <div v-else-if="draftSlides.length > 0" class="studio-shell">
      <SlideOutlineRail
        :slides="draftSlides"
        :active-uid="activeUid"
        :disabled="saving"
        @select="handleSelectSlide"
        @move-up="handleMoveUp"
        @move-down="handleMoveDown"
        @remove="handleRemoveSlide"
      />

      <section v-if="activeSlide" class="editor-stage">
        <div class="deck-title-strip">
          <label class="strip-label">整稿标题</label>
          <input
            v-model="deckTitle"
            type="text"
            class="strip-input"
            maxlength="80"
            placeholder="演示文稿标题"
            :disabled="saving"
            data-testid="deck-title-input"
          />
        </div>

        <div class="stage-tabs-bar">
          <div class="segmented-track">
            <button
              type="button"
              :class="['seg-btn', { 'is-active': activeTab === 'content' }]"
              data-testid="tab-content"
              @click="activeTab = 'content'"
            >
              页面文案
            </button>
            <button
              type="button"
              :class="['seg-btn', { 'is-active': activeTab === 'notes' }]"
              data-testid="tab-notes"
              @click="activeTab = 'notes'"
            >
              演讲词讲稿
              <span v-if="activeSlide.speakerNotes.trim()" class="tab-dot" />
            </button>
          </div>

          <span class="slide-badge mono">
            P{{ String(activeIndex + 1).padStart(2, '0') }} · {{ activeSlide.layoutLabel }}
          </span>
        </div>

        <div v-if="activeTab === 'content'" class="form-scroll">
          <div v-if="activeSlide.hasStructuredData" class="structured-hint">
            本页包含图表、表格或矢量信息图结构，保存文案微调时将 100% 无损保留原有图形与数据。
          </div>

          <div class="field-row is-two-col">
            <div class="field-group">
              <label class="field-label">眉标短签 (Kicker)</label>
              <input
                v-model="activeSlide.kicker"
                type="text"
                class="field-input"
                maxlength="32"
                placeholder="如 SECTION 02 / GROWTH FUNNEL"
                :disabled="saving"
              />
            </div>
            <div class="field-group">
              <label class="field-label">左下角来源注脚</label>
              <input
                v-model="activeSlide.sourceNote"
                type="text"
                class="field-input"
                maxlength="80"
                placeholder="如 数据口径：2026 年度经营复盘"
                :disabled="saving"
              />
            </div>
          </div>

          <div class="field-group">
            <label class="field-label">页面主标题 <span class="req">*</span></label>
            <input
              v-model="activeSlide.title"
              type="text"
              class="field-input is-strong"
              maxlength="120"
              placeholder="输入页面核心标题"
              :disabled="saving"
              data-testid="slide-title-input"
            />
          </div>

          <div class="field-group">
            <label class="field-label">副标题 / 导语</label>
            <input
              v-model="activeSlide.subtitle"
              type="text"
              class="field-input"
              maxlength="120"
              placeholder="可选副标题或核心摘要说明"
              :disabled="saving"
            />
          </div>

          <div v-if="showBulletsEditor" class="field-group">
            <div class="field-label-row">
              <label class="field-label">
                要点列表 <span class="mono muted-count">({{ activeSlide.bullets.length }}/6)</span>
              </label>
              <button
                type="button"
                class="add-bullet-btn"
                :disabled="saving || activeSlide.bullets.length >= 6"
                data-testid="add-bullet-btn"
                @click="handleAddBullet"
              >
                <PlusOutlined />
                <span>新增要点</span>
              </button>
            </div>

            <div class="bullets-stack">
              <div
                v-for="(_, bIdx) in activeSlide.bullets"
                :key="`${activeSlide.uid}-b-${bIdx}`"
                class="bullet-row"
              >
                <span class="bullet-idx mono">{{ String(bIdx + 1).padStart(2, '0') }}</span>
                <input
                  v-model="activeSlide.bullets[bIdx]"
                  type="text"
                  class="field-input"
                  maxlength="140"
                  placeholder="输入单条精炼要点"
                  :disabled="saving"
                />
                <button
                  type="button"
                  class="remove-bullet-btn"
                  :disabled="saving"
                  title="移除该条要点"
                  @click="handleRemoveBullet(bIdx)"
                >
                  <CloseOutlined />
                </button>
              </div>
              <div v-if="activeSlide.bullets.length === 0" class="bullets-empty">
                当前页无要点条目，可点击右上角「新增要点」添加
              </div>
            </div>
          </div>

          <div v-if="activeSlide.layout === 'quote_spotlight' || activeSlide.quoteAuthor" class="field-group">
            <label class="field-label">金句出处 / 署名</label>
            <input
              v-model="activeSlide.quoteAuthor"
              type="text"
              class="field-input"
              maxlength="64"
              placeholder="如 战略规划委员会"
              :disabled="saving"
            />
          </div>

          <div v-if="activeSlide.layout === 'image_text_split' || activeSlide.visualCaption" class="field-group">
            <label class="field-label">右侧配图图注</label>
            <input
              v-model="activeSlide.visualCaption"
              type="text"
              class="field-input"
              maxlength="80"
              placeholder="简短中文图注"
              :disabled="saving"
            />
          </div>

          <div v-if="activeSlide.layout !== 'cover' && activeSlide.layout !== 'section_divider'" class="field-group">
            <label class="field-label">底部核心结论 (Takeaway)</label>
            <textarea
              v-model="activeSlide.takeaway"
              class="field-textarea"
              rows="2"
              maxlength="160"
              placeholder="提炼本页一句话核心结论或行动建议（无需重复写“核心结论：”前缀）"
              :disabled="saving"
            />
          </div>
        </div>

        <div v-else class="form-scroll">
          <div class="notes-telemetry">
            <span class="telemetry-chip mono">
              {{ activeSlide.speakerNotes.trim().length }} / 420 字
            </span>
            <span class="telemetry-chip mono">
              预计口播约 {{ estimatedSpeakSeconds }} 秒
            </span>
            <span class="notes-sync-tip">保存后自动写入 .pptx 原生备注并在放映器「提词台 (P)」展示</span>
          </div>

          <div class="field-group">
            <label class="field-label">本页演讲者备注（口语化讲述稿）</label>
            <textarea
              v-model="activeSlide.speakerNotes"
              class="field-textarea is-notes"
              rows="10"
              maxlength="420"
              placeholder="在此编写或润色本页上台讲述的口语化演讲词..."
              :disabled="saving"
              data-testid="speaker-notes-input"
            />
          </div>
        </div>
      </section>
    </div>

    <div class="drawer-footer">
      <div class="footer-status">
        <span :class="['status-dot', hasUnsavedChanges ? 'is-dirty' : 'is-clean']" />
        <span>{{ hasUnsavedChanges ? '有未保存的文案/排序更改' : '当前内容与最新版本一致' }}</span>
      </div>
      <div class="footer-actions">
        <button type="button" class="btn-secondary" :disabled="saving" @click="handleClose">
          取消
        </button>
        <button
          type="button"
          class="btn-primary"
          :disabled="saving || !hasUnsavedChanges || draftSlides.length === 0"
          data-testid="save-slide-edits-btn"
          @click="handleSave"
        >
          <LoadingOutlined v-if="saving" spin />
          <span>{{ saving ? '正在重渲染...' : '保存并同步 .pptx · 0 积分' }}</span>
        </button>
      </div>
    </div>
  </a-drawer>
</template>

<script setup lang="ts">
import {
  CloseOutlined,
  EditOutlined,
  LoadingOutlined,
  PlusOutlined,
} from '@ant-design/icons-vue'
import type { PresentationDeliveryItem } from '../../../utils/presentationPayload'
import SlideOutlineRail from '../SlideOutlineRail.vue'
import type { SlideContentEditorDrawerProps } from './SlideContentEditorDrawer.types'
import { useSlideContentEditorDrawer } from './SlideContentEditorDrawer'

defineOptions({
  name: 'SlideContentEditorDrawer',
})

const props = defineProps<SlideContentEditorDrawerProps>()

const emit = defineEmits<{
  (e: 'update:open', open: boolean): void
  (
    e: 'updated',
    updatedItem: PresentationDeliveryItem,
    messageText: string,
    targetSlideIndex: number,
  ): void
}>()

const {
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
} = useSlideContentEditorDrawer(props, {
  onUpdateOpen: (val) => emit('update:open', val),
  onUpdated: (updatedItem, msg, targetSlideIndex) =>
    emit('updated', updatedItem, msg, targetSlideIndex),
})
</script>

<style scoped lang="scss" src="./SlideContentEditorDrawer.scss"></style>
