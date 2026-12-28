import type {
  ChatCreditChargeSummary,
  CodeCompletionUsage,
  CodeReasoningEffort,
  SharedMemoryCategory,
  SharedMemorySource,
  SharedPptStylePreference,
  SharedPresentationSummary,
  SharedPresentationThemeId,
  UserCreditsSnapshot,
} from '@erj/shared'
import type {
  AgentExecutionMode,
  ByokProviderConfig,
  ContextMentionPayload,
  ExecutionPermissionMode,
  FileDiffRecord,
  LocalAgentMessage,
  LocalAgentSegment,
  LocalFileAttachmentInput,
  LocalGeneratedArtifact,
  LocalImageAttachmentInput,
  LocalImageMimeType,
  LocalToolStep,
  ProposedExecutionPlan,
  SandboxExecutionMode,
  SubagentExecutionSnapshot,
} from './agent-session.types'
import type {
  TelemetryEventRecord,
  TelemetryExportFormat,
  TelemetryQueryFilter,
  WorkspaceCloudPrefs,
} from './cloud-telemetry.types'
import type {
  HookCatalogSnapshot,
  HookDryRunInput,
  HookExecutionLogEntry,
  HookSaveInput,
  HookScope,
  McpLogEntry,
  McpServerRuntimeState,
  McpServerSaveInput,
  RuleCatalogSnapshot,
  RuleSaveInput,
  SkillCatalogSnapshot,
} from './ecosystem.types'
import type {
  SshAuthPromptPayload,
  SshHostSaveInput,
  SshHostView,
  SshLogEntry,
} from './ssh-terminal.types'
import type {
  GitDiffScope,
  GitWorktreeMergeStrategy,
  SessionWorktreeBinding,
} from './workspace-git.types'

/**
 * 工作区与 Git / Worktree RPC 请求子集
 */
export type WorkspaceRuntimeRequest =
  | { id: string; type: 'workspace:set-root'; rootPath: string }
  | { id: string; type: 'workspace:list-tree'; relativePath?: string; maxDepth?: number }
  | { id: string; type: 'workspace:list-files'; query?: string; maxResults?: number }
  | {
      id: string
      type: 'workspace:resolve-file'
      rawPath: string
      hintPaths?: string[]
    }
  | { id: string; type: 'workspace:read-file'; relativePath: string }
  | { id: string; type: 'workspace:read-image-file'; relativePath: string }
  | {
      id: string
      type: 'workspace:write-file'
      relativePath: string
      content: string
    }
  | {
      id: string
      type: 'workspace:create-entry'
      entryType: 'file' | 'directory'
      relativePath: string
    }
  | {
      id: string
      type: 'workspace:rename-entry'
      oldRelativePath: string
      newRelativePath: string
    }
  | {
      id: string
      type: 'workspace:delete-entry'
      relativePath: string
    }
  | { id: string; type: 'workspace:git-status' }
  | { id: string; type: 'workspace:git-branches' }
  | { id: string; type: 'workspace:git-checkout'; branch: string; create?: boolean }
  | { id: string; type: 'workspace:search-text'; query: string; maxResults?: number }
  | { id: string; type: 'workspace:search-symbols'; query: string; maxResults?: number }
  | { id: string; type: 'workspace:git-stage'; paths: string[]; stage: boolean }
  | { id: string; type: 'workspace:git-discard'; paths: string[] }
  | { id: string; type: 'workspace:git-commit'; message: string }
  | {
      id: string
      type: 'workspace:generate-commit-message'
      apiBaseUrl: string
      jwtToken: string
      userId?: string
      modelId: string
      byokConfig?: {
        enabled: boolean
        baseUrl: string
        apiKey: string
        modelId: string
      }
    }
  | {
      id: string
      type: 'workspace:git-file-diff'
      relativePath: string
      scope?: GitDiffScope
    }
  | { id: string; type: 'workspace:git-log'; limit?: number }
  | { id: string; type: 'workspace:git-commit-files'; hash: string }
  | {
      id: string
      type: 'workspace:git-commit-file-diff'
      hash: string
      relativePath: string
    }
  | { id: string; type: 'workspace:git-fetch' }
  | { id: string; type: 'workspace:git-pull' }
  | { id: string; type: 'workspace:git-push' }
  | { id: string; type: 'workspace:git-worktree-list' }
  | {
      id: string
      type: 'workspace:git-worktree-create'
      branch: string
      baseBranch?: string
      copyEnvFiles?: boolean
    }
  | {
      id: string
      type: 'workspace:git-worktree-merge'
      worktreePath: string
      targetBranch: string
      strategy: GitWorktreeMergeStrategy
      commitMessage?: string
      cleanupAfterMerge?: boolean
    }
  | {
      id: string
      type: 'workspace:git-worktree-remove'
      worktreePath: string
      deleteBranch?: boolean
      forceRemove?: boolean
    }

