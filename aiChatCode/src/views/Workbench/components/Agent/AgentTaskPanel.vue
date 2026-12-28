<template>
  <section
    class="agent-stage-pane"
    :class="`variant-${variant}`"
    :style="variant === 'split' && width ? { width: `${width}px` } : undefined"
  >
    <AgentMessageList
      :messages="agentStore.messages"
      :session-id="agentStore.activeSessionId"
      :centered="variant === 'overview'"
      :show-inline-diff="variant === 'overview'"
      :default-executor-model-id="defaultExecutorModelId"
      :model-options="modelOptions"
      :is-running="agentStore.isRunning"
      :is-awaiting-approval="agentStore.runStatus === 'awaiting_approval'"
      :current-step-index="agentStore.currentStepIndex"
      @open-diff="handleOpenDiff"
      @open-file="handleOpenFile"
      @approve-plan="handleApprovePlan"
      @revise-plan="handleRevisePlan"
      @rewind-message="handleRequestRewind"
      @edit-message="handleEditMessage"
    />

    <div
      v-if="agentStore.pendingApproval"
      class="approval-dock"
      :class="{ centered: variant === 'overview' }"
    >
      <div class="approval-inner">
        <LocalApprovalCard
          :step="agentStore.pendingApproval.step"
          :submitting="approvalSubmitting"
          @decide="handleApprovalDecide"
        />
      </div>
    </div>

    <div
      v-if="agentStore.runStatus === 'max_steps_reached'"
      class="resume-bar"
      :class="{ centered: variant === 'overview' }"
    >
      <span>已达到单轮 20 步上限，已自动暂停保护积分。</span>
      <button type="button" class="resume-btn" @click="handleContinue">
        继续执行
      </button>
    </div>

    <AgentComposerBar
      ref="composerRef"
      :compact="
        variant === 'split' ||
        Boolean(
          layoutStore.secondarySessionPane &&
            layoutStore.secondarySessionPane.direction === 'horizontal',
        )
      "
    />

    <RewindConfirmDialog
      :open="rewindDialog.open"
      :mode="rewindDialog.mode"
      :removed-count="rewindDialog.removedCount"
      :affected-files="rewindDialog.affectedFiles"
      :submitting="rewindDialog.submitting"
      @close="closeRewindDialog"
      @confirm="confirmRewindDialog"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { message } from 'ant-design-vue'
import type {
  ContextMentionPayload,
  ProposedExecutionPlan,
} from '../../../../../electron/ipc/protocol'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'
import AgentComposerBar from './AgentComposerBar'
import AgentMessageList, { type MessageFileOpenOptions } from './AgentMessageList'
import LocalApprovalCard from './LocalApprovalCard.vue'
import RewindConfirmDialog from './RewindConfirmDialog.vue'

withDefaults(
  defineProps<{
    width?: number
    variant?: 'overview' | 'split'
  }>(),
  {
    variant: 'overview',
  },
)

const agentStore = useAgentTaskStore()
const workspaceStore = useWorkspaceStore()
const layoutStore = useWorkbenchLayoutStore()
const composerRef = ref<InstanceType<typeof AgentComposerBar> | null>(null)
const approvalSubmitting = ref(false)
const rewindDialog = reactive<{
  open: boolean
  mode: 'rewind' | 'edit'
  messageId: string
  pendingContent: string
  pendingKeptImageIds: string[] | undefined
  pendingKeptFileIds: string[] | undefined
  removedCount: number
  affectedFiles: string[]
  submitting: boolean
}>({
  open: false,
  mode: 'rewind',
  messageId: '',
  pendingContent: '',
  pendingKeptImageIds: undefined,
  pendingKeptFileIds: undefined,
  removedCount: 0,
  affectedFiles: [],
  submitting: false,
})

const modelOptions = computed(() =>
  agentStore.models.map((m) => ({
    label: m.plazaMeta?.shortName || m.modelName || m.modelId,
    value: m.modelId,
  })),
)

const defaultExecutorModelId = computed(() =>
  layoutStore.dualModelConfig.enabled
    ? layoutStore.dualModelConfig.executorModelId || agentStore.selectedModelId
    : agentStore.selectedModelId,
)

const handlePickStarterPrompt = (prompt: string) => {
  composerRef.value?.applyStarterPrompt(prompt)
}

const handleAttachContextMention = (mention: ContextMentionPayload) => {
  composerRef.value?.attachContextMention(mention)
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

const handleApprovePlan = async (messageId: string, executorModelId?: string) => {
  try {
    await agentStore.approveAndExecutePlan(messageId, executorModelId)
    message.success('已批准蓝图并转入 Agent 模式执行')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '启动蓝图执行失败')
  }
}

const handleRevisePlan = (plan: ProposedExecutionPlan) => {
  agentStore.mode = 'plan'
  composerRef.value?.applyStarterPrompt(`针对方案「${plan.summary}」补充修订意见：`)
}

defineExpose({
  applyStarterPrompt: handlePickStarterPrompt,
  attachContextMention: handleAttachContextMention,
})

const handleOpenDiff = async (relativePath: string) => {
  try {
    await workspaceStore.openFile(relativePath, 'diff')
    layoutStore.switchToSplit('editor')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '打开分屏 Diff 失败')
  }
}

