<template>
  <div v-if="content" class="reasoning-trace" :class="`status-${status}`">
    <button
      type="button"
      class="trace-trigger"
      :aria-expanded="expanded"
      @click="toggleExpanded"
    >
      <span v-if="status === 'thinking'" class="erj-breathe-dot" aria-hidden="true" />
      <span class="trace-label">{{ statusLabel }}</span>
      <ChevronRight :size="13" :stroke-width="1.5" :class="['chevron', { rotated: expanded }]" />
    </button>
    <div
      v-if="expanded"
      ref="bodyRef"
      :class="[
        'trace-body',
        {
          'is-fade-top': hasTopFade && !hasBottomFade,
          'is-fade-bottom': !hasTopFade && hasBottomFade,
          'is-fade-both': hasTopFade && hasBottomFade,
        },
      ]"
      @scroll.passive="handleScroll"
    >
      {{ content }}
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { ChevronRight } from 'lucide-vue-next'
import { useAppearanceStore } from '@/stores/appearance'

const AUTO_FOLLOW_THRESHOLD_PX = 24
const FADE_THRESHOLD_PX = 4

const props = withDefaults(
  defineProps<{
    content?: string
    status?: 'thinking' | 'done' | 'stopped'
  }>(),
  {
    content: '',
    status: 'done',
  },
)

const appearanceStore = useAppearanceStore()
const bodyRef = ref<HTMLElement | null>(null)
const expanded = ref(
  props.status === 'thinking' || appearanceStore.sessionDetailMode === 'detailed',
)
const userToggled = ref(false)
const autoFollow = ref(true)
const hasTopFade = ref(false)
const hasBottomFade = ref(false)

/** 同步滚动容器的上下边缘渐隐状态，提示存在可滚动的溢出内容 */
const syncScrollHints = () => {
  const el = bodyRef.value
  if (!el) {
    hasTopFade.value = false
    hasBottomFade.value = false
    return
  }
  const maxScrollTop = el.scrollHeight - el.clientHeight
  if (maxScrollTop <= FADE_THRESHOLD_PX) {
    hasTopFade.value = false
    hasBottomFade.value = false
    return
  }
  hasTopFade.value = el.scrollTop > FADE_THRESHOLD_PX
  hasBottomFade.value = maxScrollTop - el.scrollTop > FADE_THRESHOLD_PX
}

const scrollToBottomIfFollowing = async () => {
  await nextTick()
  const el = bodyRef.value
  if (!el) return
  if (props.status === 'thinking' && autoFollow.value) {
    el.scrollTop = el.scrollHeight
  }
  syncScrollHints()
}

const handleScroll = () => {
  const el = bodyRef.value
  if (!el) return
  const distanceToBottom = el.scrollHeight - el.clientHeight - el.scrollTop
  autoFollow.value = distanceToBottom <= AUTO_FOLLOW_THRESHOLD_PX
  syncScrollHints()
}

const toggleExpanded = () => {
  userToggled.value = true
  expanded.value = !expanded.value
  if (expanded.value) {
    autoFollow.value = props.status === 'thinking'
    void scrollToBottomIfFollowing()
  }
}

watch(
  () => props.status,
  (nextStatus, prevStatus) => {
    if (nextStatus === 'thinking') {
      userToggled.value = false
      autoFollow.value = true
      expanded.value = true
      void scrollToBottomIfFollowing()
      return
    }
    // 思考结束后在默认视图自动收起，释放主舞台空间给工具卡片与正文回答
    if (
      prevStatus === 'thinking' &&
      nextStatus === 'done' &&
      !userToggled.value &&
      appearanceStore.sessionDetailMode !== 'detailed'
    ) {
      expanded.value = false
    }
  },
)

watch(
  () => props.content,
  () => {
    if (expanded.value) {
      void scrollToBottomIfFollowing()
    }
  },
)

watch(
  () => appearanceStore.sessionDetailMode,
  (mode) => {
    userToggled.value = false
    expanded.value = mode === 'detailed' || props.status === 'thinking'
    if (expanded.value) {
      void scrollToBottomIfFollowing()
    }
  },
)

onMounted(() => {
  if (expanded.value) {
    void scrollToBottomIfFollowing()
  }
})

const statusLabel = computed(() => {
  if (props.status === 'thinking') return '思考中...'
  if (props.status === 'stopped') return '思考已中断'
  return '思考过程'
})
</script>

<style scoped>
.reasoning-trace {
  display: flex;
  flex-direction: column;
}

.trace-trigger {
  height: 24px;
  padding: 0 2px;
  border: none;
  background: transparent;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--erj-font-size-sm, 12.5px);
  font-weight: 400;
  color: var(--erj-ink-muted);
  cursor: pointer;
  width: fit-content;
  transition: color 0.14s ease;
}

.trace-trigger:hover {
  color: var(--erj-ink-primary);
}

.status-thinking .trace-label {
  color: var(--erj-accent);
}

.chevron {
  color: var(--erj-ink-subtle);
  transition: transform 0.15s ease;
}

.chevron.rotated {
  transform: rotate(90deg);
}

.trace-body {
  margin: 4px 0 6px 4px;
  padding: 4px 10px 4px 12px;
  border-left: 1.5px solid var(--erj-border-default);
  max-height: 260px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
  font-family: var(--erj-font-body);
  font-size: var(--erj-font-size-sm, 12.5px);
  line-height: 1.65;
  color: var(--erj-ink-muted);
  white-space: pre-wrap;
  overflow-wrap: break-word;
}

.status-thinking .trace-body {
  max-height: 180px;
}

.trace-body.is-fade-top {
  -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 18px, #000 100%);
  mask-image: linear-gradient(to bottom, transparent 0, #000 18px, #000 100%);
}

.trace-body.is-fade-bottom {
  -webkit-mask-image: linear-gradient(
    to bottom,
    #000 0,
    #000 calc(100% - 20px),
    transparent 100%
  );
  mask-image: linear-gradient(to bottom, #000 0, #000 calc(100% - 20px), transparent 100%);
}

.trace-body.is-fade-both {
  -webkit-mask-image: linear-gradient(
    to bottom,
    transparent 0,
    #000 18px,
    #000 calc(100% - 20px),
    transparent 100%
  );
  mask-image: linear-gradient(
    to bottom,
    transparent 0,
    #000 18px,
    #000 calc(100% - 20px),
    transparent 100%
  );
}
</style>
