<template>
  <div class="markdown-body">
    <MarkdownBlockNode
      v-for="(block, idx) in stableBlocks"
      :key="`stable-${idx}`"
      :source="block"
    />
    <MarkdownBlockNode
      v-if="displayedTail"
      class="md-block-tail"
      :source="displayedTail"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { splitMarkdownBlocks } from '@/utils/markdown'
import MarkdownBlockNode from './MarkdownBlockNode.vue'

const STREAM_FLUSH_INTERVAL_MS = 40

const props = withDefaults(
  defineProps<{
    content: string
    streaming?: boolean
  }>(),
  {
    streaming: false,
  },
)

const rawBlocks = computed(() => splitMarkdownBlocks(props.content))

// 流式输出时冻结已闭合前缀块，仅让最后一个活跃块参与高频更新，彻底消除上方文字抖动
const stableBlocks = computed(() => {
  const list = rawBlocks.value
  if (!props.streaming || list.length <= 1) {
    return props.streaming ? [] : list
  }
  return list.slice(0, -1)
})

const liveTailSource = computed(() => {
  if (!props.streaming) return ''
  const list = rawBlocks.value
  return list.length > 0 ? list[list.length - 1] : ''
})

const displayedTail = ref(liveTailSource.value)
let flushTimer: ReturnType<typeof setTimeout> | null = null
let rafId: number | null = null
let lastFlushAt = 0

const clearPendingFlush = () => {
  if (flushTimer) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  if (rafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(rafId)
    rafId = null
  }
}

const commitTail = () => {
  displayedTail.value = liveTailSource.value
  lastFlushAt = Date.now()
}

watch(
  () => [liveTailSource.value, props.streaming] as const,
  ([nextTail, isStreaming]) => {
    if (!isStreaming) {
      clearPendingFlush()
      displayedTail.value = ''
      return
    }
    const now = Date.now()
    if (!displayedTail.value || now - lastFlushAt >= STREAM_FLUSH_INTERVAL_MS) {
      clearPendingFlush()
      displayedTail.value = nextTail
      lastFlushAt = now
      return
    }
    if (flushTimer || rafId !== null) return
    const waitMs = Math.max(0, STREAM_FLUSH_INTERVAL_MS - (now - lastFlushAt))
    flushTimer = setTimeout(() => {
      flushTimer = null
      if (typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(() => {
          rafId = null
          commitTail()
        })
      } else {
        commitTail()
      }
    }, waitMs)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  clearPendingFlush()
})
</script>

<style scoped>
.markdown-body :deep(.md-block) {
  min-width: 0;
  max-width: 100%;
}

.markdown-body :deep(.md-block + .md-block) {
  margin-top: 8px;
}

.markdown-body :deep(.md-block > *:first-child) {
  margin-top: 0;
}

.markdown-body :deep(.md-block > *:last-child) {
  margin-bottom: 0;
}
</style>