const handleApprovalDecide = async (
  decision: 'approved' | 'rejected',
  trustReadonly: boolean,
  trustMcpServerId?: string,
  alwaysAllowRule?: string,
) => {
  if (approvalSubmitting.value) return
  approvalSubmitting.value = true
  try {
    await agentStore.decideApproval(
      decision,
      trustReadonly,
      trustMcpServerId,
      undefined,
      alwaysAllowRule,
    )
  } catch (err) {
    message.error(err instanceof Error ? err.message : '提交审批失败')
  } finally {
    approvalSubmitting.value = false
  }
}

const handleContinue = async () => {
  try {
    await agentStore.startTask('请继续完成刚才暂停的剩余步骤并执行验证。')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '继续执行失败')
  }
}

const closeRewindDialog = () => {
  if (rewindDialog.submitting) return
  rewindDialog.open = false
}

const handleRequestRewind = (messageId: string) => {
  const preview = agentStore.getRewindPreview(messageId)
  if (!preview) return
  rewindDialog.mode = 'rewind'
  rewindDialog.messageId = messageId
  rewindDialog.pendingContent = preview.targetMessage.content
  rewindDialog.pendingKeptImageIds = undefined
  rewindDialog.pendingKeptFileIds = undefined
  rewindDialog.removedCount = preview.removedCount
  rewindDialog.affectedFiles = preview.affectedFiles
  rewindDialog.open = true
}

const handleEditMessage = async (
  messageId: string,
  nextContent: string,
  keptImageIds?: string[],
  keptFileIds?: string[],
) => {
  const preview = agentStore.getRewindPreview(messageId)
  if (!preview) return
  // 存在可回滚的文件快照时先显式确认；无快照时直接就地重发保持流畅
  if (preview.affectedFiles.length > 0) {
    rewindDialog.mode = 'edit'
    rewindDialog.messageId = messageId
    rewindDialog.pendingContent = nextContent
    rewindDialog.pendingKeptImageIds = keptImageIds
    rewindDialog.pendingKeptFileIds = keptFileIds
    rewindDialog.removedCount = preview.removedCount
    rewindDialog.affectedFiles = preview.affectedFiles
    rewindDialog.open = true
    return
  }
  try {
    await agentStore.editMessageAndResend(messageId, nextContent, {
      revertFiles: false,
      keptImageIds,
      keptFileIds,
    })
  } catch (err) {
    message.error(err instanceof Error ? err.message : '编辑重发失败')
  }
}

const confirmRewindDialog = async (payload: { revertFiles: boolean }) => {
  if (rewindDialog.submitting) return
  rewindDialog.submitting = true
  try {
    if (rewindDialog.mode === 'edit') {
      await agentStore.editMessageAndResend(
        rewindDialog.messageId,
        rewindDialog.pendingContent,
        {
          ...payload,
          keptImageIds: rewindDialog.pendingKeptImageIds,
          keptFileIds: rewindDialog.pendingKeptFileIds,
        },
      )
    } else {
      const result = await agentStore.rewindToMessage(rewindDialog.messageId, payload)
      if (result) {
        const restoredContent = result.targetMessage?.content ?? ''
        const restoredImages = Array.isArray(result.restoredImages)
          ? result.restoredImages
          : []
        const restoredFiles = Array.isArray(result.restoredFiles)
          ? result.restoredFiles
          : []
        composerRef.value?.restoreDraft(restoredContent, restoredImages, restoredFiles)
        if (result.localOnlyFallback) {
          message.warning('已从当前视图撤回并回填草稿（本地会话文件未同步，请检查目录写入权限）')
        }
      }
    }
    rewindDialog.open = false
  } catch (err) {
    message.error(
      err instanceof Error
        ? err.message
        : rewindDialog.mode === 'edit'
          ? '编辑重发失败'
          : '撤回失败',
    )
  } finally {
    rewindDialog.submitting = false
  }
}
</script>

<style scoped>
.agent-stage-pane {
  height: 100%;
  min-height: 0;
  background: var(--erj-stage-bg);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.agent-stage-pane.variant-overview {
  flex: 1;
  min-width: 0;
}

.agent-stage-pane.variant-split {
  width: 352px;
  min-width: 260px;
  flex-shrink: 0;
  border-right: 1px solid var(--erj-border-hairline);
}

.approval-dock {
  padding: 0 12px 6px;
  flex-shrink: 0;
}

.approval-dock.centered {
  padding: 0 24px 6px;
}

.approval-dock.centered .approval-inner {
  max-width: 680px;
  margin: 0 auto;
}

.resume-bar {
  margin: 0 12px 6px;
  padding: 8px 12px;
  border-radius: var(--erj-radius-md);
  background: var(--erj-bg-elevated);
  border: 1px solid var(--erj-border-default);
  color: var(--erj-ink-secondary);
  font-size: 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.resume-bar.centered {
  max-width: 680px;
  width: calc(100% - 48px);
  margin: 0 auto 6px;
}

.resume-btn {
  height: 24px;
  padding: 0 10px;
  border: none;
  border-radius: var(--erj-radius-sm);
  background: var(--erj-accent);
  color: var(--erj-on-accent);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
}
</style>
