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
import { computed, ref, watch } from 'vue'
import {
  CloseOutlined,
  EditOutlined,
  LoadingOutlined,
  PlusOutlined,
} from '@ant-design/icons-vue'
import { message } from 'ant-design-vue'
import {
  editPresentationSlides,
  fetchPresentationEditorData,
} from '@/api/presentation'
import type {
  PresentationEditorDataResponse,
  PresentationEditorSlide,
} from '@/interface/presentation'
import type { PresentationDeliveryItem } from '../../utils/presentationPayload'
import SlideOutlineRail from './SlideOutlineRail.vue'

interface DraftSlide extends PresentationEditorSlide {
  uid: string
  sourceIndex: number
}

defineOptions({
  name: 'SlideContentEditorDrawer',
})

const props = defineProps<{
  open: boolean
  item: PresentationDeliveryItem | null
  initialSlideIndex?: number
}>()

const emit = defineEmits<{
  (e: 'update:open', open: boolean): void
  (
    e: 'updated',
    updatedItem: PresentationDeliveryItem,
    messageText: string,
    targetSlideIndex: number,
  ): void
}>()

const BULLET_FRIENDLY_LAYOUTS = new Set([
  'agenda',
  'chart_split',
  'image_text_split',
  'funnel_flow',
  'summary',
])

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
  return draftSlides.value.find((s) => s.uid === activeUid.value) || draftSlides.value[0] || null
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
  emit('update:open', false)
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

    emit(
      'updated',
      updatedItem,
      res.data.message || `已保存页面微调（v${updatedItem.version}，消耗 0 积分）`,
      Math.min(targetIdx, Math.max(0, draftSlides.value.length - 1)),
    )
    emit('update:open', false)
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '保存页面微调失败')
  } finally {
    saving.value = false
  }
}
</script>

