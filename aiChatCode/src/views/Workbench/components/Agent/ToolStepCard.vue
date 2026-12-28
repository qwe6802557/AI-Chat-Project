<template>
  <div class="tool-trace" :class="`st-${step.status}`">
    <div class="trace-row" @click="expanded = !expanded">
      <span
        v-if="step.status === 'calling' || step.status === 'executing'"
        class="erj-breathe-dot trace-live-dot"
        aria-hidden="true"
      />
      <component v-else :is="stepIcon" :size="13.5" :stroke-width="1.5" class="trace-icon" />
      <span v-if="originLabel" :class="['trace-origin', 'mono-num', originToneClass]">
        {{ originLabel }}
      </span>
      <span class="trace-title">{{ displayTitle }}</span>
      <span v-if="displaySummary" class="trace-summary mono-num" :title="step.summary">
        {{ displaySummary }}
      </span>

      <span class="trace-right">
        <span
          v-if="step.redactedSecretCount && step.redactedSecretCount > 0"
          class="redacted-badge mono-num"
          :title="`输出中已自动脱敏 ${step.redactedSecretCount} 处疑似密钥或令牌`"
        >
          已脱敏 {{ step.redactedSecretCount }}
        </span>
        <button
          v-if="showBrowserWindowControls"
          type="button"
          class="browser-act-btn"
          :title="browserVisibleLocal ? '隐藏内置调试浏览器窗口' : '弹出显示内置调试浏览器窗口'"
          @click.stop="handleToggleBrowserWindow"
        >
          {{ browserVisibleLocal ? '隐藏窗口' : '查看窗口' }}
        </button>
        <button
          v-if="showBrowserWindowControls"
          type="button"
          class="bg-kill-btn"
          title="关闭当前会话的内置调试浏览器窗口"
          @click.stop="handleCloseBrowserSession"
        >
          关闭浏览器
        </button>
        <button
          v-if="step.backgroundTaskId && step.backgroundTaskRunning && !bgKilledLocally"
          type="button"
          class="bg-kill-btn"
          title="终止该后台运行中的进程树"
          @click.stop="handleKillBackgroundTask"
        >
          终止后台
        </button>
        <button
          v-if="step.changedFilePath"
          type="button"
          class="diff-text-link"
          @click.stop="emit('open-diff', step.changedFilePath)"
        >
          Diff
        </button>
        <span v-if="step.durationMs !== undefined" class="trace-ms mono-num">
          {{ step.durationMs }}ms
        </span>
        <span v-else-if="statusHint" :class="['trace-state', `state-${step.status}`]">
          {{ statusHint }}
        </span>
        <ChevronRight :size="13" :stroke-width="1.5" :class="['chevron', { rotated: expanded }]" />
      </span>
    </div>

    <pre
      v-if="showLiveTerminalTail"
      class="live-terminal-tail mono-num"
    >{{ liveTerminalTailText }}</pre>

    <div
      v-if="step.browserScreenshot"
      class="browser-shot-strip"
    >
      <button
        v-if="browserScreenshotSrc"
        type="button"
        class="browser-shot-thumb-btn"
        :title="`点击放大查看截图 (${step.browserScreenshot.width}×${step.browserScreenshot.height})`"
        @click.stop="handlePreviewBrowserScreenshot"
      >
        <img
          :src="browserScreenshotSrc"
          :alt="step.browserScreenshot.name"
          class="browser-shot-thumb"
          draggable="false"
        />
        <span class="browser-shot-meta mono-num">
          {{ step.browserScreenshot.width }}×{{ step.browserScreenshot.height }}
          <template v-if="step.browserScreenshot.url">
            · {{ step.browserScreenshot.url }}
          </template>
        </span>
      </button>
      <span v-else class="browser-shot-placeholder mono-num">
        正在加载页面截图 ({{ step.browserScreenshot.width }}×{{ step.browserScreenshot.height }})…
      </span>
    </div>

    <div v-if="expanded" class="trace-detail">
      <SubagentTraceDetail
        v-if="step.subagent"
        :subagent="step.subagent"
        @open-worktree="handleOpenSubagentWorktree"
      />
      <CloudRagTraceDetail
        v-else-if="step.cloudCitations && step.cloudCitations.length > 0"
        :citations="step.cloudCitations"
      />
      <template v-else>
        <pre class="detail-pre mono-num">{{ formattedArgs }}</pre>
        <pre v-if="step.outputPreview" class="detail-pre mono-num">{{ step.outputPreview }}</pre>
      </template>
      <div v-if="step.error" class="detail-error">{{ step.error }}</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import {
  BookOpen,
  Brain,
  Camera,
  ChevronRight,
  ChevronsDownUp,
  Database,
  FileCode2,
  FilePenLine,
  FolderSearch,
  GitBranch,
  GitFork,
  Globe,
  MousePointerClick,
  Plug,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Zap,
} from 'lucide-vue-next'
import type { LocalToolStep } from '../../../../../electron/ipc/protocol'
import { isSshWorkspaceUri, parseSshWorkspaceUri } from '../../../../../electron/ipc/workspace-uri'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAppearanceStore } from '@/stores/appearance'
import { useSshStore } from '@/stores/ssh'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'
import CloudRagTraceDetail from './CloudRagTraceDetail.vue'
import type { LightboxImageItem } from './MessageImageGallery.vue'
import SubagentTraceDetail from './SubagentTraceDetail.vue'

