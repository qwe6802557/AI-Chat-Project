<template>
  <Teleport to="body">
    <Transition name="brand-modal-fade">
      <div
        v-if="open"
        class="brand-preset-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="brand-preset-modal-title"
        @click.self="handleClose"
      >
        <div class="brand-preset-dialog">
          <header class="modal-header">
            <div class="header-copy">
              <h3 id="brand-preset-modal-title" class="modal-title">企业品牌方案库</h3>
              <p class="modal-subtitle">
                按客户或团队保存多套 PPT 主题、品牌主色、专属 Logo 与署名，生成与 0 积分换肤全场景一键切换
              </p>
            </div>
            <button
              type="button"
              class="modal-close-btn"
              aria-label="关闭企业品牌方案库"
              @click="handleClose"
            >
              <CloseOutlined />
            </button>
          </header>

          <div class="modal-split-body">
            <!-- 左栏：已保存方案清单 -->
            <BrandPresetSidebar
              :presets="presets"
              :max-presets="maxPresets"
              :is-at-limit="isAtLimit"
              :saving="saving"
              :is-creating="isCreating"
              :selected-preset-id="selectedPresetId"
              :preview-theme="previewTheme"
              :effective-accent="effectiveAccent"
              :draft-name="draftName"
              @create="startCreateDraft(false)"
              @select="selectExistingPreset"
              @set-default="handleQuickSetDefault"
            />

            <!-- 右栏：实时 16:9 双页预览 + 编辑表单 -->
            <section class="preset-editor">
              <BrandPresetPreviewStage
                :preview-theme="previewTheme"
                :effective-accent="effectiveAccent"
                :draft-brand-name="draftBrandName"
                :draft-logo="draftLogo"
              />

              <!-- 精简表单 -->
              <div class="editor-form">
                <div class="form-row-inline">
                  <div class="form-field is-grow">
                    <label class="field-label" for="brand-preset-name-input">
                      方案名称 <span class="required-mark">*</span>
                    </label>
                    <input
                      id="brand-preset-name-input"
                      v-model="draftName"
                      type="text"
                      class="field-input"
                      maxlength="24"
                      placeholder="例如：星澜科技 · 路演蓝 / 董事会黑金"
                      :disabled="saving"
                      @keydown.enter.prevent="handleSave(false)"
                    />
                  </div>
                  <div class="form-field is-default-toggle">
                    <span class="field-label">设为默认</span>
                    <div class="toggle-wrap">
                      <a-switch v-model:checked="draftIsDefault" size="small" :disabled="saving" />
                    </div>
                  </div>
                </div>

                <div class="form-field">
                  <span class="field-label">商业演示主题</span>
                  <div class="theme-mini-grid">
                    <button
                      v-for="opt in themeOptions"
                      :key="opt.id"
                      type="button"
                      :data-modal-theme="opt.id"
                      :class="['theme-chip', { 'is-active': draftTheme === opt.id }]"
                      :disabled="saving"
                      @click="draftTheme = opt.id"
                    >
                      <span
                        class="theme-chip-swatch"
                        :style="{
                          background: `linear-gradient(135deg, ${opt.coverBg} 52%, ${opt.accent} 52%)`,
                        }"
                      />
                      <span class="theme-chip-label">{{ opt.shortLabel }}</span>
                    </button>
                  </div>
                </div>

                <div class="form-field">
                  <div class="field-head-row">
                    <span class="field-label">品牌主色（可选覆盖）</span>
                    <button
                      v-if="normalizedDraftAccent"
                      type="button"
                      class="field-ghost-link"
                      :disabled="saving"
                      @click="clearCustomAccent"
                    >
                      恢复主题默认色
                    </button>
                  </div>
                  <div class="accent-picker-bar">
                    <button
                      v-for="color in accentPresets"
                      :key="color.hex"
                      type="button"
                      :class="['accent-swatch-dot', { 'is-selected': normalizedDraftAccent === color.hex }]"
                      :style="{ backgroundColor: color.hex }"
                      :title="`${color.label} (${color.hex})`"
                      :disabled="saving"
                      @click="selectCustomAccent(color.hex)"
                    />
                    <label class="color-wheel-wrap" title="拾取自定义主色">
                      <input
                        type="color"
                        class="native-color-picker"
                        :value="effectiveAccent"
                        :disabled="saving"
                        @input="handleNativeColorInput"
                      />
                    </label>
                    <input
                      v-model="hexInputDraft"
                      type="text"
                      class="hex-text-input"
                      maxlength="7"
                      placeholder="#RRGGBB"
                      aria-label="自定义品牌主色色值"
                      :disabled="saving"
                      @blur="commitHexInput"
                      @keydown.enter.prevent="commitHexInput"
                    />
                  </div>
                </div>

                <div class="form-field">
                  <div class="field-head-row">
                    <span class="field-label">专属企业 Logo（选填）</span>
                    <span class="field-hint">独立绑定本方案，PNG/JPG/WebP/SVG ≤ 2MB</span>
                  </div>

                  <input
                    ref="fileInputRef"
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    class="hidden-file-input"
                    @change="handleLogoFileChange"
                  />

                  <div v-if="draftLogo" class="logo-card-row">
                    <div
                      :class="[
                        'logo-thumb-box',
                        draftLogo.tone === 'light' ? 'is-dark-surface' : 'is-light-surface',
                      ]"
                    >
                      <img :src="draftLogo.previewDataUri" alt="方案专属 Logo" />
                    </div>
                    <div class="logo-meta-col">
                      <span class="logo-tone-text">{{ formatLogoToneLabel(draftLogo.tone) }}</span>
                      <span class="logo-size-text">
                        {{ draftLogo.width }} × {{ draftLogo.height }} px · 自动深浅自适应
                      </span>
                    </div>
                    <div class="logo-btn-group">
                      <button
                        type="button"
                        class="mini-outline-btn"
                        :disabled="uploadingLogo || saving"
                        @click="triggerLogoPick"
                      >
                        <LoadingOutlined v-if="uploadingLogo" spin />
                        <UploadOutlined v-else />
                        <span>更换</span>
                      </button>
                      <button
                        type="button"
                        class="mini-outline-btn is-danger"
                        :disabled="uploadingLogo || saving"
                        @click="draftLogo = null"
                      >
                        <DeleteOutlined />
                        <span>清除</span>
                      </button>
                    </div>
                  </div>

                  <div v-else class="logo-upload-bar">
                    <button
                      type="button"
                      class="upload-logo-btn"
                      :disabled="uploadingLogo || saving"
                      @click="triggerLogoPick"
                    >
                      <LoadingOutlined v-if="uploadingLogo" spin />
                      <UploadOutlined v-else />
                      <span>{{ uploadingLogo ? '清洗解析中...' : '上传本方案专属 Logo' }}</span>
                    </button>
                    <button
                      v-if="currentQuickLogo"
                      type="button"
                      class="reuse-quick-btn"
                      :disabled="uploadingLogo || saving"
                      @click="draftLogo = currentQuickLogo"
                    >
                      沿用当前快捷 Logo
                    </button>
                  </div>
                </div>

                <div class="form-field">
                  <label class="field-label" for="brand-preset-sign-input">
                    企业 / 团队署名（选填）
                  </label>
                  <input
                    id="brand-preset-sign-input"
                    v-model="draftBrandName"
                    type="text"
                    class="field-input"
                    maxlength="32"
                    placeholder="印制于封面与内页页脚，如：星澜科技战略部"
                    :disabled="saving"
                  />
                </div>
              </div>
            </section>
          </div>

          <footer class="modal-footer">
            <div class="footer-left">
              <template v-if="!isCreating && selectedPreset">
                <template v-if="confirmingDelete">
                  <span class="delete-confirm-text">确认删除「{{ selectedPreset.name }}」？</span>
                  <button
                    type="button"
                    class="footer-btn is-danger-solid"
                    :disabled="saving"
                    @click="handleDeleteSelected"
                  >
                    确认删除
                  </button>
                  <button
                    type="button"
                    class="footer-btn is-ghost"
                    :disabled="saving"
                    @click="confirmingDelete = false"
                  >
                    取消
                  </button>
                </template>
                <button
                  v-else
                  type="button"
                  class="footer-btn is-danger-ghost"
                  :disabled="saving"
                  @click="confirmingDelete = true"
                >
                  <DeleteOutlined />
                  <span>删除方案</span>
                </button>
              </template>
            </div>

            <div class="footer-right">
              <button type="button" class="footer-btn is-ghost" :disabled="saving" @click="handleClose">
                取消
              </button>
              <button
                type="button"
                class="footer-btn is-secondary"
                :disabled="!canSave || saving"
                @click="handleSave(false)"
              >
                <LoadingOutlined v-if="saving && !saveAndApplyMode" spin />
                <span>{{ isCreating ? '仅保存方案' : '保存修改' }}</span>
              </button>
              <button
                type="button"
                class="footer-btn is-primary"
                :disabled="!canSave || saving"
                @click="handleSave(true)"
              >
                <LoadingOutlined v-if="saving && saveAndApplyMode" spin />
                <span>{{ applyLabel }}</span>
              </button>
            </div>
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import {
  CloseOutlined,
  DeleteOutlined,
  LoadingOutlined,
  UploadOutlined,
} from '@ant-design/icons-vue'
import type { BrandPresetItem } from '@/interface/presentation'
import BrandPresetPreviewStage from './components/BrandPresetPreviewStage'
import BrandPresetSidebar from './components/BrandPresetSidebar'
import {
  type BrandPresetManagerModalProps,
  formatLogoToneLabel,
} from './BrandPresetManagerModal.types'
import { useBrandPresetManagerModal } from './BrandPresetManagerModal'