/**
 * Agent 会话、附件、Checkpoint 与终端 RPC 请求子集
 */
export type AgentTerminalRuntimeRequest =
  | {
      id: string
      type: 'agent:start-run'
      sessionId: string
      standalone?: boolean
      sessionWorkspaceRoot?: string
      executionWorkspaceRoot?: string
      worktree?: SessionWorktreeBinding
      prompt: string
      modelId: string
      /** 所选模型的上下文窗口上限（用于滞回压缩与自动压缩水位计算） */
      contextLength?: number
      /** 所选模型是否支持图像视觉输入（用于控制 browser_screenshot 视觉直喂降级） */
      modelSupportsVision?: boolean
      /** 推理思考力度档位（auto 跟随模型原生默认） */
      reasoningEffort?: CodeReasoningEffort
      mode: AgentExecutionMode
      apiBaseUrl: string
      jwtToken: string
      userId?: string
      byokConfig?: ByokProviderConfig
      mentionedFiles?: string[]
      contextMentions?: ContextMentionPayload[]
      images?: LocalImageAttachmentInput[]
      files?: LocalFileAttachmentInput[]
      activatedSkills?: string[]
      manualRuleIds?: string[]
      activeEditorPath?: string
      approvedPlan?: ProposedExecutionPlan
      enablePostEditDiagnostics?: boolean
      customDiagnosticsCommand?: string
      permissionMode?: ExecutionPermissionMode
      requireEditApproval?: boolean
      trustReadonlyCommands?: boolean
      /** 工具输出 Secret 自动脱敏开关（默认 true） */
      secretRedactionEnabled?: boolean
      /** OS 级命令执行沙箱档位（默认 off） */
      sandboxMode?: SandboxExecutionMode
      /** 沙箱内是否允许网络访问（默认 true） */
      sandboxAllowNetwork?: boolean
      /** Docker 沙箱模式镜像（默认 node:22-alpine） */
      sandboxDockerImage?: string
    }
  | { id: string; type: 'agent:list-active-runs' }
  | {
      id: string
      type: 'agent:compact-session'
      sessionId: string
      sessionWorkspaceRoot?: string
      apiBaseUrl: string
      jwtToken: string
      userId?: string
      modelId: string
      /** 可选自定义压缩聚焦指令（来自 /compact <focus>） */
      focus?: string
      byokConfig?: ByokProviderConfig
    }
  | { id: string; type: 'agent:stop-run'; sessionId: string }
  | { id: string; type: 'agent:steer-run'; sessionId: string; message: string }
  | {
      id: string
      type: 'agent:decide-approval'
      approvalId: string
      decision: 'approved' | 'rejected'
      trustReadonlyCommands?: boolean
      trustMcpServerId?: string
      /** 可选：点击「始终允许该前缀」时一并持久化至 .erj/permissions.local.json 的规则 */
      alwaysAllowRule?: string
    }
  | { id: string; type: 'agent:list-sessions' }
  | { id: string; type: 'agent:list-all-sessions'; workspaceRoots: string[] }
  | {
      id: string
      type: 'agent:toggle-pin-session'
      workspaceRoot: string
      sessionId: string
    }
  | {
      id: string
      type: 'agent:rename-session'
      workspaceRoot: string
      sessionId: string
      title: string
    }
  | {
      id: string
      type: 'agent:set-session-unread'
      workspaceRoot: string
      sessionId: string
      unread: boolean
    }
  | {
      id: string
      type: 'agent:set-session-archived'
      workspaceRoot: string
      sessionId: string
      archived: boolean
    }
  | {
      id: string
      type: 'agent:fork-session'
      workspaceRoot: string
      sessionId: string
      title?: string
      worktree?: SessionWorktreeBinding
    }
  | {
      id: string
      type: 'agent:get-session-path'
      workspaceRoot: string
      sessionId: string
    }
  | {
      id: string
      type: 'agent:rewind-session'
      workspaceRoot: string
      sessionId: string
      targetMessageId: string
    }
  | {
      id: string
      type: 'agent:load-session'
      sessionId: string
      workspaceRoot?: string
    }
  | {
      id: string
      type: 'agent:delete-session'
      sessionId: string
      workspaceRoot?: string
    }
  | {
      id: string
      type: 'session:read-attachment'
      workspaceRoot?: string
      sessionId: string
      attachmentFileName: string
      mimeType?: LocalImageMimeType
    }
  | {
      id: string
      type: 'file:inspect-draft'
      sourcePath?: string
      name?: string
      dataBase64?: string
      workspaceRelativePath?: string
    }
  | {
      id: string
      type: 'session:read-file-preview'
      workspaceRoot?: string
      sessionId?: string
      attachmentFileName?: string
      sourcePath?: string
      dataBase64?: string
      workspaceRelativePath?: string
      name?: string
      sheet?: string
      maxRows?: number
      maxLines?: number
    }
  | {
      id: string
      type: 'agent:mark-worktree-cleaned'
      workspaceRoot: string
      worktreePath: string
    }
  | { id: string; type: 'checkpoint:get-turn-diffs'; turnIds: string[] }
  | { id: string; type: 'checkpoint:revert-file'; turnId: string; relativePath: string }
  | { id: string; type: 'checkpoint:revert-turn'; turnId: string }
  | { id: string; type: 'terminal:create'; cols?: number; rows?: number }
  | { id: string; type: 'terminal:write'; terminalId: string; data: string }
  | {
      id: string
      type: 'terminal:resize'
      terminalId: string
      cols: number
      rows: number
    }
  | { id: string; type: 'terminal:kill'; terminalId: string }
  | { id: string; type: 'terminal:kill-background-task'; taskId: string }
  | {
      id: string
      type: 'browser:set-window-visible'
      sessionId: string
      visible: boolean
    }
  | { id: string; type: 'browser:close-session'; sessionId: string }
  | { id: string; type: 'permissions:list-rules'; workspaceRoot?: string }
  | {
      id: string
      type: 'permissions:add-rule'
      workspaceRoot?: string
      list: 'allow' | 'deny'
      rule: string
    }
  | {
      id: string
      type: 'permissions:remove-rule'
      workspaceRoot?: string
      list: 'allow' | 'deny'
      rule: string
    }
  | { id: string; type: 'security:probe-sandbox' }

