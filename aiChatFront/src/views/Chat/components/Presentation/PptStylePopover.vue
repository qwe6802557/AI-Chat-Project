<template>
  <div class="ppt-style-capsule">
    <a-popover
      v-model:open="isOpen"
      trigger="click"
      placement="topLeft"
      overlay-class-name="ppt-style-popover-overlay"
      :overlay-inner-style="{ padding: '12px 14px', width: '376px' }"
    >
      <template #content>
        <div class="ppt-popover-body">
          <div class="popover-head">
            <div class="head-left">
              <BgColorsOutlined class="head-icon" />
              <span class="head-title">PPT 视觉风格定制</span>
            </div>
            <button type="button" class="reset-link" @click="handleReset">
              重置默认
            </button>
          </div>

          <BrandPresetBar
            :presets="styleStore.brandPresets"
            :max-presets="styleStore.maxBrandPresets"
            :active-preset-id="styleStore.activePresetId"
            :dirty="styleStore.isActivePresetDirty"
            :loading="styleStore.brandPresetsLoading"
            :disabled="disabled"
            @select="handleSelectPreset"
            @save-current="openPresetModal('create')"
            @update-active="handleUpdateActivePreset"
            @manage="openPresetModal('manage')"
          />

          <ThemeSwatchGrid
            :model-value="styleStore.theme"
            :custom-accent-hex="styleStore.customAccentHex"
            :disabled="disabled"
            @update:model-value="styleStore.setTheme"
            @update:custom-accent-hex="styleStore.setCustomAccentHex"
          />

          <div class="option-section">
            <VisualModeSelector
              :model-value="styleStore.visualMode"
              :disabled="disabled"
              @update:model-value="styleStore.setVisualMode"
            />

            <div class="option-row">
              <span class="option-label">信息密度</span>
              <div class="density-group">
                <button
                  type="button"
                  :class="['density-btn', { 'is-active': styleStore.density === 'executive' }]"
                  :disabled="disabled"
                  @click="styleStore.setDensity('executive')"
                >
                  高管精简
                </button>
                <button
                  type="button"
                  :class="['density-btn', { 'is-active': styleStore.density === 'detailed' }]"
                  :disabled="disabled"
                  @click="styleStore.setDensity('detailed')"
                >
                  深度研报
                </button>
              </div>
            </div>

            <div class="option-row">
              <div class="notes-label-col">
                <span class="option-label">附带逐页演讲词</span>
                <span class="option-hint">写入 .pptx 备注并在放映器提词器展示</span>
              </div>
              <a-switch
                :checked="styleStore.includeSpeakerNotes"
                size="small"
                :disabled="disabled"
                @change="handleNotesToggle"
              />
            </div>

            <BrandKitPanel
              :logo="styleStore.brandLogo"
              :brand-name="styleStore.brandName"
              :logo-enabled="styleStore.brandLogoEnabled"
              :loading="styleStore.brandLogoLoading"
              :disabled="disabled"
              @update:brand-name="styleStore.setBrandName"
              @update:logo-enabled="styleStore.setBrandLogoEnabled"
              @upload-logo="handleUploadLogo"
              @delete-logo="handleDeleteLogo"
            />
          </div>

          <div class="popover-tip">
            在对话中直接指定风格时，将优先遵循您的文字描述
          </div>
        </div>
      </template>

      <a-tooltip
        :title="triggerTooltipTitle"
        placement="top"
        :open="isOpen ? false : undefined"
      >
        <button
          type="button"
          :class="['ppt-style-trigger', { open: isOpen, disabled }]"
          :disabled="disabled"
          aria-label="PPT 视觉风格"
        >
          <span
            class="trigger-color-dot"
            :style="{ backgroundColor: styleStore.effectiveAccentColor }"
          />
          <span class="trigger-label">PPT 风格</span>
          <span class="trigger-theme-badge">{{ triggerBadgeLabel }}</span>
          <DownOutlined :class="['arrow-down', { rotated: isOpen }]" />
        </button>
      </a-tooltip>
    </a-popover>

    <BrandPresetManagerModal
      v-model:open="presetModalOpen"
      :initial-mode="presetModalMode"
      :initial-draft="presetModalDraft"
      :active-preset-id="styleStore.activePresetId"
      apply-label="保存并应用"
      @applied="handlePresetApplied"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { BgColorsOutlined, DownOutlined } from '@ant-design/icons-vue'
