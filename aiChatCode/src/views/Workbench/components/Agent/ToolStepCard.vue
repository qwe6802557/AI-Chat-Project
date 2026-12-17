<template>
  <div class="tool-trace" :class="`st-${step.status}`">
    <div class="trace-row" @click="expanded = !expanded">
      <component :is="stepIcon" :size="14.5" :stroke-width="1.6" class="trace-icon" />
      <span v-if="step.source === 'mcp' && step.serverName" class="mcp-origin mono-num">
        {{ step.serverName }}
      </span>
      <span
        v-else-if="step.source === 'hook'"
        :class="['mcp-origin', 'mono-num', { 'is-hook-blocked': step.status === 'rejected' }]"
      >
        Hook
      </span>
      <span
        v-else-if="step.source === 'cloud'"
        class="mcp-origin is-cloud mono-num"
      >
        云端
      </span>
      <span
        v-else-if="step.subagent"
        :class="['mcp-origin', 'mono-num', { 'is-worker': step.subagent.mode === 'worker' }]"
      >
        {{ step.subagent.mode === 'worker' ? '隔离写' : '子代理' }}
      </span>
      <span class="trace-title">{{ displayTitle }}</span>
      <span v-if="displaySummary" class="trace-summary mono-num" :title="step.summary">
        {{ displaySummary }}
      </span>

      <span class="trace-right">
        <button
          v-if="step.changedFilePath"
          type="button"
          class="diff-text-link"
          @click.stop="emit('open-diff', step.changedFilePath)"
        >
          查看 Diff
        </button>
        <span v-if="step.durationMs !== undefined" class="trace-ms mono-num">
          {{ step.durationMs }}ms
        </span>
        <span v-else-if="statusHint" :class="['trace-state', `state-${step.status}`]">
          {{ statusHint }}
        </span>
        <ChevronRight :size="13.5" :stroke-width="1.6" :class="['chevron', { rotated: expanded }]" />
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
  Bot,
  ChevronRight,
  Database,
  FileCode2,
  FilePenLine,
  FolderSearch,
  GitBranch,
  Plug,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wrench,
  Zap,
} from 'lucide-vue-next'
import type { LocalToolStep } from '../../../../../electron/ipc/protocol'
import { isSshWorkspaceUri, parseSshWorkspaceUri } from '../../../../../electron/ipc/workspace-uri'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAppearanceStore } from '@/stores/appearance'
import { useSshStore } from '@/stores/ssh'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'
import CloudRagTraceDetail from './CloudRagTraceDetail.vue'
import SubagentTraceDetail from './SubagentTraceDetail.vue'

const props = defineProps<{
  step: LocalToolStep
}>()

const emit = defineEmits<{
  'open-diff': [relativePath: string]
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

const stepIcon = computed(() => {
  if (props.step.source === 'hook' || props.step.name === 'lifecycle_hook') {
    return props.step.status === 'rejected' ? ShieldAlert : Zap
  }
  if (props.step.source === 'subagent' || props.step.name === 'delegate_subagent') {
    return Bot
  }
  if (props.step.source === 'mcp' || props.step.name.startsWith('mcp__')) {
    return Plug
  }
  if (props.step.source === 'cloud') {
    if (
      props.step.name === 'recall_cloud_memory' ||
      props.step.name === 'save_coding_memory'
    ) {
      return Sparkles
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
      return FolderSearch
    case 'git_inspect':
      return GitBranch
    case 'run_command':
      return Terminal
    case 'diagnostics_gate':
      return ShieldCheck
    case 'load_skill':
      return BookOpen
    default:
      return Wrench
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
  max-width: 100%;
}

.trace-row {
  min-height: 24px;
  padding: 2px 5px;
  margin: 0 -5px;
  border-radius: 6px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  width: fit-content;
  max-width: 100%;
  cursor: pointer;
  transition: background-color 0.13s ease;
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
  font-size: var(--erj-font-size-sm, 13px);
  font-weight: 500;
  color: var(--erj-ink-secondary);
  white-space: nowrap;
}

.mcp-origin {
  font-size: 11.5px;
  padding: 0 5px;
  border-radius: 4px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-muted);
  white-space: nowrap;
  flex-shrink: 0;
}

.mcp-origin.is-cloud {
  background: var(--erj-accent-soft);
  color: var(--erj-accent);
}

.mcp-origin.is-worker {
  color: var(--erj-accent);
}

.mcp-origin.is-hook-blocked {
  background: var(--erj-coral-soft, rgba(244, 63, 94, 0.12));
  color: var(--erj-coral);
  font-weight: 600;
}

.trace-summary {
  min-width: 0;
  max-width: 380px;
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
  padding: 7px 10px;
  border-radius: 7px;
  background: var(--erj-surface-code);
  border: 1px solid var(--erj-border-hairline);
  font-size: calc(var(--erj-code-font-size, 14px) - 1.5px);
  color: var(--erj-ink-muted);
  max-height: 150px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: normal;
  overflow-wrap: anywhere;
}

.detail-error {
  font-size: 11.5px;
  color: var(--erj-coral);
}
</style>