/**
 * MCP / Skills / Rules / Hooks 生态能力 RPC 请求子集
 */
export type EcosystemRuntimeRequest =
  | { id: string; type: 'mcp:list-servers' }
  | { id: string; type: 'mcp:save-server'; config: McpServerSaveInput }
  | { id: string; type: 'mcp:remove-server'; serverId: string }
  | { id: string; type: 'mcp:toggle-server'; serverId: string; enabled: boolean }
  | { id: string; type: 'mcp:reconnect-server'; serverId: string }
  | { id: string; type: 'mcp:import-json'; rawJson: string }
  | { id: string; type: 'mcp:read-resource'; serverId: string; uri: string }
  | {
      id: string
      type: 'mcp:get-prompt'
      serverId: string
      name: string
      arguments?: Record<string, string>
    }
  | { id: string; type: 'mcp:refresh-capabilities'; serverId: string }
  | { id: string; type: 'mcp:list-logs'; serverId?: string; limit?: number }
  | { id: string; type: 'mcp:clear-logs'; serverId?: string }
  | {
      id: string
      type: 'mcp:export-logs'
      serverId?: string
      format: 'text' | 'jsonl'
    }
  | { id: string; type: 'skills:list' }
  | { id: string; type: 'skills:refresh' }
  | { id: string; type: 'skills:read'; name: string; resourcePath?: string }
  | { id: string; type: 'rules:list' }
  | { id: string; type: 'rules:refresh' }
  | { id: string; type: 'rules:read'; ruleId: string }
  | { id: string; type: 'rules:save'; input: RuleSaveInput }
  | { id: string; type: 'rules:delete'; ruleId: string }
  | { id: string; type: 'rules:toggle'; ruleId: string; enabled: boolean }
  | { id: string; type: 'rules:test-glob'; patterns: string[]; samplePath: string }
  | { id: string; type: 'hooks:list' }
  | { id: string; type: 'hooks:refresh' }
  | { id: string; type: 'hooks:save'; input: HookSaveInput }
  | { id: string; type: 'hooks:delete'; hookId: string; scope: HookScope }
  | { id: string; type: 'hooks:toggle'; hookId: string; scope: HookScope; enabled: boolean }
  | { id: string; type: 'hooks:trust-workspace' }
  | { id: string; type: 'hooks:dry-run'; input: HookDryRunInput }
  | { id: string; type: 'hooks:list-logs'; limit?: number }
  | { id: string; type: 'hooks:clear-logs' }

