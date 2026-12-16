import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type {
  McpServerRuntimeState,
  RuntimeRequestPayload,
} from '../../../electron/ipc/protocol'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useEcosystemStore } from '../ecosystem'

describe('useEcosystemStore', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
    setActivePinia(createPinia())
  })

  it('响应 Runtime 推送事件实时更新 MCP 工具计数与工作区技能清单', () => {
    const store = useEcosystemStore()

    const mockServer: McpServerRuntimeState = {
      config: {
        id: 'srv-1',
        name: 'context7',
        transport: 'streamable-http',
        url: 'https://mcp.example.com/mcp',
        enabled: true,
      },
      status: 'connected',
      tools: [
        {
          qualifiedName: 'mcp__context7__query_docs',
          serverId: 'srv-1',
          serverName: 'context7',
          originalName: 'query_docs',
          title: '查询文档',
          description: '查询文档',
          inputSchema: { type: 'object', properties: {} },
          annotations: { readOnlyHint: true },
        },
      ],
      resources: [
        {
          serverId: 'srv-1',
          serverName: 'context7',
          uri: 'docs://vue/3.5',
          name: 'Vue 3.5 Docs',
          mimeType: 'text/markdown',
        },
      ],
      resourceTemplates: [],
      prompts: [
        {
          serverId: 'srv-1',
          serverName: 'context7',
          name: 'review_code',
          arguments: [{ name: 'target', required: true }],
        },
      ],
      stderrTail: [],
    }

    store.handleRuntimeEvent({
      kind: 'event',
      type: 'mcp:state-changed',
      servers: [mockServer],
    })
    store.handleRuntimeEvent({
      kind: 'event',
      type: 'skills:catalog-changed',
      catalog: {
        workspaceRoot: '/repo',
        skills: [
          {
            name: 'code-audit',
            description: '安全审计',
            scope: 'workspace',
            relativePath: '.agents/skills/code-audit/SKILL.md',
            resourceFiles: [],
          },
        ],
        diagnostics: [],
      },
    })

    expect(store.connectedServerCount).toBe(1)
    expect(store.connectedMcpToolCount).toBe(1)
    expect(store.connectedMcpResourceCount).toBe(1)
    expect(store.connectedMcpPromptCount).toBe(1)
    expect(store.allMcpResources[0].uri).toBe('docs://vue/3.5')
    expect(store.allMcpPrompts[0].name).toBe('review_code')
    expect(store.workspaceSkills).toHaveLength(1)
    expect(store.activeEcosystemCount).toBe(2)

    store.handleRuntimeEvent({
      kind: 'event',
      type: 'mcp:logs-appended',
      entries: [
        {
          id: 'log-1',
          timestamp: Date.now(),
          serverId: 'srv-1',
          serverName: 'context7',
          level: 'error',
          source: 'rpc',
          message: 'timeout',
        },
      ],
    })
    expect(store.mcpLogs).toHaveLength(1)
    expect(store.mcpErrorLogCount).toBe(1)
  })

  it('首次同步时自动将旧版 localStorage MCP 登记迁移至 Runtime 并清理旧键', async () => {
    localStorage.setItem(
      'erj_code_mcp_v1',
      JSON.stringify([
        {
          id: 'legacy-1',
          name: 'context7',
          transport: 'stdio',
          endpoint: 'npx -y @upstash/context7-mcp',
          enabled: true,
        },
      ]),
    )

    vi.spyOn(runtimeBridge, 'isElectronRuntimeAvailable').mockReturnValue(true)
    const savedCalls: RuntimeRequestPayload[] = []
    let listedOnce = false

    vi.spyOn(runtimeBridge, 'invoke').mockImplementation(async (req) => {
      if (req.type === 'mcp:list-servers') {
        if (!listedOnce) {
          listedOnce = true
          return []
        }
        return [
          {
            config: {
              id: 'migrated-1',
              name: 'context7',
              transport: 'stdio',
              command: 'npx',
              args: ['-y', '@upstash/context7-mcp'],
              enabled: true,
            },
            status: 'connected',
            tools: [],
            resources: [],
            resourceTemplates: [],
            prompts: [],
            stderrTail: [],
          },
        ]
      }
      if (req.type === 'mcp:save-server') {
        savedCalls.push(req)
        return {
          config: { id: 'migrated-1', ...req.config },
          status: 'connected',
          tools: [],
          resources: [],
          resourceTemplates: [],
          prompts: [],
          stderrTail: [],
        }
      }
      if (req.type === 'mcp:list-logs') {
        return []
      }
      if (req.type === 'skills:list') {
        return { workspaceRoot: '/repo', skills: [], diagnostics: [] }
      }
      return null
    })

    const store = useEcosystemStore()
    await store.syncAll()

    expect(savedCalls).toHaveLength(1)
    expect(savedCalls[0]).toMatchObject({
      type: 'mcp:save-server',
      config: {
        name: 'context7',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '@upstash/context7-mcp'],
      },
    })
    expect(localStorage.getItem('erj_code_mcp_v1')).toBeNull()
    expect(store.mcpServers).toHaveLength(1)
  })
})