import { message } from 'ant-design-vue'
import { getActivePinia } from 'pinia'
import { PRESENTATION_THEME_OPTIONS } from '@/constants/presentationThemes'
import type { BrandPresetItem } from '@/interface/presentation'
import { useAuthStore } from '@/stores'
import { usePresentationStyleStore } from '@/stores/presentationStyle'
import BrandKitPanel from './BrandKitPanel.vue'
import BrandPresetBar from './BrandPresetBar.vue'
import BrandPresetManagerModal, {
  type BrandPresetInitialDraft,
} from './BrandPresetManagerModal.vue'
import ThemeSwatchGrid from './ThemeSwatchGrid.vue'
import VisualModeSelector from './VisualModeSelector.vue'

defineOptions({
  name: 'PptStylePopover',
})

defineProps<{
  disabled?: boolean
}>()

const isOpen = ref(false)
const presetModalOpen = ref(false)
const presetModalMode = ref<'manage' | 'create'>('manage')
const presetModalDraft = ref<BrandPresetInitialDraft | null>(null)

const styleStore = getActivePinia()
  ? usePresentationStyleStore()
  : ({
      theme: 'editorial_cobalt',
      customAccentHex: '',
      density: 'executive',
      includeSpeakerNotes: false,
      visualMode: 'editorial',
      visualModeLabel: '精装配图',
      brandName: '',
      brandLogoEnabled: true,
      brandLogo: null,
      brandLogoLoading: false,
      brandPresets: [],
      maxBrandPresets: 8,
      brandPresetsLoading: false,
      activePresetId: null,
      activePreset: null,
      isActivePresetDirty: false,
      activeThemeOption: PRESENTATION_THEME_OPTIONS[0]!,
      effectiveAccentColor: '#2563EB',
      ensureBrandLogoLoaded: async () => {},
      ensureBrandPresetsLoaded: async () => {},
      applyBrandPreset: () => null,
      updateBrandPresetItem: async () => null,
      uploadUserLogo: async () => {},
      removeUserLogo: async () => {},
      setTheme: () => {},
      setCustomAccentHex: () => {},
      setDensity: () => {},
      setIncludeSpeakerNotes: () => {},
      setVisualMode: () => {},
      setBrandName: () => {},
      setBrandLogoEnabled: () => {},
      reset: () => {},
    } as any)

const triggerBadgeLabel = computed(() => {
  if (styleStore.activePreset?.name) {
    return styleStore.activePreset.name
  }
  return styleStore.activeThemeOption.shortLabel
})

const triggerTooltipTitle = computed(() => {
  const parts: string[] = []
  if (styleStore.activePreset?.name) {
    parts.push(`方案：${styleStore.activePreset.name}`)
  }
  parts.push(styleStore.activeThemeOption.label)
  parts.push(styleStore.visualModeLabel)
  if (styleStore.includeSpeakerNotes) {
    parts.push('含演讲词')
  }
  return `当前 PPT 风格：${parts.join(' · ')}`
})

watch(isOpen, (open) => {
  if (open) {
    void styleStore.ensureBrandPresetsLoaded()
  }
})

onMounted(() => {
  const authStore = getActivePinia() ? useAuthStore() : null
  if (authStore?.token) {
    void styleStore.ensureBrandPresetsLoaded()
  }
})

const openPresetModal = (mode: 'manage' | 'create') => {
  presetModalMode.value = mode
  presetModalDraft.value = {
    theme: styleStore.theme,
    customAccentHex: styleStore.customAccentHex,
    brandName: styleStore.brandName,
    logo: styleStore.brandLogoEnabled ? styleStore.brandLogo : null,
  }
  isOpen.value = false
  presetModalOpen.value = true
}

const handleSelectPreset = (preset: BrandPresetItem) => {
  styleStore.applyBrandPreset(preset.id)
  message.success(`已切换品牌方案「${preset.name}」`)
}

