import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type {
  DiscoveredSkillSummary,
  McpServerRuntimeState,
  McpServerSaveInput,
  RuntimeEvent,
  SkillCatalogSnapshot,
  SkillDetailResult,
  SkillDiagnostic,
} from '../../electron/ipc/protocol'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAuthStore } from './auth'

const LEGACY_MCP_STORAGE_KEY = 'erj_code_mcp_v1'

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
    stderrTail: [],
    connectedAt: Date.now() - 120_000,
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

/**
 * 开放工具生态状态（真实 Runtime 驱动的 MCP 服务生命周期与 .agents/skills 渐进式技能目录）
 */
export const useEcosystemStore = defineStore('ecosystem', () => {
  const mcpServers = ref<McpServerRuntimeState[]>([])
  const workspaceSkills = ref<DiscoveredSkillSummary[]>([])
  const skillDiagnostics = ref<SkillDiagnostic[]>([])
  const inspectedSkill = ref<SkillDetailResult | null>(null)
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

  const activeEcosystemCount = computed(
    () => connectedMcpToolCount.value + workspaceSkills.value.length,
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

      const catalog = await runtimeBridge.invoke<SkillCatalogSnapshot>({
        type: 'skills:list',
      })
      workspaceSkills.value = catalog.skills
      skillDiagnostics.value = catalog.diagnostics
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

  const hydratePreviewEcosystem = () => {
    mcpServers.value = PREVIEW_MCP_SERVERS.map((srv) => ({
      ...srv,
      config: { ...srv.config },
      tools: srv.tools.map((t) => ({ ...t })),
    }))
    workspaceSkills.value = PREVIEW_SKILLS.map((s) => ({ ...s }))
    skillDiagnostics.value = []
    inspectedSkill.value = null
  }

  const resetPreviewEcosystem = () => {
    mcpServers.value = []
    workspaceSkills.value = []
    skillDiagnostics.value = []
    inspectedSkill.value = null
  }

  const handleRuntimeEvent = (event: RuntimeEvent) => {
    if (event.type === 'mcp:state-changed') {
      mcpServers.value = event.servers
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
    }
  }

  return {
    mcpServers,
    workspaceSkills,
    skillDiagnostics,
    inspectedSkill,
    loading,
    connectedServerCount,
    connectedMcpToolCount,
    activeEcosystemCount,
    isServerBusy,
    syncAll,
    saveMcpServer,
    importMcpJson,
    toggleMcpServer,
    reconnectMcpServer,
    removeMcpServer,
    refreshSkills,
    inspectSkill,
    clearInspectedSkill,
    hydratePreviewEcosystem,
    resetPreviewEcosystem,
    handleRuntimeEvent,
  }
})
