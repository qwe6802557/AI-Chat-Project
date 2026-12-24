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
import { Presentation, X } from 'lucide-vue-next'
import { usePptStudioDrawer } from './PptStudioDrawer'

const {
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
} = usePptStudioDrawer()
</script>

<style scoped lang="scss" src="./PptStudioDrawer.scss"></style>
