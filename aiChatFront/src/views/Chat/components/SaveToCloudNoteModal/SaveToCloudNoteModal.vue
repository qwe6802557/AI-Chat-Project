<template>
  <a-modal
    :open="open"
    title="存为正式云笔记"
    :confirm-loading="submitting"
    ok-text="立即存入"
    cancel-text="取消"
    centered
    @ok="emit('confirm')"
    @cancel="emit('cancel')"
  >
    <div class="save-cloud-note-form">
      <div class="field-row">
        <label class="field-label">笔记标题</label>
        <a-input
          :value="title"
          placeholder="请输入笔记标题"
          :maxlength="200"
          @update:value="emit('update:title', $event)"
          @press-enter="emit('confirm')"
        />
      </div>

      <div class="field-row">
        <label class="field-label">目标笔记本（仅列出非加密笔记本）</label>
        <a-select
          :value="notebookId"
          :loading="notebooksLoading"
          placeholder="默认使用绑定配置或云笔记默认笔记本"
          allow-clear
          @update:value="emit('update:notebookId', $event)"
        >
          <a-select-option
            v-for="nb in notebooks"
            :key="nb.id"
            :value="nb.id"
          >
            {{ nb.name }}{{ nb.isDefault ? '（默认）' : '' }}
          </a-select-option>
        </a-select>
        <span class="field-tip">
          存入后将自动附带来源模型与时间戳脚注，并在云笔记端建立双链与语义检索索引。
        </span>
      </div>
    </div>
  </a-modal>
</template>

<script setup lang="ts">
import type { SaveToCloudNoteModalProps } from './SaveToCloudNoteModal'

defineOptions({
  name: 'SaveToCloudNoteModal',
})

defineProps<SaveToCloudNoteModalProps>()

const emit = defineEmits<{
  'update:title': [value: string]
  'update:notebookId': [value: string | undefined]
  confirm: []
  cancel: []
}>()
</script>

<style lang="scss" scoped src="./SaveToCloudNoteModal.scss"></style>
