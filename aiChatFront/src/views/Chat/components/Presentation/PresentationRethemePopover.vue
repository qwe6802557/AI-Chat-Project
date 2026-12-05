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

        <BrandPresetBar
          :presets="styleStore.brandPresets"
          :max-presets="styleStore.maxBrandPresets"
          :active-preset-id="matchedDraftPresetId"
          :loading="styleStore.brandPresetsLoading"
          :disabled="submitting"
          @select="handleSelectPreset"
          @save-current="openPresetModal('create')"
          @manage="openPresetModal('manage')"
        />

        <ThemeSwatchGrid
          v-model="draftTheme"
          v-model:custom-accent-hex="draftAccent"
          :disabled="submitting"
        />

        <BrandKitPanel
          :logo="effectiveDraftLogo"
          :brand-name="draftBrandName"
          :logo-enabled="draftBrandLogoEnabled"
          :loading="styleStore.brandLogoLoading"
          :disabled="submitting"
          @update:brand-name="draftBrandName = $event"
          @update:logo-enabled="draftBrandLogoEnabled = $event"
          @upload-logo="handleUploadLogo"
          @delete-logo="handleDeleteLogo"
        />

        <div class="retheme-footer">
          <span class="retheme-note">保留全部数据与配图，0 积分同步切换主题与品牌 Logo</span>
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

  <BrandPresetManagerModal
    v-model:open="presetModalOpen"
    :initial-mode="presetModalMode"
    :initial-draft="presetModalDraft"
    :active-preset-id="matchedDraftPresetId"
    apply-label="保存并带入换肤"
    @applied="handleModalPresetApplied"
  />
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { BgColorsOutlined, LoadingOutlined } from '@ant-design/icons-vue'
import { message } from 'ant-design-vue'
import { getActivePinia } from 'pinia'
import { rethemePresentation } from '@/api/presentation'
import { normalizeAccentHex } from '@/constants/presentationThemes'
import type {
  BrandLogoInfo,
  BrandPresetItem,
  PresentationThemeId,
} from '@/interface/presentation'
import { usePresentationStyleStore } from '@/stores/presentationStyle'
import type { PresentationDeliveryItem } from '../../utils/presentationPayload'
import BrandKitPanel from './BrandKitPanel.vue'
import BrandPresetBar from './BrandPresetBar.vue'
import BrandPresetManagerModal, {
  type BrandPresetInitialDraft,
} from './BrandPresetManagerModal.vue'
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

const styleStore = getActivePinia()
  ? usePresentationStyleStore()
  : ({
      brandLogo: null,
      currentBrandLogo: null,
      brandLogoLoading: false,
      brandPresets: [],
      maxBrandPresets: 8,
      brandPresetsLoading: false,
      ensureBrandLogoLoaded: async () => {},
      ensureBrandPresetsLoaded: async () => {},
      uploadUserLogo: async () => null,
      removeUserLogo: async () => {},
    } as any)

const isOpen = ref(false)
const submitting = ref(false)
const presetModalOpen = ref(false)
const presetModalMode = ref<'manage' | 'create'>('manage')
const presetModalDraft = ref<BrandPresetInitialDraft | null>(null)
const draftTheme = ref<PresentationThemeId>(props.item.theme || 'editorial_cobalt')
const draftAccent = ref<string>(normalizeAccentHex(props.item.customAccentHex))
const draftBrandName = ref<string>(props.item.brandName || '')
const draftBrandLogoEnabled = ref<boolean>(Boolean(props.item.hasBrandLogo))
const draftBrandLogo = ref<BrandLogoInfo | null>(null)
const hasPickedPreset = ref<boolean>(false)

const effectiveDraftLogo = computed<BrandLogoInfo | null>(() => {
  if (draftBrandLogo.value) return draftBrandLogo.value
  if (hasPickedPreset.value) return null
  return styleStore.currentBrandLogo || styleStore.brandLogo || null
})

/** 根据草稿当前视觉字段实时反推命中的企业品牌方案高亮 */
const matchedDraftPresetId = computed<string | null>(() => {
  const presets = (styleStore.brandPresets || []) as BrandPresetItem[]
  const currentAccent = normalizeAccentHex(draftAccent.value)
  const currentBrand = draftBrandName.value.trim()
  const currentLogoId = draftBrandLogoEnabled.value
    ? effectiveDraftLogo.value?.logoId || props.item.brandLogoId || ''
    : ''
  const matched = presets.find(
    (preset) =>
      preset.theme === draftTheme.value &&
      normalizeAccentHex(preset.customAccentHex) === currentAccent &&
      (preset.brandName || '').trim() === currentBrand &&
      (preset.logo?.logoId || '') === currentLogoId,
  )
  return matched ? matched.id : null
})

