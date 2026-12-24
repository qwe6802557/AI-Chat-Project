import type { Ref } from 'vue'
import type {
  McpLogEntry,
  McpPromptRenderedResult,
  McpResourceContentResult,
  McpServerRuntimeState,
  McpServerSaveInput,
} from '../../../electron/ipc/protocol'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAuthStore } from '../auth'
import {
  LEGACY_MCP_STORAGE_KEY,
  MAX_CLIENT_LOG_ENTRIES,
  type LegacyMcpEntry,
  splitLegacyCommandLine,
} from './preview-fixtures'

export interface McpEcosystemRefs {
  mcpServers: Ref<McpServerRuntimeState[]>
  mcpLogs: Ref<McpLogEntry[]>
  loading: Ref<boolean>
  busyServerIds: Ref<string[]>
}

/**
 * 构建 MCP 服务管理、资源/提示词调用与日志查询动作集
 */
export function createMcpEcosystemActions(refs: McpEcosystemRefs) {
  const { mcpServers, mcpLogs, loading, busyServerIds } = refs

  const isServerBusy = (serverId: string): boolean => busyServerIds.value.includes(serverId)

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
      localStorage.removeItem(LEGACY_MCP_STORAGE_KEY)
    }
  }

  const saveMcpServer = async (config: McpServerSaveInput): Promise<McpServerRuntimeState> => {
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

  const reconnectMcpServer = async (serverId: string): Promise<McpServerRuntimeState> => {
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
      await runtimeBridge.invoke({ type: 'mcp:remove-server', serverId })
      mcpServers.value = mcpServers.value.filter((item) => item.config.id !== serverId)
    } finally {
      markServerBusy(serverId, false)
    }
  }

  const refreshMcpCapabilities = async (serverId: string): Promise<McpServerRuntimeState> => {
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
      await runtimeBridge.invoke({ type: 'mcp:clear-logs', serverId })
    }
    if (serverId) {
      mcpLogs.value = mcpLogs.value.filter((entry) => entry.serverId !== serverId)
    } else {
      mcpLogs.value = []
    }
  }

  const exportMcpLogs = async (format: 'text' | 'jsonl', serverId?: string): Promise<string> => {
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

  return {
    isServerBusy,
    migrateLegacyLocalStorageOnce,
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
  }
}
