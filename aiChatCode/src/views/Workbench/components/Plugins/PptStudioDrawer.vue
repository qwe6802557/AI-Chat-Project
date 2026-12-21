<template>
  <Teleport to="body">
    <div
      v-if="presentationStore.studioMode !== 'none'"
      class="studio-overlay"
      role="dialog"
      aria-modal="true"
      :aria-label="drawerTitle"
      @click.self="presentationStore.closeStudio()"
    >
      <div :class="['studio-drawer', { 'is-wide': presentationStore.studioMode === 'preview' }]">
        <header class="drawer-head">
          <div class="head-copy">
            <h3 class="drawer-title">{{ drawerTitle }}</h3>
            <p v-if="presentationStore.activePresentation" class="drawer-sub mono-num">
              {{ presentationStore.activePresentation.title }} · v{{ presentationStore.activePresentation.version }} ·
              {{ presentationStore.activePresentation.slideCount }} 页
            </p>
          </div>
          <button
            type="button"
            class="close-btn"
            title="关闭 (Esc)"
            @click="presentationStore.closeStudio()"
          >
            <X :size="15.5" :stroke-width="1.6" />
          </button>
        </header>

        <div class="drawer-body">
          <!-- 16:9 在线放映预览 -->
          <template v-if="presentationStore.studioMode === 'preview'">
            <div v-if="previewIframeUrl" class="preview-frame-wrap">
              <iframe
                :src="previewIframeUrl"
                class="preview-iframe"
                sandbox="allow-scripts allow-same-origin"
                title="PPT 16:9 在线交互放映"
              />
            </div>
            <div v-else class="preview-empty">
              <Presentation :size="28" :stroke-width="1.4" class="empty-icon" />
              <p class="empty-title">当前为离线 UI 预览样例</p>
              <p class="empty-sub">连接真实桌面端与主站账号后，此处可直接加载 16:9 交互放映 HTML。</p>
            </div>
            <div v-if="presentationStore.activePresentation" class="drawer-foot">
              <button type="button" class="cta-ghost" @click="handleOpenExternal(previewIframeUrl)">
                外部浏览器打开
              </button>
              <button type="button" class="cta-primary" @click="handleDownloadPptx">
                下载 .pptx
              </button>
            </div>
          </template>

          <!-- 0 积分一键换肤与品牌加印 -->
          <template v-else-if="presentationStore.studioMode === 'retheme' && presentationStore.activePresentation">
            <div class="field-group">
              <label class="field-label">视觉主题（0 积分即时重渲染）</label>
              <div class="theme-grid">
                <button
                  v-for="t in presentationStore.themes"
                  :key="t.id"
                  type="button"
                  :class="['theme-option', { active: rethemeTheme === t.id }]"
                  @click="rethemeTheme = t.id"
                >
                  <span
                    class="swatch"
                    :style="{
                      background: `linear-gradient(135deg, ${t.coverBg} 52%, ${t.canvasBg} 52%)`,
                    }"
                  >
                    <span class="swatch-dot" :style="{ background: t.accent }" />
                  </span>
                  <span class="theme-name">{{ t.label }}</span>
                </button>
              </div>
            </div>

            <div class="field-row">
              <div class="field-group">
                <label class="field-label">自定义品牌主色（可选 #RRGGBB）</label>
                <input
                  v-model="rethemeAccent"
                  type="text"
                  class="field-input mono-num"
                  placeholder="留空沿用主题默认色"
                />
              </div>
              <div class="field-group">
                <label class="field-label">企业署名（可选）</label>
                <input
                  v-model="rethemeBrandName"
                  type="text"
                  class="field-input"
                  placeholder="如：星澜科技战略部"
                />
              </div>
            </div>

            <div class="field-group">
              <label class="field-label">绑定企业 Logo</label>
              <select v-model="rethemeLogoId" class="field-input">
                <option value="">不更改 / 无 Logo</option>
                <option
                  v-if="presentationStore.currentLogo"
                  :value="presentationStore.currentLogo.logoId"
                >
                  当前默认 Logo（{{ presentationStore.currentLogo.tone }}）
                </option>
                <option
                  v-for="preset in presentationStore.brandPresets.filter((p) => p.logoId)"
                  :key="preset.id"
                  :value="preset.logoId || ''"
                >
                  {{ preset.name }} 专属 Logo
                </option>
              </select>
            </div>

            <!-- 双页实时配色预览 -->
            <div v-if="selectedRethemePalette" class="retheme-live-preview">
              <div class="mini-slide" :style="{ background: selectedRethemePalette.coverBg }">
                <span class="mini-slide-bar" :style="{ background: rethemePreviewAccent }" />
                <span class="mini-slide-tag" :style="{ color: rethemePreviewAccent }">
                  {{ rethemeBrandName.trim() || 'ERJ PPT' }}
                </span>
                <span class="mini-slide-title" :style="{ color: selectedRethemePalette.isDark ? '#F8FAFC' : '#F8FAFC' }">
                  {{ presentationStore.activePresentation.title }}
                </span>
                <span class="mini-slide-line" :style="{ background: 'rgba(248,250,252,0.28)' }" />
              </div>
              <div class="mini-slide" :style="{ background: selectedRethemePalette.canvasBg, borderColor: 'rgba(148,163,184,0.25)' }">
                <span class="mini-slide-bar" :style="{ background: rethemePreviewAccent }" />
                <span
                  class="mini-slide-tag"
                  :style="{ color: rethemePreviewAccent }"
                >
                  {{ selectedRethemePalette.label }}
                </span>
                <span
                  class="mini-slide-line wide"
                  :style="{ background: selectedRethemePalette.isDark ? 'rgba(248,250,252,0.25)' : 'rgba(15,23,42,0.16)' }"
                />
                <span
                  class="mini-slide-line"
                  :style="{ background: selectedRethemePalette.isDark ? 'rgba(248,250,252,0.14)' : 'rgba(15,23,42,0.09)' }"
                />
              </div>
            </div>

            <div class="drawer-foot">
              <span v-if="presentationStore.isOfflineOrPreview" class="foot-hint">
                离线预览模式，连接云端账号后可提交换肤
              </span>
              <button type="button" class="cta-ghost" @click="presentationStore.closeStudio()">
                取消
              </button>
              <button
                type="button"
                class="cta-primary"
                :disabled="presentationStore.mutating || presentationStore.isOfflineOrPreview"
                @click="submitRetheme"
              >
                应用换肤（0 积分）
              </button>
            </div>
          </template>

          <!-- 0 积分在线文案与讲稿微调 -->
          <template v-else-if="presentationStore.studioMode === 'edit'">
            <div v-if="presentationStore.loadingStudio" class="skel-stack">
              <div v-for="n in 4" :key="n" class="skel-row" />
            </div>
            <div v-else-if="editSlides.length > 0" class="edit-stack">
              <div class="field-group">
                <label class="field-label">整套文稿标题</label>
                <input v-model="editDeckTitle" type="text" class="field-input" />
              </div>

              <div class="slide-editor-list">
                <article
                  v-for="(slide, idx) in editSlides"
                  :key="`${slide.sourceIndex}-${idx}`"
                  class="slide-edit-row"
                >
                  <div class="slide-row-head">
                    <span class="slide-idx mono-num">#{{ idx + 1 }}</span>
                    <span class="micro-badge">{{ slide.layoutLabel }}</span>
                    <div class="slide-acts">
                      <button
                        type="button"
                        class="mini-btn"
                        :disabled="idx === 0"
                        @click="moveSlide(idx, -1)"
                      >
                        上移
                      </button>
                      <button
                        type="button"
                        class="mini-btn"
                        :disabled="idx === editSlides.length - 1"
                        @click="moveSlide(idx, 1)"
                      >
                        下移
                      </button>
                      <button
                        type="button"
                        class="mini-btn danger"
                        :disabled="editSlides.length <= 1"
                        @click="editSlides.splice(idx, 1)"
                      >
                        删页
                      </button>
                    </div>
                  </div>
                  <input
                    v-model="slide.title"
                    type="text"
                    class="field-input"
                    placeholder="页面标题"
                  />
                  <textarea
                    v-model="slide.bulletsText"
                    rows="2"
                    class="field-textarea"
                    placeholder="要点列表（每行一条）"
                  />
                  <textarea
                    v-model="slide.speakerNotes"
                    rows="2"
                    class="field-textarea"
                    placeholder="演讲者备注 / 提词讲稿"
                  />
                </article>
              </div>
            </div>
            <div v-else class="preview-empty">
              <p class="empty-title">{{ presentationStore.isOfflineOrPreview ? '离线预览不支持在线保存文案' : '暂无可编辑页面数据' }}</p>
            </div>

            <div class="drawer-foot">
              <button type="button" class="cta-ghost" @click="presentationStore.closeStudio()">
                取消
              </button>
              <button
                type="button"
                class="cta-primary"
                :disabled="presentationStore.mutating || presentationStore.isOfflineOrPreview || editSlides.length === 0"
                @click="submitEditSlides"
              >
                保存微调（0 cr）
              </button>
            </div>
          </template>

          <!-- 单页配图精修（5 cr 重绘 / 0 cr 上传替换或移除） -->
          <template v-else-if="presentationStore.studioMode === 'revisual'">
            <div v-if="presentationStore.loadingStudio" class="skel-stack">
              <div v-for="n in 3" :key="n" class="skel-row tall" />
            </div>
            <div v-else-if="presentationStore.slidesSummary?.slides.length" class="revisual-list">
              <article
                v-for="slide in presentationStore.slidesSummary.slides"
                :key="slide.slideIndex"
                class="revisual-row"
              >
                <div class="visual-thumb">
                  <img
                    v-if="slide.previewDataUri"
                    :src="slide.previewDataUri"
                    :alt="slide.title"
                    class="thumb-img"
                  />
                  <span v-else class="thumb-placeholder">纯矢量</span>
                </div>
                <div class="revisual-copy">
                  <div class="slide-row-head">
                    <span class="slide-idx mono-num">P{{ slide.slideIndex + 1 }}</span>
                    <span class="row-title">{{ slide.title }}</span>
                  </div>
                  <textarea
                    v-model="promptDrafts[slide.slideIndex]"
                    rows="2"
                    class="field-textarea"
                    placeholder="英文配图场景描述（不含文字或图表）"
                  />
                  <div class="revisual-acts">
                    <button
                      type="button"
                      class="cta-primary small"
                      :disabled="presentationStore.mutating"
                      @click="submitRevisual(slide.slideIndex, 'regenerate')"
                    >
                      AI 重绘（{{ presentationStore.slidesSummary?.revisualCreditCost ?? 5 }} cr）
                    </button>
                    <label class="cta-ghost small file-label">
                      <span>上传替换（0 cr）</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        hidden
                        @change="(e) => handleUploadSlideImage(slide.slideIndex, e)"
                      />
                    </label>
                    <button
                      v-if="slide.hasVisual"
                      type="button"
                      class="mini-btn danger"
                      :disabled="presentationStore.mutating"
                      @click="submitRevisual(slide.slideIndex, 'remove')"
                    >
                      移除
                    </button>
                  </div>
                </div>
              </article>
            </div>
            <div v-else class="preview-empty">
              <p class="empty-title">{{ presentationStore.isOfflineOrPreview ? '离线预览不加载远端配图' : '当前演示文稿无可精修配图页' }}</p>
            </div>
          </template>

          <!-- 企业品牌 Kit 管理 -->
          <template v-else-if="presentationStore.studioMode === 'brand'">
            <div class="brand-logo-bar">
              <div class="logo-preview">
                <img
                  v-if="presentationStore.currentLogo?.previewDataUri"
                  :src="presentationStore.currentLogo.previewDataUri"
                  alt="企业 Logo"
                  class="logo-img"
                />
                <span v-else class="logo-empty">未上传</span>
              </div>
              <div class="logo-meta">
                <p class="row-title">默认企业品牌 Logo</p>
                <p class="field-hint">支持 PNG / JPG / WebP / SVG（≤ 2MB），服务端自动清洗并检测深浅对比度。</p>
                <div class="revisual-acts">
                  <label class="cta-ghost small file-label">
                    <span>上传 Logo</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      hidden
                      :disabled="presentationStore.isOfflineOrPreview"
                      @change="handleUploadBrandLogo"
                    />
                  </label>
                  <button
                    v-if="presentationStore.currentLogo"
                    type="button"
                    class="mini-btn danger"
                    @click="handleDeleteLogo"
                  >
                    移除 Logo
                  </button>
                </div>
              </div>
            </div>

            <div class="preset-form">
              <input
                v-model="newPresetName"
                type="text"
                class="field-input"
                placeholder="新方案名称，如：年报商务蓝"
              />
              <input
                v-model="newPresetBrandName"
                type="text"
                class="field-input"
                placeholder="署名（可选）"
              />
              <select v-model="newPresetTheme" class="field-input">
                <option v-for="t in presentationStore.themes" :key="t.id" :value="t.id">
                  {{ t.label }}
                </option>
              </select>
              <button
                type="button"
                class="cta-primary"
                :disabled="!newPresetName.trim() || presentationStore.mutating || presentationStore.isOfflineOrPreview"
                @click="handleCreatePreset"
              >
                保存方案
              </button>
            </div>

            <div class="preset-list">
              <div
                v-for="preset in presentationStore.brandPresets"
                :key="preset.id"
                class="preset-row"
              >
                <span class="preset-name">{{ preset.name }}</span>
                <span v-if="preset.isDefault" class="micro-badge">默认</span>
                <span class="preset-meta">{{ preset.brandName || '无署名' }}</span>
                <div class="slide-acts">
                  <button
                    v-if="!preset.isDefault"
                    type="button"
                    class="mini-btn"
                    @click="handleSetDefaultPreset(preset.id)"
                  >
                    设为默认
                  </button>
                  <button
                    type="button"
                    class="mini-btn danger"
                    @click="handleDeletePreset(preset.id)"
                  >
                    删除
                  </button>
                </div>
              </div>
              <p v-if="presentationStore.brandPresets.length === 0" class="field-hint">
                尚未保存企业品牌方案（单用户最多 {{ presentationStore.maxBrandPresets }} 套）。
              </p>
            </div>
          </template>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { Presentation, X } from 'lucide-vue-next'
