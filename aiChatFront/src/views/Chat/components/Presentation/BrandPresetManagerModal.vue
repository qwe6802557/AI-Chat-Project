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
            <aside class="preset-sidebar">
              <div class="sidebar-top">
                <div class="sidebar-meta">
                  <span class="sidebar-label">已保存方案</span>
                  <span class="sidebar-quota">{{ presets.length }} / {{ maxPresets }}</span>
                </div>
                <button
                  type="button"
                  class="new-preset-btn"
                  :disabled="isAtLimit || saving"
                  :title="isAtLimit ? `最多保存 ${maxPresets} 套方案，请先删除旧方案` : '新建一套企业品牌方案'"
                  @click="startCreateDraft(false)"
                >
                  <PlusOutlined />
                  <span>{{ isAtLimit ? '已达上限' : '新建方案' }}</span>
                </button>
              </div>

              <div class="sidebar-list">
                <button
                  v-if="isCreating"
                  type="button"
                  class="preset-list-item is-selected is-draft"
                >
                  <span
                    class="item-swatch"
                    :style="{
                      background: `linear-gradient(135deg, ${previewTheme.coverBg} 50%, ${effectiveAccent} 50%)`,
                    }"
                  />
                  <div class="item-info">
                    <span class="item-name">{{ draftName.trim() || '未命名新方案' }}</span>
                    <span class="item-sub">新建草稿 · {{ previewTheme.shortLabel }}</span>
                  </div>
                </button>

                <div
                  v-for="item in presets"
                  :key="item.id"
                  :data-preset-row="item.id"
                  :class="['preset-list-item', { 'is-selected': !isCreating && selectedPresetId === item.id }]"
                  role="button"
                  tabindex="0"
                  @click="selectExistingPreset(item)"
                  @keydown.enter.prevent="selectExistingPreset(item)"
                >
                  <span
                    class="item-swatch"
                    :style="{
                      background: `linear-gradient(135deg, ${getTheme(item.theme).coverBg} 50%, ${resolveItemAccent(item)} 50%)`,
                    }"
                  />
                  <div class="item-info">
                    <div class="item-name-row">
                      <span class="item-name">{{ item.name }}</span>
                      <span v-if="item.isDefault" class="item-default-tag">默认</span>
                    </div>
                    <span class="item-sub">
                      {{ getTheme(item.theme).shortLabel }}
                      <template v-if="item.brandName"> · {{ item.brandName }}</template>
                    </span>
                  </div>
                  <img
                    v-if="item.logo?.previewDataUri"
                    :src="item.logo.previewDataUri"
                    alt=""
                    :class="['item-mini-logo', { 'is-dark-bg': item.logo.tone === 'light' }]"
                  />
                  <button
                    v-if="!item.isDefault"
                    type="button"
                    class="item-star-btn"
                    title="设为默认品牌方案"
                    :disabled="saving"
                    @click.stop="handleQuickSetDefault(item)"
                  >
                    <StarOutlined />
                  </button>
                </div>

                <div v-if="!isCreating && presets.length === 0" class="sidebar-empty">
                  还没有保存任何品牌方案，点击上方「新建方案」开始定制。
                </div>
              </div>
            </aside>

            <!-- 右栏：实时 16:9 双页预览 + 编辑表单 -->
            <section class="preset-editor">
              <!-- 双页微型 16:9 视觉预览舞台 -->
              <div class="stage-preview-wrap">
                <div class="stage-label-row">
                  <span class="stage-title">实时视觉预览</span>
                  <span class="stage-hint">自动模拟深浅封面与内页 Logo 对比度托底</span>
                </div>
                <div class="stage-cards-grid">
                  <!-- 封面缩略页 -->
                  <div
                    class="mini-slide is-cover"
                    :style="{ backgroundColor: previewTheme.coverBg }"
                  >
                    <span class="cover-accent-rail" :style="{ backgroundColor: effectiveAccent }" />
                    <div class="cover-top-row">
                      <div
                        v-if="draftLogo?.previewDataUri"
                        :class="['mini-logo-chip', { 'is-light-pill': draftLogo.tone === 'dark' }]"
                      >
                        <img :src="draftLogo.previewDataUri" alt="封面 Logo 预览" />
                      </div>
                      <span
                        v-else
                        class="mini-kicker-pill"
                        :style="{ color: effectiveAccent, borderColor: effectiveAccent }"
                      >
                        BRAND DECK
                      </span>
                      <span class="mini-slide-tag">封面</span>
                    </div>
                    <div class="cover-title-stack">
                      <span class="skeleton-bar is-hero" />
                      <span class="skeleton-bar is-sub" />
                    </div>
                    <div class="cover-foot-row">
                      <span class="mini-brand-sign">
                        {{ draftBrandName.trim() || '企业 / 团队署名占位' }}
                      </span>
                    </div>
                  </div>

                  <!-- 内页数据缩略页 -->
                  <div
                    class="mini-slide is-content"
                    :class="{ 'is-dark-canvas': previewTheme.isDark }"
                    :style="{ backgroundColor: previewTheme.canvasBg }"
                  >
                    <div class="content-head-row">
                      <span class="content-accent-pill" :style="{ backgroundColor: effectiveAccent }" />
                      <span class="skeleton-bar is-heading" />
                      <span class="mini-slide-tag is-content-tag">内页</span>
                    </div>
                    <div class="content-kpi-row">
                      <div class="mini-kpi-card">
                        <span class="mini-kpi-num" :style="{ color: effectiveAccent }">98.4%</span>
                        <span class="skeleton-bar is-tiny" />
                      </div>
                      <div class="mini-kpi-card">
                        <span class="mini-kpi-num" :style="{ color: effectiveAccent }">3.2x</span>
                        <span class="skeleton-bar is-tiny" />
                      </div>
                    </div>
                    <div class="content-foot-row">
                      <span class="mini-brand-sign is-content-sign">
                        {{ draftBrandName.trim() || 'ERJ Chat' }}
                      </span>
                      <div
                        v-if="draftLogo?.previewDataUri"
                        :class="[
                          'mini-logo-chip is-footer',
                          {
                            'is-dark-pill': !previewTheme.isDark && draftLogo.tone === 'light',
                            'is-light-pill': previewTheme.isDark && draftLogo.tone === 'dark',
                          },
                        ]"
                      >
                        <img :src="draftLogo.previewDataUri" alt="内页页脚 Logo 预览" />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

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
                      <span class="logo-tone-text">{{ formatToneLabel(draftLogo.tone) }}</span>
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
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  CloseOutlined,
  DeleteOutlined,
  LoadingOutlined,
  PlusOutlined,
  StarOutlined,
  UploadOutlined,
} from '@ant-design/icons-vue'
import { message } from 'ant-design-vue'
import { getActivePinia } from 'pinia'
import {
  BRAND_ACCENT_PRESETS,
  getPresentationThemeOption,
  normalizeAccentHex,
  PRESENTATION_THEME_OPTIONS,
} from '@/constants/presentationThemes'
import type {
  BrandLogoInfo,
  BrandLogoTone,
  BrandPresetItem,
  PresentationThemeId,
} from '@/interface/presentation'
import { usePresentationStyleStore } from '@/stores/presentationStyle'