const props = defineProps<{
  step: LocalToolStep
  sessionId?: string
}>()

const emit = defineEmits<{
  'open-diff': [relativePath: string]
  'preview-image': [item: LightboxImageItem]
}>()

const appearanceStore = useAppearanceStore()
const workspaceStore = useWorkspaceStore()
const agentStore = useAgentTaskStore()
const layoutStore = useWorkbenchLayoutStore()
const expanded = ref(
  appearanceStore.sessionDetailMode === 'detailed' ||
    Boolean(props.step.subagent) ||
    Boolean(props.step.cloudCitations?.length),
)
const bgKilledLocally = ref(false)
const browserClosedLocally = ref(false)
const browserVisibleLocal = ref(Boolean(props.step.browserWindowVisible))
const hydratedBrowserShotUrl = ref<string | null>(null)

const effectiveSessionId = computed(
  () => props.sessionId || agentStore.activeSessionId || 'default',
)

const showBrowserWindowControls = computed(
  () =>
    !browserClosedLocally.value &&
    props.step.browserSessionActive === true &&
    (props.step.name === 'browser_open' || props.step.name === 'browser_screenshot'),
)

const browserScreenshotSrc = computed(
  () => props.step.browserScreenshot?.previewDataUrl || hydratedBrowserShotUrl.value,
)

watch(
  () => props.step.browserWindowVisible,
  (val) => {
    if (typeof val === 'boolean') {
      browserVisibleLocal.value = val
    }
  },
)

watch(
  () => props.step.browserScreenshot?.attachmentFileName,
  (fileName) => {
    const shot = props.step.browserScreenshot
    if (!fileName || !shot || shot.previewDataUrl || !runtimeBridge.isElectronRuntimeAvailable()) {
      return
    }
    void runtimeBridge
      .invoke<{ dataUrl: string | null }>({
        type: 'session:read-attachment',
        sessionId: effectiveSessionId.value,
        attachmentFileName: fileName,
        mimeType: shot.mimeType,
      })
      .then((res) => {
        if (res?.dataUrl) {
          hydratedBrowserShotUrl.value = res.dataUrl
        }
      })
      .catch(() => undefined)
  },
  { immediate: true },
)