const resolveLogoForCurrentDeck = (): BrandLogoInfo | null => {
  const presets = (styleStore.brandPresets || []) as BrandPresetItem[]
  if (props.item.brandLogoId) {
    const fromPreset = presets.find((p) => p.logo?.logoId === props.item.brandLogoId)?.logo
    if (fromPreset) return fromPreset
    if (styleStore.currentBrandLogo?.logoId === props.item.brandLogoId) {
      return styleStore.currentBrandLogo
    }
    if (styleStore.brandLogo?.logoId === props.item.brandLogoId) {
      return styleStore.brandLogo
    }
  }
  return styleStore.currentBrandLogo || styleStore.brandLogo || null
}

watch(isOpen, async (open) => {
  if (open) {
    draftTheme.value = props.item.theme || 'editorial_cobalt'
    draftAccent.value = normalizeAccentHex(props.item.customAccentHex)
    draftBrandName.value = props.item.brandName || ''
    draftBrandLogoEnabled.value = Boolean(props.item.hasBrandLogo)
    hasPickedPreset.value = false
    draftBrandLogo.value = resolveLogoForCurrentDeck()
    await styleStore.ensureBrandPresetsLoaded()
    if (!hasPickedPreset.value) {
      draftBrandLogo.value = resolveLogoForCurrentDeck()
    }
  }
})

const applyPresetToDraft = (preset: BrandPresetItem) => {
  hasPickedPreset.value = true
  draftTheme.value = preset.theme
  draftAccent.value = normalizeAccentHex(preset.customAccentHex)
  draftBrandName.value = preset.brandName || ''
  draftBrandLogo.value = preset.logo || null
  draftBrandLogoEnabled.value = Boolean(preset.logo)
}

const handleSelectPreset = (preset: BrandPresetItem) => {
  applyPresetToDraft(preset)
  message.info(`已带入「${preset.name}」品牌方案，点击「立即应用换肤」0 积分重渲染`)
}

const openPresetModal = (mode: 'manage' | 'create') => {
  presetModalMode.value = mode
  presetModalDraft.value = {
    theme: draftTheme.value,
    customAccentHex: draftAccent.value,
    brandName: draftBrandName.value,
    logo: draftBrandLogoEnabled.value ? effectiveDraftLogo.value : null,
  }
  isOpen.value = false
  presetModalOpen.value = true
}

const handleModalPresetApplied = (preset: BrandPresetItem) => {
  applyPresetToDraft(preset)
  isOpen.value = true
}

const handleUploadLogo = async (file: File) => {
  try {
    const uploaded = await styleStore.uploadUserLogo(file)
    if (uploaded) {
      draftBrandLogo.value = uploaded
      hasPickedPreset.value = true
    }
    draftBrandLogoEnabled.value = true
    message.success('企业品牌 Logo 已上传，点击应用换肤即可 0 积分加印')
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '企业 Logo 上传失败')
  }
}

const handleDeleteLogo = async () => {
  try {
    await styleStore.removeUserLogo()
    draftBrandLogo.value = null
    draftBrandLogoEnabled.value = false
    message.success('已删除企业品牌 Logo')
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '删除企业 Logo 失败')
  }
}

const handleApplyRetheme = async () => {
  if (!props.item.presentationId || submitting.value) return
  submitting.value = true

  try {
    const normalizedHex = normalizeAccentHex(draftAccent.value)
    const activeLogoId = draftBrandLogoEnabled.value
      ? effectiveDraftLogo.value?.logoId ||
        (!hasPickedPreset.value ? props.item.brandLogoId || null : null)
      : null
    const trimmedBrandName = draftBrandName.value.trim()
    const brandChanged =
      Boolean(props.item.hasBrandLogo) !== Boolean(activeLogoId) ||
      (props.item.brandName || '') !== trimmedBrandName ||
      (activeLogoId !== null && activeLogoId !== props.item.brandLogoId)

    const res = await rethemePresentation(props.item.presentationId, {
      theme: draftTheme.value,
      customAccentHex: normalizedHex || null,
      ...(brandChanged
        ? {
            brandLogoId: activeLogoId,
            brandName: trimmedBrandName || null,
          }
        : {}),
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
      infographicCount:
        typeof pres.infographicCount === 'number'
          ? pres.infographicCount
          : props.item.infographicCount,
      hasBrandLogo:
        typeof pres.hasBrandLogo === 'boolean' ? pres.hasBrandLogo : props.item.hasBrandLogo,
      brandLogoId: pres.brandLogoId,
      brandName: pres.brandName,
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
