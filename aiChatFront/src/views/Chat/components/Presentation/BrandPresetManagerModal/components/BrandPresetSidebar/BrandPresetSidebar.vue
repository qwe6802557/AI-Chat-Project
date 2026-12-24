<template>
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
        @click="emit('create')"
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
        @click="emit('select', item)"
        @keydown.enter.prevent="emit('select', item)"
      >
        <span
          class="item-swatch"
          :style="{
            background: `linear-gradient(135deg, ${getBrandThemeOption(item.theme).coverBg} 50%, ${resolvePresetItemAccent(item)} 50%)`,
          }"
        />
        <div class="item-info">
          <div class="item-name-row">
            <span class="item-name">{{ item.name }}</span>
            <span v-if="item.isDefault" class="item-default-tag">默认</span>
          </div>
          <span class="item-sub">
            {{ getBrandThemeOption(item.theme).shortLabel }}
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
          @click.stop="emit('set-default', item)"
        >
          <StarOutlined />
        </button>
      </div>

      <div v-if="!isCreating && presets.length === 0" class="sidebar-empty">
        还没有保存任何品牌方案，点击上方「新建方案」开始定制。
      </div>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { PlusOutlined, StarOutlined } from '@ant-design/icons-vue'
import type { getPresentationThemeOption } from '@/constants/presentationThemes'
import type { BrandPresetItem } from '@/interface/presentation'
import {
  getBrandThemeOption,
  resolvePresetItemAccent,
} from '../../BrandPresetManagerModal.types'

type PreviewThemeOption = ReturnType<typeof getPresentationThemeOption>

defineOptions({
  name: 'BrandPresetSidebar',
})

defineProps<{
  presets: BrandPresetItem[]
  maxPresets: number
  isAtLimit: boolean
  saving: boolean
  isCreating: boolean
  selectedPresetId: string | null
  previewTheme: PreviewThemeOption
  effectiveAccent: string
  draftName: string
}>()

const emit = defineEmits<{
  create: []
  select: [item: BrandPresetItem]
  'set-default': [item: BrandPresetItem]
}>()
</script>

<style scoped lang="scss" src="./BrandPresetSidebar.scss"></style>