const handleToggleBrowserWindow = async () => {
  if (!runtimeBridge.isElectronRuntimeAvailable()) return
  const nextVisible = !browserVisibleLocal.value
  try {
    const res = await runtimeBridge.invoke<{ visible: boolean; active: boolean }>({
      type: 'browser:set-window-visible',
      sessionId: effectiveSessionId.value,
      visible: nextVisible,
    })
    if (!res.active) {
      browserClosedLocally.value = true
      message.info('当前会话的内置调试浏览器已关闭')
      return
    }
    browserVisibleLocal.value = res.visible
  } catch (err) {
    message.error(err instanceof Error ? err.message : '切换调试浏览器窗口状态失败')
  }
}

const handleCloseBrowserSession = async () => {
  if (!runtimeBridge.isElectronRuntimeAvailable()) return
  try {
    await runtimeBridge.invoke({
      type: 'browser:close-session',
      sessionId: effectiveSessionId.value,
    })
    browserClosedLocally.value = true
    browserVisibleLocal.value = false
    message.success('已关闭内置调试浏览器窗口')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '关闭调试浏览器失败')
  }
}

const handlePreviewBrowserScreenshot = () => {
  const shot = props.step.browserScreenshot
  const src = browserScreenshotSrc.value
  if (!shot || !src) return
  emit('preview-image', {
    id: `${props.step.id}-shot`,
    name: shot.name,
    src,
    width: shot.width,
    height: shot.height,
    sizeBytes: shot.sizeBytes,
  })
}

const showLiveTerminalTail = computed(
  () =>
    !expanded.value &&
    props.step.name === 'run_command' &&
    props.step.status === 'executing' &&
    Boolean(props.step.outputPreview?.trim()),
)

const liveTerminalTailText = computed(() => {
  const raw = props.step.outputPreview?.trim() || ''
  if (!raw) return ''
  return raw.split(/\r?\n/).slice(-6).join('\n')
})

const handleKillBackgroundTask = async () => {
  const taskId = props.step.backgroundTaskId
  if (!taskId || !runtimeBridge.isElectronRuntimeAvailable()) return
  try {
    await runtimeBridge.invoke({
      type: 'terminal:kill-background-task',
      taskId,
    })
    bgKilledLocally.value = true
    message.success(`已终止后台任务 ${taskId}`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '终止后台任务失败')
  }
}

watch(
  () => props.step.cloudCitations?.length ?? 0,
  (len) => {
    if (len > 0) expanded.value = true
  },
)

const displayTitle = computed(() => {
  if (props.step.subagent?.role) {
    return props.step.subagent.role
  }
  return props.step.title
})

const handleOpenSubagentWorktree = async (worktreePath: string, branch: string) => {
  if (isSshWorkspaceUri(worktreePath)) {
    const parsed = parseSshWorkspaceUri(worktreePath)
    const sshStore = useSshStore()
    if (parsed && !sshStore.isHostConnected(parsed.hostId)) {
      message.warning(`SSH 主机 ${sshStore.getHostLabel(parsed.hostId)} 未连接，请先重连后再审阅隔离分支`)
      layoutStore.openSshModal({ hostId: parsed.hostId, tab: 'browse' })
      return
    }
  }
  try {
    const parentRoot = workspaceStore.primaryProjectRoot || workspaceStore.workspaceRoot
    await workspaceStore.openWorkspace(worktreePath, {
      recordRecent: false,
      parentRepoRoot: parentRoot,
    })
    agentStore.activeWorktree = {
      worktreePath,
      parentWorkspaceRoot: parentRoot,
      branch,
      baseBranch: workspaceStore.gitBranches[0] || 'master',
      createdAt: Date.now(),
    }
    layoutStore.switchToSplit('editor')
    message.success(`已切入子代理隔离分支 ${branch} 审查变更`)
  } catch (err) {
    message.error(err instanceof Error ? err.message : '切入隔离 Worktree 失败')
  }
}

watch(
  () => appearanceStore.sessionDetailMode,
  (mode) => {
    expanded.value = mode === 'detailed'
  },
)

