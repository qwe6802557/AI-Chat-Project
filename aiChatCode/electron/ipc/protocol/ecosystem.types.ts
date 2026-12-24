import type { AgentExecutionMode } from './agent-session.types'

/**
 * MCP 传输协议类型（显式区分三类协议，禁止隐式降级）
 */
export type McpTransportType = 'stdio' | 'streamable-http' | 'sse'

/**
 * 本地持久化 MCP 服务配置
 */
export interface McpServerConfig {
  id: string
  name: string
  transport: McpTransportType
  command?: string
  args?: string[]
  env?: Record<string, string>
  cwd?: string
  url?: string
  headers?: Record<string, string>
  enabled: boolean
  autoApproveReadOnly?: boolean
  timeoutMs?: number
}

export type McpServerSaveInput = Omit<McpServerConfig, 'id'> & { id?: string }

/**
 * MCP 工具注解提示（遵循协议规范，仅作为行为提示而非安全保证）
 */
export interface McpToolAnnotations {
  title?: string
  readOnlyHint?: boolean
  destructiveHint?: boolean
  idempotentHint?: boolean
  openWorldHint?: boolean
}

/**
 * MCP 动态发现并桥接至 ToolRegistryService 的工具描述符
 */
export interface McpToolDescriptor {
  qualifiedName: string
  serverId: string
  serverName: string
  originalName: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  annotations?: McpToolAnnotations
}

/**
 * MCP 服务端声明能力摘要
 */
export interface McpServerCapabilitiesSummary {
  tools: boolean
  resources: boolean
  prompts: boolean
  logging: boolean
}

/**
 * MCP 固定资源元数据描述符
 */
export interface McpResourceDescriptor {
  serverId: string
  serverName: string
  uri: string
  name: string
  title?: string
  description?: string
  mimeType?: string
  size?: number
}

/**
 * MCP URI 模板资源元数据描述符
 */
export interface McpResourceTemplateDescriptor {
  serverId: string
  serverName: string
  uriTemplate: string
  name: string
  title?: string
  description?: string
  mimeType?: string
}

/**
 * MCP 单条资源读取结果块
 */
export interface McpResourceContentItem {
  uri: string
  mimeType?: string
  text?: string
  isBinary?: boolean
  byteLength?: number
  truncated?: boolean
}

/**
 * MCP 资源按需读取返回结果
 */
export interface McpResourceContentResult {
  serverId: string
  serverName: string
  uri: string
  items: McpResourceContentItem[]
}

/**
 * MCP 提示词模板参数定义
 */
export interface McpPromptArgumentDescriptor {
  name: string
  description?: string
  required?: boolean
}

/**
 * MCP 提示词模板元数据描述符
 */
export interface McpPromptDescriptor {
  serverId: string
  serverName: string
  name: string
  title?: string
  description?: string
  arguments: McpPromptArgumentDescriptor[]
}

/**
 * MCP 提示词渲染消息项与聚合结果
 */
export interface McpPromptRenderedMessage {
  role: 'user' | 'assistant'
  text: string
}

export interface McpPromptRenderedResult {
  serverId: string
  serverName: string
  name: string
  description?: string
  messages: McpPromptRenderedMessage[]
  combinedText: string
}

/**
 * MCP 结构化运行日志条目
 */
export type McpLogLevel = 'debug' | 'info' | 'warn' | 'error'
export type McpLogSource = 'lifecycle' | 'rpc' | 'protocol' | 'stderr'

export interface McpLogEntry {
  id: string
  timestamp: number
  serverId: string
  serverName: string
  level: McpLogLevel
  source: McpLogSource
  message: string
  detail?: string
  durationMs?: number
}

/**
 * MCP 服务实时运行状态快照
 */
export interface McpServerRuntimeState {
  config: McpServerConfig
  status: 'disconnected' | 'connecting' | 'connected' | 'error'
  error?: string
  protocolVersion?: string
  serverInfo?: {
    name?: string
    version?: string
  }
  capabilities?: McpServerCapabilitiesSummary
  tools: McpToolDescriptor[]
  resources: McpResourceDescriptor[]
  resourceTemplates: McpResourceTemplateDescriptor[]
  prompts: McpPromptDescriptor[]
  stderrTail: string[]
  connectedAt?: number
}

