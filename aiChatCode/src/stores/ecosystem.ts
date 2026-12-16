import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type {
  DiscoveredRuleSummary,
  DiscoveredSkillSummary,
  HookCatalogSnapshot,
  HookDefinition,
  HookDiagnostic,
  HookDryRunInput,
  HookExecutionLogEntry,
  HookSaveInput,
  HookScope,
  McpLogEntry,
  McpPromptDescriptor,
  McpPromptRenderedResult,
  McpResourceContentResult,
  McpResourceDescriptor,
  McpResourceTemplateDescriptor,
  McpServerRuntimeState,
  McpServerSaveInput,
  RuleCatalogSnapshot,
  RuleDetailResult,
  RuleDiagnostic,
  RuleSaveInput,
  RuntimeEvent,
  SkillCatalogSnapshot,
  SkillDetailResult,
  SkillDiagnostic,
  WorkspaceHookTrustState,
} from '../../electron/ipc/protocol'
import { runtimeBridge } from '@/services/runtime-bridge'
import { matchAnyGlob } from '../../electron/runtime/rules/glob-matcher'
import { useAuthStore } from './auth'

const LEGACY_MCP_STORAGE_KEY = 'erj_code_mcp_v1'
const MAX_CLIENT_LOG_ENTRIES = 500

interface LegacyMcpEntry {
  name?: string
  transport?: string
  endpoint?: string
  enabled?: boolean
}

function splitLegacyCommandLine(raw: string): { command: string; args: string[] } {
  const tokens: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]
    if (quote) {
      if (ch === quote) quote = null
      else current += ch
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current)
        current = ''
      }
    } else {
      current += ch
    }
  }
  if (current) tokens.push(current)
  return { command: tokens[0] || '', args: tokens.slice(1) }
}

const PREVIEW_MCP_SERVERS: McpServerRuntimeState[] = [
  {
    config: {
      id: 'preview-mcp-context7',
      name: 'context7',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@upstash/context7-mcp'],
      enabled: true,
      autoApproveReadOnly: true,
      timeoutMs: 30_000,
    },
    status: 'connected',
    serverInfo: { name: 'context7-mcp', version: '1.0.0' },
    capabilities: { tools: true, resources: true, prompts: true, logging: true },
    tools: [
      {
        qualifiedName: 'mcp__context7__resolve_library_id',
        serverId: 'preview-mcp-context7',
        serverName: 'context7',
        originalName: 'resolve-library-id',
        title: '解析文档库 ID',
        description: '按包名检索 Context7 官方文档库标识',
        inputSchema: {
          type: 'object',
          properties: { libraryName: { type: 'string' }, query: { type: 'string' } },
          required: ['libraryName', 'query'],
        },
        annotations: { readOnlyHint: true, destructiveHint: false },
      },
      {
        qualifiedName: 'mcp__context7__query_docs',
        serverId: 'preview-mcp-context7',
        serverName: 'context7',
        originalName: 'query-docs',
        title: '查询最新技术文档',
        description: '按文档库 ID 获取最新版 API 与示例',
        inputSchema: {
          type: 'object',
          properties: { libraryId: { type: 'string' }, query: { type: 'string' } },
          required: ['libraryId', 'query'],
        },
        annotations: { readOnlyHint: true, destructiveHint: false },
      },
    ],
    resources: [
      {
        serverId: 'preview-mcp-context7',
        serverName: 'context7',
        uri: 'docs://vue/3.5/reactivity',
        name: 'Vue 3.5 响应式规范',
        description: '在线预览示例资源：Vue 3.5 Composition API 响应式与性能注意事项',
        mimeType: 'text/markdown',
      },
    ],
    resourceTemplates: [
      {
        serverId: 'preview-mcp-context7',
        serverName: 'context7',
        uriTemplate: 'docs://{library}/{topic}',
        name: '按库名检索文档资源',
        description: '展开 library 与 topic 参数后按需读取文档内容',
        mimeType: 'text/markdown',
      },
    ],
    prompts: [
      {
        serverId: 'preview-mcp-context7',
        serverName: 'context7',
        name: 'audit_api_usage',
        title: '核验依赖库 API 用法',
        description: '对照最新官方文档审查当前仓库的框架 API 用法与迁移项',
        arguments: [
          { name: 'library', description: '目标依赖库名，如 vue / nestjs', required: true },
          { name: 'scope', description: '可选：目标目录或模块', required: false },
        ],
      },
    ],
    stderrTail: [],
    connectedAt: Date.now() - 120_000,
  },
]

const PREVIEW_MCP_LOGS: McpLogEntry[] = [
  {
    id: 'preview-log-1',
    timestamp: Date.now() - 95_000,
    serverId: 'preview-mcp-context7',
    serverName: 'context7',
    level: 'info',
    source: 'lifecycle',
    message: '连接成功（2 工具 · 1 资源 · 1 模板 · 1 提示词）',
    durationMs: 284,
  },
  {
    id: 'preview-log-2',
    timestamp: Date.now() - 42_000,
    serverId: 'preview-mcp-context7',
    serverName: 'context7',
    level: 'info',
    source: 'rpc',
    message: 'callTool query-docs',
    detail: '{"libraryId":"/vuejs/core","query":"watchEffect cleanup"}',
    durationMs: 318,
  },
]