export interface BrandPresetInitialDraft {
  theme: PresentationThemeId
  customAccentHex?: string
  brandName?: string
  logo?: BrandLogoInfo | null
}

defineOptions({
  name: 'BrandPresetManagerModal',
})

const props = withDefaults(
  defineProps<{
    open: boolean
    initialMode?: 'manage' | 'create'
    initialDraft?: BrandPresetInitialDraft | null
    activePresetId?: string | null
    applyLabel?: string
  }>(),
  {
    initialMode: 'manage',
    initialDraft: null,
    activePresetId: null,
    applyLabel: '保存并应用',
  },
)

const emit = defineEmits<{
  'update:open': [open: boolean]
  applied: [preset: BrandPresetItem]
}>()

const styleStore = getActivePinia()
  ? usePresentationStyleStore()
  : ({
      brandPresets: [],
      maxBrandPresets: 8,
      currentBrandLogo: null,
      ensureBrandPresetsLoaded: async () => {},
      uploadPresetScopedLogo: async () => {
        throw new Error('Pinia store 未初始化')
      },
      createBrandPresetItem: async () => {
        throw new Error('Pinia store 未初始化')
      },
      updateBrandPresetItem: async () => {
        throw new Error('Pinia store 未初始化')
      },
      deleteBrandPresetItem: async () => false,
      setDefaultBrandPreset: async () => {
        throw new Error('Pinia store 未初始化')
      },
    } as any)