/**
 * 渐进式技能作用域与发现元数据
 */
export type SkillScope = 'workspace' | 'global'

export interface DiscoveredSkillSummary {
  name: string
  description: string
  scope: SkillScope
  relativePath: string
  mode?: AgentExecutionMode
  tags?: string[]
  resourceFiles: string[]
}

export interface SkillDiagnostic {
  relativePath: string
  scope: SkillScope
  reason: string
}

export interface SkillCatalogSnapshot {
  workspaceRoot: string
  skills: DiscoveredSkillSummary[]
  diagnostics: SkillDiagnostic[]
}

export interface SkillDetailResult {
  summary: DiscoveredSkillSummary
  body: string
  resourceFiles: string[]
}

/**
 * 分层作用域规则引擎（Rules）元数据与持久化契约
 */
export type RuleScope = 'workspace' | 'global'
export type RuleTriggerMode = 'always_on' | 'glob' | 'manual'

export interface DiscoveredRuleSummary {
  /** 全局唯一稳定标识（scope:relativePath 归一化） */
  id: string
  name: string
  title: string
  description: string
  scope: RuleScope
  trigger: RuleTriggerMode
  globs: string[]
  relativePath: string
  enabled: boolean
  /** 兼容根目录 AGENTS.md/CLAUDE.md 或只读外部规则目录时为 true */
  readonly: boolean
  legacy?: boolean
  charCount: number
}

export interface RuleDiagnostic {
  relativePath: string
  scope: RuleScope
  reason: string
}

export interface RuleCatalogSnapshot {
  workspaceRoot: string
  rules: DiscoveredRuleSummary[]
  diagnostics: RuleDiagnostic[]
  totalEnabledAlwaysChars: number
}

export interface RuleDetailResult {
  summary: DiscoveredRuleSummary
  body: string
  rawContent: string
}

export interface RuleSaveInput {
  /** 更新已有可写规则时传入原 id */
  id?: string
  scope: RuleScope
  fileName: string
  title: string
  description: string
  trigger: RuleTriggerMode
  globs?: string[]
  body: string
}

/**
 * 工具生命周期 Hooks 引擎元数据、工作区信任指纹与执行轨迹契约
 */
export type HookEventType = 'SessionStart' | 'PreToolUse' | 'PostToolUse' | 'Stop'
export type HookScope = 'global' | 'workspace'
export type HookExecutionStatus = 'passed' | 'blocked' | 'error' | 'timeout'

export interface HookDefinition {
  id: string
  name: string
  event: HookEventType
  scope: HookScope
  enabled: boolean
  /** 仅 PreToolUse / PostToolUse 生效：正则或竖线分隔工具名（如 edit_file|write_file，空或 * 匹配全部） */
  toolMatcher?: string
  /** 可选路径 Glob 过滤（仅针对含路径参数的工具生效） */
  pathGlob?: string
  command: string
  timeoutMs?: number
  /** 超时或非阻断异常时是否放行（默认 true，false 表示安全闭合阻断） */
  failOpen?: boolean
  description?: string
}

export type HookSaveInput = Omit<HookDefinition, 'id'> & { id?: string }

export interface WorkspaceHookTrustState {
  workspaceRoot: string
  hasWorkspaceHooks: boolean
  trusted: boolean
  configHash: string
  pendingHooks: HookDefinition[]
}

export interface HookDiagnostic {
  scope: HookScope
  sourcePath: string
  reason: string
}

export interface HookCatalogSnapshot {
  workspaceRoot: string
  globalHooks: HookDefinition[]
  workspaceHooks: HookDefinition[]
  trustState: WorkspaceHookTrustState
  diagnostics: HookDiagnostic[]
}

export interface HookExecutionLogEntry {
  id: string
  timestamp: number
  event: HookEventType
  hookId: string
  hookName: string
  scope: HookScope
  sessionId?: string
  toolName?: string
  targetPath?: string
  status: HookExecutionStatus
  exitCode?: number
  durationMs: number
  stdout?: string
  stderr?: string
  reason?: string
}

export interface HookDryRunInput {
  hookId: string
  toolName?: string
  targetPath?: string
  sampleArgs?: Record<string, unknown>
}
