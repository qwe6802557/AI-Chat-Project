<template>
  <a-popover
    v-model:open="popoverOpen"
    trigger="click"
    placement="bottomLeft"
    overlay-class-name="erj-matrix-popover-overlay"
  >
    <template #content>
      <div class="erj-matrix-popover">
        <div class="erj-matrix-header">
          <span class="erj-matrix-title">个人生态矩阵</span>
          <span class="erj-matrix-sub">三站联动</span>
        </div>
        <div class="erj-matrix-grid">
          <button
            v-for="item in apps"
            :key="item.id"
            type="button"
            class="erj-matrix-card"
            :class="{ 'is-current': item.current }"
            @click="handleOpenApp(item)"
          >
            <div class="erj-matrix-card-top">
              <span class="erj-matrix-card-icon">
                <MessageSquare v-if="item.icon === 'chat'" :size="14" :stroke-width="1.8" />
                <BookOpen v-else-if="item.icon === 'notes'" :size="14" :stroke-width="1.8" />
                <Globe v-else-if="item.icon === 'blog'" :size="14" :stroke-width="1.8" />
                <Terminal v-else :size="14" :stroke-width="1.8" />
              </span>
              <span v-if="item.current" class="erj-matrix-current-tag">当前</span>
              <ArrowUpRight v-else class="erj-matrix-ext-icon" :size="13" :stroke-width="1.8" />
            </div>
            <div class="erj-matrix-card-name">{{ item.name }}</div>
            <div class="erj-matrix-card-desc">{{ item.desc }}</div>
          </button>
        </div>
      </div>
    </template>

    <button
      type="button"
      class="matrix-trigger-btn"
      :class="{ active: popoverOpen }"
      title="切换生态应用（三站矩阵）"
      aria-label="应用矩阵切换器"
      :aria-expanded="popoverOpen"
    >
      <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <circle cx="3" cy="3" r="1.4" />
        <circle cx="8" cy="3" r="1.4" />
        <circle cx="13" cy="3" r="1.4" />
        <circle cx="3" cy="8" r="1.4" />
        <circle cx="8" cy="8" r="1.4" />
        <circle cx="13" cy="8" r="1.4" />
        <circle cx="3" cy="13" r="1.4" />
        <circle cx="8" cy="13" r="1.4" />
        <circle cx="13" cy="13" r="1.4" />
      </svg>
    </button>
  </a-popover>
</template>

<script setup lang="ts">
import { ArrowUpRight, BookOpen, Globe, MessageSquare, Terminal } from 'lucide-vue-next'
import { useAppMatrixSwitcher } from './AppMatrixSwitcher'

defineOptions({
  name: 'AppMatrixSwitcher',
})

const { popoverOpen, apps, handleOpenApp } = useAppMatrixSwitcher()
</script>

<style scoped lang="scss" src="./AppMatrixSwitcher.scss"></style>