const PREVIEW_SKILLS: DiscoveredSkillSummary[] = [
  {
    name: 'code-audit',
    description: '审计当前仓库变更的类型安全、边界处理与未使用导入变量',
    scope: 'workspace',
    relativePath: '.agents/skills/code-audit/SKILL.md',
    mode: 'ask',
    tags: ['audit', 'quality'],
    resourceFiles: ['references/checklist.md'],
  },
]

const PREVIEW_RULES: DiscoveredRuleSummary[] = [
  {
    id: 'workspace:AGENTS.md',
    name: 'AGENTS',
    title: '项目全局工程守则 (AGENTS.md)',
    description: '保留必要简洁注释，清理修改引入的未使用导入变量，遵循最小精准改动原则',
    scope: 'workspace',
    trigger: 'always_on',
    globs: [],
    relativePath: 'AGENTS.md',
    enabled: true,
    readonly: true,
    legacy: true,
    charCount: 420,
  },
  {
    id: 'workspace:.agents/rules/vue-ui-standards.md',
    name: 'vue-ui-standards',
    title: 'Vue 3 视觉与双主题 Token 规范',
    description: '编辑前端 Vue 组件时按需激活，强制使用 CSS 变量双主题与 JetBrains Mono 数值排版',
    scope: 'workspace',
    trigger: 'glob',
    globs: ['src/**/*.vue', 'aiChatCode/src/**/*.vue'],
    relativePath: '.agents/rules/vue-ui-standards.md',
    enabled: true,
    readonly: false,
    charCount: 680,
  },
  {
    id: 'global:~/.erj-code/rules/security-checklist.md',
    name: 'security-checklist',
    title: '发布前安全自查清单',
    description: '手动勾选后注入，排查 SQL 注入、越权路径访问与敏感凭证泄露',
    scope: 'global',
    trigger: 'manual',
    globs: [],
    relativePath: '~/.erj-code/rules/security-checklist.md',
    enabled: true,
    readonly: false,
    charCount: 510,
  },
]

const PREVIEW_HOOKS_GLOBAL: HookDefinition[] = [
  {
    id: 'preview-hook-secret-guard',
    name: '敏感文件写入防线',
    event: 'PreToolUse',
    scope: 'global',
    enabled: true,
    toolMatcher: 'edit_file|write_file',
    pathGlob: '**/.env*,**/*.pem,**/id_rsa*',
    command: 'node -e "console.error(\'禁止直接修改敏感凭证文件\'); process.exit(2)"',
    timeoutMs: 10_000,
    failOpen: false,
    description: '在写入敏感环境变量或私钥前确定性阻断',
  },
]

const PREVIEW_HOOKS_WORKSPACE: HookDefinition[] = [
  {
    id: 'preview-hook-prettier',
    name: '写后静态校验提示',
    event: 'PostToolUse',
    scope: 'workspace',
    enabled: true,
    toolMatcher: 'edit_file|write_file',
    pathGlob: '**/*.{ts,tsx,vue}',
    command: 'echo "PostToolUse 校验完成: %ERJ_TARGET_PATH%"',
    timeoutMs: 15_000,
    failOpen: true,
    description: '修改 TypeScript 或 Vue 文件后运行轻量检查',
  },
]

const PREVIEW_HOOK_LOGS: HookExecutionLogEntry[] = [
  {
    id: 'preview-hklog-1',
    timestamp: Date.now() - 80_000,
    event: 'PreToolUse',
    hookId: 'preview-hook-secret-guard',
    hookName: '敏感文件写入防线',
    scope: 'global',
    toolName: 'write_file',
    targetPath: '.env.production',
    status: 'blocked',
    exitCode: 2,
    durationMs: 38,
    stderr: '禁止直接修改敏感凭证文件',
    reason: '禁止直接修改敏感凭证文件',
  },
  {
    id: 'preview-hklog-2',
    timestamp: Date.now() - 32_000,
    event: 'PostToolUse',
    hookId: 'preview-hook-prettier',
    hookName: '写后静态校验提示',
    scope: 'workspace',
    toolName: 'edit_file',
    targetPath: 'src/stores/agentTask.ts',
    status: 'passed',
    exitCode: 0,
    durationMs: 92,
    stdout: 'PostToolUse 校验完成: src/stores/agentTask.ts',
  },
]

function createEmptyTrustState(): WorkspaceHookTrustState {
  return {
    workspaceRoot: '',
    hasWorkspaceHooks: false,
    trusted: true,
    configHash: '',
    pendingHooks: [],
  }
}

/**
 * 开放工具生态与工程治理状态
 * - MCP 服务生命周期、Resources/Prompts、运行日志
 * - .agents/skills 渐进式技能目录
 * - 分层作用域规则引擎（Rules）与工具生命周期 Hooks 引擎
 */
