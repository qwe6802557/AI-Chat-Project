<template>
  <a-popover
    v-model:open="guidePopoverOpen"
    trigger="manual"
    placement="topLeft"
    :overlay-inner-style="{
      padding: '0',
      width: '300px',
      borderRadius: '14px',
      border: '1px solid #e2e8f0',
      boxShadow: '0 18px 36px -12px rgba(15, 23, 42, 0.14)',
    }"
  >
    <template #content>
      <div class="cloud-notes-guide-popover">
        <div class="guide-title">尚未绑定囧人云笔记</div>
        <p class="guide-desc">
          前往个人中心粘贴含 <code>rag:search</code> 与 <code>notes:read</code> 权限的 PAT 令牌，即可在对话中实时挂载云笔记 1024 维双链检索，无需重复导出上传。
        </p>
        <div class="guide-actions">
          <a-button size="small" @click="guidePopoverOpen = false">稍后</a-button>
          <a-button size="small" type="primary" @click="handleGoBinding">
            前往绑定
          </a-button>
        </div>
      </div>
    </template>

    <a-tooltip
      :title="tooltipText"
      placement="top"
      :open="guidePopoverOpen ? false : undefined"
    >
      <button
        type="button"
        :class="['cloud-notes-mount-btn', { active: enabled, disabled: disabled || checkingBinding }]"
        :disabled="disabled || checkingBinding"
        aria-label="挂载我的云笔记"
        :aria-pressed="enabled"
        @click="handleToggleClick"
      >
        <BookOpen class="mount-icon" :size="13" :stroke-width="1.65" />
        <span class="mount-label">{{ enabled ? '云笔记已挂载' : '云笔记' }}</span>
        <span v-if="enabled" class="active-dot" />
      </button>
    </a-tooltip>
  </a-popover>
</template>

<script setup lang="ts">
import { BookOpen } from 'lucide-vue-next'
import {
  useCloudNotesMountToggle,
  type CloudNotesMountToggleProps,
} from './CloudNotesMountToggle'

defineOptions({
  name: 'CloudNotesMountToggle',
})

const props = withDefaults(defineProps<CloudNotesMountToggleProps>(), {
  disabled: false,
})

const emit = defineEmits<{
  'update:enabled': [value: boolean]
}>()

const {
  guidePopoverOpen,
  checkingBinding,
  tooltipText,
  handleToggleClick,
  handleGoBinding,
} = useCloudNotesMountToggle(props, emit)
</script>

<style scoped lang="scss" src="./CloudNotesMountToggle.scss"></style>
