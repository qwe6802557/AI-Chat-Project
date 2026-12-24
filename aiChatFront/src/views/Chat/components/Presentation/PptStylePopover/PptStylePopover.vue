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
import { BgColorsOutlined, DownOutlined } from '@ant-design/icons-vue'
import BrandKitPanel from '../BrandKitPanel.vue'
import BrandPresetBar from '../BrandPresetBar.vue'
import BrandPresetManagerModal from '../BrandPresetManagerModal'
import ThemeSwatchGrid from '../ThemeSwatchGrid.vue'
import VisualModeSelector from '../VisualModeSelector.vue'
import { usePptStylePopover, type PptStylePopoverProps } from './PptStylePopover'

defineOptions({
  name: 'PptStylePopover',
})

defineProps<PptStylePopoverProps>()

const {
  isOpen,
  presetModalOpen,
  presetModalMode,
  presetModalDraft,
  styleStore,
  triggerBadgeLabel,
  triggerTooltipTitle,
  openPresetModal,
  handleSelectPreset,
  handlePresetApplied,
  handleUpdateActivePreset,
  handleNotesToggle,
  handleUploadLogo,
  handleDeleteLogo,
  handleReset,
} = usePptStylePopover()
</script>

<style scoped lang="scss" src="./PptStylePopover.scss"></style>
