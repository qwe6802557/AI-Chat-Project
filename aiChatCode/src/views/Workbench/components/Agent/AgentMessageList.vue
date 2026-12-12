<template>
  <div ref="scrollRef" class="message-list" :class="{ 'is-centered': centered }">
    <div class="message-track">
      <div v-if="messages.length === 0" class="empty-agent-state">
        <img
          :src="flowWatermark"
          alt="ERJ Code"
          class="watermark-mark"
        />
        <h4 class="empty-title">准备就绪</h4>
        <p class="empty-sub">
          描述编码目标或输入 <span class="mono-num">@</span> 引用工作区文件、<span class="mono-num">/</span> 调用快捷工程技能。
        </p>
        <div class="starter-list">
          <button
            v-for="item in STARTER_PROMPTS"
            :key="item"
            type="button"
            class="starter-row"
            @click="emit('pick-prompt', item)"
          >
            <ArrowUpRight :size="13" :stroke-width="1.5" class="starter-arrow" />
            <span>{{ item }}</span>
          </button>
        </div>
      </div>

      <div
        v-for="msg in messages"
        :key="msg.id"
        :class="['msg-row', `role-${msg.role}`]"
      >
        <div v-if="msg.role === 'user'" class="user-bubble">
          {{ msg.content }}
        </div>

        <div v-else class="assistant-block">
          <ReasoningCollapseCard
            v-if="msg.reasoning"
            :content="msg.reasoning"
            :status="msg.reasoningStatus"
          />

          <div v-if="msg.toolSteps && msg.toolSteps.length > 0" class="tool-steps-stack">
            <ToolStepCard
              v-for="step in msg.toolSteps"
              :key="step.id"
              :step="step"
              @open-diff="(p) => emit('open-diff', p)"
            />
          </div>

          <InlineDiffPreviewCard
            v-for="diff in getInlineDiffsForMessage(msg)"
            :key="`${msg.id}-${diff.relativePath}`"
            :diff="diff"
            @open-diff="(p) => emit('open-diff', p)"
          />

          <div
            v-if="msg.content"
            class="markdown-body"
            v-html="renderSafeMarkdown(msg.content)"
          />

          <div v-if="msg.error" class="msg-error">{{ msg.error }}</div>

          <div v-if="msg.status === 'stopped'" class="msg-stopped-note">
            已停止当前任务生成
          </div>

          <div v-if="msg.usage" class="msg-meta mono-num">
            <span>{{ msg.usage.totalTokens.toLocaleString('en-US') }} tokens</span>
            <span v-if="msg.charge">· {{ msg.charge.credits }} 积分</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { ArrowUpRight } from 'lucide-vue-next'
import type { FileDiffRecord, LocalAgentMessage } from '../../../../../electron/ipc/protocol'
import flowWatermark from '@/assets/flow-watermark.png'
import { useDiffReviewStore } from '@/stores/diffReview'
import { renderSafeMarkdown } from '@/utils/markdown'
import InlineDiffPreviewCard from './InlineDiffPreviewCard.vue'
import ReasoningCollapseCard from './ReasoningCollapseCard.vue'
import ToolStepCard from './ToolStepCard.vue'

const STARTER_PROMPTS = [
  '梳理当前工作区核心模块结构与关键调用链路',
  '审查未提交代码中的边界异常、类型隐患与可维护性问题',
  '定位失败的单元测试并生成最小改动的块级修复 Diff',
]

const props = withDefaults(
  defineProps<{
    messages: LocalAgentMessage[]
    centered?: boolean
    showInlineDiff?: boolean
  }>(),
  {
    centered: false,
    showInlineDiff: true,
  },
)

const emit = defineEmits<{
  'open-diff': [relativePath: string]
  'pick-prompt': [prompt: string]
}>()

const diffStore = useDiffReviewStore()
const scrollRef = ref<HTMLElement | null>(null)

const getInlineDiffsForMessage = (msg: LocalAgentMessage): FileDiffRecord[] => {
  if (!props.showInlineDiff || !msg.toolSteps?.length) return []
  const seen = new Set<string>()
  const result: FileDiffRecord[] = []
  for (const step of msg.toolSteps) {
    if (!step.changedFilePath || seen.has(step.changedFilePath)) continue
    seen.add(step.changedFilePath)
    const rec = diffStore.getDiffByPath(step.changedFilePath)
    if (rec) result.push(rec)
  }
  return result
}

watch(
  () => {
    const last = props.messages[props.messages.length - 1]
    return `${props.messages.length}:${last?.content.length || 0}:${last?.toolSteps?.length || 0}`
  },
  async () => {
    await nextTick()
    if (scrollRef.value) {
      scrollRef.value.scrollTop = scrollRef.value.scrollHeight
    }
  },
)
</script>

<style scoped>
.message-list {
  flex: 1;
  min-height: 0;
  width: 100%;
  overflow-y: auto;
  padding: 18px 24px 20px;
}

.message-track {
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
  min-height: 100%;
}

.message-list.is-centered .message-track {
  max-width: 720px;
  margin: 0 auto;
}

.empty-agent-state {
  margin: auto;
  max-width: 440px;
  padding: 28px 12px;
  text-align: center;
}

.watermark-mark {
  width: 72px;
  height: auto;
  display: block;
  margin: 0 auto 14px;
  opacity: 0.72;
  user-select: none;
  pointer-events: none;
}

:root:not([data-theme='dark']) .watermark-mark {
  filter: invert(0.85) hue-rotate(180deg) saturate(1.2);
  opacity: 0.6;
}

.empty-title {
  margin: 0 0 6px;
  font-family: var(--erj-font-display);
  font-size: 16px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.empty-sub {
  margin: 0 0 20px;
  font-size: 12.5px;
  color: var(--erj-ink-muted);
  line-height: 1.6;
}

.starter-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  text-align: left;
}

.starter-row {
  width: 100%;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 12.5px;
  line-height: 1.45;
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.starter-row:hover {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.starter-arrow {
  flex-shrink: 0;
  color: var(--erj-ink-subtle);
}

.role-user {
  display: flex;
  justify-content: flex-end;
}

.user-bubble {
  max-width: 86%;
  padding: 9px 14px;
  border-radius: 12px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
  font-size: 13px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
}

.assistant-block {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.tool-steps-stack {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.markdown-body {
  font-size: 13.5px;
  line-height: 1.7;
  color: var(--erj-ink-primary);
  word-break: break-word;
}

.markdown-body :deep(p) {
  margin: 0 0 10px;
}

.markdown-body :deep(p:last-child) {
  margin-bottom: 0;
}

.markdown-body :deep(ul),
.markdown-body :deep(ol) {
  margin: 6px 0 10px;
  padding-left: 20px;
}

.markdown-body :deep(li) {
  margin-bottom: 4px;
}

.markdown-body :deep(.erj-md-pre) {
  margin: 10px 0;
  padding: 12px 14px;
  border-radius: 9px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-code);
  overflow-x: auto;
  font-family: var(--erj-font-mono);
  font-size: 12px;
}

.markdown-body :deep(code:not(.hljs)) {
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--erj-surface-subtle);
  font-family: var(--erj-font-mono);
  font-size: 12px;
}

.msg-error {
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--erj-coral-soft);
  color: var(--erj-coral);
  font-size: 12px;
}

.msg-stopped-note {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.msg-meta {
  font-size: 11px;
  color: var(--erj-ink-subtle);
  display: flex;
  gap: 6px;
}
</style>