defineOptions({
  name: 'BrandPresetManagerModal',
})

const props = withDefaults(defineProps<BrandPresetManagerModalProps>(), {
  initialMode: 'manage',
  initialDraft: null,
  activePresetId: null,
  applyLabel: '保存并应用',
})

const emit = defineEmits<{
  'update:open': [open: boolean]
  applied: [preset: BrandPresetItem]
}>()

const {
  themeOptions,
  accentPresets,
  presets,
  maxPresets,
  currentQuickLogo,
  isAtLimit,
  isCreating,
  selectedPresetId,
  draftName,
  draftTheme,
  hexInputDraft,
  draftBrandName,
  draftLogo,
  draftIsDefault,
  fileInputRef,
  uploadingLogo,
  saving,
  saveAndApplyMode,
  confirmingDelete,
  selectedPreset,
  previewTheme,
  normalizedDraftAccent,
  effectiveAccent,
  canSave,
  startCreateDraft,
  selectExistingPreset,
  selectCustomAccent,
  clearCustomAccent,
  handleNativeColorInput,
  commitHexInput,
  triggerLogoPick,
  handleLogoFileChange,
  handleQuickSetDefault,
  handleSave,
  handleDeleteSelected,
  handleClose,
} = useBrandPresetManagerModal(props, {
  onUpdateOpen: (val) => emit('update:open', val),
  onApplied: (preset) => emit('applied', preset),
})
</script>

<style scoped lang="scss" src="./BrandPresetManagerModal.scss"></style>
