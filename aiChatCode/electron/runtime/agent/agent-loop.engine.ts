import { execFile } from 'node:child_process'
import crypto from 'node:crypto'
import fsp from 'node:fs/promises'
import path from 'node:path'
import type {
  CodeCompletionMessage,
  CodeCompletionUsage,
  CodeMessageContentPart,
} from '@erj/shared'
import {
  appendAnswerToSegments,
  appendReasoningToSegments,
  finishActiveReasoningSegments,
  registerToolStepInSegments,
  stripPlanBlockFromSegments,
} from '../../ipc/agent-segments'
import type {
  ActiveAgentRunSnapshot,
  AgentExecutionMode,
  CloudRagCitationItem,
  ContextMentionPayload,
  ExecutionPermissionMode,
  FileDiffRecord,
  LocalAgentMessage,
  LocalFileAttachmentInput,
  LocalFileAttachmentMeta,
  LocalGeneratedArtifact,
  LocalImageAttachmentInput,
  LocalImageAttachmentMeta,
  LocalSessionDetail,
  LocalToolStep,
  McpResourceContentResult,
  ProposedExecutionPlan,
  RuntimeEvent,
  SessionWorktreeBinding,
} from '../../ipc/protocol'
import type { CheckpointService } from '../checkpoint/checkpoint.service'
import type { CloudSyncClient } from '../cloud/cloud-sync.client'
import { buildSanitizedMemoryDigestMessages } from '../cloud/coding-memory.sanitizer'
import type { PluginPrefsStore } from '../cloud/plugin-prefs.store'
import type { WorkspaceCloudPrefsStore } from '../cloud/workspace-cloud-prefs.store'
import { matchSilentCloudToolNames } from '../tools/silent-cloud-tools'
import { resolveAnonymousWorkspaceKey } from '../cloud/workspace-scope.util'
import { normalizePathKey } from '../git/git-exec'
import type { TelemetryEventRecord } from '../../ipc/protocol'
import type {
  HookRunnerService,
  HookSingleExecutionOutcome,
} from '../hooks/hook-runner.service'
import type { ILlmProvider } from '../llm/provider.interface'
import type { SessionStoreService } from '../persistence/session-store.service'
import { normalizePosixPath } from '../rules/glob-matcher'
import type { RuleRegistryService } from '../rules/rule-registry.service'
import {
  PermissionPolicyEngine,
  type PolicyOptions,
} from '../security/permission-policy'
import type { WorkspaceGuard } from '../security/workspace-guard'
import type { SkillRegistryService } from '../skills/skill-registry.service'
import type { RemoteWorkspaceDelegate } from '../ssh/remote-workspace.adapter'
import type { TerminalManagerService } from '../terminal/terminal-manager.service'
import type { HookBatchOutcome, HookRunContext } from '../hooks/hook-runner.service'
import {
  extractWorkspaceDisplayInfo,
  isSshWorkspaceUri,
  parseSshWorkspaceUri,
} from '../../ipc/workspace-uri'
import {
  DocumentParserService,
  isStructuredDocumentPath,
} from '../files/document-parser.service'
import type { ILocalFileAttachmentService } from '../tools/tool.interface'
import type { ToolRegistryService } from '../tools/tool-registry.service'
import { compactConversationMessages } from './context-compactor'
import { DiagnosticsGateService } from './diagnostics-gate.service'
import { runTrackedStreamCompletion } from './llm-telemetry'
import { extractProposedPlan } from './plan-extractor'
import type { SubagentRunnerService } from './subagent-runner.service'
import { buildCodingSystemPrompt } from './system-prompt.builder'

const DEFAULT_MAX_STEPS = 20
const MAX_IDENTICAL_ERROR_RETRIES = 3
const MAX_SELF_HEAL_ATTEMPTS = 2
const MAX_PARALLEL_SUBAGENTS = 3
/** 多轮对话最多保留真实图像块的含图用户轮数（当前轮 + 最近 1 个历史轮） */
const MAX_RETAINED_VISION_TURNS = 2
/** 多轮汇总携带给 LLM 的图像 Data URI 字符总预算，避免触发网关 5MB 请求体限制 */
const MAX_VISION_PAYLOAD_CHARS = 3.6 * 1024 * 1024
/** 会话结束后触发脱敏工程记忆异步提取的空闲防抖延迟（3 分钟） */
const CLOUD_MEMORY_IDLE_EXTRACT_MS = 180_000

interface PendingApprovalEntry {
  resolve: (decision: {
    decision: 'approved' | 'rejected'
    trustReadonlyCommands?: boolean
    trustMcpServerId?: string
  }) => void
  sessionId: string
}

interface ActiveRunState {
  sessionId: string
  turnId: string
  workspaceRoot: string
  executionWorkspaceRoot: string
  mode: AgentExecutionMode
  currentStep: number
  startedAt: number
  hasPendingApproval: boolean
  abortController: AbortController
  steerQueue: string[]
  policyOptions: PolicyOptions
}

export interface AgentRunParams {
  sessionId: string
  sessionWorkspaceRoot?: string
  worktree?: SessionWorktreeBinding
  prompt: string
  modelId: string
  mode: AgentExecutionMode
  provider: ILlmProvider
  workspaceGuard?: WorkspaceGuard
  remoteWorkspace?: RemoteWorkspaceDelegate
  mentionedFiles?: string[]
  contextMentions?: ContextMentionPayload[]
  images?: LocalImageAttachmentInput[]
  files?: LocalFileAttachmentInput[]
  activatedSkills?: string[]
  manualRuleIds?: string[]
  activeEditorPath?: string
  approvedPlan?: ProposedExecutionPlan
  enablePostEditDiagnostics?: boolean
  permissionMode?: ExecutionPermissionMode
  requireEditApproval?: boolean
  trustReadonlyCommands?: boolean
  maxSteps?: number
  accountScope?: string
  /** 可选单步 LLM 遥测采集回调（内部异常被隔离，不影响主执行流） */
  onTelemetryEvent?: (record: TelemetryEventRecord) => void
}

/**
 * 本地多步编码 ReAct 引擎
 * - 负责多轮 LLM 推理、本地工具调度、三级权限审批挂起、写后静态诊断自愈与防死循环熔断
 */
const MAX_HISTORY_TRAJECTORY_STEPS = 16

function compactSingleLine(raw: string, maxLen: number): string {
  const collapsed = raw.replace(/\s+/g, ' ').trim()
  return collapsed.length > maxLen ? `${collapsed.slice(0, maxLen)}...` : collapsed
}

function pickStepArgHint(args: Record<string, unknown> | undefined): string {
  if (!args) return ''
  for (const key of ['path', 'pattern', 'command', 'query', 'action', 'role', 'skill', 'name']) {
    const val = args[key]
    if (typeof val === 'string' && val.trim()) {
      return compactSingleLine(val, 72)
    }
  }
  return ''
}

/**
 * 将历史轮次工具调用压缩为轻量轨迹摘要，保持多轮连续性与 Prefix 缓存效率
 */
export function formatHistoricalToolTrajectory(steps: LocalToolStep[] | undefined): string {
  if (!steps || steps.length === 0) return ''
  const meaningful = steps.filter(
    (s) => s.name !== 'lifecycle_hook' || s.status === 'rejected' || s.status === 'error',
  )
  if (meaningful.length === 0) return ''

  const omittedCount = Math.max(0, meaningful.length - MAX_HISTORY_TRAJECTORY_STEPS)
  const retained = omittedCount > 0 ? meaningful.slice(-MAX_HISTORY_TRAJECTORY_STEPS) : meaningful

  const lines = retained.map((step) => {
    const argHint = pickStepArgHint(step.args)
    const callExpr = argHint ? `${step.name}(${argHint})` : `${step.name}()`
    const statusLabel = step.status === 'success' ? 'ok' : step.status
    const detail = step.changedFilePath
      ? `${step.changedFilePath} (+${step.additions ?? 0}/-${step.deletions ?? 0})`
      : compactSingleLine(step.error || step.summary || step.outputPreview || '', 96)
    return detail ? `- ${callExpr} -> ${statusLabel}: ${detail}` : `- ${callExpr} -> ${statusLabel}`
  })

  if (omittedCount > 0) {
    lines.unshift(`- ... 省略前 ${omittedCount} 步工具调用`)
  }
  return `[历史已执行工具轨迹]\n${lines.join('\n')}`
}

export class AgentLoopEngine {
  private readonly activeRuns = new Map<string, ActiveRunState>()
  private readonly activeWriteRoots = new Map<string, string>()
  private readonly pendingApprovals = new Map<string, PendingApprovalEntry>()
  private readonly memoryExtractTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly permissionPolicy = new PermissionPolicyEngine()
  private readonly diagnosticsGate: DiagnosticsGateService
  private readonly documentParser: DocumentParserService

  constructor(
    private readonly toolRegistry: ToolRegistryService,
    private readonly checkpointService: CheckpointService,
    private readonly terminalManager: TerminalManagerService,
    private readonly sessionStore: SessionStoreService,
    private readonly emitEvent: (event: RuntimeEvent) => void,
    diagnosticsGate?: DiagnosticsGateService,
    private readonly skillRegistry?: SkillRegistryService,
    private readonly getConnectedMcpServers?: () => Array<{
      name: string
      toolCount: number
    }>,
    private readonly readMcpResource?: (
      serverId: string,
      uri: string,
    ) => Promise<McpResourceContentResult>,
    private readonly subagentRunner?: SubagentRunnerService,
    private readonly ruleRegistry?: RuleRegistryService,
    private readonly hookRunner?: HookRunnerService,
    private readonly cloudSyncClient?: CloudSyncClient,
    private readonly workspacePrefsStore?: WorkspaceCloudPrefsStore,
    private readonly pluginPrefsStore?: PluginPrefsStore,
    documentParser?: DocumentParserService,
  ) {
    this.diagnosticsGate = diagnosticsGate ?? new DiagnosticsGateService()
    this.documentParser = documentParser ?? new DocumentParserService()
  }

  disposeCloudTimers(): void {
    for (const timer of this.memoryExtractTimers.values()) {
      clearTimeout(timer)
    }
    this.memoryExtractTimers.clear()
  }

  isRunning(sessionId: string): boolean {
    return this.activeRuns.has(sessionId)
  }

