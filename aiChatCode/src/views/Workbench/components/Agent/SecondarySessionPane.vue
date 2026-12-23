<template>
  <section
    class="secondary-session-pane"
    :class="`dir-${pane.direction}`"
    aria-label="拆分对比会话视图"
  >
    <header class="secondary-pane-head">
      <div class="head-left">
        <Columns2
          v-if="pane.direction === 'horizontal'"
          :size="13.5"
          :stroke-width="1.6"
          class="head-icon"
        />
        <Rows2 v-else :size="13.5" :stroke-width="1.6" class="head-icon" />
        <span class="head-title" :title="resolvedTitle">{{ resolvedTitle }}</span>
        <span class="head-meta mono-num">{{ displayedMessages.length }} 条消息</span>
      </div>

      <div class="head-actions">
        <button
          type="button"
          class="head-act-btn"
          :title="pane.direction === 'horizontal' ? '切换为上下拆分' : '切换为左右拆分'"
          @click="layoutStore.toggleSecondarySessionDirection()"
        >
          <Rows2 v-if="pane.direction === 'horizontal'" :size="13.5" :stroke-width="1.6" />
          <Columns2 v-else :size="13.5" :stroke-width="1.6" />
        </button>

        <button
          type="button"
          class="head-promote-btn"
          title="将此会话切换为主对话窗口继续输入"
          @click="handlePromoteToPrimary"
        >
          <ArrowUpLeft :size="12.5" :stroke-width="1.7" />
          <span>切为主会话</span>
        </button>

        <button
          type="button"
          class="head-act-btn"
          title="关闭拆分视图"
          @click="layoutStore.closeSecondarySessionPane()"
        >
          <X :size="14" :stroke-width="1.6" />
        </button>
      </div>
    </header>

    <div v-if="loading" class="secondary-loading">正在加载会话记录...</div>
    <AgentMessageList
      v-else
      :messages="displayedMessages"
      :session-id="pane.sessionId"
      :centered="false"
      :show-inline-diff="false"
      :allow-user-mutations="false"
      :is-running="liveBucket?.runStatus === 'running' || liveBucket?.runStatus === 'awaiting_approval'"
      :is-awaiting-approval="liveBucket?.runStatus === 'awaiting_approval'"
      :current-step-index="liveBucket?.currentStepIndex ?? 0"
      @open-diff="handleOpenDiff"
      @open-file="handleOpenFile"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { ArrowUpLeft, Columns2, Rows2, X } from 'lucide-vue-next'
import type { LocalAgentMessage } from '../../../../../electron/ipc/protocol'
import { useAgentTaskStore } from '@/stores/agentTask'
import {
  type SecondarySessionPaneState,
  useWorkbenchLayoutStore,
} from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'
import AgentMessageList, { type MessageFileOpenOptions } from './AgentMessageList.vue'

const props = defineProps<{
  pane: SecondarySessionPaneState
}>()

const agentStore = useAgentTaskStore()
const layoutStore = useWorkbenchLayoutStore()
const workspaceStore = useWorkspaceStore()

const loading = ref(false)
const loadedMessages = ref<LocalAgentMessage[]>([])

const liveBucket = computed(() => agentStore.sessionStates[props.pane.sessionId])

const resolvedTitle = computed(
  () => agentStore.sessions.find((s) => s.id === props.pane.sessionId)?.title || props.pane.title,
)

const displayedMessages = computed<LocalAgentMessage[]>(() => {
  const bucket = liveBucket.value
  if (bucket && (bucket.messages.length > 0 || bucket.runStatus !== 'idle')) {
    return bucket.messages
  }
  return loadedMessages.value
})

const hydratePaneMessages = async () => {
  const bucket = liveBucket.value
  if (bucket && (bucket.messages.length > 0 || bucket.runStatus !== 'idle')) {
    loadedMessages.value = bucket.messages
    return
  }
  const summary = agentStore.sessions.find((s) => s.id === props.pane.sessionId) || {
    id: props.pane.sessionId,
    title: props.pane.title,
    workspaceRoot: props.pane.workspaceRoot,
    updatedAt: Date.now(),
    messageCount: 0,
  }
  loading.value = true
  try {
    const detail = await agentStore.loadSessionDetail(summary)
    loadedMessages.value = detail?.messages || []
  } catch (err) {
    loadedMessages.value = []
    message.error(err instanceof Error ? err.message : '加载拆分会话失败')
  } finally {
    loading.value = false
  }
}

watch(
  () => [props.pane.sessionId, props.pane.workspaceRoot] as const,
  () => {
    void hydratePaneMessages()
  },
  { immediate: true },
)

const handlePromoteToPrimary = async () => {
  try {
    await agentStore.selectSession(props.pane.sessionId, props.pane.workspaceRoot)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '切换主会话失败')
  }
}

const handleOpenDiff = async (relativePath: string) => {
  await workspaceStore.openFile(relativePath, 'diff')
  layoutStore.switchToSplit('editor')
}

const handleOpenFile = async (relativePath: string, options?: MessageFileOpenOptions) => {
  try {
    await workspaceStore.openFileByReference(relativePath, {
      ...options,
      preferredMode: 'code',
    })
    layoutStore.switchToSplit('editor')
  } catch (err) {
    message.warning(err instanceof Error ? err.message : '打开文件失败')
  }
}
</script>

<style scoped>
.secondary-session-pane {
  flex: 1;
  min-width: 240px;
  min-height: 220px;
  display: flex;
  flex-direction: column;
  background: var(--erj-bg-canvas);
  overflow: hidden;
}

.secondary-session-pane.dir-horizontal {
  border-left: 1px solid var(--erj-border-subtle);
}

.secondary-session-pane.dir-vertical {
  border-top: 1px solid var(--erj-border-subtle);
}

.secondary-pane-head {
  height: 36px;
  padding: 0 10px 0 14px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  background: var(--erj-bg-chrome);
  border-bottom: 1px solid var(--erj-border-subtle);
}

.head-left {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.head-icon {
  color: var(--erj-ink-muted);
  flex-shrink: 0;
}

.head-title {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--erj-ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.head-meta {
  font-size: 11px;
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.head-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.head-act-btn {
  width: 24px;
  height: 24px;
  border: none;
  border-radius: var(--erj-radius-xs);
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.11s var(--erj-ease-fast), color 0.11s var(--erj-ease-fast);
}

.head-act-btn:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.head-promote-btn {
  height: 24px;
  padding: 0 8px;
  border: 1px solid var(--erj-border-default);
  border-radius: var(--erj-radius-xs);
  background: var(--erj-bg-elevated);
  color: var(--erj-ink-secondary);
  font-size: 11.5px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  transition:
    background-color 0.11s var(--erj-ease-fast),
    border-color 0.11s var(--erj-ease-fast),
    color 0.11s var(--erj-ease-fast);
}

.head-promote-btn:hover {
  border-color: var(--erj-border-strong);
  color: var(--erj-ink-primary);
}

.secondary-loading {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12.5px;
  color: var(--erj-ink-muted);
}
</style>