const originLabel = computed(() => {
  if (props.step.source === 'mcp' && props.step.serverName) return `${props.step.serverName} ·`
  if (props.step.source === 'hook') return 'hook ·'
  if (props.step.source === 'cloud') return 'cloud ·'
  if (props.step.subagent) {
    return props.step.subagent.mode === 'worker' ? 'worktree ·' : 'agent ·'
  }
  return ''
})

const originToneClass = computed(() => {
  if (props.step.source === 'hook' && props.step.status === 'rejected') return 'is-blocked'
  if (props.step.source === 'cloud' || props.step.subagent?.mode === 'worker') return 'is-accent'
  return ''
})

const stepIcon = computed(() => {
  if (props.step.source === 'hook' || props.step.name === 'lifecycle_hook') {
    return props.step.status === 'rejected' ? ShieldAlert : Zap
  }
  if (props.step.source === 'subagent' || props.step.name === 'delegate_subagent') {
    return GitFork
  }
  if (props.step.source === 'mcp' || props.step.name.startsWith('mcp__')) {
    return Plug
  }
  if (props.step.source === 'cloud') {
    if (
      props.step.name === 'recall_cloud_memory' ||
      props.step.name === 'save_coding_memory'
    ) {
      return Brain
    }
    return Database
  }
  switch (props.step.name) {
    case 'read_file':
      return FileCode2
    case 'edit_file':
    case 'write_file':
      return FilePenLine
    case 'grep_search':
    case 'list_dir':
    case 'find_references':
      return FolderSearch
    case 'file_outline':
      return FileCode2
    case 'git_inspect':
      return GitBranch
    case 'run_command':
    case 'manage_task':
      return Terminal
    case 'browser_open':
    case 'browser_snapshot':
    case 'browser_console_network':
      return Globe
    case 'browser_act':
      return MousePointerClick
    case 'browser_screenshot':
      return Camera
    case 'diagnostics_gate':
      return ShieldCheck
    case 'load_skill':
      return BookOpen
    case 'discover_mcp_tools':
      return Plug
    case 'context_auto_compact':
      return ChevronsDownUp
    default:
      return Terminal
  }
})

const statusHint = computed(() => {
  switch (props.step.status) {
    case 'calling':
      return '准备中'
    case 'pending_approval':
      return '待审批'
    case 'executing':
      return '执行中'
    case 'rejected':
      return '已拦截'
    case 'error':
      return '失败'
    default:
      return ''
  }
})

const displaySummary = computed(() => {
  const raw = props.step.summary || ''
  if (!raw) return ''
  return raw.replace(
    /([A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+){2,})/g,
    (matched) => {
      const parts = matched.split('/')
      return parts.length > 2 ? `…/${parts.slice(-2).join('/')}` : matched
    },
  )
})

const formattedArgs = computed(() => {
  try {
    return JSON.stringify(props.step.args, null, 2)
  } catch {
    return String(props.step.args)
  }
})
</script>

<style scoped>
.tool-trace {
  display: flex;
  flex-direction: column;
  width: 100%;
  min-width: 0;
  max-width: 100%;
}

.trace-row {
  min-height: 25px;
  padding: 2px 6px;
  margin: 0;
  border-radius: var(--erj-radius-sm);
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  cursor: pointer;
  transition: background-color 0.11s var(--erj-ease-fast);
}

.trace-row:hover {
  background: var(--erj-surface-subtle);
}

