// @vitest-environment node
import fs from 'node:fs/promises'
import http, { type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CheckpointService } from '../checkpoint/checkpoint.service'
import { McpClientManager } from '../mcp/mcp-client.manager'
import { WorkspaceGuard } from '../security/workspace-guard'
import { TerminalManagerService } from '../terminal/terminal-manager.service'
import { ToolRegistryService } from '../tools/tool-registry.service'

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
}

/**
 * 模拟 Cloud-Notes 无状态 Streamable HTTP MCP 端点（与 cloud-notes-node/src/routes/mcp.js 契约严格一致）
 */
function startCloudNotesStatelessMcpFixture(expectedBearer: string): Promise<{ server: Server; url: string }> {
  const server = http.createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${expectedBearer}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ code: 401, message: '未授权' }))
      return
    }

    if (req.method === 'GET') {
      res.writeHead(405, { Allow: 'POST, DELETE', 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32000, message: 'Stateless MCP server does not support GET SSE' },
        }),
      )
      return
    }

    if (req.method === 'DELETE') {
      res.writeHead(204)
      res.end()
      return
    }

    if (req.method !== 'POST') {
      res.writeHead(405)
      res.end()
      return
    }

    const msg = await readJsonBody(req)
    const id = msg.id ?? null
    const method = String(msg.method || '')
    const params = (msg.params as Record<string, unknown>) || {}

    if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
      res.writeHead(202)
      res.end()
      return
    }

    const reply = (result: unknown) => {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ jsonrpc: '2.0', id, result }))
    }

    if (method === 'initialize') {
      reply({
        protocolVersion: typeof params.protocolVersion === 'string' ? params.protocolVersion : '2025-03-26',
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
        },
        serverInfo: { name: 'cloud-notes-mcp', version: '1.0.0' },
      })
      return
    }

    if (method === 'ping') {
      reply({})
      return
    }

    if (method === 'tools/list') {
      reply({
        tools: [
          {
            name: 'search_notes',
            title: '语义搜索云笔记',
            description: '1024 维语义检索非加密笔记',
            annotations: { title: '语义搜索云笔记', readOnlyHint: true, destructiveHint: false },
            inputSchema: {
              type: 'object',
              properties: { query: { type: 'string' } },
              required: ['query'],
            },
          },
          {
            name: 'get_note_with_graph',
            title: '读取笔记正文与双链图谱上下文',
            description: '返回正文与 1-hop 出链/反链摘要',
            annotations: { title: '读取笔记与双链上下文', readOnlyHint: true, destructiveHint: false },
            inputSchema: {
              type: 'object',
              properties: { noteId: { type: 'string' } },
              required: ['noteId'],
            },
          },
          {
            name: 'create_or_append_note',
            title: '创建或追加云笔记',
            description: '写入或追加笔记内容',
            annotations: { title: '创建或追加云笔记', readOnlyHint: false, destructiveHint: false },
            inputSchema: {
              type: 'object',
              properties: { title: { type: 'string' }, content: { type: 'string' } },
              required: ['title', 'content'],
            },
          },
        ],
      })
      return
    }

    if (method === 'resources/list') {
      reply({
        resources: [
          {
            uri: 'cloudnotes://notebooks',
            name: '云笔记笔记本与目录清单',
            mimeType: 'application/json',
          },
        ],
      })
      return
    }

    if (method === 'resources/templates/list') {
      reply({
        resourceTemplates: [
          {
            uriTemplate: 'cloudnotes://note/{noteId}',
            name: '单篇云笔记与 1-hop 双链上下文',
            mimeType: 'text/markdown',
          },
        ],
      })
      return
    }

    if (method === 'resources/read') {
      reply({
        contents: [
          {
            uri: String(params.uri || ''),
            mimeType: 'application/json',
            text: JSON.stringify({ notebooks: [{ id: 'nb-default', name: '工程笔记' }] }),
          },
        ],
      })
      return
    }

    if (method === 'tools/call') {
      const toolName = String(params.name || '')
      const args = (params.arguments as Record<string, unknown>) || {}
      if (toolName === 'search_notes') {
        reply({
          content: [
            {
              type: 'text',
              text: `[1] 《全栈架构规范》(noteId: 6aa7a4916dabf8ff7ce16740) · 匹配 query=${String(args.query || '')}`,
            },
          ],
        })
        return
      }
      if (toolName === 'get_note_with_graph') {
        reply({
          content: [
            {
              type: 'text',
              text: `# 全栈架构规范\n\n## 出链关联笔记\n- [[PAT 安全隔离规范]]`,
            },
          ],
        })
        return
      }
      reply({ content: [{ type: 'text', text: 'ok' }] })
      return
    }

    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown method: ${method}` } }))
  })

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo
      resolve({ server, url: `http://127.0.0.1:${addr.port}/api/mcp` })
    })
  })
}

describe('ERJ Code McpClientManager 与 Cloud-Notes 无状态 Streamable HTTP 协议互通', () => {
  let tmpStorage = ''
  let tmpWorkspace = ''
  let manager: McpClientManager | null = null
  let server: Server | null = null

  beforeEach(async () => {
    tmpStorage = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-cn-mcp-store-'))
    tmpWorkspace = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-cn-mcp-ws-'))
  })

  afterEach(async () => {
    if (manager) {
      await manager.disposeAll()
      manager = null
    }
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()))
      server = null
    }
    if (tmpStorage) await fs.rm(tmpStorage, { recursive: true, force: true })
    if (tmpWorkspace) await fs.rm(tmpWorkspace, { recursive: true, force: true })
  })

  it('通过真实 StreamableHTTPClientTransport 握手、注册工具/资源并执行双链检索调用', async () => {
    const pat = 'cn_pat_test_interop_123456'
    const started = await startCloudNotesStatelessMcpFixture(pat)
    server = started.server

    const registry = new ToolRegistryService()
    manager = new McpClientManager(tmpStorage, registry, undefined, tmpWorkspace)

    const state = await manager.saveServer({
      name: 'cloud-notes',
      transport: 'streamable-http',
      url: started.url,
      headers: { Authorization: `Bearer ${pat}` },
      enabled: true,
      autoApproveReadOnly: true,
      timeoutMs: 15_000,
    })

    expect(state.status).toBe('connected')
    expect(state.serverInfo?.name).toBe('cloud-notes-mcp')
    expect(state.tools.map((t) => t.originalName)).toEqual([
      'search_notes',
      'get_note_with_graph',
      'create_or_append_note',
    ])
    expect(state.resources).toHaveLength(1)
    expect(state.resourceTemplates).toHaveLength(1)

    const searchMeta = state.tools.find((t) => t.originalName === 'search_notes')!
    const writeMeta = state.tools.find((t) => t.originalName === 'create_or_append_note')!
    const searchTool = registry.getTool(searchMeta.qualifiedName)
    const writeTool = registry.getTool(writeMeta.qualifiedName)
    expect(searchTool?.readonly).toBe(true)
    expect(writeTool?.readonly).toBe(false)

    const searchResult = await searchTool!.execute(
      { query: 'PAT 安全隔离' },
      {
        turnId: 'turn-cloud-notes-1',
        workspaceGuard: new WorkspaceGuard(tmpWorkspace),
        checkpointService: new CheckpointService(),
        terminalManager: new TerminalManagerService(),
        abortSignal: new AbortController().signal,
      },
    )
    expect(searchResult.ok).toBe(true)
    expect(searchResult.content).toContain('全栈架构规范')

    const resource = await manager.readResource(state.config.id, 'cloudnotes://notebooks')
    expect(resource.items[0]?.text).toContain('工程笔记')
  })
})
