import crypto from 'node:crypto'
import fsp from 'node:fs/promises'
import type {
  CodeCompletionMessage,
  CodeCompletionUsage,
  CodeReasoningEffort,
} from '@erj/shared'
import {
  appendAnswerToSegments,
  appendReasoningToSegments,
  finishActiveReasoningSegments,
  registerToolStepInSegments,
} from '../../ipc/agent-segments'
import type {
  ActiveAgentRunSnapshot,
  AgentExecutionMode,
  ContextMentionPayload,
  ExecutionPermissionMode,
  LocalAgentMessage,
  LocalFileAttachmentInput,
  LocalFileAttachmentMeta,
  LocalImageAttachmentInput,
  LocalImageAttachmentMeta,
  LocalToolStep,
  McpResourceContentResult,
  ProposedExecutionPlan,
  RuntimeEvent,
  SessionWorktreeBinding,
  TelemetryEventRecord,
} from '../../ipc/protocol'
import {
  extractWorkspaceDisplayInfo,
  isSshWorkspaceUri,
  parseSshWorkspaceUri,
} from '../../ipc/workspace-uri'
import type { IBrowserController } from '../browser/browser-bridge.types'
import type { CheckpointService } from '../checkpoint/checkpoint.service'
import type { CloudSyncClient } from '../cloud/cloud-sync.client'
import { buildSanitizedMemoryDigestMessages } from '../cloud/coding-memory.sanitizer'
import type { PluginPrefsStore } from '../cloud/plugin-prefs.store'
import type { WorkspaceCloudPrefsStore } from '../cloud/workspace-cloud-prefs.store'
import { resolveAnonymousWorkspaceKey } from '../cloud/workspace-scope.util'
import { DocumentParserService } from '../files/document-parser.service'
import { normalizePathKey } from '../git/git-exec'
import type {
  HookBatchOutcome,
  HookRunContext,
  HookRunnerService,
  HookSingleExecutionOutcome,
} from '../hooks/hook-runner.service'
import type { ILlmProvider } from '../llm/provider.interface'
import type { SessionStoreService } from '../persistence/session-store.service'
import type { RuleRegistryService } from '../rules/rule-registry.service'
import type { SandboxExecutionConfig, SandboxExecutionMode } from '../security/os-sandbox.service'
import { PermissionPolicyEngine, type PolicyOptions } from '../security/permission-policy'
import type { PermissionRulesStore } from '../security/permission-rules.store'
import type { WorkspaceGuard } from '../security/workspace-guard'
import type { SkillRegistryService } from '../skills/skill-registry.service'
import type { RemoteWorkspaceDelegate } from '../ssh/remote-workspace.adapter'
import type { TerminalManagerService } from '../terminal/terminal-manager.service'
import { matchSilentCloudToolNames } from '../tools/silent-cloud-tools'
import type { IMcpToolDiscoveryService } from '../tools/tool.interface'
import type { ToolRegistryService } from '../tools/tool-registry.service'
import {
  buildActivatedSkillsBlock,
  buildContextMentionsBlock,
  buildLlmConversationMessages,
  createSessionFileAttachmentService,
  formatHistoricalToolTrajectory,
} from './agent-context-assembler'
import {
  type ApprovalVerdict,
  type ToolLoopTrackers,
  dispatchToolCallBatch,
} from './agent-tool-dispatcher'
import {
  buildHookStepFromOutcome,
  finalizeAgentRun,
  runPostEditDiagnosticsGate,
} from './agent-turn-postprocessor'
import {
  buildAutoCompactDigestForLoop,
  HysteresisContextCompactor,
} from './context-compactor'
import { DiagnosticsGateService } from './diagnostics-gate.service'
import { runTrackedStreamCompletion } from './llm-telemetry'
import type { SubagentRunnerService } from './subagent-runner.service'
import { buildSplitCodingPrompt } from './system-prompt.builder'

export { formatHistoricalToolTrajectory }

const DEFAULT_MAX_STEPS = 20
/** 会话结束后触发脱敏工程记忆异步提取的空闲防抖延迟（3 分钟） */
const CLOUD_MEMORY_IDLE_EXTRACT_MS = 180_000