  /**
   * 前置校验会话与目录并发写锁（允许同目录只读并发，拦截同目录多写任务竞态覆盖）
   */
  assertCanStartRun(
    sessionId: string,
    executionWorkspaceRoot: string,
    mode: AgentExecutionMode,
  ): void {
    if (this.activeRuns.has(sessionId)) {
      throw new Error('该任务会话已有运行中的 Agent，请等待完成或先停止')
    }
    if (mode === 'agent' && executionWorkspaceRoot.trim()) {
      const rootKey = normalizePathKey(executionWorkspaceRoot)
      const ownerSessionId = this.activeWriteRoots.get(rootKey)
      if (ownerSessionId && ownerSessionId !== sessionId) {
        throw new Error(
          isSshWorkspaceUri(executionWorkspaceRoot)
            ? '当前 SSH 远程工作目录已有运行中的写入会话，请等待完成或切换至其他远程目录'
            : '当前工作目录已有运行中的写入会话。为避免并发写文件冲突，请切换或新建 Worktree 隔离目录后再并行开发',
        )
      }
    }
  }

  /**
   * 导出当前所有活跃运行中会话的快照列表
   */
  listActiveRuns(): ActiveAgentRunSnapshot[] {
    return Array.from(this.activeRuns.values()).map((run) => ({
      sessionId: run.sessionId,
      workspaceRoot: run.workspaceRoot,
      executionWorkspaceRoot: run.executionWorkspaceRoot,
      mode: run.mode,
      status: run.hasPendingApproval ? 'awaiting_approval' : 'running',
      currentStep: run.currentStep,
      startedAt: run.startedAt,
      hasPendingApproval: run.hasPendingApproval,
    }))
  }

  /**
   * 统计指定 SSH 主机上当前运行中的会话数量
   */
  countActiveRunsForSshHost(hostId: string): number {
    const targetLower = hostId.toLowerCase()
    let count = 0
    for (const run of this.activeRuns.values()) {
      if (!isSshWorkspaceUri(run.executionWorkspaceRoot)) continue
      try {
        const parsed = parseSshWorkspaceUri(run.executionWorkspaceRoot)
        if (parsed && parsed.hostId.toLowerCase() === targetLower) count += 1
      } catch {
        // 忽略非法 URI
      }
    }
    return count
  }

  /**
   * 当 SSH 主机断连时，立即中止归属该主机的全部运行中会话并拒绝待审批挂起
   */
  stopRunsForSshHost(hostId: string): number {
    const targetLower = hostId.toLowerCase()
    const matchedSessionIds: string[] = []
    for (const run of this.activeRuns.values()) {
      if (!isSshWorkspaceUri(run.executionWorkspaceRoot)) continue
      try {
        const parsed = parseSshWorkspaceUri(run.executionWorkspaceRoot)
        if (parsed && parsed.hostId.toLowerCase() === targetLower) {
          matchedSessionIds.push(run.sessionId)
        }
      } catch {
        // 忽略非法 URI
      }
    }
    for (const sid of matchedSessionIds) {
      this.stopRun(sid)
    }
    return matchedSessionIds.length
  }

  /**
   * 显式中止指定会话正在运行的编码任务
   */
  stopRun(sessionId: string): boolean {
    const run = this.activeRuns.get(sessionId)
    if (!run) return false
    run.abortController.abort()
    for (const [approvalId, pending] of this.pendingApprovals.entries()) {
      if (pending.sessionId === sessionId) {
        pending.resolve({ decision: 'rejected' })
        this.pendingApprovals.delete(approvalId)
      }
    }
    return true
  }

  /**
   * 在多步执行期间注入即时干预指导（下一检查点生效）
   */
  steerRun(sessionId: string, message: string): boolean {
    const run = this.activeRuns.get(sessionId)
    if (!run || !message.trim()) return false
    run.steerQueue.push(message.trim())
    return true
  }

  /**
   * 响应来自前端渲染进程的 HITL 工具审批裁决
   */
  decideApproval(
    approvalId: string,
    decision: 'approved' | 'rejected',
    trustReadonlyCommands?: boolean,
    trustMcpServerId?: string,
  ): boolean {
    const pending = this.pendingApprovals.get(approvalId)
    if (!pending) return false
    this.pendingApprovals.delete(approvalId)
    pending.resolve({ decision, trustReadonlyCommands, trustMcpServerId })
    return true
  }

