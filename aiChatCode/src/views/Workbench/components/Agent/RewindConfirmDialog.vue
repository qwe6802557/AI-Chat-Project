<template>
  <ErjDialogShell
    :open="open"
    :title="dialogTitle"
    width="min(440px, calc(100vw - 32px))"
    @close="emit('close')"
  >
    <div class="rewind-body">
      <p class="rewind-desc">
        <template v-if="mode === 'edit'">
          保存修改并重发后，将移除从该条消息起的
          <strong class="mono-num">{{ removedCount }}</strong> 条对话记录。
        </template>
        <template v-else>
          将移除从该条消息起的
          <strong class="mono-num">{{ removedCount }}</strong> 条对话记录，并将原消息回填至输入框。
        </template>
      </p>

      <div v-if="affectedFiles.length > 0" class="snapshot-box">
        <label class="snapshot-check">
          <input v-model="revertFiles" type="checkbox" />
          <span>同时按逆序回滚以下 {{ affectedFiles.length }} 个文件的本地改动</span>
        </label>
        <ul class="snapshot-files mono-num">
          <li v-for="file in affectedFiles" :key="file">{{ file }}</li>
        </ul>
      </div>
      <p v-else class="snapshot-empty">
        当前内存中无相关轮次的 Checkpoint 文件快照，仅调整对话记录。
      </p>
    </div>

    <template #footer>
      <button type="button" class="dlg-btn" :disabled="submitting" @click="emit('close')">
        取消
      </button>
      <button
        type="button"
        class="dlg-btn is-primary"
        :disabled="submitting"
        @click="handleConfirm"
      >
        {{ mode === 'edit' ? '确认并重发' : '确认撤回' }}
      </button>
    </template>
  </ErjDialogShell>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import ErjDialogShell from '@/components/ErjDialogShell.vue'

const props = withDefaults(
  defineProps<{
    open: boolean
    mode: 'rewind' | 'edit'
    removedCount: number
    affectedFiles: string[]
    submitting?: boolean
  }>(),
  {
    submitting: false,
  },
)

const emit = defineEmits<{
  close: []
  confirm: [payload: { revertFiles: boolean }]
}>()

const revertFiles = ref(true)

const dialogTitle = computed(() =>
  props.mode === 'edit' ? '确认重发并处理后续改动' : '撤回至此处',
)

watch(
  () => props.open,
  (visible) => {
    if (visible) {
      revertFiles.value = props.affectedFiles.length > 0
    }
  },
  { immediate: true },
)

const handleConfirm = () => {
  emit('confirm', {
    revertFiles: props.affectedFiles.length > 0 && revertFiles.value,
  })
}
</script>

<style scoped>
.rewind-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-size: 13px;
  line-height: 1.55;
  color: var(--erj-ink-secondary);
}

.rewind-desc {
  margin: 0;
}

.rewind-desc strong {
  color: var(--erj-ink-primary);
  font-weight: 600;
}

.snapshot-box {
  padding: 10px 12px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-well);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.snapshot-check {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--erj-ink-primary);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
}

.snapshot-files {
  margin: 0;
  padding-left: 20px;
  max-height: 128px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.snapshot-empty {
  margin: 0;
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.dlg-btn {
  height: 30px;
  padding: 0 13px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-elevated);
  color: var(--erj-ink-secondary);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition:
    background-color 0.11s var(--erj-ease-fast),
    border-color 0.11s var(--erj-ease-fast),
    color 0.11s var(--erj-ease-fast);
}

.dlg-btn:not(.is-primary):hover:not(:disabled) {
  border-color: var(--erj-border-strong);
  color: var(--erj-ink-primary);
}

.dlg-btn.is-primary {
  border-color: var(--erj-cta-bg);
  background: var(--erj-cta-bg);
  color: var(--erj-cta-ink);
}

.dlg-btn.is-primary:hover:not(:disabled) {
  border-color: var(--erj-cta-hover);
  background: var(--erj-cta-hover);
  color: var(--erj-cta-ink);
}

.dlg-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
</style>
