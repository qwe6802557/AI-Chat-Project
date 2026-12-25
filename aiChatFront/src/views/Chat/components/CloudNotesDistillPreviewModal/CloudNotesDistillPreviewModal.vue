<template>
  <a-modal
    :open="open"
    title="热 / 冷记忆周报蒸馏预览"
    width="680px"
    centered
    :confirm-loading="submitting"
    ok-text="写入囧人云笔记"
    cancel-text="关闭"
    @ok="emit('confirm')"
    @cancel="emit('cancel')"
  >
    <div v-if="result" class="distill-preview-body">
      <div class="distill-preview-title">{{ result.title }}</div>
      <div class="distill-preview-meta">
        <span>
          周期：<span class="meta-strong">近 {{ result.stats.days }} 天 ({{ result.weekKey }})</span>
        </span>
        <span>
          情境记忆：<span class="meta-strong">{{ result.stats.dailyMemoryCount }} 条</span>
        </span>
        <span>
          高价值对话：<span class="meta-strong">{{ result.stats.chatTurnCount }} 轮</span>
        </span>
        <span v-if="result.folderName">
          目标目录：<span class="meta-strong">{{ result.folderName }}</span>
        </span>
      </div>
      <pre class="distill-preview-markdown">{{ result.markdown }}</pre>
    </div>
  </a-modal>
</template>

<script setup lang="ts">
import type { CloudNotesDistillPreviewModalProps } from './CloudNotesDistillPreviewModal'

defineOptions({
  name: 'CloudNotesDistillPreviewModal',
})

defineProps<CloudNotesDistillPreviewModalProps>()

const emit = defineEmits<{
  confirm: []
  cancel: []
}>()
</script>

<style scoped lang="scss" src="./CloudNotesDistillPreviewModal.scss"></style>
