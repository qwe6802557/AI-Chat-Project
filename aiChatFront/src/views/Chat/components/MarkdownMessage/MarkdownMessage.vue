<template>
  <div
    ref="containerRef"
    @click="handleClick"
    @mouseover="handleMouseOver"
    @mouseout="handleMouseOut"
  >
    <div v-if="streaming" class="streaming-markdown">
      <template v-if="hasVisibleStreamingText">
        <div v-html="streamingHtmlWithCursor" />
      </template>
      <div v-else class="streaming-wait-placeholder" aria-label="正在等待回答">
        <span class="wait-dot" />
        <span class="wait-dot" />
        <span class="wait-dot" />
        <span class="wait-text">{{ waitPlaceholderText }}</span>
      </div>
    </div>
    <div v-else v-html="html" />

    <!-- 行内引用切片浮窗预览 -->
    <CitationPopover
      :visible="hoveredCitation.visible"
      :citation-id="hoveredCitation.citationId"
      :source="hoveredCitation.source"
      :anchor-rect="hoveredCitation.anchorRect"
      @open-detail="handleOpenSourceDetail"
      @mouseenter="handlePopoverMouseEnter"
      @mouseleave="handlePopoverMouseLeave"
    />
  </div>
</template>

<script setup lang="ts">
import type { SearchSource } from '@/interface/chat'
import CitationPopover from '../CitationPopover.vue'
import { useMarkdownMessage, type MarkdownMessageProps } from './MarkdownMessage'

defineOptions({
  name: 'MarkdownMessage',
})

const props = withDefaults(defineProps<MarkdownMessageProps>(), {
  streaming: false,
  sources: () => [],
  waitPlaceholderText: '正在思考并组织回答...',
})

const emit = defineEmits<{
  'open-source': [source: SearchSource]
}>()

const {
  containerRef,
  hoveredCitation,
  streaming,
  hasVisibleStreamingText,
  streamingHtmlWithCursor,
  html,
  handleClick,
  handleMouseOver,
  handleMouseOut,
  handleOpenSourceDetail,
  handlePopoverMouseEnter,
  handlePopoverMouseLeave,
} = useMarkdownMessage(props, emit)
</script>

<style scoped lang="scss" src="./MarkdownMessage.scss"></style>