const themeOptions = PRESENTATION_THEME_OPTIONS
const accentPresets = BRAND_ACCENT_PRESETS

const presets = computed<BrandPresetItem[]>(() => styleStore.brandPresets || [])
const maxPresets = computed<number>(() => styleStore.maxBrandPresets || 8)
const currentQuickLogo = computed<BrandLogoInfo | null>(() => styleStore.currentBrandLogo || null)
const isAtLimit = computed(() => presets.value.length >= maxPresets.value)

const isCreating = ref(false)
const selectedPresetId = ref<string | null>(null)
const draftName = ref('')
const draftTheme = ref<PresentationThemeId>('editorial_cobalt')
const draftCustomAccentHex = ref('')
const hexInputDraft = ref('')
const draftBrandName = ref('')
const draftLogo = ref<BrandLogoInfo | null>(null)
const draftIsDefault = ref(false)

const fileInputRef = ref<HTMLInputElement | null>(null)
const uploadingLogo = ref(false)
const saving = ref(false)
const saveAndApplyMode = ref(false)
const confirmingDelete = ref(false)

const selectedPreset = computed<BrandPresetItem | null>(() => {
  if (!selectedPresetId.value) return null
  return presets.value.find((item) => item.id === selectedPresetId.value) || null
})

const previewTheme = computed(() => getPresentationThemeOption(draftTheme.value))
const normalizedDraftAccent = computed(() => normalizeAccentHex(draftCustomAccentHex.value))
const effectiveAccent = computed(
  () => normalizedDraftAccent.value || previewTheme.value.accent,
)
const canSave = computed(() => draftName.value.trim().length > 0 && !uploadingLogo.value)

const getTheme = (themeId: PresentationThemeId) => getPresentationThemeOption(themeId)

const resolveItemAccent = (item: BrandPresetItem): string => {
  return normalizeAccentHex(item.customAccentHex) || getPresentationThemeOption(item.theme).accent
}

const formatToneLabel = (tone: BrandLogoTone): string => {
  if (tone === 'dark') return '深色 Logo · 深底自动雾白托底'
  if (tone === 'light') return '浅色 Logo · 浅底自动深灰托底'
  return '均衡彩色 Logo · 全底色透明贴合'
}

const populateFromPreset = (item: BrandPresetItem) => {
  isCreating.value = false
  selectedPresetId.value = item.id
  draftName.value = item.name
  draftTheme.value = item.theme
  draftCustomAccentHex.value = normalizeAccentHex(item.customAccentHex)
  hexInputDraft.value = draftCustomAccentHex.value
  draftBrandName.value = item.brandName || ''
  draftLogo.value = item.logo || null
  draftIsDefault.value = Boolean(item.isDefault)
  confirmingDelete.value = false
}

const startCreateDraft = (useInitialDraft: boolean) => {
  if (isAtLimit.value) {
    message.warning(`最多保存 ${maxPresets.value} 套企业品牌方案`)
    return
  }
  isCreating.value = true
  selectedPresetId.value = null
  confirmingDelete.value = false
  const seed = useInitialDraft ? props.initialDraft : null
  draftName.value = seed?.brandName?.trim()
    ? `${seed.brandName.trim().slice(0, 14)}方案`
    : ''
  draftTheme.value = seed?.theme || 'editorial_cobalt'
  draftCustomAccentHex.value = normalizeAccentHex(seed?.customAccentHex)
  hexInputDraft.value = draftCustomAccentHex.value
  draftBrandName.value = seed?.brandName || ''
  draftLogo.value = seed?.logo || null
  draftIsDefault.value = presets.value.length === 0
}

const selectExistingPreset = (item: BrandPresetItem) => {
  if (saving.value) return
  populateFromPreset(item)
}

const selectCustomAccent = (hex: string) => {
  const normalized = normalizeAccentHex(hex)
  draftCustomAccentHex.value = normalized
  hexInputDraft.value = normalized
}

const clearCustomAccent = () => {
  draftCustomAccentHex.value = ''
  hexInputDraft.value = ''
}

const handleNativeColorInput = (event: Event) => {
  const val = (event.target as HTMLInputElement)?.value || ''
  selectCustomAccent(val)
}

const commitHexInput = () => {
  const raw = hexInputDraft.value.trim()
  if (!raw) {
    clearCustomAccent()
    return
  }
  const normalized = normalizeAccentHex(raw)
  if (normalized) {
    selectCustomAccent(normalized)
  } else {
    hexInputDraft.value = draftCustomAccentHex.value
  }
}