const handlePresetApplied = (preset: BrandPresetItem) => {
  styleStore.applyBrandPreset(preset.id)
}

const handleUpdateActivePreset = async (preset: BrandPresetItem) => {
  try {
    await styleStore.updateBrandPresetItem(
      preset.id,
      {
        theme: styleStore.theme,
        customAccentHex: styleStore.customAccentHex || null,
        brandName: styleStore.brandName.trim() || null,
        logoId:
          styleStore.brandLogoEnabled && styleStore.brandLogo?.logoId
            ? styleStore.brandLogo.logoId
            : null,
      },
      { applyImmediately: true },
    )
    message.success(`已将当前微调同步更新至方案「${preset.name}」`)
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '更新品牌方案失败')
  }
}

const handleNotesToggle = (checked: boolean | string | number) => {
  styleStore.setIncludeSpeakerNotes(Boolean(checked))
}

const handleUploadLogo = async (file: File) => {
  try {
    await styleStore.uploadUserLogo(file)
    message.success('企业品牌 Logo 已上传并完成对比度适配')
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '企业 Logo 上传失败')
  }
}

const handleDeleteLogo = async () => {
  try {
    await styleStore.removeUserLogo()
    message.success('已清除企业品牌 Logo')
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '删除企业 Logo 失败')
  }
}

const handleReset = () => {
  styleStore.reset()
}
</script>

<style scoped lang="scss">
.ppt-style-capsule {
  display: inline-flex;
  align-items: center;
}

.ppt-style-trigger {
  height: 28px;
  padding: 0 9px;
  border-radius: var(--erj-radius-sm, 6px);
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  color: var(--erj-ink-primary, #0f172a);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.16s ease;
  white-space: nowrap;

  &:hover:not(:disabled),
  &.open {
    border-color: var(--erj-accent, #2563eb);
    background: var(--erj-accent-soft, #eff6ff);
  }

  &.disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
}

.trigger-color-dot {
  width: 9px;
  height: 9px;
  border-radius: 999px;
  flex-shrink: 0;
  box-shadow: 0 0 0 1px rgba(15, 23, 42, 0.14);
}

.trigger-theme-badge {
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-accent, #2563eb);
  padding: 0 5px;
  border-radius: 999px;
  background: var(--erj-accent-soft, #eff6ff);
  max-width: 96px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.arrow-down {
  font-size: 10px;
  color: var(--erj-ink-muted, #64748b);
  transition: transform 0.18s ease;

  &.rotated {
    transform: rotate(180deg);
  }
}

.ppt-popover-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.popover-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.head-left {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.head-icon {
  color: var(--erj-accent, #2563eb);
  font-size: 14px;
}

.head-title {
  font-size: 13px;
  font-weight: 700;
  color: var(--erj-ink-primary, #0f172a);
}

.reset-link {
  border: none;
  background: transparent;
  color: var(--erj-ink-muted, #64748b);
  font-size: 11.5px;
  cursor: pointer;

  &:hover {
    color: var(--erj-accent, #2563eb);
  }
}

.option-section {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding-top: 8px;
  border-top: 1px solid var(--erj-border, #e2e8f0);
}

.option-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.option-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
}

.notes-label-col {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.option-hint {
  font-size: 10.5px;
  color: var(--erj-ink-muted, #64748b);
}

.density-group {
  display: inline-flex;
  padding: 2px;
  border-radius: 7px;
  background: var(--erj-surface-subtle, #f1f5f9);
  border: 1px solid var(--erj-border, #e2e8f0);
}

.density-btn {
  height: 24px;
  padding: 0 10px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--erj-ink-secondary, #475569);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.14s ease;

  &.is-active {
    background: var(--erj-surface, #ffffff);
    color: var(--erj-accent, #2563eb);
    font-weight: 600;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
  }
}

.popover-tip {
  font-size: 10.5px;
  color: var(--erj-ink-muted, #64748b);
  padding-top: 6px;
  border-top: 1px dashed var(--erj-border, #e2e8f0);
}
</style>