<style scoped lang="scss">
.drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.head-main {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.head-icon {
  color: var(--erj-accent, #2563eb);
  font-size: 15px;
}

.head-title {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
}

.version-pill {
  font-size: 11px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--erj-accent-soft, #eff6ff);
  color: #1d4ed8;
  border: 1px solid var(--erj-accent-border, #bfdbfe);
}

.free-pill {
  font-size: 11px;
  font-weight: 600;
  color: #047857;
  background: #ecfdf5;
  border: 1px solid #a7f3d0;
  border-radius: 5px;
  padding: 2px 8px;
}

.mono {
  font-family: var(--erj-font-mono, 'JetBrains Mono', monospace);
  font-variant-numeric: tabular-nums;
}

.studio-skeleton {
  padding: 24px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  flex: 1;
}

.skeleton-bar {
  height: 36px;
  border-radius: 8px;
  background: var(--erj-surface-subtle, #f1f5f9);
  &.is-lg { height: 64px; }
  &.is-sm { width: 60%; }
}

.studio-error {
  flex: 1;
  padding: 32px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: #ef4444;
  font-size: 13px;
}

.retry-btn {
  height: 30px;
  padding: 0 14px;
  border-radius: 6px;
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  color: var(--erj-ink-primary, #0f172a);
  cursor: pointer;
}

.studio-shell {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}

.editor-stage {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--erj-surface, #ffffff);
}

.deck-title-strip {
  padding: 10px 18px;
  border-bottom: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-canvas, #f8fafc);
  display: flex;
  align-items: center;
  gap: 10px;
}

.strip-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--erj-ink-muted, #64748b);
  white-space: nowrap;
}

.strip-input {
  flex: 1;
  height: 30px;
  padding: 0 10px;
  border-radius: 6px;
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  color: var(--erj-ink-primary, #0f172a);
  font-size: 12.5px;
  font-weight: 600;
  outline: none;

  &:focus {
    border-color: var(--erj-accent, #2563eb);
  }
}

.stage-tabs-bar {
  padding: 12px 18px 10px;
  border-bottom: 1px solid var(--erj-border, #e2e8f0);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.segmented-track {
  display: inline-flex;
  padding: 3px;
  border-radius: 8px;
  background: var(--erj-surface-subtle, #f1f5f9);
  border: 1px solid var(--erj-border, #e2e8f0);
  gap: 2px;
}

.seg-btn {
  height: 28px;
  padding: 0 14px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-secondary, #475569);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: all 0.14s ease;

  &.is-active {
    background: var(--erj-surface, #ffffff);
    color: var(--erj-accent, #2563eb);
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
  }
}

.tab-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #10b981;
}

.slide-badge {
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-ink-muted, #64748b);
  background: var(--erj-surface-subtle, #f1f5f9);
  padding: 2px 8px;
  border-radius: 5px;
}

.form-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.structured-hint {
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--erj-ink-secondary, #475569);
  background: var(--erj-accent-soft, #eff6ff);
  border: 1px solid var(--erj-accent-border, #bfdbfe);
  border-radius: 7px;
  padding: 8px 11px;
}

.field-row.is-two-col {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.field-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
}

.req {
  color: #ef4444;
}

.muted-count {
  font-size: 11px;
  font-weight: 500;
  color: var(--erj-ink-muted, #64748b);
}

.field-input,
.field-textarea {
  width: 100%;
  border-radius: 7px;
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  color: var(--erj-ink-primary, #0f172a);
  font-size: 13px;
  padding: 7px 10px;
  outline: none;
  transition: border-color 0.15s ease;

  &:focus {
    border-color: var(--erj-accent, #2563eb);
  }

  &.is-strong {
    font-weight: 600;
  }
}

.field-textarea {
  resize: vertical;
  line-height: 1.6;

  &.is-notes {
    font-size: 13.5px;
    line-height: 1.7;
  }
}

.add-bullet-btn {
  height: 24px;
  padding: 0 9px;
  border-radius: 5px;
  border: 1px solid var(--erj-accent-border, #bfdbfe);
  background: var(--erj-accent-soft, #eff6ff);
  color: var(--erj-accent, #2563eb);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.bullets-stack {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.bullet-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.bullet-idx {
  font-size: 11px;
  font-weight: 700;
  color: var(--erj-ink-muted, #64748b);
  width: 22px;
  text-align: center;
  flex-shrink: 0;
}

.remove-bullet-btn {
  width: 28px;
  height: 28px;
  border-radius: 6px;
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  color: var(--erj-ink-muted, #64748b);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;

  &:hover:not(:disabled) {
    border-color: #ef4444;
    color: #ef4444;
    background: #fef2f2;
  }
}

.bullets-empty {
  font-size: 12px;
  color: var(--erj-ink-muted, #64748b);
  padding: 10px 12px;
  border-radius: 7px;
  border: 1px dashed var(--erj-border, #e2e8f0);
  text-align: center;
}

.notes-telemetry {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.telemetry-chip {
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
  background: var(--erj-surface-subtle, #f1f5f9);
  border: 1px solid var(--erj-border, #e2e8f0);
  border-radius: 5px;
  padding: 2px 8px;
}

.notes-sync-tip {
  font-size: 11.5px;
  color: var(--erj-ink-muted, #64748b);
}

.drawer-footer {
  padding: 12px 18px;
  border-top: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-canvas, #f8fafc);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-shrink: 0;
}

.footer-status {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  color: var(--erj-ink-muted, #64748b);
}

.status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;

  &.is-dirty {
    background: #f59e0b;
  }

  &.is-clean {
    background: #10b981;
  }
}

.footer-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.btn-secondary,
.btn-primary {
  height: 34px;
  padding: 0 14px;
  border-radius: 7px;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: all 0.15s ease;
}

.btn-secondary {
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  color: var(--erj-ink-primary, #0f172a);

  &:hover:not(:disabled) {
    background: var(--erj-surface-subtle, #f1f5f9);
  }
}

.btn-primary {
  border: 1px solid var(--erj-accent, #2563eb);
  background: var(--erj-accent, #2563eb);
  color: #ffffff;

  &:hover:not(:disabled) {
    background: #1d4ed8;
    border-color: #1d4ed8;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}
</style>