const triggerLogoPick = () => {
  if (uploadingLogo.value || saving.value) return
  fileInputRef.value?.click()
}

const handleLogoFileChange = async (event: Event) => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (file.size > 2 * 1024 * 1024) {
    message.warning('Logo 图片体积不能超过 2 MB')
    return
  }
  uploadingLogo.value = true
  try {
    const uploaded = await styleStore.uploadPresetScopedLogo(file)
    draftLogo.value = uploaded
    message.success('专属 Logo 已清洗就绪，保存方案即可绑定')
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '专属 Logo 上传失败')
  } finally {
    uploadingLogo.value = false
  }
}

const handleQuickSetDefault = async (item: BrandPresetItem) => {
  if (saving.value) return
  saving.value = true
  try {
    const updated = await styleStore.setDefaultBrandPreset(item.id)
    if (selectedPresetId.value === updated.id) {
      draftIsDefault.value = true
    }
    message.success(`已将「${updated.name}」设为默认品牌方案`)
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '设置默认方案失败')
  } finally {
    saving.value = false
  }
}

const handleSave = async (applyAndClose: boolean) => {
  const name = draftName.value.trim()
  if (!name) {
    message.warning('请输入品牌方案名称')
    return
  }
  if (saving.value || uploadingLogo.value) return

  commitHexInput()
  saving.value = true
  saveAndApplyMode.value = applyAndClose

  try {
    const payload = {
      name,
      theme: draftTheme.value,
      customAccentHex: normalizedDraftAccent.value || null,
      brandName: draftBrandName.value.trim() || null,
      logoId: draftLogo.value?.logoId || null,
      isDefault: draftIsDefault.value,
    }

    let saved: BrandPresetItem
    if (isCreating.value || !selectedPresetId.value) {
      saved = await styleStore.createBrandPresetItem(payload)
      message.success(`已创建品牌方案「${saved.name}」`)
    } else {
      saved = await styleStore.updateBrandPresetItem(selectedPresetId.value, payload)
      message.success(`已更新品牌方案「${saved.name}」`)
    }

    populateFromPreset(saved)
    if (applyAndClose) {
      emit('applied', saved)
      emit('update:open', false)
    }
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '保存品牌方案失败')
  } finally {
    saving.value = false
    saveAndApplyMode.value = false
  }
}

const handleDeleteSelected = async () => {
  if (!selectedPreset.value || saving.value) return
  const target = selectedPreset.value
  saving.value = true
  try {
    await styleStore.deleteBrandPresetItem(target.id)
    message.success(`已删除品牌方案「${target.name}」`)
    confirmingDelete.value = false
    const nextFirst = presets.value[0]
    if (nextFirst) {
      populateFromPreset(nextFirst)
    } else {
      startCreateDraft(false)
    }
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '删除品牌方案失败')
  } finally {
    saving.value = false
  }
}

const handleClose = () => {
  if (saving.value) return
  confirmingDelete.value = false
  emit('update:open', false)
}

const handleKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape' && props.open) {
    handleClose()
  }
}

watch(
  () => props.open,
  async (opened) => {
    if (opened) {
      window.addEventListener('keydown', handleKeydown)
      await styleStore.ensureBrandPresetsLoaded()
      if (props.initialMode === 'create' && !isAtLimit.value) {
        startCreateDraft(true)
        return
      }
      const preferred =
        (props.activePresetId && presets.value.find((p) => p.id === props.activePresetId)) ||
        presets.value[0]
      if (preferred) {
        populateFromPreset(preferred)
      } else {
        startCreateDraft(true)
      }
    } else {
      window.removeEventListener('keydown', handleKeydown)
      confirmingDelete.value = false
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown)
})
</script>

<style scoped lang="scss">
.brand-preset-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(15, 23, 42, 0.42);
  backdrop-filter: blur(4px);
}

.brand-preset-dialog {
  width: min(820px, calc(100vw - 32px));
  max-height: min(748px, calc(100vh - 36px));
  display: flex;
  flex-direction: column;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 16px;
  box-shadow: 0 24px 64px -18px rgba(15, 23, 42, 0.24);
  overflow: hidden;
  color: #0f172a;
}

.modal-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 18px;
  border-bottom: 1px solid #e2e8f0;
  background: #ffffff;
}