/**
 * SSH 远端主机 RPC 请求子集
 */
export type SshRuntimeRequest =
  | { id: string; type: 'ssh:list-hosts' }
  | { id: string; type: 'ssh:save-host'; input: SshHostSaveInput }
  | { id: string; type: 'ssh:delete-host'; hostId: string }
  | { id: string; type: 'ssh:connect'; hostId: string; interactive?: boolean }
  | { id: string; type: 'ssh:auth-respond'; requestId: string; value: string | null }
  | { id: string; type: 'ssh:trust-host-key'; hostId: string; token: string }
  | { id: string; type: 'ssh:disconnect'; hostId: string }
  | { id: string; type: 'ssh:ping'; hostId: string }
  | {
      id: string
      type: 'ssh:list-remote-dirs'
      hostId: string
      targetPath?: string
      includeHidden?: boolean
    }
  | { id: string; type: 'ssh:list-logs'; hostId?: string; limit?: number }
  | { id: string; type: 'ssh:clear-logs'; hostId?: string }

/**
 * 云端知识库、记忆、插件、PPT 与遥测 RPC 请求子集
 */
export type CloudPptTelemetryRuntimeRequest =
  | { id: string; type: 'cloud:set-auth'; apiBaseUrl: string; jwtToken: string }
  | { id: string; type: 'cloud:get-workspace-prefs'; workspaceRoot?: string }
  | {
      id: string
      type: 'cloud:update-workspace-prefs'
      workspaceRoot?: string
      patch: Partial<Omit<WorkspaceCloudPrefs, 'workspaceRoot' | 'updatedAt'>>
    }
  | { id: string; type: 'cloud:list-knowledge-bases' }
  | { id: string; type: 'cloud:list-knowledge-documents'; kbId: string }
  | {
      id: string
      type: 'cloud:search-knowledge-bases'
      query: string
      knowledgeBaseIds?: string[]
      documentIds?: string[]
      limit?: number
      mode?: 'hybrid' | 'dense' | 'sparse'
    }
  | { id: string; type: 'cloud:get-chunk-context'; chunkId: string; window?: number }
  | { id: string; type: 'cloud:get-memory-profile' }
  | {
      id: string
      type: 'cloud:update-memory-profile'
      rawSummary?: string
      preferences?: Record<string, unknown>
      facts?: Record<string, unknown>
    }
  | {
      id: string
      type: 'cloud:list-daily-memories'
      workspaceRoot?: string
      standalone?: boolean
      scopeMode?: 'workspace' | 'code' | 'all'
      keyword?: string
      category?: SharedMemoryCategory
      page?: number
      limit?: number
    }
  | {
      id: string
      type: 'cloud:create-daily-memory'
      workspaceRoot?: string
      standalone?: boolean
      category: SharedMemoryCategory
      content: string
      source?: SharedMemorySource
    }
  | { id: string; type: 'cloud:delete-daily-memory'; memoryId: string }
  | { id: string; type: 'cloud:distill-memory' }
  | {
      id: string
      type: 'cloud:extract-session-memory'
      sessionId: string
      workspaceRoot?: string
      standalone?: boolean
      immediate?: boolean
    }
  | { id: string; type: 'plugins:get-prefs' }
  | {
      id: string
      type: 'plugins:update-prefs'
      patch: {
        enabledPluginIds?: string[]
        pptStyle?: SharedPptStylePreference
      }
    }
  | { id: string; type: 'ppt:list-themes' }
  | { id: string; type: 'ppt:list'; limit?: number }
  | { id: string; type: 'ppt:delete'; presentationId: string }
  | {
      id: string
      type: 'ppt:retheme'
      presentationId: string
      payload: {
        theme: SharedPresentationThemeId
        customAccentHex?: string | null
        brandLogoId?: string | null
        brandName?: string | null
      }
    }
  | { id: string; type: 'ppt:get-editor-data'; presentationId: string }
  | {
      id: string
      type: 'ppt:edit-slides'
      presentationId: string
      payload: {
        title?: string
        subtitle?: string
        slides: Array<{
          sourceIndex: number
          title: string
          subtitle?: string
          kicker?: string
          bullets?: string[]
          takeaway?: string
          sourceNote?: string
          quoteAuthor?: string
          visualCaption?: string
          speakerNotes?: string
        }>
      }
    }
  | { id: string; type: 'ppt:get-slides-summary'; presentationId: string }
  | {
      id: string
      type: 'ppt:revisual'
      presentationId: string
      payload: {
        slideIndex: number
        action: 'regenerate' | 'upload' | 'remove'
        visualPrompt?: string
        visualCaption?: string
        providerPreference?: 'auto' | 'zhipu' | 'siliconflow'
        fileBase64?: string
        fileName?: string
        mimeType?: string
      }
    }
  | { id: string; type: 'ppt:list-brand-presets' }
  | {
      id: string
      type: 'ppt:create-brand-preset'
      payload: {
        name: string
        theme?: SharedPresentationThemeId | null
        customAccentHex?: string | null
        brandName?: string | null
        logoId?: string | null
        isDefault?: boolean
      }
    }
  | {
      id: string
      type: 'ppt:update-brand-preset'
      presetId: string
      payload: {
        name?: string
        theme?: SharedPresentationThemeId | null
        customAccentHex?: string | null
        brandName?: string | null
        logoId?: string | null
        isDefault?: boolean
      }
    }
  | { id: string; type: 'ppt:delete-brand-preset'; presetId: string }
  | {
      id: string
      type: 'ppt:upload-brand-logo'
      fileBase64: string
      fileName: string
      mimeType: string
      scope?: 'current' | 'preset'
    }
  | { id: string; type: 'ppt:delete-brand-logo' }
  | { id: string; type: 'telemetry:query'; filter: TelemetryQueryFilter }
  | {
      id: string
      type: 'telemetry:export'
      filter: TelemetryQueryFilter
      format: TelemetryExportFormat
    }
  | { id: string; type: 'telemetry:clear'; accountScope?: string }

