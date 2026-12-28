import { finishActiveReasoningSegments } from '../../../electron/ipc/agent-segments'
import type {
  ExecutionPermissionMode,
  LocalAgentMessage,
  LocalSessionSummary,
  LocalToolStep,
  SandboxExecutionMode,
  SessionWorktreeBinding,
} from '../../../electron/ipc/protocol'
import {
  extractWorkspaceDisplayInfo,
  normalizeWorkspaceKey,
} from '../../../electron/ipc/workspace-uri'

export type SessionRunStatus =
  | 'idle'
  | 'running'
  | 'awaiting_approval'
  | 'stopped'
  | 'max_steps_reached'

export interface SessionPendingApproval {
  sessionId: string
  messageId: string
  step: LocalToolStep
}

/**
 * 单个会话的并发运行时状态桶（支持后台流式持续推进与自由秒切）
 */
export interface SessionRuntimeBucket {
  sessionId: string
  messages: LocalAgentMessage[]
  runStatus: SessionRunStatus
  currentStepIndex: number
  pendingApproval: SessionPendingApproval | null
  lastError: string
  unreadCompleted: boolean
  worktree: SessionWorktreeBinding | null
  workspaceRoot: string
  /** 是否显式处于「不关联项目」独立自由会话模式 */
  standalone: boolean
  titleHint: string
  startedAt: number
}

/**
 * 跨会话并发看板条目
 */
export interface ConcurrentSessionMissionItem {
  sessionId: string
  title: string
  workspaceRoot: string
  branch?: string
  status: SessionRunStatus
  currentStepIndex: number
  hasPendingApproval: boolean
  pendingToolTitle?: string
  unreadCompleted: boolean
  isActive: boolean
}

export interface ProjectSessionGroup {
  projectName: string
  workspaceRoot: string
  sessions: LocalSessionSummary[]
}

export interface ActiveTaskStepsSummary {
  completed: number
  total: number
  percent: number
  items: LocalToolStep[]
}

export interface LatestCommandVerification {
  command: string
  status: LocalToolStep['status']
  durationMs?: number
  outputPreview?: string
  error?: string
}

/**
 * 上下文窗口各组成部分的 Token 占用分解
 */
export interface ContextWindowBreakdown {
  instructionsTokens: number
  conversationTokens: number
  totalUsedTokens: number
  freeTokens: number
  maxTokens: number
  percent: number
  /** 指标来源：measured 表示基于最新单步上游实测 promptTokens，estimated 表示本地估算 */
  source: 'measured' | 'estimated'
  /** 最新单步命中 Prefix Prompt Cache 的 Token 数 */
  cachedPromptTokens: number
  /** 前缀缓存命中率（0-100 整数百分比） */
  cacheHitRate: number
}

export const PERMISSION_POLICY_STORAGE_KEY = 'erj_code_permission_policy_v1'

export interface PersistedPermissionPolicy {
  permissionMode: ExecutionPermissionMode
  requireEditApproval: boolean
  trustReadonlyCommands: boolean
  secretRedactionEnabled: boolean
  sandboxMode: SandboxExecutionMode
  sandboxAllowNetwork: boolean
  sandboxDockerImage: string
}

export function normalizeWorkspacePathKey(raw: string): string {
  return normalizeWorkspaceKey(raw, { caseInsensitiveLocal: true })
}

export function createEmptyBucket(
  sessionId: string,
  options?: { standalone?: boolean },
): SessionRuntimeBucket {
  return {
    sessionId,
    messages: [],
    runStatus: 'idle',
    currentStepIndex: 0,
    pendingApproval: null,
    lastError: '',
    unreadCompleted: false,
    worktree: null,
    workspaceRoot: '',
    standalone: Boolean(options?.standalone),
    titleHint: '',
    startedAt: 0,
  }
}

export function extractProjectName(workspaceRoot: string): string {
  return extractWorkspaceDisplayInfo(workspaceRoot).name || '未命名工作区'
}

export function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

export function loadPermissionPolicy(): PersistedPermissionPolicy {
  const defaults: PersistedPermissionPolicy = {
    permissionMode: 'balanced',
    requireEditApproval: false,
    trustReadonlyCommands: false,
    secretRedactionEnabled: true,
    sandboxMode: 'off',
    sandboxAllowNetwork: true,
    sandboxDockerImage: 'node:22-alpine',
  }
  try {
    const raw = localStorage.getItem(PERMISSION_POLICY_STORAGE_KEY)
    if (!raw) return defaults
    const parsed = JSON.parse(raw) as Partial<PersistedPermissionPolicy>
    const mode: ExecutionPermissionMode =
      parsed.permissionMode === 'strict' ||
      parsed.permissionMode === 'balanced' ||
      parsed.permissionMode === 'turbo'
        ? parsed.permissionMode
        : 'balanced'
    const sandboxMode: SandboxExecutionMode =
      parsed.sandboxMode === 'workspace-write' || parsed.sandboxMode === 'docker'
        ? parsed.sandboxMode
        : 'off'
    return {
      permissionMode: mode,
      requireEditApproval: Boolean(parsed.requireEditApproval),
      trustReadonlyCommands: Boolean(parsed.trustReadonlyCommands),
      secretRedactionEnabled: parsed.secretRedactionEnabled !== false,
      sandboxMode,
      sandboxAllowNetwork: parsed.sandboxAllowNetwork !== false,
      sandboxDockerImage:
        typeof parsed.sandboxDockerImage === 'string' && parsed.sandboxDockerImage.trim()
          ? parsed.sandboxDockerImage.trim()
          : 'node:22-alpine',
    }
  } catch {
    return defaults
  }
}

/**
 * 将已在 Runtime 中断或失活的会话运行桶与未收尾流式气泡收敛至可重试终态
 */
export function reconcileInterruptedBucket(
  bucket: SessionRuntimeBucket,
  reason: string,
): boolean {
  let changed = false
  if (bucket.runStatus === 'running' || bucket.runStatus === 'awaiting_approval') {
    bucket.runStatus = 'idle'
    bucket.pendingApproval = null
    bucket.lastError = reason
    changed = true
  } else if (bucket.pendingApproval) {
    bucket.pendingApproval = null
    changed = true
  }

  for (const msg of bucket.messages) {
    if (msg.status === 'streaming') {
      msg.status = 'error'
      msg.error = msg.error || reason
      changed = true
    }
    if (msg.reasoningStatus === 'thinking') {
      msg.reasoningStatus = 'stopped'
      changed = true
    }
    if (msg.segments?.length) {
      const nextSegs = finishActiveReasoningSegments(msg.segments, 'stopped')
      if (nextSegs !== msg.segments) {
        msg.segments = nextSegs
        changed = true
      }
    }
    if (
      msg.toolSteps?.some(
        (s) =>
          s.status === 'calling' ||
          s.status === 'executing' ||
          s.status === 'pending_approval',
      )
    ) {
      msg.toolSteps = msg.toolSteps.map((s) =>
        s.status === 'calling' || s.status === 'executing' || s.status === 'pending_approval'
          ? { ...s, status: 'error', error: s.error || reason }
          : s,
      )
      changed = true
    }
  }
  return changed
}