.header-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.modal-title {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: #0f172a;
}

.modal-subtitle {
  margin: 0;
  font-size: 11.5px;
  color: #64748b;
  line-height: 1.4;
}

.modal-close-btn {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: #64748b;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: all 0.14s ease;

  &:hover {
    background: #f1f5f9;
    color: #0f172a;
  }
}

.modal-split-body {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.preset-sidebar {
  width: 242px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: #f8fafc;
  border-right: 1px solid #e2e8f0;
  min-height: 0;
}

.sidebar-top {
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  border-bottom: 1px solid #e2e8f0;
}

.sidebar-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.sidebar-label {
  font-size: 11.5px;
  font-weight: 700;
  color: #334155;
}

.sidebar-quota {
  font-size: 11px;
  font-weight: 600;
  color: #64748b;
}

.new-preset-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  width: 100%;
  height: 32px;
  border-radius: 8px;
  border: 1px solid #2563eb;
  background: #ffffff;
  color: #2563eb;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.14s ease;

  &:hover:not(:disabled) {
    background: #eff6ff;
  }

  &:disabled {
    opacity: 0.48;
    border-color: #cbd5e1;
    color: #94a3b8;
    cursor: not-allowed;
  }
}

.sidebar-list {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.preset-list-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 9px;
  border-radius: 9px;
  border: 1px solid transparent;
  background: transparent;
  text-align: left;
  cursor: pointer;
  transition: all 0.14s ease;

  &:hover {
    background: #ffffff;
    border-color: #e2e8f0;

    .item-star-btn {
      opacity: 1;
    }
  }

  &.is-selected {
    background: #ffffff;
    border-color: #2563eb;
    box-shadow: 0 2px 8px rgba(37, 99, 235, 0.08);
  }

  &.is-draft {
    border-style: dashed;
  }
}

.item-swatch {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  flex-shrink: 0;
  box-shadow: inset 0 0 0 1px rgba(15, 23, 42, 0.1);
}

.item-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.item-name-row {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.item-name {
  font-size: 12px;
  font-weight: 600;
  color: #0f172a;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.item-default-tag {
  font-size: 9.5px;
  font-weight: 700;
  padding: 0 5px;
  border-radius: 999px;
  background: #fef3c7;
  color: #b45309;
  line-height: 15px;
  flex-shrink: 0;
}

.item-sub {
  font-size: 10.5px;
  color: #64748b;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.item-mini-logo {
  max-width: 28px;
  max-height: 18px;
  object-fit: contain;
  border-radius: 3px;
  padding: 1px 2px;
  background: #f1f5f9;
  flex-shrink: 0;

  &.is-dark-bg {
    background: #0f172a;
  }
}

.item-star-btn {
  opacity: 0;
  border: none;
  background: transparent;
  color: #94a3b8;
  padding: 2px;
  cursor: pointer;
  flex-shrink: 0;
  transition: opacity 0.14s ease, color 0.14s ease;

  &:hover {
    color: #d97706;
  }
}

.sidebar-empty {
  padding: 18px 10px;
  font-size: 11.5px;
  color: #64748b;
  line-height: 1.5;
  text-align: center;
}

.preset-editor {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  padding: 12px 18px;
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.stage-preview-wrap {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 10px 12px;
  border-radius: 12px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
}

.stage-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.stage-title {
  font-size: 11.5px;
  font-weight: 700;
  color: #334155;
}

.stage-hint {
  font-size: 10.5px;
  color: #64748b;
}

.stage-cards-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.mini-slide {
  position: relative;
  aspect-ratio: 16 / 9;
  border-radius: 8px;
  overflow: hidden;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  border: 1px solid rgba(15, 23, 42, 0.1);
}

.cover-accent-rail {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3.5px;
}

.cover-top-row,
.content-head-row,
.cover-foot-row,
.content-foot-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.mini-logo-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 2px 5px;
  border-radius: 4px;
  max-width: 82px;
  height: 20px;

  img {
    max-width: 100%;
    max-height: 15px;
    object-fit: contain;
    display: block;
  }

  &.is-light-pill {
    background: rgba(248, 250, 252, 0.92);
  }

  &.is-dark-pill {
    background: rgba(15, 23, 42, 0.88);
  }

  &.is-footer {
    height: 17px;
    max-width: 66px;

    img {
      max-height: 12px;
    }
  }
}

.mini-kicker-pill {
  font-size: 8.5px;
  font-weight: 700;
  letter-spacing: 0.08em;
  padding: 1px 5px;
  border-radius: 4px;
  border: 1px solid currentColor;
  opacity: 0.9;
}

.mini-slide-tag {
  font-size: 9px;
  font-weight: 600;
  color: rgba(248, 250, 252, 0.72);
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.1);

  &.is-content-tag {
    color: #64748b;
    background: rgba(15, 23, 42, 0.06);
  }
}

