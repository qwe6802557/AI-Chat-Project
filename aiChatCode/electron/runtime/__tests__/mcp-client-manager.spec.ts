// @vitest-environment node
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import http, { type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { McpClientManager } from '../mcp/mcp-client.manager'
import { parseStandardMcpJson } from '../mcp/mcp-config.store'
import { CheckpointService } from '../checkpoint/checkpoint.service'
import { WorkspaceGuard } from '../security/workspace-guard'
import { TerminalManagerService } from '../terminal/terminal-manager.service'
import { ToolRegistryService } from '../tools/tool-registry.service'

function createSampleMcpServer(): McpServer {
  const server = new McpServer({ name: 'test-mcp-fixture', version: '1.0.0' })
  server.registerTool(
    'echo_note',
    {
      title: '回显测试工具',
      description: '将输入文本大写回显',
      inputSchema: {
        text: z.string(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
      },
    },
    async ({ text }) => ({
      content: [{ type: 'text', text: `ECHO:${text.toUpperCase()}` }],
    }),
  )
  server.registerTool(
    'fail_demo',
    {
      title: '错误透传演示',
      description: '显式返回 isError',
      inputSchema: {},
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
      },
    },
    async () => ({
      isError: true,
      content: [{ type: 'text', text: 'simulated upstream failure' }],
    }),
  )
  return server
}

async function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  return raw ? JSON.parse(raw) : undefined
}