export const useEcosystemStore = defineStore('ecosystem', () => {
  const mcpServers = ref<McpServerRuntimeState[]>([])
  const mcpLogs = ref<McpLogEntry[]>([])
  const workspaceSkills = ref<DiscoveredSkillSummary[]>([])
  const skillDiagnostics = ref<SkillDiagnostic[]>([])
  const inspectedSkill = ref<SkillDetailResult | null>(null)
  const rules = ref<DiscoveredRuleSummary[]>([])
  const ruleDiagnostics = ref<RuleDiagnostic[]>([])
  const totalEnabledAlwaysRuleChars = ref(0)
  const manualActiveRuleIds = ref<string[]>([])
  const inspectedRule = ref<RuleDetailResult | null>(null)
  const globalHooks = ref<HookDefinition[]>([])
  const workspaceHooks = ref<HookDefinition[]>([])
  const workspaceHookTrust = ref<WorkspaceHookTrustState>(createEmptyTrustState())
  const hookDiagnostics = ref<HookDiagnostic[]>([])
  const hookLogs = ref<HookExecutionLogEntry[]>([])
  const loading = ref(false)
  const busyServerIds = ref<string[]>([])

  const connectedServerCount = computed(
    () => mcpServers.value.filter((srv) => srv.status === 'connected').length,
  )

  const connectedMcpToolCount = computed(() =>
    mcpServers.value
      .filter((srv) => srv.status === 'connected')
      .reduce((sum, srv) => sum + srv.tools.length, 0),
  )

  const allMcpResources = computed<McpResourceDescriptor[]>(() =>
    mcpServers.value
      .filter((srv) => srv.status === 'connected')
      .flatMap((srv) => srv.resources || []),
  )

  const allMcpResourceTemplates = computed<McpResourceTemplateDescriptor[]>(() =>
    mcpServers.value
      .filter((srv) => srv.status === 'connected')
      .flatMap((srv) => srv.resourceTemplates || []),
  )

  const allMcpPrompts = computed<McpPromptDescriptor[]>(() =>
    mcpServers.value
      .filter((srv) => srv.status === 'connected')
      .flatMap((srv) => srv.prompts || []),
  )

  const connectedMcpResourceCount = computed(
    () => allMcpResources.value.length + allMcpResourceTemplates.value.length,
  )

  const connectedMcpPromptCount = computed(() => allMcpPrompts.value.length)

  const mcpErrorLogCount = computed(
    () => mcpLogs.value.filter((entry) => entry.level === 'error').length,
  )

  const enabledRuleCount = computed(() => rules.value.filter((r) => r.enabled).length)

  const allHooks = computed<HookDefinition[]>(() => [
    ...globalHooks.value,
    ...workspaceHooks.value,
  ])

  const enabledHookCount = computed(() => {
    const activeGlobal = globalHooks.value.filter((h) => h.enabled).length
    const activeWorkspace = workspaceHookTrust.value.trusted
      ? workspaceHooks.value.filter((h) => h.enabled).length
      : 0
    return activeGlobal + activeWorkspace
  })

  const hasUntrustedWorkspaceHooks = computed(
    () => workspaceHookTrust.value.hasWorkspaceHooks && !workspaceHookTrust.value.trusted,
  )

  const activeEcosystemCount = computed(
    () =>
      connectedMcpToolCount.value +
      workspaceSkills.value.length +
      enabledRuleCount.value +
      enabledHookCount.value,
  )

  const isServerBusy = (serverId: string): boolean =>
    busyServerIds.value.includes(serverId)

  const markServerBusy = (serverId: string, busy: boolean) => {
    if (busy) {
      if (!busyServerIds.value.includes(serverId)) {
        busyServerIds.value = [...busyServerIds.value, serverId]
      }
      return
    }
    busyServerIds.value = busyServerIds.value.filter((id) => id !== serverId)
  }

  const upsertServerState = (next: McpServerRuntimeState) => {
    const idx = mcpServers.value.findIndex((item) => item.config.id === next.config.id)
    if (idx === -1) {
      mcpServers.value = [next, ...mcpServers.value]
    } else {
      const cloned = [...mcpServers.value]
      cloned[idx] = next
      mcpServers.value = cloned
    }
  }

  const migrateLegacyLocalStorageOnce = async () => {
    let raw: string | null = null
    try {
      raw = localStorage.getItem(LEGACY_MCP_STORAGE_KEY)
    } catch {
      return
    }
    if (!raw) return
    try {
      const parsed = JSON.parse(raw) as unknown
      if (!Array.isArray(parsed) || parsed.length === 0) {
        localStorage.removeItem(LEGACY_MCP_STORAGE_KEY)
        return
      }
      for (const item of parsed as LegacyMcpEntry[]) {
        const name = item.name?.trim()
        const endpoint = item.endpoint?.trim()
        if (!name || !endpoint) continue
        if (item.transport === 'sse') {
          await runtimeBridge
            .invoke<McpServerRuntimeState>({
              type: 'mcp:save-server',
              config: {
                name,
                transport: 'sse',
                url: endpoint,
                enabled: Boolean(item.enabled),
              },
            })
            .catch(() => undefined)
        } else {
          const { command, args } = splitLegacyCommandLine(endpoint)
          if (!command) continue
          await runtimeBridge
            .invoke<McpServerRuntimeState>({
              type: 'mcp:save-server',
              config: {
                name,
                transport: 'stdio',
                command,
                args,
                enabled: Boolean(item.enabled),
              },
            })
            .catch(() => undefined)
        }
      }
      localStorage.removeItem(LEGACY_MCP_STORAGE_KEY)
    } catch {
      // 旧配置已损坏时仅移除脏缓存，避免阻塞启动
      localStorage.removeItem(LEGACY_MCP_STORAGE_KEY)
    }
  }

  const syncAll = async () => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      return
    }
    loading.value = true
    try {
      let servers = await runtimeBridge.invoke<McpServerRuntimeState[]>({
        type: 'mcp:list-servers',
      })
      if (servers.length === 0) {
        await migrateLegacyLocalStorageOnce()
        servers = await runtimeBridge.invoke<McpServerRuntimeState[]>({
          type: 'mcp:list-servers',
        })
      }
      mcpServers.value = servers

      const logs = await runtimeBridge
        .invoke<McpLogEntry[]>({
          type: 'mcp:list-logs',
          limit: MAX_CLIENT_LOG_ENTRIES,
        })
        .catch(() => null)
      if (Array.isArray(logs)) {
        mcpLogs.value = logs
      }

      const catalog = await runtimeBridge.invoke<SkillCatalogSnapshot>({
        type: 'skills:list',
      })
      workspaceSkills.value = catalog.skills
      skillDiagnostics.value = catalog.diagnostics

      const [ruleCatalog, hookCatalog, recentHookLogs] = await Promise.all([
        runtimeBridge
          .invoke<RuleCatalogSnapshot>({ type: 'rules:list' })
          .catch(() => null),
        runtimeBridge
          .invoke<HookCatalogSnapshot>({ type: 'hooks:list' })
          .catch(() => null),
        runtimeBridge
          .invoke<HookExecutionLogEntry[]>({
            type: 'hooks:list-logs',
            limit: 300,
          })
          .catch(() => null),
      ])
      if (ruleCatalog) applyRuleCatalog(ruleCatalog)
      if (hookCatalog) applyHookCatalog(hookCatalog)
      if (Array.isArray(recentHookLogs)) hookLogs.value = recentHookLogs
    } finally {
      loading.value = false
    }
  }

  const saveMcpServer = async (
    config: McpServerSaveInput,
  ): Promise<McpServerRuntimeState> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      throw new Error('离线预览模式下仅展示只读示例，请在 Electron 桌面端管理真实 MCP 服务')
    }
    if (config.id) markServerBusy(config.id, true)
    try {
      const state = await runtimeBridge.invoke<McpServerRuntimeState>({
        type: 'mcp:save-server',
        config,
      })
      upsertServerState(state)
      return state
    } finally {
      if (config.id) markServerBusy(config.id, false)
    }
  }

  const importMcpJson = async (rawJson: string): Promise<McpServerRuntimeState[]> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      throw new Error('离线预览模式不支持导入本地 MCP 服务')
    }
    loading.value = true
    try {
      const states = await runtimeBridge.invoke<McpServerRuntimeState[]>({
        type: 'mcp:import-json',
        rawJson,
      })
      mcpServers.value = states
      return states
    } finally {
      loading.value = false
    }
  }

  const toggleMcpServer = async (
    serverId: string,
    enabled: boolean,
  ): Promise<McpServerRuntimeState> => {
    markServerBusy(serverId, true)
    try {
      const state = await runtimeBridge.invoke<McpServerRuntimeState>({
        type: 'mcp:toggle-server',
        serverId,
        enabled,
      })
      upsertServerState(state)
      return state
    } finally {
      markServerBusy(serverId, false)
    }
  }

  const reconnectMcpServer = async (
    serverId: string,
  ): Promise<McpServerRuntimeState> => {
    markServerBusy(serverId, true)
    try {
      const state = await runtimeBridge.invoke<McpServerRuntimeState>({
        type: 'mcp:reconnect-server',
        serverId,
      })
      upsertServerState(state)
      return state
    } finally {
      markServerBusy(serverId, false)
    }
  }

  const removeMcpServer = async (serverId: string): Promise<void> => {
    markServerBusy(serverId, true)
    try {
      await runtimeBridge.invoke({
        type: 'mcp:remove-server',
        serverId,
      })
      mcpServers.value = mcpServers.value.filter((item) => item.config.id !== serverId)
    } finally {
      markServerBusy(serverId, false)
    }
  }

  const refreshMcpCapabilities = async (
    serverId: string,
  ): Promise<McpServerRuntimeState> => {
    markServerBusy(serverId, true)
    try {
      const state = await runtimeBridge.invoke<McpServerRuntimeState>({
        type: 'mcp:refresh-capabilities',
        serverId,
      })
      upsertServerState(state)
      return state
    } finally {
      markServerBusy(serverId, false)
    }
  }

  const readMcpResource = async (
    serverId: string,
    uri: string,
  ): Promise<McpResourceContentResult> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const srv = mcpServers.value.find((s) => s.config.id === serverId)
      return {
        serverId,
        serverName: srv?.config.name || 'context7',
        uri,
        items: [
          {
            uri,
            mimeType: 'text/markdown',
            text: `# 预览资源：${uri}\n\n当前处于离线 UI 预览模式，连接真实桌面 Runtime 后将实时读取目标 MCP 服务返回的原始资源内容。`,
            isBinary: false,
            byteLength: 120,
            truncated: false,
          },
        ],
      }
    }
    return runtimeBridge.invoke<McpResourceContentResult>({
      type: 'mcp:read-resource',
      serverId,
      uri,
    })
  }

  const renderMcpPrompt = async (
    serverId: string,
    name: string,
    args?: Record<string, string>,
  ): Promise<McpPromptRenderedResult> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const srv = mcpServers.value.find((s) => s.config.id === serverId)
      const argsSummary = args
        ? Object.entries(args)
            .filter(([, v]) => Boolean(v?.trim()))
            .map(([k, v]) => `${k}=${v}`)
            .join(', ')
        : ''
      const combinedText = `请基于 MCP 提示词模板「${name}」执行任务${argsSummary ? `（参数：${argsSummary}）` : ''}。`
      return {
        serverId,
        serverName: srv?.config.name || 'context7',
        name,
        messages: [{ role: 'user', text: combinedText }],
        combinedText,
      }
    }
    return runtimeBridge.invoke<McpPromptRenderedResult>({
      type: 'mcp:get-prompt',
      serverId,
      name,
      arguments: args,
    })
  }

  const fetchMcpLogs = async (serverId?: string, limit = MAX_CLIENT_LOG_ENTRIES) => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      return mcpLogs.value
    }
    const logs = await runtimeBridge.invoke<McpLogEntry[]>({
      type: 'mcp:list-logs',
      serverId,
      limit,
    })
    if (!serverId) {
      mcpLogs.value = logs
    }
    return logs
  }

  const clearMcpLogs = async (serverId?: string): Promise<void> => {
    const authStore = useAuthStore()
    if (!authStore.isUiPreviewMode && runtimeBridge.isElectronRuntimeAvailable()) {
      await runtimeBridge.invoke({
        type: 'mcp:clear-logs',
        serverId,
      })
    }
    if (serverId) {
      mcpLogs.value = mcpLogs.value.filter((entry) => entry.serverId !== serverId)
    } else {
      mcpLogs.value = []
    }
  }

  const exportMcpLogs = async (
    format: 'text' | 'jsonl',
    serverId?: string,
  ): Promise<string> => {
    const authStore = useAuthStore()
    if (!authStore.isUiPreviewMode && runtimeBridge.isElectronRuntimeAvailable()) {
      const res = await runtimeBridge.invoke<{ content: string }>({
        type: 'mcp:export-logs',
        serverId,
        format,
      })
      return res.content
    }
    const filtered = serverId
      ? mcpLogs.value.filter((entry) => entry.serverId === serverId)
      : mcpLogs.value
    if (format === 'jsonl') {
      return filtered.map((entry) => JSON.stringify(entry)).join('\n')
    }
    return filtered
      .map(
        (entry) =>
          `[${new Date(entry.timestamp).toISOString()}] [${entry.level.toUpperCase()}] [${entry.serverName}] [${entry.source}] ${entry.message}`,
      )
      .join('\n')
  }

  const refreshSkills = async (): Promise<SkillCatalogSnapshot | null> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      return null
    }
    loading.value = true
    try {
      const catalog = await runtimeBridge.invoke<SkillCatalogSnapshot>({
        type: 'skills:refresh',
      })
      workspaceSkills.value = catalog.skills
      skillDiagnostics.value = catalog.diagnostics
      return catalog
    } finally {
      loading.value = false
    }
  }

  const inspectSkill = async (name: string): Promise<SkillDetailResult> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const hit = workspaceSkills.value.find((s) => s.name === name)
      const detail: SkillDetailResult = {
        summary: hit || PREVIEW_SKILLS[0],
        body: '# 预览示例技能\n\n- 修改前先核实真实源码与调用链\n- 严格清理未使用的导入变量，禁止静默兜底代码',
        resourceFiles: hit?.resourceFiles || [],
      }
      inspectedSkill.value = detail
      return detail
    }
    const detail = await runtimeBridge.invoke<SkillDetailResult>({
      type: 'skills:read',
      name,
    })
    inspectedSkill.value = detail
    return detail
  }

  const clearInspectedSkill = () => {
    inspectedSkill.value = null
  }

  const applyRuleCatalog = (catalog: RuleCatalogSnapshot) => {
    rules.value = catalog.rules
    ruleDiagnostics.value = catalog.diagnostics
    totalEnabledAlwaysRuleChars.value = catalog.totalEnabledAlwaysChars
    const validIds = new Set(catalog.rules.map((r) => r.id))
    manualActiveRuleIds.value = manualActiveRuleIds.value.filter((id) => validIds.has(id))
    if (inspectedRule.value && !validIds.has(inspectedRule.value.summary.id)) {
      inspectedRule.value = null
    }
  }

  const applyHookCatalog = (catalog: HookCatalogSnapshot) => {
    globalHooks.value = catalog.globalHooks
    workspaceHooks.value = catalog.workspaceHooks
    workspaceHookTrust.value = catalog.trustState
    hookDiagnostics.value = catalog.diagnostics
  }

  const refreshRules = async (): Promise<RuleCatalogSnapshot | null> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      return null
    }
    loading.value = true
    try {
      const catalog = await runtimeBridge.invoke<RuleCatalogSnapshot>({
        type: 'rules:refresh',
      })
      applyRuleCatalog(catalog)
      return catalog
    } finally {
      loading.value = false
    }
  }

  const readRuleDetail = async (ruleId: string): Promise<RuleDetailResult> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const hit = rules.value.find((r) => r.id === ruleId) || PREVIEW_RULES[0]
      const body = `# ${hit.title}\n\n- ${hit.description}\n- 所有改动须保持最小变更面并清理未使用导入`
      const detail: RuleDetailResult = {
        summary: { ...hit },
        body,
        rawContent: body,
      }
      inspectedRule.value = detail
      return detail
    }
    const detail = await runtimeBridge.invoke<RuleDetailResult>({
      type: 'rules:read',
      ruleId,
    })
    inspectedRule.value = detail
    return detail
  }

  const clearInspectedRule = () => {
    inspectedRule.value = null
  }

  const toggleRule = async (ruleId: string, enabled: boolean): Promise<void> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      rules.value = rules.value.map((r) => (r.id === ruleId ? { ...r, enabled } : r))
      totalEnabledAlwaysRuleChars.value = rules.value
        .filter((r) => r.enabled && r.trigger === 'always_on')
        .reduce((sum, r) => sum + r.charCount, 0)
      return
    }
    const catalog = await runtimeBridge.invoke<RuleCatalogSnapshot>({
      type: 'rules:toggle',
      ruleId,
      enabled,
    })
    applyRuleCatalog(catalog)
  }

  const toggleManualRuleForSession = (ruleId: string) => {
    if (manualActiveRuleIds.value.includes(ruleId)) {
      manualActiveRuleIds.value = manualActiveRuleIds.value.filter((id) => id !== ruleId)
    } else {
      manualActiveRuleIds.value = [...manualActiveRuleIds.value, ruleId]
    }
  }

  const saveRule = async (input: RuleSaveInput): Promise<DiscoveredRuleSummary> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const cleanName = input.fileName.trim().replace(/\.md$/i, '') || 'custom-rule'
      const relPath =
        input.scope === 'workspace'
          ? `.agents/rules/${cleanName}.md`
          : `~/.erj-code/rules/${cleanName}.md`
      const created: DiscoveredRuleSummary = {
        id: `${input.scope}:${relPath}`,
        name: cleanName,
        title: input.title.trim(),
        description: input.description.trim() || input.title.trim(),
        scope: input.scope,
        trigger: input.trigger,
        globs: input.trigger === 'glob' ? (input.globs || []).filter(Boolean) : [],
        relativePath: relPath,
        enabled: true,
        readonly: false,
        charCount: input.body.trim().length,
      }
      const next = rules.value.filter((r) => r.id !== (input.id || created.id))
      rules.value = [created, ...next]
      return created
    }
    const res = await runtimeBridge.invoke<{
      catalog: RuleCatalogSnapshot
      savedRule: DiscoveredRuleSummary
    }>({
      type: 'rules:save',
      input,
    })
    applyRuleCatalog(res.catalog)
    return res.savedRule
  }

  const deleteRule = async (ruleId: string): Promise<void> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      rules.value = rules.value.filter((r) => r.id !== ruleId)
      return
    }
    const catalog = await runtimeBridge.invoke<RuleCatalogSnapshot>({
      type: 'rules:delete',
      ruleId,
    })
    applyRuleCatalog(catalog)
  }

  const testRuleGlob = async (patterns: string[], samplePath: string): Promise<boolean> => {
    const cleanPath = samplePath.trim().replace(/\\/g, '/').replace(/^\.\/+/, '')
    const cleanPatterns = patterns.map((p) => p.trim()).filter(Boolean)
    if (!cleanPath || cleanPatterns.length === 0) return false
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      return matchAnyGlob(cleanPath, cleanPatterns)
    }
    const res = await runtimeBridge.invoke<{ matched: boolean }>({
      type: 'rules:test-glob',
      patterns: cleanPatterns,
      samplePath: cleanPath,
    })
    return Boolean(res?.matched)
  }

  const refreshHooks = async (): Promise<HookCatalogSnapshot | null> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      return null
    }
    loading.value = true
    try {
      const catalog = await runtimeBridge.invoke<HookCatalogSnapshot>({
        type: 'hooks:refresh',
      })
      applyHookCatalog(catalog)
      return catalog
    } finally {
      loading.value = false
    }
  }

  const saveHook = async (input: HookSaveInput): Promise<HookDefinition> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const created: HookDefinition = {
        ...input,
        id: input.id || `preview_hk_${Date.now().toString(36)}`,
        enabled: input.enabled !== false,
      }
      if (created.scope === 'workspace') {
        const idx = workspaceHooks.value.findIndex((h) => h.id === created.id)
        if (idx >= 0) {
          const cloned = [...workspaceHooks.value]
          cloned[idx] = created
          workspaceHooks.value = cloned
        } else {
          workspaceHooks.value = [...workspaceHooks.value, created]
        }
        workspaceHookTrust.value = {
          ...workspaceHookTrust.value,
          hasWorkspaceHooks: workspaceHooks.value.length > 0,
          trusted: true,
          pendingHooks: [],
        }
      } else {
        const idx = globalHooks.value.findIndex((h) => h.id === created.id)
        if (idx >= 0) {
          const cloned = [...globalHooks.value]
          cloned[idx] = created
          globalHooks.value = cloned
        } else {
          globalHooks.value = [...globalHooks.value, created]
        }
      }
      return created
    }
    const res = await runtimeBridge.invoke<{
      catalog: HookCatalogSnapshot
      savedHook: HookDefinition
    }>({
      type: 'hooks:save',
      input,
    })
    applyHookCatalog(res.catalog)
    return res.savedHook
  }

  const toggleHook = async (
    hookId: string,
    scope: HookScope,
    enabled: boolean,
  ): Promise<void> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      if (scope === 'workspace') {
        workspaceHooks.value = workspaceHooks.value.map((h) =>
          h.id === hookId ? { ...h, enabled } : h,
        )
      } else {
        globalHooks.value = globalHooks.value.map((h) =>
          h.id === hookId ? { ...h, enabled } : h,
        )
      }
      return
    }
    const catalog = await runtimeBridge.invoke<HookCatalogSnapshot>({
      type: 'hooks:toggle',
      hookId,
      scope,
      enabled,
    })
    applyHookCatalog(catalog)
  }

  const deleteHook = async (hookId: string, scope: HookScope): Promise<void> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      if (scope === 'workspace') {
        workspaceHooks.value = workspaceHooks.value.filter((h) => h.id !== hookId)
      } else {
        globalHooks.value = globalHooks.value.filter((h) => h.id !== hookId)
      }
      return
    }
    const catalog = await runtimeBridge.invoke<HookCatalogSnapshot>({
      type: 'hooks:delete',
      hookId,
      scope,
    })
    applyHookCatalog(catalog)
  }

  const trustWorkspaceHooks = async (): Promise<void> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      workspaceHookTrust.value = {
        ...workspaceHookTrust.value,
        trusted: true,
        pendingHooks: [],
      }
      return
    }
    const catalog = await runtimeBridge.invoke<HookCatalogSnapshot>({
      type: 'hooks:trust-workspace',
    })
    applyHookCatalog(catalog)
  }

  const dryRunHook = async (input: HookDryRunInput): Promise<HookExecutionLogEntry> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      const target = allHooks.value.find((h) => h.id === input.hookId)
      const entry: HookExecutionLogEntry = {
        id: `preview-dry-${Date.now()}`,
        timestamp: Date.now(),
        event: target?.event || 'PreToolUse',
        hookId: input.hookId,
        hookName: target?.name || '预览 Hook',
        scope: target?.scope || 'global',
        toolName: input.toolName || 'edit_file',
        targetPath: input.targetPath || 'src/App.vue',
        status: 'passed',
        exitCode: 0,
        durationMs: 24,
        stdout: '离线预览模拟试运行通过',
      }
      hookLogs.value = [...hookLogs.value, entry]
      return entry
    }
    return runtimeBridge.invoke<HookExecutionLogEntry>({
      type: 'hooks:dry-run',
      input,
    })
  }

  const clearHookLogs = async (): Promise<void> => {
    const authStore = useAuthStore()
    if (!authStore.isUiPreviewMode && runtimeBridge.isElectronRuntimeAvailable()) {
      await runtimeBridge.invoke({ type: 'hooks:clear-logs' })
    }
    hookLogs.value = []
  }

  const hydratePreviewEcosystem = () => {
    mcpServers.value = PREVIEW_MCP_SERVERS.map((srv) => ({
      ...srv,
      config: { ...srv.config },
      capabilities: srv.capabilities ? { ...srv.capabilities } : undefined,
      tools: srv.tools.map((t) => ({ ...t })),
      resources: srv.resources.map((r) => ({ ...r })),
      resourceTemplates: srv.resourceTemplates.map((rt) => ({ ...rt })),
      prompts: srv.prompts.map((p) => ({
        ...p,
        arguments: p.arguments.map((a) => ({ ...a })),
      })),
    }))
    mcpLogs.value = PREVIEW_MCP_LOGS.map((item) => ({ ...item }))
    workspaceSkills.value = PREVIEW_SKILLS.map((s) => ({ ...s }))
    skillDiagnostics.value = []
    inspectedSkill.value = null
    rules.value = PREVIEW_RULES.map((r) => ({ ...r, globs: [...r.globs] }))
    ruleDiagnostics.value = []
    totalEnabledAlwaysRuleChars.value = PREVIEW_RULES.filter(
      (r) => r.enabled && r.trigger === 'always_on',
    ).reduce((sum, r) => sum + r.charCount, 0)
    manualActiveRuleIds.value = []
    inspectedRule.value = null
    globalHooks.value = PREVIEW_HOOKS_GLOBAL.map((h) => ({ ...h }))
    workspaceHooks.value = PREVIEW_HOOKS_WORKSPACE.map((h) => ({ ...h }))
    workspaceHookTrust.value = {
      workspaceRoot: 'D:/webstormProjects/aiChatProjects',
      hasWorkspaceHooks: true,
      trusted: true,
      configHash: 'preview-hash',
      pendingHooks: [],
    }
    hookDiagnostics.value = []
    hookLogs.value = PREVIEW_HOOK_LOGS.map((l) => ({ ...l }))
  }

  const resetPreviewEcosystem = () => {
    mcpServers.value = []
    mcpLogs.value = []
    workspaceSkills.value = []
    skillDiagnostics.value = []
    inspectedSkill.value = null
    rules.value = []
    ruleDiagnostics.value = []
    totalEnabledAlwaysRuleChars.value = 0
    manualActiveRuleIds.value = []
    inspectedRule.value = null
    globalHooks.value = []
    workspaceHooks.value = []
    workspaceHookTrust.value = createEmptyTrustState()
    hookDiagnostics.value = []
    hookLogs.value = []
  }

  const handleRuntimeEvent = (event: RuntimeEvent) => {
    if (event.type === 'mcp:state-changed') {
      mcpServers.value = event.servers
      return
    }
    if (event.type === 'mcp:logs-appended') {
      if (event.entries.length === 0) return
      const merged = [...mcpLogs.value, ...event.entries]
      mcpLogs.value =
        merged.length > MAX_CLIENT_LOG_ENTRIES
          ? merged.slice(-MAX_CLIENT_LOG_ENTRIES)
          : merged
      return
    }
    if (event.type === 'skills:catalog-changed') {
      workspaceSkills.value = event.catalog.skills
      skillDiagnostics.value = event.catalog.diagnostics
      if (
        inspectedSkill.value &&
        !event.catalog.skills.some((s) => s.name === inspectedSkill.value?.summary.name)
      ) {
        inspectedSkill.value = null
      }
      return
    }
    if (event.type === 'rules:catalog-changed') {
      applyRuleCatalog(event.catalog)
      return
    }
    if (event.type === 'hooks:catalog-changed') {
      applyHookCatalog(event.catalog)
      return
    }
    if (event.type === 'hooks:logs-appended') {
      if (event.entries.length === 0) return
      const merged = [...hookLogs.value, ...event.entries]
      hookLogs.value = merged.length > 300 ? merged.slice(-300) : merged
    }
  }

  return {
    mcpServers,
    mcpLogs,
    workspaceSkills,
    skillDiagnostics,
    inspectedSkill,
    rules,
    ruleDiagnostics,
    totalEnabledAlwaysRuleChars,
    manualActiveRuleIds,
    inspectedRule,
    globalHooks,
    workspaceHooks,
    allHooks,
    workspaceHookTrust,
    hookDiagnostics,
    hookLogs,
    loading,
    connectedServerCount,
    connectedMcpToolCount,
    connectedMcpResourceCount,
    connectedMcpPromptCount,
    allMcpResources,
    allMcpResourceTemplates,
    allMcpPrompts,
    mcpErrorLogCount,
    enabledRuleCount,
    enabledHookCount,
    hasUntrustedWorkspaceHooks,
    activeEcosystemCount,
    isServerBusy,
    syncAll,
    saveMcpServer,
    importMcpJson,
    toggleMcpServer,
    reconnectMcpServer,
    removeMcpServer,
    refreshMcpCapabilities,
    readMcpResource,
    renderMcpPrompt,
    fetchMcpLogs,
    clearMcpLogs,
    exportMcpLogs,
    refreshSkills,
    inspectSkill,
    clearInspectedSkill,
    refreshRules,
    readRuleDetail,
    clearInspectedRule,
    toggleRule,
    toggleManualRuleForSession,
    saveRule,
    deleteRule,
    testRuleGlob,
    refreshHooks,
    saveHook,
    toggleHook,
    deleteHook,
    trustWorkspaceHooks,
    dryRunHook,
    clearHookLogs,
    hydratePreviewEcosystem,
    resetPreviewEcosystem,
    handleRuntimeEvent,
  }
})