import type { SharedPresentationThemeId } from '../../../../../electron/ipc/protocol'
import { usePresentationStore } from '@/stores/presentation'

const presentationStore = usePresentationStore()

const rethemeTheme = ref<SharedPresentationThemeId>('editorial_cobalt')
const rethemeAccent = ref('')
const rethemeBrandName = ref('')
const rethemeLogoId = ref('')

const editDeckTitle = ref('')
const editSlides = ref<
  Array<{
    sourceIndex: number
    layoutLabel: string
    title: string
    bulletsText: string
    speakerNotes: string
  }>
>([])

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
  () => presentationStore.themes.find((t) => t.id === rethemeTheme.value) ?? presentationStore.themes[0],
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

const handleOpenExternal = async (url: string) => {
  if (!url) return
  if (window.erjCodeAPI?.openExternalUrl) {
    await window.erjCodeAPI.openExternalUrl(url)
  } else {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}

const handleDownloadPptx = async () => {
  const item = presentationStore.activePresentation
  if (!item?.downloadUrl) return
  await handleOpenExternal(presentationStore.resolveAbsoluteUrl(item.downloadUrl))
}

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

const moveSlide = (index: number, delta: -1 | 1) => {
  const target = index + delta
  if (target < 0 || target >= editSlides.value.length) return
  const cloned = [...editSlides.value]
  const [moved] = cloned.splice(index, 1)
  if (!moved) return
  cloned.splice(target, 0, moved)
  editSlides.value = cloned
}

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

const handleDeleteLogo = async () => {
  try {
    await presentationStore.deleteBrandLogo()
    message.success('已移除默认企业 Logo')
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '移除 Logo 失败')
  }
}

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