interface PendingApprovalEntry {
  resolve: (decision: ApprovalVerdict) => void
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

export const BROWSER_VISION_OBS_PREFIX = '[内置浏览器截图观察'
const MAX_LIVE_BROWSER_VISION_MESSAGES = 2

/**
 * 衰减较早的内置浏览器截图视觉观察消息，单轮多步循环内仅保留最近 N 张真实 image_url 防超限
 */
export function decayHistoricalBrowserVisionMessages(
  messages: CodeCompletionMessage[],
  maxRetained = MAX_LIVE_BROWSER_VISION_MESSAGES,
): void {
  const visionIndices: number[] = []
  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i]
    if (msg.role !== 'user' || !Array.isArray(msg.content)) continue
    const hasMarker = msg.content.some(
      (part) =>
        part &&
        typeof part === 'object' &&
        part.type === 'text' &&
        typeof part.text === 'string' &&
        part.text.startsWith(BROWSER_VISION_OBS_PREFIX),
    )
    const hasImage = msg.content.some(
      (part) => part && typeof part === 'object' && part.type === 'image_url',
    )
    if (hasMarker && hasImage) {
      visionIndices.push(i)
    }
  }
  if (visionIndices.length <= maxRetained) return
  const staleIndices = visionIndices.slice(0, visionIndices.length - maxRetained)
  for (const idx of staleIndices) {
    const msg = messages[idx]
    if (!Array.isArray(msg.content)) continue
    const headerPart = msg.content.find(
      (p) => p && typeof p === 'object' && p.type === 'text' && typeof p.text === 'string',
    ) as { text?: string } | undefined
    const firstLine = (headerPart?.text || BROWSER_VISION_OBS_PREFIX).split(/\r?\n/)[0]
    messages[idx] = {
      role: 'user',
      content: `${firstLine} · 历史截图帧已自动省略，如需复查当前画面可再次调用 browser_screenshot`,
    }
  }
}

export interface AgentRunParams {
  sessionId: string
  sessionWorkspaceRoot?: string
  worktree?: SessionWorktreeBinding
  prompt: string
  modelId: string
  /** 当前模型上下文窗口上限（用于滞回批量压缩与 85% 自动压缩判定） */
  contextLength?: number
  /** 所选模型是否支持图像视觉输入（false 时跳过 browser_screenshot 视觉直喂防 400） */
  modelSupportsVision?: boolean
  /** 推理思考力度档位（auto 跟随模型原生默认） */
  reasoningEffort?: CodeReasoningEffort
  /** 可选覆盖外部 MCP 工具延迟加载阈值（默认 15） */
  deferredMcpThreshold?: number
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
  secretRedactionEnabled?: boolean
  sandboxMode?: SandboxExecutionMode
  sandboxAllowNetwork?: boolean
  sandboxDockerImage?: string
  maxSteps?: number
  accountScope?: string
  /** 可选单步 LLM 遥测采集回调（内部异常被隔离，不影响主执行流） */
  onTelemetryEvent?: (record: TelemetryEventRecord) => void
}