.trace-icon {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.st-pending_approval .trace-icon {
  color: var(--erj-amber);
}

.st-error .trace-icon,
.st-rejected .trace-icon {
  color: var(--erj-coral);
}

.trace-title {
  flex: 0 1 auto;
  min-width: 52px;
  font-size: var(--erj-font-size-sm, 13px);
  font-weight: 500;
  color: var(--erj-ink-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.trace-live-dot {
  margin: 0 3.5px;
}

.trace-origin {
  font-size: 11.5px;
  color: var(--erj-ink-subtle);
  white-space: nowrap;
  flex-shrink: 0;
}

.trace-origin.is-accent {
  color: var(--erj-link-ink);
}

.trace-origin.is-blocked {
  color: var(--erj-coral);
  font-weight: 600;
}

.trace-summary {
  flex: 1 1 56px;
  min-width: 0;
  max-width: 100%;
  font-size: var(--erj-font-size-sm, 13px);
  color: var(--erj-ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.trace-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.diff-text-link {
  border: none;
  background: transparent;
  padding: 0;
  color: var(--erj-accent);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
}

.diff-text-link:hover {
  text-decoration: underline;
}

.bg-kill-btn {
  border: 1px solid var(--erj-border-default);
  background: var(--erj-coral-soft);
  color: var(--erj-coral);
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
}

.bg-kill-btn:hover {
  border-color: var(--erj-coral);
}

.browser-act-btn {
  border: 1px solid var(--erj-border-default);
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-secondary);
  padding: 0 5px;
  border-radius: 4px;
  font-size: 10.5px;
  font-weight: 500;
  cursor: pointer;
}

.browser-act-btn:hover {
  border-color: var(--erj-accent);
  color: var(--erj-accent);
}

.redacted-badge {
  border: 1px solid var(--erj-border-subtle);
  background: var(--erj-surface-subtle);
  color: var(--erj-mint, #059669);
  padding: 0 5px;
  border-radius: 4px;
  font-size: 10.5px;
  font-weight: 500;
  white-space: nowrap;
}

.browser-shot-strip {
  margin: 4px 0 4px 18px;
  display: flex;
  align-items: center;
}

.browser-shot-thumb-btn {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  padding: 4px;
  max-width: 320px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-well);
  cursor: zoom-in;
  transition: border-color 0.14s ease, transform 0.14s ease;
}

.browser-shot-thumb-btn:hover {
  border-color: var(--erj-accent);
}

.browser-shot-thumb {
  display: block;
  max-width: 310px;
  max-height: 152px;
  width: auto;
  height: auto;
  border-radius: 3px;
  object-fit: contain;
  background: #ffffff;
}

.browser-shot-meta {
  max-width: 310px;
  font-size: 11px;
  color: var(--erj-ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.browser-shot-placeholder {
  font-size: 11.5px;
  color: var(--erj-ink-subtle);
}

.live-terminal-tail {
  margin: 3px 0 4px 18px;
  padding: 6px 9px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-well);
  color: var(--erj-ink-muted);
  font-size: 11.5px;
  line-height: 1.48;
  max-height: 116px;
  overflow: hidden;
  white-space: pre-wrap;
  word-break: break-all;
}

.trace-ms {
  font-size: 12px;
  color: var(--erj-ink-subtle);
}

.trace-state {
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.trace-state.state-pending_approval {
  color: var(--erj-amber);
}

.trace-state.state-error,
.trace-state.state-rejected {
  color: var(--erj-coral);
}

.chevron {
  color: var(--erj-ink-subtle);
  transition: transform 0.15s ease;
}

.chevron.rotated {
  transform: rotate(90deg);
}

.trace-detail {
  margin: 4px 0 6px 6px;
  padding: 4px 0 4px 12px;
  border-left: 1px solid var(--erj-border);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.detail-pre {
  margin: 0;
  padding: 8px 10px;
  border-radius: var(--erj-radius-sm);
  background: var(--erj-bg-well);
  border: 1px solid var(--erj-border-subtle);
  font-size: calc(var(--erj-code-font-size, 14px) - 1.5px);
  color: var(--erj-ink-muted);
  max-height: 160px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: normal;
  overflow-wrap: anywhere;
}

.detail-error {
  font-size: 11.5px;
  color: var(--erj-coral);
}

@container msg-list (max-width: 330px) {
  .trace-row {
    gap: 5px;
  }

  .trace-ms {
    display: none;
  }
}
</style>