/**
 * Renderer -> Runtime 全量请求联合协议
 */
export type RuntimeRequest =
  | WorkspaceRuntimeRequest
  | AgentTerminalRuntimeRequest
  | EcosystemRuntimeRequest
  | SshRuntimeRequest
  | CloudPptTelemetryRuntimeRequest

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
  ? Omit<T, K>
  : never

/**
 * 分布式 Omit，保留联合类型各分支的专属字段用于 Renderer RPC 调用
 */
export type RuntimeRequestPayload = DistributiveOmit<RuntimeRequest, 'id'>

/**
 * Runtime -> Renderer 响应协议
 */
export type RuntimeResponse =
  | { id: string; kind: 'response'; ok: true; data: unknown }
  | { id: string; kind: 'response'; ok: false; error: string }

/**
 * Runtime -> Renderer 主动推送事件协议
 */
export type RuntimeEvent =
  | { kind: 'event'; type: 'workspace:tree-changed'; workspaceRoot: string }
  | {
      kind: 'event'
      type: 'workspace:file-changed-by-agent'
      diff: FileDiffRecord
      sessionId?: string
      workspaceRoot?: string
    }
  | {
      kind: 'event'
      type: 'agent:run-started'
      sessionId: string
      turnId: string
      userMessage: LocalAgentMessage
      assistantMessageId: string
    }
  | {
      kind: 'event'
      type: 'agent:step-started'
      sessionId: string
      turnId: string
      stepIndex: number
    }
  | {
      kind: 'event'
      type: 'agent:step-usage'
      sessionId: string
      messageId: string
      stepIndex: number
      usage: CodeCompletionUsage
    }
  | {
      kind: 'event'
      type: 'agent:context-compacted'
      sessionId: string
      reason: 'auto' | 'manual'
      focus?: string
      compressedCount: number
      estimatedSavedChars: number
      backupFileName?: string
    }
  | {
      kind: 'event'
      type: 'agent:reasoning-delta'
      sessionId: string
      messageId: string
      delta: string
    }
  | {
      kind: 'event'
      type: 'agent:reasoning-done'
      sessionId: string
      messageId: string
    }
  | {
      kind: 'event'
      type: 'agent:answer-delta'
      sessionId: string
      messageId: string
      delta: string
    }
  | {
      kind: 'event'
      type: 'agent:tool-step'
      sessionId: string
      messageId: string
      step: LocalToolStep
    }
  | {
      kind: 'event'
      type: 'agent:tool-output-delta'
      sessionId: string
      messageId: string
      stepId: string
      chunk: string
      backgroundTaskId?: string
    }
  | {
      kind: 'event'
      type: 'agent:subagent-updated'
      sessionId: string
      messageId: string
      stepId: string
      subagent: SubagentExecutionSnapshot
    }
  | {
      kind: 'event'
      type: 'agent:approval-required'
      sessionId: string
      messageId: string
      step: LocalToolStep
    }
  | {
      kind: 'event'
      type: 'agent:credits-updated'
      creditsSnapshot: UserCreditsSnapshot
      charge?: ChatCreditChargeSummary | null
    }
  | {
      kind: 'event'
      type: 'agent:artifact-created'
      sessionId: string
      messageId: string
      artifact: LocalGeneratedArtifact
    }
  | {
      kind: 'event'
      type: 'agent:run-finished'
      sessionId: string
      messageId: string
      status: 'done' | 'stopped' | 'error' | 'max_steps_reached'
      error?: string
      usage?: CodeCompletionUsage | null
      contextWindowUsage?: CodeCompletionUsage | null
      proposedPlan?: ProposedExecutionPlan | null
      cleanedContent?: string
      segments?: LocalAgentSegment[]
    }
  | {
      kind: 'event'
      type: 'terminal:data'
      terminalId: string
      data: string
    }
  | {
      kind: 'event'
      type: 'terminal:exit'
      terminalId: string
      exitCode: number
    }
  | {
      kind: 'event'
      type: 'mcp:state-changed'
      servers: McpServerRuntimeState[]
    }
  | {
      kind: 'event'
      type: 'mcp:logs-appended'
      entries: McpLogEntry[]
    }
  | {
      kind: 'event'
      type: 'skills:catalog-changed'
      catalog: SkillCatalogSnapshot
    }
  | {
      kind: 'event'
      type: 'rules:catalog-changed'
      catalog: RuleCatalogSnapshot
    }
  | {
      kind: 'event'
      type: 'hooks:catalog-changed'
      catalog: HookCatalogSnapshot
    }
  | {
      kind: 'event'
      type: 'hooks:logs-appended'
      entries: HookExecutionLogEntry[]
    }
  | {
      kind: 'event'
      type: 'ssh:hosts-changed'
      hosts: SshHostView[]
    }
  | {
      kind: 'event'
      type: 'ssh:host-state-changed'
      host: SshHostView
    }
  | {
      kind: 'event'
      type: 'ssh:logs-appended'
      entries: SshLogEntry[]
    }
  | {
      kind: 'event'
      type: 'ssh:auth-prompt'
      prompt: SshAuthPromptPayload
    }
  | {
      kind: 'event'
      type: 'ssh:auth-prompt-closed'
      requestId: string
    }
  | {
      kind: 'event'
      type: 'cloud:memory-extracted'
      sessionId: string
      queued: boolean
      extractedCount?: number
    }
  | {
      kind: 'event'
      type: 'ppt:generated'
      presentation: SharedPresentationSummary
      sessionId?: string
    }
  | {
      kind: 'event'
      type: 'telemetry:recorded'
      record: TelemetryEventRecord
    }

export type RuntimeOutgoingMessage = RuntimeResponse | RuntimeEvent
