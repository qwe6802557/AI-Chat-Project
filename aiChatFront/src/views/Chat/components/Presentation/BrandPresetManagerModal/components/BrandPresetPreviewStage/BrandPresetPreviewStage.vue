<template>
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
</template>

<script setup lang="ts">
import type { getPresentationThemeOption } from '@/constants/presentationThemes'
import type { BrandLogoInfo } from '@/interface/presentation'

type PreviewThemeOption = ReturnType<typeof getPresentationThemeOption>

defineOptions({
  name: 'BrandPresetPreviewStage',
})

defineProps<{
  previewTheme: PreviewThemeOption
  effectiveAccent: string
  draftBrandName: string
  draftLogo: BrandLogoInfo | null
}>()
</script>

<style scoped lang="scss" src="./BrandPresetPreviewStage.scss"></style>