  /**
   * 执行单次用户指令对应的完整 ReAct 闭环（外层兜底保证初始化阶段异常也会释放会话锁并通知前端）
   */
  async executeRun(params: AgentRunParams): Promise<void> {
    const executionRoot = params.remoteWorkspace?.workspaceUri || params.workspaceGuard?.getRoot() || ''
    const writeRootKey = executionRoot ? normalizePathKey(executionRoot) : ''
    try {
      await this.executeRunInternal(params)
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err)
      this.activeRuns.delete(params.sessionId)
      if (writeRootKey && this.activeWriteRoots.get(writeRootKey) === params.sessionId) {
        this.activeWriteRoots.delete(writeRootKey)
      }
      console.warn(`[AgentLoop] 运行初始化异常已释放会话锁 (${params.sessionId}): ${errorMsg}`)
      this.emitEvent({
        kind: 'event',
        type: 'agent:run-finished',
        sessionId: params.sessionId,
        messageId: '',
        status: 'error',
        error: errorMsg,
        usage: null,
      })
    }
  }

  private async executeRunInternal(params: AgentRunParams): Promise<void> {
    const { sessionId, workspaceGuard, remoteWorkspace, mode } = params
    const hasWorkspace = Boolean(workspaceGuard || remoteWorkspace)
    const executionRoot = remoteWorkspace?.workspaceUri || workspaceGuard?.getRoot() || ''
    const runHooks = (ctx: HookRunContext): Promise<HookBatchOutcome | null> => {
      if (remoteWorkspace) return remoteWorkspace.runLifecycleHooks(ctx)
      if (this.hookRunner) return this.hookRunner.runLifecycleEvent(ctx)
      return Promise.resolve(null)
    }
    const sessionStorageRoot = hasWorkspace
      ? params.sessionWorkspaceRoot?.trim() || executionRoot
      : ''
    const writeRootKey = executionRoot ? normalizePathKey(executionRoot) : ''

    this.assertCanStartRun(sessionId, executionRoot, mode)

    const turnId = `turn_${crypto.randomUUID().slice(0, 12)}`
    const runUuidCompact = crypto.randomUUID().replace(/-/g, '').slice(0, 24)
    const abortController = new AbortController()
    const runState: ActiveRunState = {
      sessionId,
      turnId,
      workspaceRoot: sessionStorageRoot,
      executionWorkspaceRoot: executionRoot,
      mode,
      currentStep: 0,
      startedAt: Date.now(),
      hasPendingApproval: false,
      abortController,
      steerQueue: [],
      policyOptions: {
        permissionMode: params.permissionMode,
        requireEditApproval: params.requireEditApproval,
        trustReadonlyCommands: params.trustReadonlyCommands,
        trustedMcpServerIds: [],
      },
    }
    this.activeRuns.set(sessionId, runState)
    if (mode === 'agent' && writeRootKey) {
      this.activeWriteRoots.set(writeRootKey, sessionId)
    }

    const pendingTimer = this.memoryExtractTimers.get(sessionId)
    if (pendingTimer) {
      clearTimeout(pendingTimer)
      this.memoryExtractTimers.delete(sessionId)
    }

    const existingSession = await this.sessionStore.loadSession(
      sessionStorageRoot,
      sessionId,
    )
    const historyMessages: LocalAgentMessage[] = existingSession?.messages
      ? [...existingSession.messages]
      : []

    const hasCloudAuth = Boolean(this.cloudSyncClient?.hasCredentials())
    const cloudPrefs = this.workspacePrefsStore
      ? await this.workspacePrefsStore.getPrefs(sessionStorageRoot || '')
      : undefined
    const pluginPrefs = this.pluginPrefsStore
      ? await this.pluginPrefsStore.getPrefs()
      : undefined
    const activeSilentToolNames = hasCloudAuth
      ? matchSilentCloudToolNames(params.prompt)
      : []
    const workspaceKey = hasCloudAuth
      ? await resolveAnonymousWorkspaceKey({
          workspaceRoot: sessionStorageRoot || executionRoot,
          standalone: !hasWorkspace,
        })
      : undefined

    const mentionedBlock =
      hasWorkspace && params.mentionedFiles && params.mentionedFiles.length > 0
        ? `\n\n[用户引用的工作区文件]: ${params.mentionedFiles.join(', ')}`
        : ''
    const mentionResolution = await this.buildContextMentionsBlock(
      workspaceGuard,
      remoteWorkspace,
      params.contextMentions,
      params.prompt,
      abortController.signal,
    )
    const richContextBlock = mentionResolution.textBlock
    const activatedSkillBlock = await this.buildActivatedSkillsBlock(
      params.prompt,
      params.activatedSkills,
      !hasWorkspace,
    )

    // 仅在会话首轮温和注入云端长期记忆（保护多轮工具调用间的 System Prompt Prefix 缓存）
    let cloudMemoryContextBlock = ''
    if (
      historyMessages.length === 0 &&
      hasCloudAuth &&
      cloudPrefs?.memoryAutoRecall !== false &&
      this.cloudSyncClient
    ) {
      try {
        const recallRes = await this.cloudSyncClient.recallCodeMemories(
          {
            query: params.prompt.trim().slice(0, 300),
            workspaceKey: workspaceKey === 'standalone' ? undefined : workspaceKey,
            includeCoreProfile: true,
            includeGlobalChatMemory: Boolean(cloudPrefs?.includeGlobalChatMemory),
            limit: 6,
          },
          undefined,
          abortController.signal,
        )
        if (recallRes.promptAddition.trim()) {
          cloudMemoryContextBlock = recallRes.promptAddition.trim()
        }
      } catch {
        // 云端记忆拉取异常不阻断本地编码任务
      }
    }

    // 触发 SessionStart 生命周期 Hook，采集动态环境上下文
    const sessionStartHookResult = await runHooks({
      event: 'SessionStart',
      sessionId,
      workspaceRoot: executionRoot || undefined,
      hasWorkspace,
      abortSignal: abortController.signal,
    })
    const sessionHookContext = sessionStartHookResult?.additionalContexts.length
      ? `[SessionStart Hook 上下文]\n${sessionStartHookResult.additionalContexts.join('\n\n')}`
      : ''

    const combinedExtraContext = [
      cloudMemoryContextBlock,
      richContextBlock,
      activatedSkillBlock,
      sessionHookContext,
    ]
      .filter(Boolean)
      .join('\n\n')

    const currentTurnDataUrls = new Map<string, string>()
    let persistedImages: LocalImageAttachmentMeta[] = []
    if (params.images && params.images.length > 0) {
      const savedMetas = await this.sessionStore.saveImageAttachments(
        sessionStorageRoot,
        sessionId,
        params.images,
      )
      const inputById = new Map(params.images.map((item) => [item.id, item]))
      persistedImages = savedMetas.map((meta) => {
        const matchedInput = inputById.get(meta.id)
        const rawB64 = matchedInput?.dataBase64
          .replace(/^data:[^;]+;base64,/i, '')
          .trim()
        if (rawB64) {
          const dataUrl = `data:${meta.mimeType};base64,${rawB64}`
          currentTurnDataUrls.set(meta.attachmentFileName, dataUrl)
          return { ...meta, previewDataUrl: dataUrl }
        }
        return meta
      })
    }

    let persistedFiles: LocalFileAttachmentMeta[] = []
    let attachedFilesContextBlock = ''
    if (params.files && params.files.length > 0) {
      const savedFileEntries = await this.sessionStore.saveFileAttachments(
        sessionStorageRoot,
        sessionId,
        params.files,
        this.documentParser,
      )
      persistedFiles = savedFileEntries.map((entry) => entry.meta)
      attachedFilesContextBlock = await this.documentParser.buildPromptAttachmentContext(
        savedFileEntries,
        hasWorkspace,
      )
    }

    const effectiveCombinedExtraContext = [
      combinedExtraContext,
      attachedFilesContextBlock,
    ]
      .filter(Boolean)
      .join('\n\n')

    const userMsg: LocalAgentMessage = {
      id: `msg_${crypto.randomUUID().slice(0, 12)}`,
      turnId,
      role: 'user',
      content: `${params.prompt.trim()}${mentionedBlock}`,
      ...(persistedImages.length > 0 ? { images: persistedImages } : {}),
      ...(persistedFiles.length > 0 ? { files: persistedFiles } : {}),
      mode,
      modelId: params.modelId,
      timestamp: Date.now(),
      status: 'done',
    }
    const assistantMsg: LocalAgentMessage = {
      id: `msg_${crypto.randomUUID().slice(0, 12)}`,
      turnId,
      role: 'assistant',
      content: '',
      reasoning: '',
      reasoningStatus: undefined,
      toolSteps: [],
      segments: [],
      mode,
      modelId: params.modelId,
      timestamp: Date.now(),
      status: 'streaming',
    }

    historyMessages.push(userMsg, assistantMsg)
    this.emitEvent({
      kind: 'event',
      type: 'agent:run-started',
      sessionId,
      turnId,
      userMessage: userMsg,
      assistantMessageId: assistantMsg.id,
    })

    const allDiscoveredSkills = this.skillRegistry
      ? this.skillRegistry.getCatalogSnapshot().skills
      : []
    // 未关联项目时仅暴露全局技能，避免泄露其他本地仓库私有 .agents/skills
    const availableSkills = hasWorkspace
      ? allDiscoveredSkills
      : allDiscoveredSkills.filter((skill) => skill.scope === 'global')
    const connectedMcpServers = this.getConnectedMcpServers
      ? this.getConnectedMcpServers()
      : []

    // 首轮静态解析作用域规则（常驻 + 手动启用 + 首轮引用与当前打开文件命中的 Glob 规则）
    const injectedRuleIds = new Set<string>()
    const initialTargetPaths: string[] = []
    if (hasWorkspace) {
      if (params.activeEditorPath) initialTargetPaths.push(params.activeEditorPath)
      for (const f of params.mentionedFiles || []) initialTargetPaths.push(f)
      for (const m of params.contextMentions || []) {
        if (m.kind === 'file' || m.kind === 'folder') {
          initialTargetPaths.push(m.value)
        } else if (m.kind === 'symbol') {
          const [relFile] = m.value.split(':')
          if (relFile) initialTargetPaths.push(relFile)
        }
      }
    }
    const activeRules = this.ruleRegistry
      ? this.ruleRegistry.resolveRulesForContext({
          hasWorkspace,
          targetPaths: initialTargetPaths,
          manualRuleIds: params.manualRuleIds,
          includeAlwaysOn: true,
        })
      : undefined
    for (const r of activeRules || []) {
      injectedRuleIds.add(r.id)
    }

    const remoteTopLevel = remoteWorkspace
      ? await remoteWorkspace.listTopLevelSummary()
      : undefined
    let boundKbNames: string[] = []
    if (
      hasCloudAuth &&
      cloudPrefs &&
      cloudPrefs.boundKnowledgeBaseIds.length > 0 &&
      this.cloudSyncClient
    ) {
      try {
        const kbList = await this.cloudSyncClient.listKnowledgeBases(
          undefined,
          abortController.signal,
        )
        const kbMap = new Map(kbList.map((k) => [k.id, k.name]))
        boundKbNames = cloudPrefs.boundKnowledgeBaseIds
          .map((id) => kbMap.get(id))
          .filter((name): name is string => Boolean(name))
      } catch {
        // 忽略列表展示异常，保留系统提示词降级说明
      }
    }
    // 汇总本会话（含历史轮次）全部已落盘附件索引，供 read_attachment_file 跨轮深读
    const sessionFilesById = new Map<string, LocalFileAttachmentMeta>()
    for (const msg of historyMessages) {
      for (const fileMeta of msg.files || []) {
        sessionFilesById.set(fileMeta.id, fileMeta)
      }
    }
    const hasFileAttachments = sessionFilesById.size > 0

    const fileAttachmentService: ILocalFileAttachmentService = {
      isStructuredDocumentPath,
      readAttachmentSlice: async (sliceParams) => {
        const queryKey = sliceParams.fileId.trim()
        let matched = sessionFilesById.get(queryKey)
        if (!matched) {
          const lower = queryKey.toLowerCase()
          for (const candidate of sessionFilesById.values()) {
            if (
              candidate.name.toLowerCase() === lower ||
              candidate.attachmentFileName.toLowerCase() === lower
            ) {
              matched = candidate
              break
            }
          }
        }
        if (!matched) {
          const available = Array.from(sessionFilesById.values())
            .map((f) => `${f.id} (${f.name})`)
            .join(', ')
          return {
            ok: false,
            summary: `未找到附件 ${queryKey}`,
            content: `未在本会话中找到 fileId="${queryKey}" 的附件。可用附件：${available || '(无)'}`,
          }
        }
        const diskPath = this.sessionStore.resolveSessionAttachmentPath(
          sessionStorageRoot,
          sessionId,
          matched.attachmentFileName,
        )
        if (!diskPath) {
          return {
            ok: false,
            summary: `附件路径无效 ${matched.name}`,
            content: `附件 ${matched.name} 的本地存储路径校验失败。`,
          }
        }
        const sliced = await this.documentParser.readDocumentSlice(
          diskPath,
          matched.name,
          sliceParams,
        )
        return { ok: true, ...sliced }
      },
      readStructuredWorkspaceDocument: (filePath, displayName, sliceParams) =>
        this.documentParser.readDocumentSlice(filePath, displayName, sliceParams),
      exportArtifact: async (exportParams) => {
        const built = this.documentParser.buildExportBuffer({
          format: exportParams.format,
          content: exportParams.content,
          sheets: exportParams.sheets,
        })
        if (exportParams.workspaceRelativePath && remoteWorkspace) {
          const normalizedRel = exportParams.workspaceRelativePath.endsWith(built.ext)
            ? exportParams.workspaceRelativePath
            : `${exportParams.workspaceRelativePath}${built.ext}`
          const remoteWritten = await remoteWorkspace.writeBinaryFile({
            relativePath: normalizedRel,
            dataBase64: built.buffer.toString('base64'),
            turnId,
            summaryLabel: built.summaryLabel,
          })
          if (remoteWritten.diff) {
            this.emitEvent({
              kind: 'event',
              type: 'workspace:file-changed-by-agent',
              diff: remoteWritten.diff,
              sessionId,
              workspaceRoot: executionRoot,
            })
          }
          // 本地同步保留产物副本，确保桌面端卡片预览与另存为按钮可用
          const localCopy = await this.sessionStore.saveArtifactOutput(sessionStorageRoot, sessionId, {
            fileName: exportParams.fileName || path.posix.basename(remoteWritten.relativePath),
            ext: built.ext,
            category: built.category,
            summaryLabel: `${built.summaryLabel} · SSH:${remoteWritten.relativePath}`,
            buffer: built.buffer,
          })
          return {
            ...localCopy,
            relativePath: remoteWritten.relativePath,
          }
        }
        if (exportParams.workspaceRelativePath && workspaceGuard) {
          const normalizedRel = exportParams.workspaceRelativePath.endsWith(built.ext)
            ? exportParams.workspaceRelativePath
            : `${exportParams.workspaceRelativePath}${built.ext}`
          const { absolutePath, relativePath } = workspaceGuard.resolveSafePath(normalizedRel)
          const baseline = await this.checkpointService.captureBaseline(
            turnId,
            absolutePath,
            relativePath,
          )
          await fsp.mkdir(path.dirname(absolutePath), { recursive: true })
          await fsp.writeFile(absolutePath, built.buffer)
          const diffRecord = this.checkpointService.recordDiff(
            turnId,
            baseline,
            built.ext === '.xlsx'
              ? `[表格产物 ${built.summaryLabel} · ${built.buffer.byteLength} bytes]`
              : built.buffer.toString('utf8'),
          )
          this.emitEvent({
            kind: 'event',
            type: 'workspace:file-changed-by-agent',
            diff: diffRecord,
            sessionId,
            workspaceRoot: executionRoot,
          })
          return {
            id: `art_${crypto.randomUUID().slice(0, 10)}`,
            name: path.basename(absolutePath),
            ext: built.ext,
            category: built.category,
            sizeBytes: built.buffer.byteLength,
            summaryLabel: built.summaryLabel,
            absolutePath,
            relativePath,
            createdAt: Date.now(),
          }
        }
        return this.sessionStore.saveArtifactOutput(sessionStorageRoot, sessionId, {
          fileName: exportParams.fileName,
          ext: built.ext,
          category: built.category,
          summaryLabel: built.summaryLabel,
          buffer: built.buffer,
        })
      },
    }

    const systemPrompt = await buildCodingSystemPrompt({
      workspaceRoot: executionRoot || undefined,
      mode,
      approvedPlan: params.approvedPlan,
      availableSkills,
      activeRules,
      connectedMcpServers,
      osLabelOverride: remoteWorkspace?.osLabel,
      topLevelSummaryOverride: remoteTopLevel,
      isRemoteWorkspace: Boolean(remoteWorkspace),
      hasFileAttachments,
      cloudCapabilities: hasCloudAuth
        ? { hasAuth: true, boundKnowledgeBaseNames: boundKbNames }
        : undefined,
    })

    if (mentionResolution.kbCitations.length > 0) {
      this.upsertToolStep(assistantMsg, {
        id: `kb_ctx_${turnId}`,
        name: 'kb_context_attach',
        title: '云端知识库 · @kb 引用检索',
        status: 'success',
        source: 'cloud',
        args: {
          knowledgeBaseIds: mentionResolution.mentionKbIds,
          documentIds: mentionResolution.mentionDocIds,
        },
        summary: `命中 ${mentionResolution.kbCitations.length} 条切片`,
        cloudCitations: mentionResolution.kbCitations,
      })
    }

    if (sessionStartHookResult) {
      for (const outcome of sessionStartHookResult.outcomes) {
        this.emitHookStepIfNeeded(assistantMsg, outcome)
      }
    }

    const llmHistoryMessages = await this.buildLlmConversationMessages({
      sessionStorageRoot,
      sessionId,
      historyMessages: historyMessages.slice(0, -1),
      combinedExtraContext: effectiveCombinedExtraContext,
      currentTurnDataUrls,
    })
    const llmMessages: CodeCompletionMessage[] = [
      { role: 'system', content: systemPrompt },
      ...llmHistoryMessages,
    ]

    const maxSteps = Math.max(1, params.maxSteps ?? DEFAULT_MAX_STEPS)
    let totalPromptTokens = 0
    let totalCompletionTokens = 0
    let lastErrorSignature = ''
    let identicalErrorCount = 0
    let editRevision = 0
    let verifiedRevision = 0
    let selfHealAttempts = 0
    const editedRelativePaths = new Set<string>()
    let finalStatus: 'done' | 'stopped' | 'error' | 'max_steps_reached' = 'done'
    let finalError: string | undefined
    const telemetrySessionTitle =
      existingSession?.title?.trim() || params.prompt.trim().slice(0, 48) || '新会话'
    const telemetryWorkspaceRoot = sessionStorageRoot || executionRoot || ''
    const telemetryProjectName = telemetryWorkspaceRoot
      ? extractWorkspaceDisplayInfo(telemetryWorkspaceRoot).name || '未归属项目'
      : '未归属项目'

    try {
      for (let step = 1; step <= maxSteps; step += 1) {
        if (abortController.signal.aborted) {
          finalStatus = 'stopped'
          break
        }

        // 在每轮推理前注入用户即时干预指导
        while (runState.steerQueue.length > 0) {
          const steerText = runState.steerQueue.shift()!
          llmMessages.push({
            role: 'user',
            content: `【用户即时干预指导】：${steerText}`,
          })
        }

        runState.currentStep = step
        this.emitEvent({
          kind: 'event',
          type: 'agent:step-started',
          sessionId,
          turnId,
          stepIndex: step,
        })

        const compacted = compactConversationMessages(llmMessages)
        // 每轮动态导出最新工具清单（兼容运行中 MCP 热更新及无工作区独立会话过滤）
        const tools = this.toolRegistry.getToolDefinitions(mode, {
          hasSkills: availableSkills.length > 0,
          hasWorkspace,
          hasCloudAuth,
          hasFileAttachments,
          enabledPluginIds: pluginPrefs?.enabledPluginIds,
          activeSilentToolNames,
        })
        // 严格遵守 chat_credit_charges.clientRequestId <= 64 字符约束
        const clientRequestId = `cg_${runUuidCompact}_s${step}`
        let hasEmittedReasoningInStep = false
        let hasEmittedAnswerInStep = false

        const stepResult = await runTrackedStreamCompletion({
          provider: params.provider,
          request: {
            model: params.modelId,
            clientRequestId,
            sessionId: this.isUuid(sessionId) ? sessionId : undefined,
            messages: compacted,
            tools,
            toolChoice: tools.length > 0 ? 'auto' : undefined,
          },
          callbacks: {
            onReasoningDelta: (delta) => {
              if (!delta) return
              let chunk = delta
              if (!hasEmittedReasoningInStep) {
                hasEmittedReasoningInStep = true
                const existing = assistantMsg.reasoning || ''
                if (existing.trim().length > 0) {
                  const trailing = existing.match(/\n+$/)?.[0].length || 0
                  const leading = delta.match(/^\n+/)?.[0].length || 0
                  const missing = Math.max(0, 2 - trailing - leading)
                  if (missing > 0) {
                    chunk = `${'\n'.repeat(missing)}${delta}`
                  }
                }
              }
              assistantMsg.reasoning = `${assistantMsg.reasoning || ''}${chunk}`
              assistantMsg.reasoningStatus = 'thinking'
              assistantMsg.segments = appendReasoningToSegments(
                assistantMsg.segments || [],
                delta,
              )
              this.emitEvent({
                kind: 'event',
                type: 'agent:reasoning-delta',
                sessionId,
                messageId: assistantMsg.id,
                delta,
              })
            },
            onReasoningDone: () => {
              if (assistantMsg.reasoning) {
                assistantMsg.reasoningStatus = 'done'
                assistantMsg.segments = finishActiveReasoningSegments(
                  assistantMsg.segments || [],
                  'done',
                )
                this.emitEvent({
                  kind: 'event',
                  type: 'agent:reasoning-done',
                  sessionId,
                  messageId: assistantMsg.id,
                })
              }
            },
            onAnswerDelta: (delta) => {
              if (!delta) return
              let chunk = delta
              // 多步工具调用之间强制补齐 Markdown 段落空行，避免前后步文本粘连
              if (!hasEmittedAnswerInStep) {
                hasEmittedAnswerInStep = true
                if (assistantMsg.content.trim().length > 0) {
                  const trailing = assistantMsg.content.match(/\n+$/)?.[0].length || 0
                  const leading = delta.match(/^\n+/)?.[0].length || 0
                  const missing = Math.max(0, 2 - trailing - leading)
                  if (missing > 0) {
                    chunk = `${'\n'.repeat(missing)}${delta}`
                  }
                }
              }
              assistantMsg.content += chunk
              assistantMsg.segments = appendAnswerToSegments(
                assistantMsg.segments || [],
                delta,
              )
              this.emitEvent({
                kind: 'event',
                type: 'agent:answer-delta',
                sessionId,
                messageId: assistantMsg.id,
                delta: chunk,
              })
            },
            onCreditsUpdated: (creditsSnapshot, charge) => {
              if (charge) assistantMsg.charge = charge
              this.emitEvent({
                kind: 'event',
                type: 'agent:credits-updated',
                creditsSnapshot,
                charge,
              })
            },
          },
          abortSignal: abortController.signal,
          telemetry: {
            id: `tel_${runUuidCompact}_s${step}`,
            accountScope: params.accountScope,
            sessionId,
            sessionTitle: telemetrySessionTitle,
            workspaceRoot: telemetryWorkspaceRoot,
            projectName: telemetryProjectName,
            turnId,
            stepIndex: step,
            onTelemetryEvent: params.onTelemetryEvent,
          },
        })

        if (stepResult.usage) {
          totalPromptTokens += stepResult.usage.promptTokens || 0
          totalCompletionTokens += stepResult.usage.completionTokens || 0
        }

        if (abortController.signal.aborted) {
          finalStatus = 'stopped'
          break
        }

        // 无工具调用时：若本回合存在未校验的磁盘写操作，自动触发写后静态诊断门禁与受控自愈
        if (stepResult.toolCalls.length === 0) {
          const shouldRunDiagnostics =
            hasWorkspace &&
            mode === 'agent' &&
            params.enablePostEditDiagnostics !== false &&
            editRevision > verifiedRevision &&
            editedRelativePaths.size > 0

          if (shouldRunDiagnostics) {
            const diagStepId = `diag_${turnId}_r${editRevision}_a${selfHealAttempts}`
            const diagStep: LocalToolStep = {
              id: diagStepId,
              name: 'diagnostics_gate',
              title: '写后静态诊断门禁',
              status: 'executing',
              args: { files: Array.from(editedRelativePaths) },
              summary: `校验 ${editedRelativePaths.size} 个修改文件...`,
            }
            this.upsertToolStep(assistantMsg, diagStep)

            const diagResult = remoteWorkspace
              ? await remoteWorkspace.runDiagnostics(
                  Array.from(editedRelativePaths),
                  abortController.signal,
                )
              : await this.diagnosticsGate.runPostEditDiagnostics({
                  workspaceRoot: executionRoot,
                  editedRelativePaths: Array.from(editedRelativePaths),
                  abortSignal: abortController.signal,
                })

            diagStep.durationMs = diagResult.durationMs
            diagStep.args = {
              command: diagResult.commandLabel,
              files: Array.from(editedRelativePaths),
            }

            if (diagResult.passed) {
              diagStep.status = 'success'
              diagStep.summary = diagResult.summary
              this.upsertToolStep(assistantMsg, diagStep)
              verifiedRevision = editRevision
              finalStatus = 'done'
              break
            }

            selfHealAttempts += 1
            diagStep.status = 'error'
            diagStep.outputPreview = diagResult.errorOutput
            diagStep.error = diagResult.summary

            if (selfHealAttempts <= MAX_SELF_HEAL_ATTEMPTS && step < maxSteps) {
              diagStep.summary = `${diagResult.summary}，触发自愈修复 (${selfHealAttempts}/${MAX_SELF_HEAL_ATTEMPTS})`
              this.upsertToolStep(assistantMsg, diagStep)

              llmMessages.push({
                role: 'assistant',
                content: stepResult.answer || '',
              })
              llmMessages.push({
                role: 'user',
                content: [
                  `【写后静态诊断门禁未通过（自愈第 ${selfHealAttempts}/${MAX_SELF_HEAL_ATTEMPTS} 轮）】`,
                  `校验命令：${diagResult.commandLabel}`,
                  `报错输出：\n${diagResult.errorOutput}`,
                  '请立即使用 edit_file 针对上述静态/语法报错执行最小化修复，无需重复长篇总结。',
                ].join('\n\n'),
              })
              continue
            }

            diagStep.summary = `${diagResult.summary}（已达 ${MAX_SELF_HEAL_ATTEMPTS} 轮自愈上限）`
            this.upsertToolStep(assistantMsg, diagStep)
          }

          finalStatus = 'done'
          break
        }

        // 追加助手工具调用帧至对话上下文
        llmMessages.push({
          role: 'assistant',
          content: stepResult.answer || '',
          tool_calls: stepResult.toolCalls.map((tc) => ({
            id: tc.id,
            type: 'function',
            function: { name: tc.name, arguments: tc.arguments },
          })),
        })

        const executeSingleToolCall = async (call: {
          id: string
          name: string
          arguments: string
        }): Promise<CodeCompletionMessage | null> => {
          if (abortController.signal.aborted) {
            finalStatus = 'stopped'
            return null
          }

          let parsedArgs: Record<string, unknown> = {}
          try {
            parsedArgs = call.arguments ? JSON.parse(call.arguments) : {}
          } catch {
            parsedArgs = { raw: call.arguments }
          }

          const tool = this.toolRegistry.getTool(call.name)
          const stepItem: LocalToolStep = {
            id: call.id,
            name: call.name,
            title: tool?.title || call.name,
            status: 'calling',
            args: parsedArgs,
            source: tool?.source || 'builtin',
            serverId: tool?.mcpMeta?.serverId,
            serverName: tool?.mcpMeta?.serverName,
            originalToolName: tool?.mcpMeta?.originalName,
            mcpReadOnlyHint: tool?.mcpMeta?.readOnlyHint,
          }
          this.upsertToolStep(assistantMsg, stepItem)

          if (!tool || (mode !== 'agent' && !tool.readonly)) {
            stepItem.status = 'rejected'
            stepItem.error = tool
              ? mode === 'plan'
                ? '当前处于只读架构规划 Plan 模式，已拦截写入或命令执行工具'
                : '当前处于只读 Ask 模式，已拦截写入或命令执行工具'
              : `未知工具: ${call.name}`
            this.upsertToolStep(assistantMsg, stepItem)
            return {
              role: 'tool',
              tool_call_id: call.id,
              name: call.name,
              content: stepItem.error,
            }
          }

          if (!hasWorkspace && this.toolRegistry.requiresWorkspace(tool)) {
            stepItem.status = 'rejected'
            stepItem.error =
              '当前会话未关联本地项目工作区，暂不支持调用本地文件或工作区命令工具'
            this.upsertToolStep(assistantMsg, stepItem)
            return {
              role: 'tool',
              tool_call_id: call.id,
              name: call.name,
              content: stepItem.error,
            }
          }

          const policy = this.permissionPolicy.evaluate(
            tool.name,
            parsedArgs,
            runState.policyOptions,
            {
              source: tool.source,
              mcpMeta: tool.mcpMeta,
            },
          )
          stepItem.riskLevel = policy.level
          stepItem.riskReason = policy.reason

          if (policy.decision === 'deny') {
            stepItem.status = 'rejected'
            stepItem.error = policy.reason
            this.upsertToolStep(assistantMsg, stepItem)
            return {
              role: 'tool',
              tool_call_id: call.id,
              name: call.name,
              content: `安全策略已拒绝执行该工具：${policy.reason}`,
            }
          }

          // 提取工具目标相对路径（供 PreToolUse/PostToolUse 路径过滤与运行中动态 Glob 规则注入复用）
          const rawTargetPath =
            typeof parsedArgs.path === 'string'
              ? parsedArgs.path
              : typeof parsedArgs.filePath === 'string'
                ? parsedArgs.filePath
                : ''
          const normalizedTargetPath = rawTargetPath ? normalizePosixPath(rawTargetPath) : undefined

          // PreToolUse 生命周期 Hook：位于不可绕过黑名单之后、HITL 审批与工具执行之前
          const preOutcome = await runHooks({
            event: 'PreToolUse',
            sessionId,
            workspaceRoot: executionRoot || undefined,
            hasWorkspace,
            toolName: tool.name,
            targetPath: normalizedTargetPath,
            toolArgs: parsedArgs,
            abortSignal: abortController.signal,
          })
          if (preOutcome) {
            for (const single of preOutcome.outcomes) {
              this.emitHookStepIfNeeded(assistantMsg, single)
            }
            if (preOutcome.blocked) {
              const blockReason =
                preOutcome.blockedBy?.reason ||
                `生命周期 Hook (${preOutcome.blockedBy?.hook.name || 'PreToolUse'}) 已阻断本次工具调用`
              stepItem.status = 'rejected'
              stepItem.error = blockReason
              this.upsertToolStep(assistantMsg, stepItem)
              return {
                role: 'tool',
                tool_call_id: call.id,
                name: call.name,
                content: `生命周期 Hook 已阻断该工具执行：${blockReason}`,
              }
            }
          }

          if (policy.decision === 'ask') {
            const approvalId = `apr_${crypto.randomUUID().slice(0, 10)}`
            stepItem.status = 'pending_approval'
            stepItem.approvalId = approvalId
            runState.hasPendingApproval = true
            this.upsertToolStep(assistantMsg, stepItem)
            const approvalPromise = this.waitForApproval(
              approvalId,
              sessionId,
              abortController.signal,
            )
            this.emitEvent({
              kind: 'event',
              type: 'agent:approval-required',
              sessionId,
              messageId: assistantMsg.id,
              step: { ...stepItem },
            })

            const verdict = await approvalPromise
            runState.hasPendingApproval = false
            if (verdict.trustReadonlyCommands) {
              runState.policyOptions.trustReadonlyCommands = true
            }
            if (verdict.trustMcpServerId) {
              const current = runState.policyOptions.trustedMcpServerIds || []
              if (!current.includes(verdict.trustMcpServerId)) {
                runState.policyOptions.trustedMcpServerIds = [
                  ...current,
                  verdict.trustMcpServerId,
                ]
              }
            }
            if (verdict.decision !== 'approved') {
              stepItem.status = 'rejected'
              stepItem.error = '用户拒绝了本次工具执行授权'
              this.upsertToolStep(assistantMsg, stepItem)
              return {
                role: 'tool',
                tool_call_id: call.id,
                name: call.name,
                content:
                  '用户已拒绝本次工具调用，请勿重复尝试相同高危操作，改用其他方案或直接向用户说明。',
              }
            }
          }

          stepItem.status = 'executing'
          this.upsertToolStep(assistantMsg, stepItem)

          const startedAt = Date.now()
          try {
            const shouldRunRemotely =
              Boolean(remoteWorkspace) &&
              (!tool.source || tool.source === 'builtin') &&
              tool.name !== 'load_skill' &&
              tool.name !== 'delegate_subagent' &&
              tool.name !== 'read_attachment_file' &&
              tool.name !== 'export_file_artifact'
            const toolResult = shouldRunRemotely
              ? await (async () => {
                  const remoteRes = await remoteWorkspace!.executeTool({
                    toolName: tool.name,
                    args: parsedArgs,
                    turnId,
                    parentMode: mode,
                    abortSignal: abortController.signal,
                  })
                  for (const diff of remoteRes.diffs) {
                    this.emitEvent({
                      kind: 'event',
                      type: 'workspace:file-changed-by-agent',
                      diff,
                      sessionId,
                      workspaceRoot: executionRoot,
                    })
                  }
                  return remoteRes.result
                })()
              : await tool.execute(parsedArgs, {
                  turnId,
                  parentMode: mode,
                  workspaceGuard,
                  checkpointService: this.checkpointService,
                  terminalManager: this.terminalManager,
                  skillRegistry: this.skillRegistry,
                  cloudSyncClient: this.cloudSyncClient,
                  fileAttachmentService,
                  boundKnowledgeBaseIds: cloudPrefs?.boundKnowledgeBaseIds,
                  explicitMentionKbIds: mentionResolution.mentionKbIds,
                  explicitMentionDocIds: mentionResolution.mentionDocIds,
                  workspaceKey,
                  includeGlobalChatMemory: cloudPrefs?.includeGlobalChatMemory,
                  sessionId: this.isUuid(sessionId) ? sessionId : undefined,
                  toolCallId: stepItem.id,
                  pptStyle: pluginPrefs?.pptStyle,
                  abortSignal: abortController.signal,
                  onPresentationGenerated: (presentation) => {
                    this.emitEvent({
                      kind: 'event',
                      type: 'ppt:generated',
                      presentation,
                      sessionId,
                    })
                  },
                  onArtifactCreated: (artifact: LocalGeneratedArtifact) => {
                    assistantMsg.artifacts = [...(assistantMsg.artifacts || []), artifact]
                    this.emitEvent({
                      kind: 'event',
                      type: 'agent:artifact-created',
                      sessionId,
                      messageId: assistantMsg.id,
                      artifact,
                    })
                  },
                  onFileChanged: (diff: FileDiffRecord) => {
                    this.emitEvent({
                      kind: 'event',
                      type: 'workspace:file-changed-by-agent',
                      diff,
                      sessionId,
                      workspaceRoot: executionRoot,
                    })
                  },
                  delegateSubagent:
                    this.subagentRunner && (workspaceGuard || remoteWorkspace)
                      ? async (input) =>
                          this.subagentRunner!.runSubagent({
                            input,
                            parentGuard: workspaceGuard,
                            remoteWorkspace,
                            provider: params.provider,
                            modelId: params.modelId,
                            abortSignal: abortController.signal,
                            accountScope: params.accountScope,
                            sessionId,
                            sessionTitle: telemetrySessionTitle,
                            workspaceRoot: telemetryWorkspaceRoot,
                            projectName: telemetryProjectName,
                            parentTurnId: turnId,
                            onCreditsUpdated: (creditsSnapshot, charge) => {
                              this.emitEvent({
                                kind: 'event',
                                type: 'agent:credits-updated',
                                creditsSnapshot,
                                charge,
                              })
                            },
                            onTelemetryEvent: params.onTelemetryEvent,
                            onSnapshot: (subSnapshot) => {
                              stepItem.subagent = subSnapshot
                              stepItem.summary = `${subSnapshot.role} · 第 ${subSnapshot.currentStep}/${subSnapshot.maxSteps} 步`
                              this.upsertToolStep(assistantMsg, stepItem)
                              this.emitEvent({
                                kind: 'event',
                                type: 'agent:subagent-updated',
                                sessionId,
                                messageId: assistantMsg.id,
                                stepId: stepItem.id,
                                subagent: subSnapshot,
                              })
                            },
                          })
                      : undefined,
                })

            stepItem.durationMs = Date.now() - startedAt
            stepItem.status = toolResult.ok ? 'success' : 'error'
            stepItem.summary = toolResult.summary
            stepItem.outputPreview = toolResult.content.slice(0, 1200)
            stepItem.changedFilePath = toolResult.changedFilePath
            stepItem.additions = toolResult.additions
            stepItem.deletions = toolResult.deletions
            if (toolResult.subagent) {
              stepItem.subagent = toolResult.subagent
            }
            if (toolResult.cloudCitations) {
              stepItem.cloudCitations = toolResult.cloudCitations
            }
            if (toolResult.ok && toolResult.changedFilePath) {
              editRevision += 1
              editedRelativePaths.add(toolResult.changedFilePath)
            }
            if (!toolResult.ok) {
              stepItem.error = toolResult.summary
            }
            this.upsertToolStep(assistantMsg, stepItem)

            if (!toolResult.ok) {
              const sig = `${call.name}:${call.arguments}`
              if (sig === lastErrorSignature) {
                identicalErrorCount += 1
              } else {
                lastErrorSignature = sig
                identicalErrorCount = 1
              }
              if (identicalErrorCount >= MAX_IDENTICAL_ERROR_RETRIES) {
                throw new Error(
                  `工具 ${call.name} 连续 ${MAX_IDENTICAL_ERROR_RETRIES} 次相同参数执行失败，已自动熔断防止死循环`,
                )
              }
            } else {
              lastErrorSignature = ''
              identicalErrorCount = 0
            }

            let enrichedToolContent = toolResult.content

            // 多步运行中动态按触及路径增量激活新命中的 Glob 作用域规则（同会话去重，不重复消耗上下文）
            if (this.ruleRegistry) {
              const touchedPaths = [
                normalizedTargetPath,
                toolResult.changedFilePath,
              ].filter((p): p is string => Boolean(p))
              if (touchedPaths.length > 0) {
                const newlyMatchedRules = this.ruleRegistry.resolveRulesForContext({
                  hasWorkspace,
                  targetPaths: touchedPaths,
                  alreadyInjectedIds: injectedRuleIds,
                  includeAlwaysOn: false,
                })
                if (newlyMatchedRules.length > 0) {
                  for (const rule of newlyMatchedRules) {
                    injectedRuleIds.add(rule.id)
                  }
                  const dynamicRulesBlock = newlyMatchedRules
                    .map(
                      (rule) =>
                        `[动态激活作用域规则 · ${rule.title} (${rule.relativePath})]\n${rule.body}`,
                    )
                    .join('\n\n')
                  enrichedToolContent = `${enrichedToolContent}\n\n${dynamicRulesBlock}`
                }
              }
            }

            // PostToolUse 生命周期 Hook（写后格式化、审计检查或自定义反馈）
            const postOutcome = await runHooks({
              event: 'PostToolUse',
              sessionId,
              workspaceRoot: executionRoot || undefined,
              hasWorkspace,
              toolName: tool.name,
              targetPath: toolResult.changedFilePath || normalizedTargetPath,
              toolArgs: parsedArgs,
              toolResult: {
                ok: toolResult.ok,
                summary: toolResult.summary,
                changedFilePath: toolResult.changedFilePath,
              },
              abortSignal: abortController.signal,
            })
            if (postOutcome) {
              for (const single of postOutcome.outcomes) {
                this.emitHookStepIfNeeded(assistantMsg, single)
              }
              if (postOutcome.feedbackMessages.length > 0) {
                enrichedToolContent = `${enrichedToolContent}\n\n[PostToolUse Hook 反馈]\n${postOutcome.feedbackMessages.join('\n')}`
              }
            }

            return {
              role: 'tool',
              tool_call_id: call.id,
              name: call.name,
              content: enrichedToolContent,
            }
          } catch (toolErr) {
            const errMsg =
              toolErr instanceof Error ? toolErr.message : String(toolErr)
            stepItem.durationMs = Date.now() - startedAt
            stepItem.status = 'error'
            stepItem.error = errMsg
            this.upsertToolStep(assistantMsg, stepItem)
            return {
              role: 'tool',
              tool_call_id: call.id,
              name: call.name,
              content: `工具执行失败: ${errMsg}`,
            }
          }
        }

        // 同轮全为子代理委派且多于 1 项时启用受控并发扇出（上限 3），普通工具保持有序执行
        const allSubagentCalls =
          stepResult.toolCalls.length > 1 &&
          stepResult.toolCalls.every((c) => c.name === 'delegate_subagent')

        if (allSubagentCalls) {
          const orderedResults: Array<CodeCompletionMessage | null> = new Array(
            stepResult.toolCalls.length,
          ).fill(null)
          let cursor = 0
          const workerCount = Math.min(MAX_PARALLEL_SUBAGENTS, stepResult.toolCalls.length)
          await Promise.all(
            Array.from({ length: workerCount }, async () => {
              while (cursor < stepResult.toolCalls.length) {
                const idx = cursor
                cursor += 1
                orderedResults[idx] = await executeSingleToolCall(stepResult.toolCalls[idx])
              }
            }),
          )
          for (const msg of orderedResults) {
            if (msg) llmMessages.push(msg)
          }
        } else {
          for (const call of stepResult.toolCalls) {
            if (abortController.signal.aborted) {
              finalStatus = 'stopped'
              break
            }
            const toolMsg = await executeSingleToolCall(call)
            if (toolMsg) llmMessages.push(toolMsg)
          }
        }

        if (step === maxSteps) {
          finalStatus = 'max_steps_reached'
        }
      }
    } catch (error: unknown) {
      if (abortController.signal.aborted) {
        finalStatus = 'stopped'
      } else {
        finalStatus = 'error'
        finalError = error instanceof Error ? error.message : String(error)
      }
    } finally {
      this.activeRuns.delete(sessionId)
      if (writeRootKey && this.activeWriteRoots.get(writeRootKey) === sessionId) {
        this.activeWriteRoots.delete(writeRootKey)
      }

      const totalUsage: CodeCompletionUsage | null =
        totalPromptTokens > 0 || totalCompletionTokens > 0
          ? {
              promptTokens: totalPromptTokens,
              completionTokens: totalCompletionTokens,
              totalTokens: totalPromptTokens + totalCompletionTokens,
            }
          : null

      assistantMsg.usage = totalUsage
      assistantMsg.status =
        finalStatus === 'max_steps_reached' ? 'done' : finalStatus
      assistantMsg.error = finalError
      const reasoningEndStatus = finalStatus === 'stopped' ? 'stopped' : 'done'
      if (assistantMsg.reasoningStatus === 'thinking') {
        assistantMsg.reasoningStatus = reasoningEndStatus
      }
      if (assistantMsg.segments?.length) {
        assistantMsg.segments = finishActiveReasoningSegments(
          assistantMsg.segments,
          reasoningEndStatus,
        )
      }

      // Plan 模式正常结束时自动解析结构化实施蓝图供前端渲染一键批准交接卡
      let extractedPlan: ProposedExecutionPlan | null = null
      let cleanedPlanContent: string | undefined
      if (mode === 'plan' && finalStatus === 'done' && assistantMsg.content.trim()) {
        const extracted = extractProposedPlan(assistantMsg.content)
        if (extracted.plan) {
          extractedPlan = extracted.plan
          cleanedPlanContent = extracted.cleanedContent
          assistantMsg.proposedPlan = extractedPlan
          assistantMsg.content = cleanedPlanContent
          if (assistantMsg.segments?.length) {
            assistantMsg.segments = stripPlanBlockFromSegments(
              assistantMsg.segments,
              (raw) => extractProposedPlan(raw).cleanedContent,
            )
          }
        }
      }

      const normalizedPrompt = params.prompt.replace(/\s+/g, ' ').trim()
      const firstImageTitle =
        persistedImages.length > 0
          ? `图片分析 · ${persistedImages[0]?.name || '截图'}`
          : ''
      const sessionTitle =
        existingSession?.title ||
        (normalizedPrompt.length > 36
          ? `${normalizedPrompt.slice(0, 36).trimEnd()}…`
          : normalizedPrompt) ||
        firstImageTitle ||
        (hasWorkspace ? '新建编码任务' : '自由对话')

      const sessionDetail: LocalSessionDetail = {
        id: sessionId,
        title: sessionTitle,
        workspaceRoot: sessionStorageRoot,
        updatedAt: Date.now(),
        messageCount: historyMessages.length,
        pinned: existingSession?.pinned,
        archived: existingSession?.archived,
        unread: existingSession?.unread,
        worktree: params.worktree ?? existingSession?.worktree,
        messages: historyMessages,
      }
      await this.sessionStore.saveSession(sessionDetail).catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err)
        console.warn(`[AgentLoop] 会话落盘失败 (${sessionId}): ${msg}`)
      })

      // 回合结束触发 Stop 生命周期 Hook（异常静默隔离，不影响会话收口事件）
      await runHooks({
        event: 'Stop',
        sessionId,
        workspaceRoot: executionRoot || undefined,
        hasWorkspace,
      }).catch(() => undefined)

      this.emitEvent({
        kind: 'event',
        type: 'agent:run-finished',
        sessionId,
        messageId: assistantMsg.id,
        status: finalStatus,
        error: finalError,
        usage: totalUsage,
        proposedPlan: extractedPlan,
        cleanedContent: cleanedPlanContent,
        segments: assistantMsg.segments,
      })

      if (
        finalStatus === 'done' &&
        assistantMsg.content.trim().length > 0 &&
        hasCloudAuth &&
        cloudPrefs?.memoryAutoExtract !== false &&
        this.cloudSyncClient
      ) {
        this.scheduleIdleMemoryExtract({
          sessionId,
          workspaceKey: workspaceKey === 'standalone' ? null : workspaceKey,
          messages: historyMessages,
        })
      }
    }
  }

  private scheduleIdleMemoryExtract(params: {
    sessionId: string
    workspaceKey?: string | null
    messages: LocalAgentMessage[]
  }): void {
    const existingTimer = this.memoryExtractTimers.get(params.sessionId)
    if (existingTimer) {
      clearTimeout(existingTimer)
    }

    const digest = buildSanitizedMemoryDigestMessages(params.messages)
    if (digest.length < 2 || !this.cloudSyncClient) return

    const client = this.cloudSyncClient
    const timer = setTimeout(() => {
      this.memoryExtractTimers.delete(params.sessionId)
      if (!client.hasCredentials()) return
      void client
        .extractCodeMemories({
          sessionId: params.sessionId,
          workspaceKey: params.workspaceKey ?? null,
          messages: digest,
          immediate: false,
        })
        .then((res) => {
          this.emitEvent({
            kind: 'event',
            type: 'cloud:memory-extracted',
            sessionId: params.sessionId,
            queued: res.queued,
            extractedCount: res.extractedCount,
          })
        })
        .catch(() => undefined)
    }, CLOUD_MEMORY_IDLE_EXTRACT_MS)

    if (typeof timer.unref === 'function') {
      timer.unref()
    }
    this.memoryExtractTimers.set(params.sessionId, timer)
  }

  /**
   * 构造发送给 LLM 的多轮历史消息并执行多轮视觉衰减与工具轨迹延续策略：
   * 仅当前轮及最近 1 个含图历史轮附带真实图像块，更早轮次自动降级为轻量文本占位
   */
  private async buildLlmConversationMessages(params: {
    sessionStorageRoot: string
    sessionId: string
    historyMessages: LocalAgentMessage[]
    combinedExtraContext: string
    currentTurnDataUrls: Map<string, string>
  }): Promise<CodeCompletionMessage[]> {
    const {
      sessionStorageRoot,
      sessionId,
      historyMessages,
      combinedExtraContext,
      currentTurnDataUrls,
    } = params

    const imageMsgIndices: number[] = []
    for (let i = 0; i < historyMessages.length; i += 1) {
      const msg = historyMessages[i]
      if (msg?.role === 'user' && msg.images && msg.images.length > 0) {
        imageMsgIndices.push(i)
      }
    }

    const retainedIndices = new Set(
      imageMsgIndices.slice(-MAX_RETAINED_VISION_TURNS),
    )

    // 先倒序按预算加载需要保留真实图像块的轮次，优先确保当前轮不因历史图超预算被裁掉
    const resolvedImagePartsByIndex = new Map<number, CodeMessageContentPart[]>()
    const downgradedNoticesByIndex = new Map<number, string[]>()
    let accumulatedVisionChars = 0

    for (let i = historyMessages.length - 1; i >= 0; i -= 1) {
      const msg = historyMessages[i]
      if (!msg || msg.role !== 'user' || !msg.images?.length) continue

      const isCurrentTurn = i === historyMessages.length - 1
      if (!retainedIndices.has(i)) {
        downgradedNoticesByIndex.set(
          i,
          msg.images.map(
            (img) =>
              `[历史截图占位: ${img.name}${img.width && img.height ? ` (${img.width}×${img.height})` : ''}]`,
          ),
        )
        continue
      }

      const loadedParts: CodeMessageContentPart[] = []
      const fallbackNotices: string[] = []
      for (const img of msg.images) {
        const dataUrl =
          (isCurrentTurn ? currentTurnDataUrls.get(img.attachmentFileName) : null) ||
          (await this.sessionStore.readImageAttachmentDataUrl(
            sessionStorageRoot,
            sessionId,
            img.attachmentFileName,
            img.mimeType,
          ))

        if (!dataUrl) {
          fallbackNotices.push(
            `[历史截图占位(文件已不可用): ${img.name}${img.width && img.height ? ` (${img.width}×${img.height})` : ''}]`,
          )
          continue
        }

        if (
          !isCurrentTurn &&
          accumulatedVisionChars + dataUrl.length > MAX_VISION_PAYLOAD_CHARS
        ) {
          fallbackNotices.push(
            `[历史截图占位(因载荷预算折叠): ${img.name}${img.width && img.height ? ` (${img.width}×${img.height})` : ''}]`,
          )
          continue
        }

        accumulatedVisionChars += dataUrl.length
        loadedParts.push({
          type: 'image_url',
          image_url: { url: dataUrl, detail: 'auto' },
        })
      }

      if (loadedParts.length > 0) {
        resolvedImagePartsByIndex.set(i, loadedParts)
      }
      if (fallbackNotices.length > 0) {
        downgradedNoticesByIndex.set(i, fallbackNotices)
      }
    }

    return historyMessages.map((m, idx) => {
      const isLast = idx === historyMessages.length - 1
      let textContent =
        isLast && combinedExtraContext
          ? `${m.content}\n\n${combinedExtraContext}`.trim()
          : m.content

      // 历史轮次的通用文件仅注入轻量索引，避免多轮对话上下文重复膨胀，需要时由模型按 fileId 深读
      if (!isLast && m.role === 'user' && m.files && m.files.length > 0) {
        const fileRefs = m.files
          .map(
            (f) =>
              `[历史附件索引: fileId="${f.id}" name="${f.name}" (${f.summaryLabel})，如需复查请调用 read_attachment_file]`,
          )
          .join('\n')
        textContent = [textContent, fileRefs].filter(Boolean).join('\n\n')
      }

      if (!isLast && m.role === 'assistant' && m.toolSteps && m.toolSteps.length > 0) {
        const trajectory = formatHistoricalToolTrajectory(m.toolSteps)
        if (trajectory) {
          textContent = [textContent.trim(), trajectory].filter(Boolean).join('\n\n')
        }
      }

      const notices = downgradedNoticesByIndex.get(idx)
      if (notices && notices.length > 0) {
        textContent = [textContent, notices.join('\n')].filter(Boolean).join('\n\n')
      }

      const imageParts = resolvedImagePartsByIndex.get(idx)
      if (!imageParts || imageParts.length === 0) {
        const fallbackPrompt =
          m.role === 'user' && m.files && m.files.length > 0 && !textContent.trim()
            ? '请结合用户附带的文件进行分析与处理。'
            : textContent
        return {
          role: m.role,
          content: fallbackPrompt,
        }
      }

      const effectiveText =
        textContent.trim() || '请结合用户附带的图片进行分析与处理。'
      return {
        role: m.role,
        content: [{ type: 'text', text: effectiveText }, ...imageParts],
      }
    })
  }

  /**
   * Hook 时间线降噪策略：仅在阻断、异常/超时或产生明确反馈时向对话流输出 Hook 步骤卡片
   */
  private emitHookStepIfNeeded(
    assistantMsg: LocalAgentMessage,
    outcome: HookSingleExecutionOutcome,
  ): void {
    const shouldRender =
      outcome.blocked ||
      outcome.log.status === 'error' ||
      outcome.log.status === 'timeout' ||
      Boolean(outcome.feedback)
    if (!shouldRender) return

    const step: LocalToolStep = {
      id: `hook_${outcome.log.id}`,
      name: 'lifecycle_hook',
      title: `${outcome.hook.event} · ${outcome.hook.name}`,
      status: outcome.blocked
        ? 'rejected'
        : outcome.log.status === 'passed'
          ? 'success'
          : 'error',
      source: 'hook',
      args: {
        event: outcome.hook.event,
        scope: outcome.hook.scope,
        command: outcome.hook.command,
        ...(outcome.log.toolName ? { tool: outcome.log.toolName } : {}),
        ...(outcome.log.targetPath ? { targetPath: outcome.log.targetPath } : {}),
      },
      summary:
        outcome.reason ||
        outcome.feedback?.slice(0, 120) ||
        `退出码 ${outcome.log.exitCode ?? 0}`,
      outputPreview: [outcome.log.stdout, outcome.log.stderr]
        .filter(Boolean)
        .join('\n')
        .slice(0, 1200) || undefined,
      error: outcome.blocked || outcome.log.status !== 'passed' ? outcome.reason : undefined,
      durationMs: outcome.log.durationMs,
    }
    this.upsertToolStep(assistantMsg, step)
  }

  private upsertToolStep(
    assistantMsg: LocalAgentMessage,
    step: LocalToolStep,
  ): void {
    const list = assistantMsg.toolSteps || []
    const idx = list.findIndex((item) => item.id === step.id)
    const cloned: LocalToolStep = { ...step }
    if (idx === -1) {
      list.push(cloned)
    } else {
      list[idx] = cloned
    }
    assistantMsg.toolSteps = list
    assistantMsg.segments = registerToolStepInSegments(
      assistantMsg.segments || [],
      cloned.id,
    )
    this.emitEvent({
      kind: 'event',
      type: 'agent:tool-step',
      sessionId: this.findSessionIdByMessage(assistantMsg.turnId),
      messageId: assistantMsg.id,
      step: cloned,
    })
  }

  private findSessionIdByMessage(turnId: string): string {
    for (const run of this.activeRuns.values()) {
      if (run.turnId === turnId) return run.sessionId
    }
    return ''
  }

  private waitForApproval(
    approvalId: string,
    sessionId: string,
    abortSignal: AbortSignal,
  ): Promise<{
    decision: 'approved' | 'rejected'
    trustReadonlyCommands?: boolean
    trustMcpServerId?: string
  }> {
    return new Promise((resolve) => {
      const onAbort = () => {
        this.pendingApprovals.delete(approvalId)
        resolve({ decision: 'rejected' })
      }
      abortSignal.addEventListener('abort', onAbort, { once: true })

      this.pendingApprovals.set(approvalId, {
        sessionId,
        resolve: (verdict) => {
          abortSignal.removeEventListener('abort', onAbort)
          resolve(verdict)
        },
      })
    })
  }

  private isUuid(value: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  }

  /**
   * 组装 @folder / @symbol / @diff / @terminal / @mcp-resource / @kb 多维引用上下文块
   */
  private async buildContextMentionsBlock(
    workspaceGuard: WorkspaceGuard | undefined,
    remoteWorkspace: RemoteWorkspaceDelegate | undefined,
    mentions?: ContextMentionPayload[],
    userPrompt = '',
    abortSignal?: AbortSignal,
  ): Promise<{
    textBlock: string
    kbCitations: CloudRagCitationItem[]
    mentionKbIds: string[]
    mentionDocIds: string[]
  }> {
    if (!mentions || mentions.length === 0) {
      return { textBlock: '', kbCitations: [], mentionKbIds: [], mentionDocIds: [] }
    }
    const blocks: string[] = []
    const kbCitations: CloudRagCitationItem[] = []
    const mentionKbIds: string[] = []
    const mentionDocIds: string[] = []
    const hasWorkspace = Boolean(workspaceGuard || remoteWorkspace)

    for (const item of mentions.slice(0, 8)) {
      if (item.kind === 'folder') {
        if (!hasWorkspace) continue
        try {
          if (remoteWorkspace) {
            const rel = path.posix.normalize(item.value.replace(/\\/g, '/'))
            const names = await remoteWorkspace.listDirNames(rel)
            blocks.push(`[引用目录 @folder:${rel}]\n包含项：${names.join(', ') || '(空目录)'}`)
          } else if (workspaceGuard) {
            const { absolutePath, relativePath } = workspaceGuard.resolveSafePath(item.value)
            const entries = await fsp.readdir(absolutePath, { withFileTypes: true })
            const listing = entries
              .filter((e) => !['.git', 'node_modules', 'dist'].includes(e.name))
              .slice(0, 40)
              .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
              .join(', ')
            blocks.push(`[引用目录 @folder:${relativePath}]\n包含项：${listing || '(空目录)'}`)
          }
        } catch {
          // 跳过非法或不存在的目录
        }
      } else if (item.kind === 'symbol') {
        if (!hasWorkspace) {
          if (item.inlineContent) {
            blocks.push(`[引用符号 ${item.label}]\n${item.inlineContent.slice(0, 1200)}`)
          }
          continue
        }
        const [relFile, lineRaw] = item.value.split(':')
        const lineNum = Number.parseInt(lineRaw || '1', 10) || 1
        try {
          let raw = ''
          let relativePath = relFile
          if (remoteWorkspace) {
            const readRes = await remoteWorkspace.readFile(relFile)
            raw = readRes.content
            relativePath = readRes.relativePath
          } else if (workspaceGuard) {
            const resolved = workspaceGuard.resolveSafePath(relFile)
            relativePath = resolved.relativePath
            raw = await fsp.readFile(resolved.absolutePath, 'utf8')
          }
          const lines = raw.split(/\r?\n/)
          const start = Math.max(0, lineNum - 4)
          const end = Math.min(lines.length, lineNum + 18)
          const snippet = lines
            .slice(start, end)
            .map((l, idx) => `${start + idx + 1}: ${l}`)
            .join('\n')
          blocks.push(`[引用符号 ${item.label} (${relativePath}:${lineNum})]\n${snippet}`)
        } catch {
          if (item.inlineContent) {
            blocks.push(`[引用符号 ${item.label}]\n${item.inlineContent.slice(0, 1200)}`)
          }
        }
      } else if (item.kind === 'diff') {
        if (!hasWorkspace) continue
        const diffText = remoteWorkspace
          ? (await remoteWorkspace.getHeadDiff().catch(() => '')) || item.inlineContent || ''
          : await new Promise<string>((resolve) => {
              execFile(
                'git',
                ['diff', '--stat', '--patch', 'HEAD'],
                { cwd: workspaceGuard!.getRoot(), windowsHide: true, maxBuffer: 2 * 1024 * 1024 },
                (err, stdout) => {
                  if (err) {
                    resolve(item.inlineContent || '')
                    return
                  }
                  resolve(String(stdout || '').trim() || item.inlineContent || '')
                },
              )
            })
        if (diffText) {
          blocks.push(`[引用未提交 Diff (@diff)]\n${diffText.slice(0, 8000)}`)
        }
      } else if (item.kind === 'terminal' && item.inlineContent?.trim()) {
        blocks.push(
          `[引用最近终端输出 (@terminal)]\n${item.inlineContent.trim().slice(-6000)}`,
        )
      } else if (item.kind === 'mcp-resource') {
        if (item.inlineContent?.trim()) {
          blocks.push(
            `[引用 MCP 资源 ${item.label}]\n${item.inlineContent.trim().slice(0, 16000)}`,
          )
        } else if (this.readMcpResource) {
          const sepIdx = item.value.indexOf('::')
          if (sepIdx > 0) {
            const serverId = item.value.slice(0, sepIdx)
            const uri = item.value.slice(sepIdx + 2)
            try {
              const res = await this.readMcpResource(serverId, uri)
              const body = res.items
                .map((chunk) =>
                  typeof chunk.text === 'string'
                    ? chunk.text
                    : `[二进制资源 ${chunk.mimeType || 'binary'}, ${chunk.byteLength || 0} bytes]`,
                )
                .join('\n\n')
                .trim()
              if (body) {
                blocks.push(
                  `[引用 MCP 资源 ${item.label} (${res.serverName} · ${res.uri})]\n${body.slice(0, 16000)}`,
                )
              }
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err)
              blocks.push(`[引用 MCP 资源失败 ${item.label}]: ${msg}`)
            }
          }
        }
      } else if (item.kind === 'kb') {
        const rawVal = item.value.trim()
        let kbId = ''
        let docId = ''
        if (rawVal.startsWith('kbdoc:')) {
          const rest = rawVal.slice(6)
          const sep = rest.indexOf('::')
          if (sep > 0) {
            kbId = rest.slice(0, sep)
            docId = rest.slice(sep + 2)
          }
        } else if (rawVal.startsWith('kb:')) {
          kbId = rawVal.slice(3)
        } else {
          kbId = rawVal
        }
        if (kbId && !mentionKbIds.includes(kbId)) mentionKbIds.push(kbId)
        if (docId && !mentionDocIds.includes(docId)) mentionDocIds.push(docId)
      } else if (item.kind === 'file' && hasWorkspace) {
        blocks.push(`[引用工作区文件]: ${path.posix.normalize(item.value.replace(/\\/g, '/'))}`)
      }
    }

    if (
      (mentionKbIds.length > 0 || mentionDocIds.length > 0) &&
      this.cloudSyncClient?.hasCredentials()
    ) {
      const searchQuery = userPrompt.trim().slice(0, 300) || '架构规范与核心设计'
      try {
        const [kbList, hits] = await Promise.all([
          this.cloudSyncClient.listKnowledgeBases(undefined, abortSignal).catch(() => []),
          this.cloudSyncClient.searchKnowledgeBases(
            {
              query: searchQuery,
              knowledgeBaseIds: mentionKbIds.length > 0 ? mentionKbIds : undefined,
              documentIds: mentionDocIds.length > 0 ? mentionDocIds : undefined,
              limit: 5,
              mode: 'hybrid',
              enableRerank: true,
            },
            undefined,
            abortSignal,
          ),
        ])
        const kbNameMap = new Map(kbList.map((k) => [k.id, k.name]))
        if (hits.length > 0) {
          const mapped: CloudRagCitationItem[] = hits.map((hit) => ({
            chunkId: hit.chunkId,
            documentId: hit.documentId,
            documentTitle: hit.documentTitle || '未命名文档',
            knowledgeBaseId: hit.knowledgeBaseId,
            knowledgeBaseName:
              hit.knowledgeBaseName || kbNameMap.get(hit.knowledgeBaseId) || '云端知识库',
            chunkIndex: hit.chunkIndex,
            content: hit.content,
            score: Number(hit.score ?? 0),
            hitSource: hit.hitSource || 'hybrid',
            highlights: hit.highlights,
            pageNumber: hit.pageNumber ?? null,
          }))
          kbCitations.push(...mapped)
          const formattedHits = mapped
            .map(
              (c, idx) =>
                `- [云端引用 #${idx + 1} · ${c.knowledgeBaseName} / ${c.documentTitle} #${c.chunkIndex}, chunkId=${c.chunkId}, 相关度=${c.score.toFixed(3)}]\n${c.content}`,
            )
            .join('\n\n')
          blocks.push(`[引用云端知识库 @kb 检索上下文]\n${formattedHits}`)
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        blocks.push(`[引用云端知识库 @kb 检索失败]: ${msg}`)
      }
    }

    return {
      textBlock: blocks.join('\n\n'),
      kbCitations,
      mentionKbIds,
      mentionDocIds,
    }
  }

  /**
   * 当用户通过句首或句中 /<skill-name> 显式触发工程技能时，首轮直接执行 Stage 2 正文注入
   */
  private async buildActivatedSkillsBlock(
    prompt: string,
    explicitNames?: string[],
    onlyGlobalSkills = false,
  ): Promise<string> {
    if (!this.skillRegistry || !this.skillRegistry.hasSkills()) return ''

    const catalogNames = new Set(
      this.skillRegistry
        .getCatalogSnapshot()
        .skills.filter((s) => (!onlyGlobalSkills ? true : s.scope === 'global'))
        .map((s) => s.name),
    )
    const requested = new Set<string>(
      (explicitNames || []).map((name) => name.trim().toLowerCase()).filter(Boolean),
    )

    // 支持句首与句中多处 /<skill-name> 提及（如「深度分析代码并阅读 /read-aichat 恢复上下文」）
    const slashTokenRe =
      /(?:^|\s)\/([a-z0-9][a-z0-9_-]{0,63})(?=$|[\s,，。；;!?！？)）])/gi
    let match: RegExpExecArray | null
    while ((match = slashTokenRe.exec(prompt)) !== null) {
      const candidate = match[1].toLowerCase()
      if (catalogNames.has(candidate)) {
        requested.add(candidate)
      }
    }

    if (requested.size === 0) return ''

    const blocks: string[] = []
    for (const skillName of Array.from(requested).slice(0, 3)) {
      if (!catalogNames.has(skillName)) continue
      const detail = await this.skillRegistry.loadSkillDetail(skillName)
      const resourceHint =
        detail.resourceFiles.length > 0
          ? `\n[附属参考文件（可按需用 load_skill 读取）]: ${detail.resourceFiles.join(', ')}`
          : ''
      blocks.push(
        `[已显式激活工程技能: /${detail.summary.name} (${detail.summary.relativePath})]\n${detail.body}${resourceHint}`,
      )
    }
    return blocks.join('\n\n')
  }
}