.cover-title-stack {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.skeleton-bar {
  display: block;
  border-radius: 999px;

  &.is-hero {
    width: 72%;
    height: 8px;
    background: rgba(248, 250, 252, 0.88);
  }

  &.is-sub {
    width: 48%;
    height: 5px;
    background: rgba(248, 250, 252, 0.42);
  }

  &.is-heading {
    flex: 1;
    max-width: 58%;
    height: 6px;
    background: rgba(15, 23, 42, 0.72);
  }

  &.is-tiny {
    width: 68%;
    height: 4px;
    background: rgba(15, 23, 42, 0.22);
  }
}

.mini-brand-sign {
  font-size: 9.5px;
  font-weight: 500;
  color: rgba(248, 250, 252, 0.76);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  &.is-content-sign {
    color: #64748b;
  }
}

.content-accent-pill {
  width: 14px;
  height: 5px;
  border-radius: 999px;
  flex-shrink: 0;
}

.content-kpi-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.mini-kpi-card {
  padding: 5px 7px;
  border-radius: 5px;
  background: rgba(15, 23, 42, 0.04);
  border: 1px solid rgba(15, 23, 42, 0.06);
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.mini-kpi-num {
  font-size: 11px;
  font-weight: 700;
  line-height: 1.1;
}

.mini-slide.is-dark-canvas {
  .mini-slide-tag.is-content-tag {
    color: rgba(226, 232, 240, 0.74);
    background: rgba(255, 255, 255, 0.08);
  }

  .skeleton-bar.is-heading {
    background: rgba(248, 250, 252, 0.84);
  }

  .skeleton-bar.is-tiny {
    background: rgba(226, 232, 240, 0.28);
  }

  .mini-kpi-card {
    background: rgba(255, 255, 255, 0.05);
    border-color: rgba(255, 255, 255, 0.08);
  }

  .mini-brand-sign.is-content-sign {
    color: rgba(226, 232, 240, 0.68);
  }
}

.editor-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.form-row-inline {
  display: flex;
  align-items: flex-end;
  gap: 12px;
}

.form-field {
  display: flex;
  flex-direction: column;
  gap: 5px;

  &.is-grow {
    flex: 1;
    min-width: 0;
  }

  &.is-default-toggle {
    flex-shrink: 0;
    align-items: center;
  }
}

.toggle-wrap {
  height: 32px;
  display: flex;
  align-items: center;
}

.field-head-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.field-label {
  font-size: 12px;
  font-weight: 600;
  color: #0f172a;
}

.required-mark {
  color: #dc2626;
}

.field-hint {
  font-size: 10.5px;
  color: #64748b;
}

.field-ghost-link {
  border: none;
  background: transparent;
  padding: 0;
  font-size: 11px;
  color: #2563eb;
  cursor: pointer;

  &:hover:not(:disabled) {
    text-decoration: underline;
  }
}

.field-input {
  width: 100%;
  height: 32px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  color: #0f172a;
  font-size: 12.5px;
  outline: none;
  transition: border-color 0.14s ease, box-shadow 0.14s ease;

  &:focus {
    border-color: #2563eb;
    box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.12);
  }
}

.theme-mini-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}

.theme-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 8px;
  border-radius: 7px;
  border: 1px solid #e2e8f0;
  background: #ffffff;
  color: #334155;
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.14s ease;

  &:hover:not(:disabled) {
    border-color: #93c5fd;
    background: #f8fbff;
  }

  &.is-active {
    border-color: #2563eb;
    background: #eff6ff;
    color: #1d4ed8;
    font-weight: 600;
  }
}

.theme-chip-swatch {
  width: 14px;
  height: 14px;
  border-radius: 4px;
  flex-shrink: 0;
  box-shadow: inset 0 0 0 1px rgba(15, 23, 42, 0.14);
}

