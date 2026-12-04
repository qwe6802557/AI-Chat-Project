<template>
  <a-popover
    v-model:open="isOpen"
    trigger="click"
    placement="topRight"
    overlay-class-name="ppt-retheme-popover-overlay"
    :overlay-inner-style="{ padding: '12px 14px', width: '376px' }"
  >
    <template #content>
      <div class="retheme-body">
        <div class="retheme-head">
          <div class="retheme-title-wrap">
            <BgColorsOutlined class="retheme-icon" />
            <span class="retheme-title">免费一键换肤</span>
          </div>
          <span class="free-badge">0 积分 · 毫秒重渲染</span>
        </div>

        <ThemeSwatchGrid
          v-model="draftTheme"
          v-model:custom-accent-hex="draftAccent"
          :disabled="submitting"
        />

        <div class="retheme-footer">
          <span class="retheme-note">保留全部页内数据与文案，仅切换主题与品牌主色</span>
          <button
            type="button"
            class="apply-retheme-btn"
            :disabled="submitting"
            @click="handleApplyRetheme"
          >
            <LoadingOutlined v-if="submitting" spin />
            <span>{{ submitting ? '渲染中...' : '立即应用换肤' }}</span>
          </button>
        </div>
      </div>
    </template>

    <button
      type="button"
      class="action-btn is-retheme"
      :disabled="disabled || submitting"
      title="免费切换演示文稿主题与品牌主色（消耗 0 积分）"
    >
      <LoadingOutlined v-if="submitting" spin />
      <BgColorsOutlined v-else />
      <span>换肤</span>
    </button>
  </a-popover>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { BgColorsOutlined, LoadingOutlined } from '@ant-design/icons-vue'
import { message } from 'ant-design-vue'
import { rethemePresentation } from '@/api/presentation'
import { normalizeAccentHex } from '@/constants/presentationThemes'
import type { PresentationThemeId } from '@/interface/presentation'
import type { PresentationDeliveryItem } from '../../utils/presentationPayload'
import ThemeSwatchGrid from './ThemeSwatchGrid.vue'

defineOptions({
  name: 'PresentationRethemePopover',
})

const props = defineProps<{
  item: PresentationDeliveryItem
  disabled?: boolean
}>()

const emit = defineEmits<{
  rethemed: [updated: PresentationDeliveryItem, message: string]
}>()

const isOpen = ref(false)
const submitting = ref(false)
const draftTheme = ref<PresentationThemeId>(props.item.theme || 'editorial_cobalt')
const draftAccent = ref<string>(normalizeAccentHex(props.item.customAccentHex))

watch(isOpen, (open) => {
  if (open) {
    draftTheme.value = props.item.theme || 'editorial_cobalt'
    draftAccent.value = normalizeAccentHex(props.item.customAccentHex)
  }
})

const handleApplyRetheme = async () => {
  if (!props.item.presentationId || submitting.value) return
  submitting.value = true

  try {
    const normalizedHex = normalizeAccentHex(draftAccent.value)
    const res = await rethemePresentation(props.item.presentationId, {
      theme: draftTheme.value,
      customAccentHex: normalizedHex || null,
    })

    const data = res?.data
    const pres = data?.presentation
    if (!pres?.presentationId) {
      throw new Error('换肤响应缺少演示文稿元数据')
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
      slideCount: pres.slideCount,
      sizeBytes: pres.sizeBytes,
      fileName: pres.fileName,
      downloadUrl: pres.downloadUrl,
      previewUrl: pres.previewUrl,
      creditsCharged: 0,
    }

    isOpen.value = false
    emit('rethemed', updatedItem, data.message || `已免费切换为「${pres.themeLabel}」（0 积分）`)
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '演示文稿换肤失败')
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped lang="scss">
.action-btn.is-retheme {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 31px;
  padding: 0 11px;
  border-radius: 7px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  color: var(--erj-ink-primary, #0f172a);
  transition: all 0.16s ease;
  white-space: nowrap;

  &:hover:not(:disabled) {
    border-color: var(--erj-accent, #2563eb);
    color: var(--erj-accent, #2563eb);
    background: var(--erj-accent-soft, #eff6ff);
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
}

.retheme-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.retheme-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.retheme-title-wrap {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.retheme-icon {
  color: var(--erj-accent, #2563eb);
  font-size: 14px;
}

.retheme-title {
  font-size: 13px;
  font-weight: 700;
  color: var(--erj-ink-primary, #0f172a);
}

.free-badge {
  font-size: 10.5px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 999px;
  background: #ecfdf5;
  color: #047857;
  border: 1px solid #a7f3d0;
  white-space: nowrap;
}

.retheme-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--erj-border, #e2e8f0);
}

.retheme-note {
  font-size: 10.5px;
  color: var(--erj-ink-muted, #64748b);
  line-height: 1.35;
}

.apply-retheme-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 12px;
  border-radius: 7px;
  border: 1px solid var(--erj-accent, #2563eb);
  background: var(--erj-accent, #2563eb);
  color: #ffffff;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
  transition: opacity 0.16s ease;

  &:hover:not(:disabled) {
    opacity: 0.92;
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
}
</style>