const handleSetDefaultPreset = async (presetId: string) => {
  try {
    const res = await presentationStore.updateBrandPreset(presetId, { isDefault: true })
    message.success(res.message)
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '设置默认方案失败')
  }
}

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
</script>

<style scoped>
.studio-overlay {
  position: fixed;
  inset: 0;
  z-index: 1300;
  background: var(--erj-modal-backdrop);
  display: flex;
  justify-content: flex-end;
}

.studio-drawer {
  width: min(560px, 92vw);
  height: 100%;
  background: var(--erj-bg-canvas);
  border-left: 1px solid var(--erj-border-strong);
  box-shadow: var(--erj-shadow-modal);
  display: flex;
  flex-direction: column;
}

.studio-drawer.is-wide {
  width: min(920px, 94vw);
}

.drawer-head {
  padding: 18px 20px;
  border-bottom: 1px solid var(--erj-border-hairline);
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.drawer-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 16px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.drawer-sub {
  margin: 3px 0 0;
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.close-btn {
  width: 28px;
  height: 28px;
  border: none;
  border-radius: var(--erj-radius-sm);
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.close-btn:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.drawer-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.preview-frame-wrap {
  width: 100%;
  aspect-ratio: 16 / 9;
  border: 1px solid var(--erj-border-default);
  border-radius: var(--erj-radius-md);
  overflow: hidden;
  background: var(--erj-bg-well);
}

.preview-iframe {
  width: 100%;
  height: 100%;
  border: none;
}

.preview-empty {
  padding: 48px 16px;
  border: 1px solid var(--erj-border-hairline);
  border-radius: var(--erj-radius-md);
  background: var(--erj-bg-well);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  text-align: center;
}

.empty-icon {
  color: var(--erj-ink-subtle);
}

.empty-title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 550;
  color: var(--erj-ink-primary);
}

.empty-sub {
  margin: 0;
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.field-label {
  font-size: 12px;
  font-weight: 550;
  color: var(--erj-ink-secondary);
}

.field-hint {
  margin: 0;
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.field-input,
.field-textarea {
  width: 100%;
  border: 1px solid var(--erj-border-default);
  border-radius: var(--erj-radius-sm);
  background: var(--erj-bg-well);
  color: var(--erj-ink-primary);
  font-size: 12.5px;
  padding: 7px 10px;
}

select.field-input {
  padding-right: 30px;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%238A94A6' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 10px center;
  appearance: none;
  cursor: pointer;
}

.retheme-live-preview {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  padding-top: 6px;
}

.mini-slide {
  aspect-ratio: 16 / 9;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border-default);
  padding: 12px 14px;
  position: relative;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 6px;
}

.mini-slide-bar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 3px;
}

.mini-slide-tag {
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.mini-slide-title {
  font-size: 12px;
  font-weight: 600;
  line-height: 1.3;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.mini-slide-line {
  height: 5px;
  width: 56%;
  border-radius: 3px;
}

.mini-slide-line.wide {
  width: 82%;
}

.foot-hint {
  margin-right: auto;
  font-size: 11.5px;
  color: var(--erj-ink-muted);
  align-self: center;
}

.field-input:focus,
.field-textarea:focus {
  border-color: var(--erj-accent-border);
  background: var(--erj-bg-elevated);
  outline: none;
}

.theme-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.theme-option {
  padding: 8px 10px;
  border: 1px solid var(--erj-border-default);
  border-radius: var(--erj-radius-sm);
  background: transparent;
  display: flex;
  align-items: center;
  gap: 9px;
  cursor: pointer;
}

.theme-option.active {
  border-color: var(--erj-cta-bg);
  background: var(--erj-bg-hover);
}

.swatch {
  width: 24px;
  height: 18px;
  border-radius: 4px;
  border: 1px solid rgba(128, 128, 128, 0.25);
  display: flex;
  align-items: flex-end;
  justify-content: flex-end;
  padding: 2px;
  flex-shrink: 0;
}

.swatch-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
}

.theme-name {
  font-size: 12.5px;
  color: var(--erj-ink-primary);
}

.edit-stack,
.slide-editor-list,
.revisual-list,
.preset-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.slide-edit-row,
.revisual-row {
  padding: 12px 0;
  border-bottom: 1px solid var(--erj-border-hairline);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.revisual-row {
  flex-direction: row;
  align-items: flex-start;
  gap: 12px;
}

.visual-thumb {
  width: 96px;
  height: 72px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-well);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.thumb-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.thumb-placeholder {
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.revisual-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.revisual-acts,
.slide-acts {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.slide-row-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.slide-idx {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.row-title {
  margin: 0;
  font-size: 13px;
  font-weight: 550;
  color: var(--erj-ink-primary);
}

.micro-badge {
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: var(--erj-radius-xs);
  border: 1px solid var(--erj-border-default);
  color: var(--erj-ink-secondary);
}

.brand-logo-bar {
  display: flex;
  align-items: center;
  gap: 14px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--erj-border-hairline);
}

.logo-preview {
  width: 68px;
  height: 48px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-well);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  flex-shrink: 0;
}

.logo-img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}

.logo-empty {
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.logo-meta {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.preset-form {
  display: grid;
  grid-template-columns: 1fr 1fr 140px auto;
  gap: 8px;
}

.preset-row {
  padding: 9px 0;
  border-bottom: 1px solid var(--erj-border-hairline);
  display: flex;
  align-items: center;
  gap: 10px;
}

.preset-name {
  font-size: 13px;
  font-weight: 550;
  color: var(--erj-ink-primary);
}

.preset-meta {
  flex: 1;
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.drawer-foot {
  position: sticky;
  bottom: -20px;
  margin: auto -20px -20px;
  padding: 12px 20px;
  border-top: 1px solid var(--erj-border-hairline);
  background: var(--erj-bg-elevated);
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 8px;
  z-index: 2;
}

.cta-primary {
  height: 32px;
  padding: 0 14px;
  border: 1px solid var(--erj-cta-bg);
  border-radius: var(--erj-radius-sm);
  background: var(--erj-cta-bg);
  color: var(--erj-cta-ink);
  font-size: 12.5px;
  font-weight: 550;
  cursor: pointer;
}

.cta-primary:disabled {
  background: var(--erj-cta-disabled-bg);
  border-color: var(--erj-border-subtle);
  color: var(--erj-ink-muted);
  opacity: 0.72;
  cursor: not-allowed;
}

.cta-ghost {
  height: 32px;
  padding: 0 12px;
  border: 1px solid var(--erj-border-default);
  border-radius: var(--erj-radius-sm);
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 12.5px;
  cursor: pointer;
}

.cta-ghost:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.cta-primary.small,
.cta-ghost.small {
  height: 28px;
  padding: 0 10px;
  font-size: 12px;
}

.file-label {
  display: inline-flex;
  align-items: center;
  cursor: pointer;
}

.mini-btn {
  border: none;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 12px;
  cursor: pointer;
  padding: 2px 4px;
}

.mini-btn:hover:not(:disabled) {
  color: var(--erj-ink-primary);
}

.mini-btn.danger:hover:not(:disabled) {
  color: var(--erj-coral);
}

.mini-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.skel-stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.skel-row {
  height: 44px;
  border-radius: var(--erj-radius-sm);
  background: var(--erj-bg-hover);
}

.skel-row.tall {
  height: 84px;
}

@media (max-width: 768px) {
  .field-row,
  .theme-grid,
  .preset-form {
    grid-template-columns: 1fr;
  }
}
</style>