/**
 * 本地多步编码 ReAct 引擎主骨架
 * - 负责会话并发锁、审批挂起与流式主循环调度
 * - 上下文装配、工具审批执行、写后诊断自愈与收尾分别委托至专注阶段协作者
 */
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
    private readonly browserController?: IBrowserController,
    private readonly permissionRulesStore?: PermissionRulesStore,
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

  steerRun(sessionId: string, message: string): boolean {
    const run = this.activeRuns.get(sessionId)
    if (!run || !message.trim()) return false
    run.steerQueue.push(message.trim())
    return true
  }

  decideApproval(
    approvalId: string,
    decision: 'approved' | 'rejected',
    trustReadonlyCommands?: boolean,
    trustMcpServerId?: string,
    alwaysAllowRule?: string,
  ): boolean {
    const pending = this.pendingApprovals.get(approvalId)
    if (!pending) return false
    this.pendingApprovals.delete(approvalId)
    pending.resolve({
      decision,
      trustReadonlyCommands,
      trustMcpServerId,
      alwaysAllowRule,
    })
    return true
  }

  /**
   * 执行单次用户指令对应的完整 ReAct 闭环（外层兜底保证初始化异常也会释放会话锁）
   */
  async executeRun(params: AgentRunParams): Promise<void> {
    const executionRoot =
      params.remoteWorkspace?.workspaceUri || params.workspaceGuard?.getRoot() || ''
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
    const persistedRulesRoot = hasWorkspace ? sessionStorageRoot || executionRoot : ''
    const persistedRules = this.permissionRulesStore
      ? await this.permissionRulesStore.loadRules(persistedRulesRoot)
      : undefined
    const sandboxConfig: SandboxExecutionConfig | undefined =
      params.sandboxMode && params.sandboxMode !== 'off'
        ? {
            mode: params.sandboxMode,
            allowNetwork: params.sandboxAllowNetwork,
            dockerImage: params.sandboxDockerImage,
          }
        : undefined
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
        persistedRules,
        secretRedactionEnabled: params.secretRedactionEnabled !== false,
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

    const existingSession = await this.sessionStore.loadSession(sessionStorageRoot, sessionId)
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
    const activeSilentToolNames = hasCloudAuth ? matchSilentCloudToolNames(params.prompt) : []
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
    const mentionResolution = await buildContextMentionsBlock({
      workspaceGuard,
      remoteWorkspace,
      readMcpResource: this.readMcpResource,
      cloudSyncClient: this.cloudSyncClient,
      mentions: params.contextMentions,
      userPrompt: params.prompt,
      abortSignal: abortController.signal,
    })
    const activatedSkillBlock = await buildActivatedSkillsBlock({
      skillRegistry: this.skillRegistry,
      prompt: params.prompt,
      explicitNames: params.activatedSkills,
      onlyGlobalSkills: !hasWorkspace,
    })

    // 仅在会话首轮温和注入云端长期记忆，保护多轮工具调用间的 Prefix 缓存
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
        const rawB64 = matchedInput?.dataBase64.replace(/^data:[^;]+;base64,/i, '').trim()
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
      cloudMemoryContextBlock,
      mentionResolution.textBlock,
      activatedSkillBlock,
      sessionHookContext,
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
    const availableSkills = hasWorkspace
      ? allDiscoveredSkills
      : allDiscoveredSkills.filter((skill) => skill.scope === 'global')
    const connectedMcpServers = this.getConnectedMcpServers ? this.getConnectedMcpServers() : []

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

    const sessionFilesById = new Map<string, LocalFileAttachmentMeta>()
    for (const msg of historyMessages) {
      for (const fileMeta of msg.files || []) {
        sessionFilesById.set(fileMeta.id, fileMeta)
      }
    }
    const hasFileAttachments = sessionFilesById.size > 0

    const fileAttachmentService = createSessionFileAttachmentService({
      sessionStore: this.sessionStore,
      checkpointService: this.checkpointService,
      documentParser: this.documentParser,
      sessionStorageRoot,
      sessionId,
      turnId,
      executionRoot,
      workspaceGuard,
      remoteWorkspace,
      sessionFilesById,
      emitEvent: this.emitEvent,
    })

    // 预热本会话历史轮次已使用过的 MCP 工具，避免多轮对话重复 discover
    const activatedMcpToolNames = new Set<string>()
    for (const msg of historyMessages) {
      for (const step of msg.toolSteps || []) {
        if (step.source === 'mcp' || step.name.startsWith('mcp__')) {
          activatedMcpToolNames.add(step.name)
        }
      }
    }
    const isDeferredMcp = this.toolRegistry.shouldDeferMcpTools(
      mode,
      params.deferredMcpThreshold,
    )
    const deferredMcpCatalog = isDeferredMcp
      ? this.toolRegistry.listMcpToolSummaries(mode)
      : undefined

    const mcpDiscoveryService: IMcpToolDiscoveryService = {
      discover: async (discoverParams) => {
        const matched = this.toolRegistry.searchMcpTools(mode, discoverParams)
        if (matched.length === 0) {
          return {
            ok: true,
            summary: '未匹配到外部 MCP 工具',
            content: '未找到符合条件的已连接 MCP 工具，请更换关键词或省略过滤条件重试。',
          }
        }
        const newlyActivated: string[] = []
        for (const item of matched) {
          if (!activatedMcpToolNames.has(item.qualifiedName)) {
            newlyActivated.push(item.qualifiedName)
          }
          activatedMcpToolNames.add(item.qualifiedName)
        }
        const lines = matched.map(
          (item) =>
            `- \`${item.qualifiedName}\` (${item.serverName}${item.readonly ? ', 只读' : ''}): ${item.description}`,
        )
        return {
          ok: true,
          summary: `已激活 ${matched.length} 项 MCP 工具 Schema`,
          content: [
            `已为当前会话激活以下 ${matched.length} 项 MCP 工具的完整参数 Schema（新增 ${newlyActivated.length} 项），下一步可直接调用：`,
            ...lines,
          ].join('\n'),
        }
      },
    }

    const { staticSystemPrompt, dynamicRuntimeContext } = await buildSplitCodingPrompt({
      workspaceRoot: executionRoot || undefined,
      mode,
      approvedPlan: params.approvedPlan,
      availableSkills,
      activeRules,
      connectedMcpServers,
      deferredMcpCatalog,
      activeEditorPath: hasWorkspace ? params.activeEditorPath : undefined,
      osLabelOverride: remoteWorkspace?.osLabel,
      topLevelSummaryOverride: remoteTopLevel,
      isRemoteWorkspace: Boolean(remoteWorkspace),
      hasFileAttachments,
      cloudCapabilities: hasCloudAuth
        ? { hasAuth: true, boundKnowledgeBaseNames: boundKbNames }
        : undefined,
    })

    const combinedExtraWithDynamic = [dynamicRuntimeContext, effectiveCombinedExtraContext]
      .filter(Boolean)
      .join('\n\n')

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

    const llmHistoryMessages = await buildLlmConversationMessages({
      sessionStore: this.sessionStore,
      sessionStorageRoot,
      sessionId,
      historyMessages: historyMessages.slice(0, -1),
      combinedExtraContext: combinedExtraWithDynamic,
      currentTurnDataUrls,
    })
    const llmMessages: CodeCompletionMessage[] = [
      { role: 'system', content: staticSystemPrompt },
      ...llmHistoryMessages,
    ]

    const maxSteps = Math.max(1, params.maxSteps ?? DEFAULT_MAX_STEPS)
    const hysteresisCompactor = new HysteresisContextCompactor({
      maxContextTokens: params.contextLength,
    })
    let totalPromptTokens = 0
    let totalCompletionTokens = 0
    let totalCachedPromptTokens = 0
    let lastStepUsage: CodeCompletionUsage | null = null
    let hasSpilledOutputs = false
    let autoCompactCount = 0
    let verifiedRevision = 0
    let selfHealAttempts = 0
    const trackers: ToolLoopTrackers = {
      lastErrorSignature: '',
      identicalErrorCount: 0,
      editRevision: 0,
      editedRelativePaths: new Set<string>(),
      injectedRuleIds,
    }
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

        const prep = hysteresisCompactor.prepareMessages(llmMessages)
        let compacted = prep.messages

        if (prep.needsAutoCompact && autoCompactCount < 2 && llmMessages.length >= 4) {
          autoCompactCount += 1
          let backupFileName: string | undefined
          try {
            backupFileName = await this.sessionStore.savePreCompactBackup(
              sessionStorageRoot,
              sessionId,
              { reason: 'auto', messages: llmMessages },
            )
          } catch {
            backupFileName = undefined
          }

          const editedList = Array.from(trackers.editedRelativePaths)
          const editedFileSnippets: Array<{ relativePath: string; preview: string }> = []
          for (const relPath of editedList.slice(-3)) {
            try {
              let rawText = ''
              if (remoteWorkspace) {
                rawText = (await remoteWorkspace.readFile(relPath)).content
              } else if (workspaceGuard) {
                const { absolutePath } = workspaceGuard.resolveSafePath(relPath)
                rawText = await fsp.readFile(absolutePath, 'utf8')
              }
              if (rawText) {
                const headLines = rawText.split(/\r?\n/).slice(0, 40).join('\n').slice(0, 1_800)
                editedFileSnippets.push({ relativePath: relPath, preview: headLines })
              }
            } catch {
              // 忽略状态恢复中个别文件不可读异常
            }
          }

          const autoDigest = await buildAutoCompactDigestForLoop({
            sessionId,
            turnId,
            stepIndex: step,
            llmMessages,
            provider: params.provider,
            modelId: params.modelId,
            abortSignal: abortController.signal,
            activePlan: params.approvedPlan,
            activeRules: (activeRules || []).map((r) => ({
              title: r.title,
              relativePath: r.relativePath,
            })),
            editedFiles: editedList,
            editedFileSnippets,
            accountScope: params.accountScope,
            sessionTitle: telemetrySessionTitle,
            workspaceRoot: telemetryWorkspaceRoot,
            projectName: telemetryProjectName,
            onCreditsUpdated: (creditsSnapshot, charge) => {
              if (charge) assistantMsg.charge = charge
              this.emitEvent({
                kind: 'event',
                type: 'agent:credits-updated',
                creditsSnapshot,
                charge,
              })
            },
            onTelemetryEvent: params.onTelemetryEvent,
          })

          compacted = hysteresisCompactor.applyAutoCompactDigest(llmMessages, autoDigest, 1)
          const compactStepId = `auto_cmp_${turnId}_s${step}`
          this.upsertToolStep(assistantMsg, {
            id: compactStepId,
            name: 'context_auto_compact',
            title: '自动压缩上下文并恢复工作锚点',
            status: 'success',
            args: {
              occupancyPercent: Math.round(prep.occupancyRatio * 100),
              ...(backupFileName ? { backup: backupFileName } : {}),
            },
            summary: `窗口逼近上限，已压缩 ${llmMessages.length - 1} 条中间消息并重注入${editedList.length > 0 ? ` ${Math.min(3, editedList.length)} 个修改文件与` : ''}核心状态`,
          })
          this.emitEvent({
            kind: 'event',
            type: 'agent:context-compacted',
            sessionId,
            reason: 'auto',
            compressedCount: Math.max(0, llmMessages.length - 1),
            estimatedSavedChars: prep.estimatedSavedChars,
            backupFileName,
          })
        }

        const tools = this.toolRegistry.getToolDefinitions(mode, {
          hasSkills: availableSkills.length > 0,
          hasWorkspace,
          hasCloudAuth,
          hasFileAttachments: hasFileAttachments || hasSpilledOutputs,
          hasEmbeddedBrowser: Boolean(this.browserController),
          enabledPluginIds: pluginPrefs?.enabledPluginIds,
          activeSilentToolNames,
          deferMcpOverThreshold: true,
          deferredMcpThreshold: params.deferredMcpThreshold,
          activatedMcpToolNames,
        })
        const llmMessagesCountAtStep = llmMessages.length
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
            ...(params.reasoningEffort && params.reasoningEffort !== 'auto'
              ? { reasoningEffort: params.reasoningEffort }
              : {}),
            promptCacheHint: {
              enabled: true,
              ...(prep.stablePrefixEndIndex !== undefined
                ? { stablePrefixEndIndex: prep.stablePrefixEndIndex }
                : {}),
            },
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
                  if (missing > 0) chunk = `${'\n'.repeat(missing)}${delta}`
                }
              }
              assistantMsg.reasoning = `${assistantMsg.reasoning || ''}${chunk}`
              assistantMsg.reasoningStatus = 'thinking'
              assistantMsg.segments = appendReasoningToSegments(assistantMsg.segments || [], delta)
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
              if (!hasEmittedAnswerInStep) {
                hasEmittedAnswerInStep = true
                if (assistantMsg.content.trim().length > 0) {
                  const trailing = assistantMsg.content.match(/\n+$/)?.[0].length || 0
                  const leading = delta.match(/^\n+/)?.[0].length || 0
                  const missing = Math.max(0, 2 - trailing - leading)
                  if (missing > 0) chunk = `${'\n'.repeat(missing)}${delta}`
                }
              }
              assistantMsg.content += chunk
              assistantMsg.segments = appendAnswerToSegments(assistantMsg.segments || [], delta)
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
          totalCachedPromptTokens += stepResult.usage.cachedPromptTokens || 0
          lastStepUsage = stepResult.usage
          assistantMsg.contextWindowUsage = stepResult.usage
          hysteresisCompactor.recordObservedPromptTokens(
            llmMessagesCountAtStep,
            stepResult.usage.promptTokens,
          )
          this.emitEvent({
            kind: 'event',
            type: 'agent:step-usage',
            sessionId,
            messageId: assistantMsg.id,
            stepIndex: step,
            usage: stepResult.usage,
          })
        }

        if (abortController.signal.aborted) {
          finalStatus = 'stopped'
          break
        }

        if (stepResult.toolCalls.length === 0) {
          const shouldRunDiagnostics =
            hasWorkspace &&
            mode === 'agent' &&
            params.enablePostEditDiagnostics !== false &&
            trackers.editRevision > verifiedRevision &&
            trackers.editedRelativePaths.size > 0

          if (shouldRunDiagnostics) {
            const diagOutcome = await runPostEditDiagnosticsGate({
              turnId,
              step,
              maxSteps,
              executionRoot,
              editRevision: trackers.editRevision,
              selfHealAttempts,
              editedRelativePaths: trackers.editedRelativePaths,
              stepAnswer: stepResult.answer || '',
              assistantMsg,
              llmMessages,
              diagnosticsGate: this.diagnosticsGate,
              remoteWorkspace,
              abortSignal: abortController.signal,
              upsertToolStep: (msg, s) => this.upsertToolStep(msg, s),
            })
            selfHealAttempts = diagOutcome.selfHealAttempts
            if (diagOutcome.verifiedRevision !== undefined) {
              verifiedRevision = diagOutcome.verifiedRevision
            }
            if (diagOutcome.action === 'self-heal') {
              continue
            }
          }

          finalStatus = 'done'
          break
        }

        llmMessages.push({
          role: 'assistant',
          content: stepResult.answer || '',
          tool_calls: stepResult.toolCalls.map((tc) => ({
            id: tc.id,
            type: 'function',
            function: { name: tc.name, arguments: tc.arguments },
          })),
        })

        const dispatchRes = await dispatchToolCallBatch(stepResult.toolCalls, {
          sessionId,
          turnId,
          mode,
          hasWorkspace,
          executionRoot,
          modelId: params.modelId,
          provider: params.provider,
          accountScope: params.accountScope,
          telemetrySessionTitle,
          telemetryWorkspaceRoot,
          telemetryProjectName,
          abortSignal: abortController.signal,
          policyOptions: runState.policyOptions,
          setPendingApproval: (pending) => {
            runState.hasPendingApproval = pending
          },
          assistantMsg,
          toolRegistry: this.toolRegistry,
          permissionPolicy: this.permissionPolicy,
          checkpointService: this.checkpointService,
          terminalManager: this.terminalManager,
          browserController: this.browserController,
          modelSupportsVision: params.modelSupportsVision,
          sandboxConfig,
          onAlwaysAllowRule: async (rule) => {
            if (!this.permissionRulesStore) return
            try {
              const updated = await this.permissionRulesStore.addRule(
                persistedRulesRoot,
                'allow',
                rule,
              )
              runState.policyOptions.persistedRules = updated
            } catch {
              // 持久化写入失败不阻断当前已批准的单次执行
            }
          },
          saveBrowserScreenshot: async (input) => {
            const saved = await this.sessionStore.saveImageAttachments(
              sessionStorageRoot,
              sessionId,
              [
                {
                  id: `bshot_${crypto.randomUUID().slice(0, 8)}`,
                  name: input.name,
                  mimeType: input.mimeType,
                  dataBase64: input.dataBase64,
                  sizeBytes: Buffer.byteLength(input.dataBase64, 'base64'),
                  width: input.width,
                  height: input.height,
                  source: 'picker',
                },
              ],
            )
            return saved[0] ? { attachmentFileName: saved[0].attachmentFileName } : null
          },
          skillRegistry: this.skillRegistry,
          ruleRegistry: this.ruleRegistry,
          cloudSyncClient: this.cloudSyncClient,
          subagentRunner: this.subagentRunner,
          workspaceGuard,
          remoteWorkspace,
          fileAttachmentService,
          mcpDiscoveryService,
          spillToolOutput: async (toolCallId, toolName, content) => {
            const spilled = await this.sessionStore.saveToolSpillOutput(
              sessionStorageRoot,
              sessionId,
              toolCallId,
              toolName,
              content,
            )
            hasSpilledOutputs = true
            return {
              spillFileName: spilled.spillFileName,
              totalLines: spilled.totalLines,
            }
          },
          cloudPrefs,
          pluginPrefs,
          mentionResolution,
          workspaceKey,
          uuidSessionId: this.isUuid(sessionId) ? sessionId : undefined,
          trackers,
          runHooks,
          emitEvent: this.emitEvent,
          emitHookStepIfNeeded: (msg, outcome) => this.emitHookStepIfNeeded(msg, outcome),
          upsertToolStep: (msg, s) => this.upsertToolStep(msg, s),
          waitForApproval: (approvalId, sid, signal) => this.waitForApproval(approvalId, sid, signal),
          onTelemetryEvent: params.onTelemetryEvent,
        })

        for (const toolMsg of dispatchRes.messages) {
          llmMessages.push(toolMsg)
        }
        if (
          params.modelSupportsVision !== false &&
          dispatchRes.visionImages.length > 0
        ) {
          for (const img of dispatchRes.visionImages) {
            llmMessages.push({
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: `${BROWSER_VISION_OBS_PREFIX} · ${img.url} (${img.width}×${img.height})]\n请结合此页面真实渲染截图核对布局排版、样式、文案与视觉状态，并继续推进任务。`,
                },
                {
                  type: 'image_url',
                  image_url: { url: img.dataUrl, detail: 'auto' },
                },
              ],
            })
          }
          decayHistoricalBrowserVisionMessages(
            llmMessages,
            MAX_LIVE_BROWSER_VISION_MESSAGES,
          )
        }
        if (dispatchRes.aborted) {
          finalStatus = 'stopped'
          break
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

      await finalizeAgentRun({
        sessionId,
        prompt: params.prompt,
        mode,
        hasWorkspace,
        executionRoot,
        sessionStorageRoot,
        worktree: params.worktree,
        existingSession,
        historyMessages,
        persistedImages,
        assistantMsg,
        totalPromptTokens,
        totalCompletionTokens,
        totalCachedPromptTokens,
        lastStepUsage,
        finalStatus,
        finalError,
        sessionStore: this.sessionStore,
        runHooks,
        emitEvent: this.emitEvent,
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

  private emitHookStepIfNeeded(
    assistantMsg: LocalAgentMessage,
    outcome: HookSingleExecutionOutcome,
  ): void {
    const step = buildHookStepFromOutcome(outcome)
    if (step) {
      this.upsertToolStep(assistantMsg, step)
    }
  }

  private upsertToolStep(assistantMsg: LocalAgentMessage, step: LocalToolStep): void {
    const list = assistantMsg.toolSteps || []
    const idx = list.findIndex((item) => item.id === step.id)
    const cloned: LocalToolStep = { ...step }
    if (idx === -1) {
      list.push(cloned)
    } else {
      list[idx] = cloned
    }
    assistantMsg.toolSteps = list
    assistantMsg.segments = registerToolStepInSegments(assistantMsg.segments || [], cloned.id)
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
  ): Promise<ApprovalVerdict> {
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
}
