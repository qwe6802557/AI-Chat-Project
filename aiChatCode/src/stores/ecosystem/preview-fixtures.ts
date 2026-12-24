import type {
  DiscoveredRuleSummary,
  DiscoveredSkillSummary,
  HookDefinition,
  HookExecutionLogEntry,
  McpLogEntry,
  McpServerRuntimeState,
  WorkspaceHookTrustState,
} from '../../../electron/ipc/protocol'

export const LEGACY_MCP_STORAGE_KEY = 'erj_code_mcp_v1'
export const MAX_CLIENT_LOG_ENTRIES = 500

export interface LegacyMcpEntry {
  name?: string
  transport?: string
  endpoint?: string
  enabled?: boolean
}

export function splitLegacyCommandLine(raw: string): { command: string; args: string[] } {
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

export function createEmptyTrustState(): WorkspaceHookTrustState {
  return {
    workspaceRoot: '',
    hasWorkspaceHooks: false,
    trusted: true,
    configHash: '',
    pendingHooks: [],
  }
}

export const PREVIEW_MCP_SERVERS: McpServerRuntimeState[] = [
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

export const PREVIEW_MCP_LOGS: McpLogEntry[] = [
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

export const PREVIEW_SKILLS: DiscoveredSkillSummary[] = [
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

export const PREVIEW_RULES: DiscoveredRuleSummary[] = [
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

export const PREVIEW_HOOKS_GLOBAL: HookDefinition[] = [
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

export const PREVIEW_HOOKS_WORKSPACE: HookDefinition[] = [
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

export const PREVIEW_HOOK_LOGS: HookExecutionLogEntry[] = [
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