.theme-chip-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.accent-picker-bar {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.accent-swatch-dot {
  width: 20px;
  height: 20px;
  border-radius: 999px;
  border: 2px solid transparent;
  cursor: pointer;
  padding: 0;
  box-shadow: inset 0 0 0 1px rgba(15, 23, 42, 0.14);
  transition: transform 0.12s ease, box-shadow 0.12s ease;

  &:hover:not(:disabled) {
    transform: scale(1.08);
  }

  &.is-selected {
    border-color: #ffffff;
    box-shadow: 0 0 0 2px #2563eb;
  }
}

.color-wheel-wrap {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  overflow: hidden;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.native-color-picker {
  width: 28px;
  height: 28px;
  border: none;
  padding: 0;
  background: transparent;
  cursor: pointer;
}

.hex-text-input {
  width: 86px;
  height: 26px;
  padding: 0 7px;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  color: #0f172a;
  outline: none;

  &:focus {
    border-color: #2563eb;
  }
}

.hidden-file-input {
  display: none;
}

.logo-card-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 9px;
  border: 1px solid #e2e8f0;
  background: #f8fafc;
}

.logo-thumb-box {
  width: 72px;
  height: 36px;
  border-radius: 6px;
  padding: 4px 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  border: 1px solid rgba(15, 23, 42, 0.08);

  &.is-light-surface {
    background: #ffffff;
  }

  &.is-dark-surface {
    background: #0f172a;
  }

  img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
  }
}

.logo-meta-col {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.logo-tone-text {
  font-size: 11.5px;
  font-weight: 600;
  color: #0f172a;
}

.logo-size-text {
  font-size: 10.5px;
  color: #64748b;
}

.logo-btn-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.mini-outline-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  color: #334155;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;

  &:hover:not(:disabled) {
    border-color: #2563eb;
    color: #2563eb;
  }

  &.is-danger:hover:not(:disabled) {
    border-color: #dc2626;
    color: #dc2626;
    background: #fef2f2;
  }
}

.logo-upload-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.upload-logo-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px dashed #94a3b8;
  background: #f8fafc;
  color: #334155;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.14s ease;

  &:hover:not(:disabled) {
    border-color: #2563eb;
    color: #2563eb;
    background: #eff6ff;
  }
}

.reuse-quick-btn {
  height: 32px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid #e2e8f0;
  background: #ffffff;
  color: #475569;
  font-size: 11.5px;
  cursor: pointer;

  &:hover:not(:disabled) {
    border-color: #2563eb;
    color: #2563eb;
  }
}

.modal-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 18px;
  border-top: 1px solid #e2e8f0;
  background: #ffffff;
}

.footer-left,
.footer-right {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.delete-confirm-text {
  font-size: 12px;
  font-weight: 600;
  color: #b91c1c;
}

.footer-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 32px;
  padding: 0 13px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.14s ease;

  &.is-primary {
    border: 1px solid #2563eb;
    background: #2563eb;
    color: #ffffff;

    &:hover:not(:disabled) {
      background: #1d4ed8;
    }
  }

  &.is-secondary {
    border: 1px solid #cbd5e1;
    background: #ffffff;
    color: #0f172a;

    &:hover:not(:disabled) {
      border-color: #2563eb;
      color: #2563eb;
      background: #eff6ff;
    }
  }

  &.is-ghost {
    border: 1px solid transparent;
    background: transparent;
    color: #64748b;

    &:hover:not(:disabled) {
      background: #f1f5f9;
      color: #0f172a;
    }
  }

  &.is-danger-ghost {
    border: 1px solid transparent;
    background: transparent;
    color: #b91c1c;

    &:hover:not(:disabled) {
      background: #fef2f2;
    }
  }

  &.is-danger-solid {
    border: 1px solid #dc2626;
    background: #dc2626;
    color: #ffffff;
  }

  &:disabled {
    opacity: 0.48;
    cursor: not-allowed;
  }
}

.brand-modal-fade-enter-active,
.brand-modal-fade-leave-active {
  transition: opacity 0.16s ease;
}

.brand-modal-fade-enter-from,
.brand-modal-fade-leave-to {
  opacity: 0;
}

@media (max-width: 720px) {
  .modal-split-body {
    flex-direction: column;
  }

  .preset-sidebar {
    width: 100%;
    max-height: 170px;
    border-right: none;
    border-bottom: 1px solid #e2e8f0;
  }

  .theme-mini-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
