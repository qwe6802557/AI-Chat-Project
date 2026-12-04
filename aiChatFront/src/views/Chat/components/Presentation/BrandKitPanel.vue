<template>
  <div class="brand-kit-panel">
    <div class="brand-head">
      <div class="brand-head-left">
        <span class="option-label">企业品牌印制</span>
        <span v-if="logo" class="tone-chip">{{ toneLabel }}</span>
      </div>
      <div v-if="logo && showToggle" class="brand-toggle-wrap">
        <span class="toggle-hint">{{ logoEnabled ? '已启用印制' : '已暂停印制' }}</span>
        <a-switch
          :checked="logoEnabled"
          size="small"
          :disabled="disabled || loading"
          @change="handleToggleLogo"
        />
      </div>
    </div>

    <div class="brand-controls">
      <input
        ref="fileInputRef"
        type="file"
        class="hidden-file-input"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        @change="handleFileChange"
      />

      <button
        type="button"
        :class="[
          'logo-drop-slot',
          logo ? `tone-${logo.tone}` : 'is-empty',
          { 'is-muted': logo && !logoEnabled },
        ]"
        :disabled="disabled || loading"
        :title="logo ? '点击更换企业 Logo' : '点击上传企业 Logo（PNG/JPG/WebP/SVG，≤2MB）'"
        data-testid="brand-logo-trigger"
        @click="triggerPickFile"
      >
        <img
          v-if="logo?.previewDataUri"
          :src="logo.previewDataUri"
          alt="企业品牌 Logo"
          class="logo-preview-img"
        />
        <span v-else class="logo-empty-text">
          <UploadOutlined />
          <span>{{ loading ? '处理中' : '上传 Logo' }}</span>
        </span>
      </button>

      <div class="brand-name-col">
        <input
          type="text"
          class="brand-name-input"
          :value="brandName"
          :disabled="disabled"
          maxlength="32"
          placeholder="可选企业署名（如：星澜科技战略部）"
          aria-label="企业署名"
          data-testid="brand-name-input"
          @input="handleBrandNameInput"
        />
        <div class="brand-actions-row">
          <span class="brand-sub-hint">封面左上与内页页脚极简印制</span>
          <button
            v-if="logo"
            type="button"
            class="delete-logo-btn"
            :disabled="disabled || loading"
            data-testid="brand-logo-delete"
            @click="emit('deleteLogo')"
          >
            <DeleteOutlined />
            <span>删除 Logo</span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { DeleteOutlined, UploadOutlined } from '@ant-design/icons-vue'
import { message } from 'ant-design-vue'
import type { BrandLogoInfo } from '@/interface/presentation'

defineOptions({
  name: 'BrandKitPanel',
})

const props = withDefaults(
  defineProps<{
    logo?: BrandLogoInfo | null
    brandName: string
    logoEnabled?: boolean
    showToggle?: boolean
    loading?: boolean
    disabled?: boolean
  }>(),
  {
    logo: null,
    logoEnabled: true,
    showToggle: true,
    loading: false,
    disabled: false,
  },
)

const emit = defineEmits<{
  (e: 'update:brandName', value: string): void
  (e: 'update:logoEnabled', value: boolean): void
  (e: 'uploadLogo', file: File): void
  (e: 'deleteLogo'): void
}>()

const fileInputRef = ref<HTMLInputElement | null>(null)

const toneLabel = computed(() => {
  if (!props.logo) return ''
  if (props.logo.tone === 'dark') return '深色标 · 暗底自动雾白托底'
  if (props.logo.tone === 'light') return '浅色标 · 亮底自动深灰托底'
  return '彩色标 · 全场景透明贴合'
})

const triggerPickFile = () => {
  if (props.disabled || props.loading) return
  fileInputRef.value?.click()
}

const handleFileChange = (e: Event) => {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (file.size > 2 * 1024 * 1024) {
    message.warning('企业 Logo 体积不能超过 2 MB')
    return
  }
  emit('uploadLogo', file)
}

const handleBrandNameInput = (e: Event) => {
  const val = (e.target as HTMLInputElement).value
  emit('update:brandName', val)
}

const handleToggleLogo = (checked: boolean | string | number) => {
  emit('update:logoEnabled', Boolean(checked))
}
</script>

<style scoped lang="scss">
.brand-kit-panel {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding-top: 8px;
  border-top: 1px solid var(--erj-border, #e2e8f0);
}

.brand-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.brand-head-left {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.option-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
  white-space: nowrap;
}

.tone-chip {
  font-size: 10px;
  font-weight: 500;
  color: var(--erj-ink-secondary, #475569);
  background: var(--erj-surface-subtle, #f1f5f9);
  border: 1px solid var(--erj-border, #e2e8f0);
  padding: 1px 5px;
  border-radius: 4px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.brand-toggle-wrap {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}

.toggle-hint {
  font-size: 10.5px;
  color: var(--erj-ink-muted, #64748b);
}

.brand-controls {
  display: flex;
  align-items: stretch;
  gap: 9px;
}

.hidden-file-input {
  display: none;
}

.logo-drop-slot {
  width: 84px;
  min-height: 48px;
  flex-shrink: 0;
  border-radius: 8px;
  border: 1px dashed var(--erj-border, #cbd5e1);
  background: var(--erj-surface-subtle, #f8fafc);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 5px 6px;
  cursor: pointer;
  transition: border-color 0.14s ease, transform 0.14s ease, opacity 0.14s ease;

  &:hover:not(:disabled) {
    border-color: var(--erj-accent, #2563eb);
  }

  &:active:not(:disabled) {
    transform: translateY(-1px);
  }

  &.tone-light {
    background: #1e293b;
    border-style: solid;
    border-color: #334155;
  }

  &.tone-dark,
  &.tone-balanced {
    background: #ffffff;
    border-style: solid;
    border-color: var(--erj-border, #e2e8f0);
  }

  &.is-muted {
    opacity: 0.45;
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }
}

.logo-preview-img {
  max-width: 100%;
  max-height: 34px;
  object-fit: contain;
  display: block;
}

.logo-empty-text {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  font-size: 10.5px;
  color: var(--erj-ink-secondary, #475569);
}

.brand-name-col {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 4px;
}

.brand-name-input {
  width: 100%;
  height: 28px;
  padding: 0 9px;
  border-radius: 6px;
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  color: var(--erj-ink-primary, #0f172a);
  font-size: 12px;
  outline: none;
  transition: border-color 0.14s ease;

  &:focus {
    border-color: var(--erj-accent, #2563eb);
  }

  &::placeholder {
    color: var(--erj-ink-muted, #94a3b8);
  }
}

.brand-actions-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.brand-sub-hint {
  font-size: 10.5px;
  color: var(--erj-ink-muted, #64748b);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.delete-logo-btn {
  border: none;
  background: transparent;
  padding: 0;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 10.5px;
  color: #dc2626;
  cursor: pointer;
  flex-shrink: 0;

  &:hover:not(:disabled) {
    text-decoration: underline;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}
</style>