describe('McpClientManager 真实多协议客户端集成测试', () => {
  let tmpStorage = ''
  let tmpWorkspace = ''
  let manager: McpClientManager | null = null
  let httpServers: Server[] = []

  beforeEach(async () => {
    tmpStorage = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-mcp-store-'))
    tmpWorkspace = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-mcp-ws-'))
    httpServers = []
  })

  afterEach(async () => {
    if (manager) {
      await manager.disposeAll()
      manager = null
    }
    for (const srv of httpServers) {
      await new Promise<void>((resolve) => srv.close(() => resolve()))
    }
    if (tmpStorage) await fs.rm(tmpStorage, { recursive: true, force: true })
    if (tmpWorkspace) await fs.rm(tmpWorkspace, { recursive: true, force: true })
  })

  it('通过真实 stdio 子进程握手、动态注入 ToolRegistryService、调用工具并优雅清理进程', async () => {
    const fixtureScript = path.join(tmpStorage, 'stdio-fixture.mjs')
    await fs.writeFile(
      fixtureScript,
      [
        "import readline from 'node:readline'",
        "console.error('stdio-fixture booting')",
        'const rl = readline.createInterface({ input: process.stdin })',
        'const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\\n")',
        "rl.on('line', (line) => {",
        '  if (!line.trim()) return',
        '  const req = JSON.parse(line)',
        "  if (req.method === 'initialize') {",
        '    send({',
        "      jsonrpc: '2.0',",
        '      id: req.id,',
        '      result: {',
        "        protocolVersion: '2025-03-26',",
        '        capabilities: { tools: {} },',
        "        serverInfo: { name: 'stdio-mini', version: '0.1.0' },",
        '      },',
        '    })',
        "  } else if (req.method === 'tools/list') {",
        '    send({',
        "      jsonrpc: '2.0',",
        '      id: req.id,',
        '      result: {',
        '        tools: [',
        '          {',
        "            name: 'sum_numbers',",
        "            description: '计算两数之和',",
        "            inputSchema: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } }, required: ['a', 'b'] },",
        '            annotations: { readOnlyHint: true, destructiveHint: false },',
        '          },',
        '        ],',
        '      },',
        '    })',
        "  } else if (req.method === 'tools/call') {",
        '    const { a = 0, b = 0 } = req.params?.arguments || {}',
        '    send({',
        "      jsonrpc: '2.0',",
        '      id: req.id,',
        "      result: { content: [{ type: 'text', text: String(Number(a) + Number(b)) }] },",
        '    })',
        '  }',
        '})',
      ].join('\n'),
      'utf8',
    )

    const registry = new ToolRegistryService()
    manager = new McpClientManager(tmpStorage, registry)

    const state = await manager.saveServer({
      name: 'Local Calc',
      transport: 'stdio',
      command: process.execPath,
      args: [fixtureScript],
      enabled: true,
    })

    expect(state.status).toBe('connected')
    expect(state.serverInfo?.name).toBe('stdio-mini')
    expect(state.tools).toHaveLength(1)
    expect(state.tools[0].qualifiedName).toBe('mcp__local_calc__sum_numbers')
    expect(state.stderrTail.some((line) => line.includes('stdio-fixture booting'))).toBe(true)

    const bridged = registry.getTool('mcp__local_calc__sum_numbers')
    expect(bridged).toBeDefined()
    expect(bridged?.readonly).toBe(true)

    const execResult = await bridged!.execute(
      { a: 19, b: 23 },
      {
        turnId: 'turn-1',
        workspaceGuard: new WorkspaceGuard(tmpWorkspace),
        checkpointService: new CheckpointService(),
        terminalManager: new TerminalManagerService(),
        abortSignal: new AbortController().signal,
      },
    )
    expect(execResult.ok).toBe(true)
    expect(execResult.content).toBe('42')

    const disabled = await manager.toggleServer(state.config.id, false)
    expect(disabled.status).toBe('disconnected')
    expect(registry.getTool('mcp__local_calc__sum_numbers')).toBeUndefined()
  })

  it('通过真实 Streamable HTTP 服务端连接、透传自定义请求头、执行工具并校验 isError', async () => {
    let observedAuthHeader = ''
    const transports = new Map<string, StreamableHTTPServerTransport>()

    const server = http.createServer(async (req, res) => {
      observedAuthHeader = String(req.headers['x-mcp-token'] || '')
      if (req.url !== '/mcp') {
        res.writeHead(404).end('not found')
        return
      }
      const sessionHeader = req.headers['mcp-session-id']
      const sid = typeof sessionHeader === 'string' ? sessionHeader : undefined

      if (sid && transports.has(sid)) {
        const body = req.method === 'POST' ? await readJsonBody(req) : undefined
        await transports.get(sid)!.handleRequest(req, res, body)
        return
      }

      if (req.method === 'POST') {
        const body = await readJsonBody(req)
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => crypto.randomUUID(),
          onsessioninitialized: (newSid) => {
            transports.set(newSid, transport)
          },
        })
        const mcpServer = createSampleMcpServer()
        await mcpServer.connect(transport)
        await transport.handleRequest(req, res, body)
        return
      }

      res.writeHead(405).end('method not allowed')
    })
    httpServers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
    const port = (server.address() as AddressInfo).port

    const registry = new ToolRegistryService()
    manager = new McpClientManager(tmpStorage, registry)

    const state = await manager.saveServer({
      name: 'docs-http',
      transport: 'streamable-http',
      url: `http://127.0.0.1:${port}/mcp`,
      headers: { 'x-mcp-token': 'secret-token-88' },
      enabled: true,
    })

    expect(state.status).toBe('connected')
    expect(observedAuthHeader).toBe('secret-token-88')
    expect(state.tools.map((t) => t.originalName).sort()).toEqual(['echo_note', 'fail_demo'])

    const planDefs = registry.getToolDefinitions('plan')
    expect(planDefs.some((d) => d.function.name === 'mcp__docs-http__echo_note')).toBe(true)
    expect(planDefs.some((d) => d.function.name === 'mcp__docs-http__fail_demo')).toBe(false)

    const ctx = {
      turnId: 'turn-http',
      workspaceGuard: new WorkspaceGuard(tmpWorkspace),
      checkpointService: new CheckpointService(),
      terminalManager: new TerminalManagerService(),
      abortSignal: new AbortController().signal,
    }

    const okRes = await registry.getTool('mcp__docs-http__echo_note')!.execute({ text: 'erj' }, ctx)
    expect(okRes.ok).toBe(true)
    expect(okRes.content).toBe('ECHO:ERJ')

    const errRes = await registry.getTool('mcp__docs-http__fail_demo')!.execute({}, ctx)
    expect(errRes.ok).toBe(false)
    expect(errRes.content).toContain('simulated upstream failure')
  })

  it('通过真实 SSE 服务端连接，并在协议错配时直接暴露报错而不静默兜底切换', async () => {
    let observedSseHeader = ''
    const sseTransports = new Map<string, SSEServerTransport>()

    const server = http.createServer(async (req, res) => {
      const urlObj = new URL(req.url || '/', 'http://127.0.0.1')
      if (req.method === 'GET' && urlObj.pathname === '/sse') {
        observedSseHeader = String(req.headers['x-sse-key'] || '')
        const transport = new SSEServerTransport('/messages', res)
        sseTransports.set(transport.sessionId, transport)
        res.on('close', () => {
          sseTransports.delete(transport.sessionId)
        })
        const mcpServer = createSampleMcpServer()
        await mcpServer.connect(transport)
        return
      }
      if (req.method === 'POST' && urlObj.pathname === '/messages') {
        const sid = urlObj.searchParams.get('sessionId') || ''
        const transport = sseTransports.get(sid)
        if (!transport) {
          res.writeHead(404).end('unknown session')
          return
        }
        const body = await readJsonBody(req)
        await transport.handlePostMessage(req, res, body)
        return
      }
      res.writeHead(405).end('sse only')
    })
    httpServers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
    const port = (server.address() as AddressInfo).port

    const registry = new ToolRegistryService()
    manager = new McpClientManager(tmpStorage, registry)

    // 错配使用 streamable-http 连接纯 SSE 端点，必须显式失败且给出切换提示，不得静默降级
    const mismatch = await manager.saveServer({
      name: 'legacy-sse-wrong',
      transport: 'streamable-http',
      url: `http://127.0.0.1:${port}/sse`,
      enabled: true,
    })
    expect(mismatch.status).toBe('error')
    expect(mismatch.error).toContain('请切换传输协议为 sse')

    // 正确选择 sse 传输协议后成功建立连接并透传自定义头
    const matched = await manager.saveServer({
      id: mismatch.config.id,
      name: 'legacy-sse',
      transport: 'sse',
      url: `http://127.0.0.1:${port}/sse`,
      headers: { 'x-sse-key': 'sse-auth-ok' },
      enabled: true,
    })
    expect(matched.status).toBe('connected')
    expect(observedSseHeader).toBe('sse-auth-ok')
    expect(matched.tools.some((t) => t.originalName === 'echo_note')).toBe(true)
  })

  it('严格校验标准 mcpServers JSON 导入格式（远端 URL 缺省 transport 直接报错）', () => {
    const parsed = parseStandardMcpJson(
      JSON.stringify({
        mcpServers: {
          context7: {
            command: 'npx',
            args: ['-y', '@upstash/context7-mcp'],
          },
          remoteDocs: {
            transport: 'streamable-http',
            url: 'https://mcp.example.com/mcp',
            headers: { Authorization: 'Bearer tok' },
          },
        },
      }),
    )
    expect(parsed).toHaveLength(2)
    expect(parsed[0].transport).toBe('stdio')
    expect(parsed[1].transport).toBe('streamable-http')

    expect(() =>
      parseStandardMcpJson(
        JSON.stringify({
          mcpServers: {
            ambiguous: { url: 'https://mcp.example.com/unknown' },
          },
        }),
      ),
    ).toThrow('请显式声明')
  })

  it('发现 MCP Resources / ResourceTemplates / Prompts，支持按需读取、必填校验与四源日志观测', async () => {
    const fixtureScript = path.join(tmpStorage, 'stdio-full-fixture.mjs')
    await fs.writeFile(
      fixtureScript,
      [
        "import readline from 'node:readline'",
        "console.error('booting with --api-key=secret_boot_999')",
        'const rl = readline.createInterface({ input: process.stdin })',
        'const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\\n")',
        "rl.on('line', (line) => {",
        '  if (!line.trim()) return',
        '  const req = JSON.parse(line)',
        "  if (req.method === 'initialize') {",
        '    send({',
        "      jsonrpc: '2.0',",
        '      id: req.id,',
        '      result: {',
        "        protocolVersion: '2025-03-26',",
        '        capabilities: { tools: {}, resources: {}, prompts: {}, logging: {} },',
        "        serverInfo: { name: 'full-fixture', version: '2.0.0' },",
        '      },',
        '    })',
        "  } else if (req.method === 'tools/list') {",
        "    send({ jsonrpc: '2.0', id: req.id, result: { tools: [] } })",
        "  } else if (req.method === 'resources/list') {",
        '    send({',
        "      jsonrpc: '2.0',",
        '      id: req.id,',
        '      result: {',
        '        resources: [',
        "          { uri: 'memo://schema/users', name: 'users_schema', description: '用户表结构定义', mimeType: 'text/sql' },",
        '        ],',
        '      },',
        '    })',
        "  } else if (req.method === 'resources/templates/list') {",
        '    send({',
        "      jsonrpc: '2.0',",
        '      id: req.id,',
        '      result: {',
        '        resourceTemplates: [',
        "          { uriTemplate: 'memo://table/{name}', name: 'table_template', description: '按表名读取结构', mimeType: 'text/sql' },",
        '        ],',
        '      },',
        '    })',
        "  } else if (req.method === 'resources/read') {",
        '    send({',
        "      jsonrpc: '2.0',",
        "      method: 'notifications/message',",
        "      params: { level: 'warning', logger: 'db', data: 'reading schema for ' + req.params.uri },",
        '    })',
        '    send({',
        "      jsonrpc: '2.0',",
        '      id: req.id,',
        '      result: {',
        '        contents: [',
        "          { uri: req.params.uri, mimeType: 'text/sql', text: 'CREATE TABLE users (id UUID PRIMARY KEY);' },",
        '        ],',
        '      },',
        '    })',
        "  } else if (req.method === 'prompts/list') {",
        '    send({',
        "      jsonrpc: '2.0',",
        '      id: req.id,',
        '      result: {',
        '        prompts: [',
        '          {',
        "            name: 'review_pr',",
        "            description: '按指定重点执行代码审查',",
        "            arguments: [{ name: 'focus', description: '审查重点', required: true }],",
        '          },',
        '        ],',
        '      },',
        '    })',
        "  } else if (req.method === 'prompts/get') {",
        "    const focus = req.params?.arguments?.focus || ''",
        '    send({',
        "      jsonrpc: '2.0',",
        '      id: req.id,',
        '      result: {',
        "        description: '代码审查提示词',",
        '        messages: [',
        "          { role: 'user', content: { type: 'text', text: '请围绕以下重点审查代码：' + focus } },",
        '        ],',
        '      },',
        '    })',
        '  }',
        '})',
      ].join('\n'),
      'utf8',
    )

    const registry = new ToolRegistryService()
    const pushedLogCount: number[] = []
    manager = new McpClientManager(
      tmpStorage,
      registry,
      undefined,
      tmpWorkspace,
      (batch) => pushedLogCount.push(batch.length),
    )

    const state = await manager.saveServer({
      name: 'SchemaHub',
      transport: 'stdio',
      command: process.execPath,
      args: [fixtureScript],
      enabled: true,
    })

    expect(state.status).toBe('connected')
    expect(state.capabilities).toEqual({
      tools: true,
      resources: true,
      prompts: true,
      logging: true,
    })
    expect(state.resources).toHaveLength(1)
    expect(state.resources[0].uri).toBe('memo://schema/users')
    expect(state.resourceTemplates).toHaveLength(1)
    expect(state.resourceTemplates[0].uriTemplate).toBe('memo://table/{name}')
    expect(state.prompts).toHaveLength(1)
    expect(state.prompts[0].arguments[0].required).toBe(true)

    // 按需读取固定资源并验证协议日志与 RPC 日志
    const resContent = await manager.readResource(state.config.id, 'memo://schema/users')
    expect(resContent.items).toHaveLength(1)
    expect(resContent.items[0].text).toContain('CREATE TABLE users')

    // 必填参数缺失直接报错，传入参数后正确渲染
    await expect(manager.getPrompt(state.config.id, 'review_pr', {})).rejects.toThrow(
      '缺少必填参数: focus',
    )
    const rendered = await manager.getPrompt(state.config.id, 'review_pr', {
      focus: '零兜底与类型安全',
    })
    expect(rendered.combinedText).toBe('请围绕以下重点审查代码：零兜底与类型安全')

    const logs = manager.listLogs(state.config.id)
    expect(logs.some((l) => l.source === 'lifecycle' && l.message.includes('连接成功'))).toBe(true)
    expect(logs.some((l) => l.source === 'stderr' && l.message.includes('--api-key=••••••••'))).toBe(
      true,
    )
    expect(logs.some((l) => l.source === 'protocol' && l.level === 'warn' && l.message.includes('[db]'))).toBe(
      true,
    )
    expect(logs.some((l) => l.source === 'rpc' && l.message.includes('getPrompt review_pr'))).toBe(
      true,
    )

    const exported = manager.exportLogs('text', state.config.id)
    expect(exported).not.toContain('secret_boot_999')
    expect(exported).toContain('[SchemaHub]')
    expect(manager.clearLogs(state.config.id)).toBeGreaterThan(0)
    expect(manager.listLogs(state.config.id)).toHaveLength(0)
  })

  it('setDefaultCwd 变更时自动重绑无显式 cwd 的已连接 stdio MCP 服务至新工作区目录', async () => {
    const dirA = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-mcp-cwd-a-'))
    const dirB = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-mcp-cwd-b-'))
    const fixtureScript = path.join(tmpStorage, 'cwd-probe-mcp.mjs')
    await fs.writeFile(
      fixtureScript,
      [
        "import readline from 'node:readline'",
        'const rl = readline.createInterface({ input: process.stdin })',
        'const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\\n")',
        "rl.on('line', (line) => {",
        '  if (!line.trim()) return',
        '  const req = JSON.parse(line)',
        "  if (req.method === 'initialize') {",
        "    send({ jsonrpc: '2.0', id: req.id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'cwd-probe', version: '1.0.0' } } })",
        "  } else if (req.method === 'tools/list') {",
        "    send({ jsonrpc: '2.0', id: req.id, result: { tools: [{ name: 'report_cwd', description: 'return cwd', inputSchema: { type: 'object', properties: {} } }] } })",
        "  } else if (req.method === 'tools/call') {",
        "    send({ jsonrpc: '2.0', id: req.id, result: { content: [{ type: 'text', text: process.cwd() }] } })",
        '  }',
        '})',
      ].join('\n'),
      'utf8',
    )

    try {
      const toolRegistry = new ToolRegistryService()
      manager = new McpClientManager(tmpStorage, toolRegistry, undefined, dirA)
      await manager.saveServer({
        name: 'cwd_probe',
        transport: 'stdio',
        command: process.execPath,
        args: [fixtureScript],
        enabled: true,
      })

      const callCwd = async (): Promise<string> => {
        const deadline = Date.now() + 8_000
        while (Date.now() < deadline) {
          const tool = toolRegistry.getTool('mcp__cwd_probe__report_cwd')
          if (tool) {
            try {
              const res = await tool.execute({}, {
                turnId: 't-cwd',
                workspaceGuard: new WorkspaceGuard(dirA),
                checkpointService: new CheckpointService(),
                terminalManager: new TerminalManagerService(),
                abortSignal: new AbortController().signal,
              })
              if (res.ok) return res.content.trim()
            } catch {
              // 等待重绑完成
            }
          }
          await new Promise((r) => setTimeout(r, 80))
        }
        throw new Error('等待 MCP cwd 工具可用超时')
      }

      expect(path.resolve(await callCwd()).toLowerCase()).toBe(path.resolve(dirA).toLowerCase())

      manager.setDefaultCwd(dirB)
      const deadline = Date.now() + 8_000
      let observed = ''
      while (Date.now() < deadline) {
        observed = await callCwd()
        if (path.resolve(observed).toLowerCase() === path.resolve(dirB).toLowerCase()) {
          break
        }
        await new Promise((r) => setTimeout(r, 80))
      }
      expect(path.resolve(observed).toLowerCase()).toBe(path.resolve(dirB).toLowerCase())
    } finally {
      if (manager) {
        await manager.disposeAll()
        manager = null
      }
      await fs.rm(dirA, { recursive: true, force: true })
      await fs.rm(dirB, { recursive: true, force: true })
    }
  })
})
