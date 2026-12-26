import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import http, { type Server } from 'node:http'
import net, { type AddressInfo } from 'node:net'
import path from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import {
  chromium,
  _electron as electron,
  expect,
  test,
  type Browser,
  type ElectronApplication,
  type Page,
} from '@playwright/test'
import { z } from 'zod'

interface LocalMockServer {
  baseUrl: string
  close: () => Promise<void>
}

interface CloudNotesMockMcpServer extends LocalMockServer {
  token: string
  getReadResourceUris: () => string[]
}

interface DesktopHarness {
  page: Page
  mode: 'electron' | 'cdp'
  close: () => Promise<void>
}

async function allocateFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.unref()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const port = (srv.address() as AddressInfo).port
      srv.close(() => resolve(port))
    })
  })
}

async function waitForCdpReady(cdpUrl: string, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${cdpUrl}/json/version`)
      if (res.ok) return
    } catch {
      // 等待端口监听就绪
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`等待 Electron CDP 端口就绪超时: ${cdpUrl}`)
}

/**
 * 启动零外网依赖的本地模拟 ERJ 网关（仅应答账户与模型目录，确保桌面端进入真实鉴权工作台而非离线 UI 沙盒）
 */
async function startLocalMockGateway(appVersion: string): Promise<LocalMockServer> {
  const dailyMemoriesStore: Array<{
    id: string
    userId: string
    dateKey: string
    category: 'fact' | 'preference' | 'decision' | 'todo'
    source: 'chat' | 'code'
    workspaceKey: string | null
    content: string
  }> = [
    {
      id: 'mem-e2e-1',
      userId: 'e2e-user-01',
      dateKey: '2026-12-17',
      category: 'fact',
      source: 'code',
      workspaceKey: 'e2e-ws',
      content: 'aiChatNode 严格禁止开启 synchronize: true，全部表变更必须通过 TypeORM Migration 执行。',
    },
  ]
  let coreProfileSummary =
    '全栈开发者，注重 TypeScript 类型严格性与极简 Karpathy 外科式重构。'
  const apiKeysStore: Array<{
    id: string
    name: string
    plainKey: string
    keyPrefix: string
    isActive: boolean
  }> = []

  const server: Server = http.createServer((req, res) => {
    const reqOrigin = req.headers.origin || '*'
    res.setHeader('Access-Control-Allow-Origin', reqOrigin)
    res.setHeader('Access-Control-Allow-Credentials', 'true')
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')

    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }

    const reqUrl = req.url || '/'
    const reqPath = reqUrl.split('?')[0]
    console.log(`[E2E MockGW] ${req.method} ${reqUrl}`)
    res.setHeader('Content-Type', 'application/json; charset=utf-8')

    const readJsonBody = (): Promise<Record<string, unknown>> =>
      new Promise((resolve) => {
        const chunks: Buffer[] = []
        req.on('data', (c: Buffer) => chunks.push(c))
        req.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8')
          try {
            resolve((raw ? JSON.parse(raw) : {}) as Record<string, unknown>)
          } catch {
            resolve({})
          }
        })
      })

    if (reqUrl.startsWith('/user/account')) {
      res.writeHead(200)
      res.end(
        JSON.stringify({
          code: 0,
          message: 'ok',
          data: {
            user: {
              id: 'e2e-user-01',
              username: 'luoyang',
              credits: {
                total: 5000,
                consumed: 120,
                remaining: 4880,
                reserved: 0,
              },
            },
            recentLedger: {
              items: [],
              total: 0,
              page: 1,
              pageSize: 10,
              hasMore: false,
            },
          },
        }),
      )
      return
    }

    if (reqUrl.startsWith('/ai-model/list-active')) {
      res.writeHead(200)
      res.end(
        JSON.stringify({
          code: 0,
          message: 'ok',
          data: [
            {
              id: 'e2e-model-r1',
              modelId: 'deepseek/deepseek-r1',
              modelName: 'DeepSeek-R1',
              category: 'chat',
              contextLength: 128000,
              supportsReasoning: true,
              supportsVision: false,
              plazaMeta: {
                shortName: 'DeepSeek-R1',
                supportsToolCalling: true,
              },
            },
            {
              id: 'e2e-model-glm',
              modelId: 'z-ai/glm-5.4',
              modelName: 'GLM 5.4',
              category: 'chat',
              contextLength: 128000,
              supportsReasoning: true,
              supportsVision: true,
              plazaMeta: {
                shortName: 'GLM 5.4',
                supportsToolCalling: true,
              },
            },
          ],
        }),
      )
      return
    }

    if (reqUrl.startsWith('/app/version/check')) {
      res.writeHead(200)
      res.end(
        JSON.stringify({
          code: 0,
          message: 'ok',
          data: {
            latestVersion: appVersion,
            latestVersionCode: 200,
            minSupportedVersion: '0.1.0',
            fileName: `ERJ-Code-${appVersion}-Setup.exe`,
            downloadUrl: `${req.headers.host ? `http://${req.headers.host}` : 'http://127.0.0.1'}/downloads/ERJ-Code-${appVersion}-Setup.exe`,
            packageSize: '88.1 MB',
            releaseNotes: ['E2E 版本检测校验通过'],
            forceUpdate: false,
            publishedAt: '2026-12-16T09:30:00.000Z',
            hasUpdate: false,
            currentVersion: appVersion,
          },
        }),
      )
      return
    }

    if (reqPath === '/tools/presentations/themes' && req.method === 'GET') {
      res.writeHead(200)
      res.end(
        JSON.stringify({
          code: 0,
          message: 'ok',
          data: [
            {
              id: 'editorial_cobalt',
              label: '建筑画廊蓝',
              description: '高对比冷静商业画廊风格',
              canvasBg: '#F8FAFC',
              surfaceBg: '#FFFFFF',
              accent: '#2563EB',
              coverBg: '#0F172A',
              coverAccent: '#38BDF8',
              isDark: false,
            },
          ],
        }),
      )
      return
    }

    if (reqPath === '/tools/presentations' && req.method === 'GET') {
      res.writeHead(200)
      res.end(JSON.stringify({ code: 0, message: 'ok', data: { items: [], total: 0 } }))
      return
    }

    if (reqPath === '/tools/presentations/brand-presets' && req.method === 'GET') {
      res.writeHead(200)
      res.end(
        JSON.stringify({
          code: 0,
          message: 'ok',
          data: { presets: [], maxPresets: 8, currentLogo: null },
        }),
      )
      return
    }

    if (reqPath === '/knowledge-bases' && req.method === 'GET') {
      res.writeHead(200)
      res.end(
        JSON.stringify({
          code: 0,
          message: 'ok',
          data: [
            {
              id: 'e2e-kb-arch',
              name: 'aiChatProjects 架构规范库',
              description: 'TypeORM 迁移约束与混合 RAG 契约规范',
              documentCount: 2,
              chunkCount: 16,
              isActive: true,
            },
            {
              id: 'e2e-kb-ui',
              name: 'Stitch 极简视觉准则',
              description: 'Light / Dark 双主题与等宽评分排印规范',
              documentCount: 1,
              chunkCount: 8,
              isActive: true,
            },
          ],
        }),
      )
      return
    }

    if (reqPath === '/knowledge-bases/e2e-kb-arch/documents' && req.method === 'GET') {
      res.writeHead(200)
      res.end(
        JSON.stringify({
          code: 0,
          message: 'ok',
          data: [
            {
              id: 'e2e-doc-1',
              knowledgeBaseId: 'e2e-kb-arch',
              title: 'aiChatNode 混合 RAG 与记忆分层契约.md',
              fileName: 'hybrid-rag-contract.md',
              fileType: 'md',
              status: 'completed',
              chunkCount: 8,
            },
          ],
        }),
      )
      return
    }

    if (reqPath === '/knowledge-bases/search' && req.method === 'POST') {
      void readJsonBody().then((body) => {
        const query = String(body.query || '')
        res.writeHead(200)
        res.end(
          JSON.stringify({
            code: 0,
            message: 'ok',
            data: [
              {
                chunkId: 'e2e-chunk-4',
                documentId: 'e2e-doc-1',
                knowledgeBaseId: 'e2e-kb-arch',
                knowledgeBaseName: 'aiChatProjects 架构规范库',
                documentTitle: 'aiChatNode 混合 RAG 与记忆分层契约.md',
                content: `命中关键词「${query.slice(0, 32)}」：Prompt Prefix 缓存稳定策略要求首轮温和注入代码作用域记忆，并严禁 TypeORM 开启 synchronize: true。`,
                chunkIndex: 4,
                score: 0.934,
                hitSource: 'hybrid',
                rerankApplied: true,
              },
            ],
          }),
        )
      })
      return
    }

    if (reqPath.startsWith('/knowledge-bases/chunks/') && reqPath.endsWith('/context')) {
      const parts = reqPath.split('/')
      const chunkId = decodeURIComponent(parts[3] || 'e2e-chunk-4')
      res.writeHead(200)
      res.end(
        JSON.stringify({
          code: 0,
          message: 'ok',
          data: {
            document: {
              id: 'e2e-doc-1',
              knowledgeBaseId: 'e2e-kb-arch',
              title: 'aiChatNode 混合 RAG 与记忆分层契约.md',
              fileName: 'hybrid-rag-contract.md',
              fileType: 'md',
              chunkCount: 8,
              charCount: 380,
            },
            prevChunks: [
              {
                id: 'e2e-chunk-3',
                knowledgeBaseId: 'e2e-kb-arch',
                documentId: 'e2e-doc-1',
                chunkIndex: 3,
                content: '[前序切片 #3] 1. 本地 WorkspaceCloudPrefsStore 持久化目录位于 userData，不污染工作区 Git 仓库。',
                charCount: 68,
                isEnabled: true,
              },
            ],
            targetChunk: {
              id: chunkId,
              knowledgeBaseId: 'e2e-kb-arch',
              documentId: 'e2e-doc-1',
              chunkIndex: 4,
              content: '[命中主切片 #4] 2. TypeORM 严禁 synchronize: true，全部结构演进通过显式 Migration 落盘，并与 Hybrid RAG 上下文协同。',
              charCount: 88,
              isEnabled: true,
            },
            nextChunks: [
              {
                id: 'e2e-chunk-5',
                knowledgeBaseId: 'e2e-kb-arch',
                documentId: 'e2e-doc-1',
                chunkIndex: 5,
                content: '[后续切片 #5] 3. 空闲 180 秒后自动对代码长片段与私钥做本地脱敏并回传至 aiChatNode 队列提炼。',
                charCount: 72,
                isEnabled: true,
              },
            ],
            window: 2,
          },
        }),
      )
      return
    }

    if (reqPath === '/memory/profile' && (req.method === 'GET' || req.method === 'PUT')) {
      if (req.method === 'PUT') {
        void readJsonBody().then((body) => {
          if (typeof body.rawSummary === 'string') coreProfileSummary = body.rawSummary
          res.writeHead(200)
          res.end(
            JSON.stringify({
              code: 0,
              message: 'ok',
              data: {
                id: 'e2e-profile-1',
                userId: 'e2e-user-01',
                preferences: { language: 'zh-CN' },
                facts: { orm: 'TypeORM Migration Only' },
                rawSummary: coreProfileSummary,
                version: 2,
              },
            }),
          )
        })
        return
      }
      res.writeHead(200)
      res.end(
        JSON.stringify({
          code: 0,
          message: 'ok',
          data: {
            id: 'e2e-profile-1',
            userId: 'e2e-user-01',
            preferences: { language: 'zh-CN' },
            facts: { orm: 'TypeORM Migration Only' },
            rawSummary: coreProfileSummary,
            version: 1,
          },
        }),
      )
      return
    }

    if (reqPath === '/memory/daily' && req.method === 'GET') {
      res.writeHead(200)
      res.end(
        JSON.stringify({
          code: 0,
          message: 'ok',
          data: {
            items: dailyMemoriesStore,
            total: dailyMemoriesStore.length,
            page: 1,
            limit: 20,
            totalPages: 1,
          },
        }),
      )
      return
    }

    if (reqPath === '/memory/daily' && req.method === 'POST') {
      void readJsonBody().then((body) => {
        const created = {
          id: `mem-e2e-${dailyMemoriesStore.length + 1}`,
          userId: 'e2e-user-01',
          dateKey: '2026-12-17',
          category: (body.category as 'fact' | 'preference' | 'decision' | 'todo') || 'fact',
          source: 'code' as const,
          workspaceKey: 'e2e-ws',
          content: String(body.content || ''),
        }
        dailyMemoriesStore.unshift(created)
        res.writeHead(200)
        res.end(
          JSON.stringify({
            code: 0,
            message: 'ok',
            data: { item: created, action: 'created' },
          }),
        )
      })
      return
    }

    if (reqPath.startsWith('/memory/daily/') && req.method === 'DELETE') {
      const id = decodeURIComponent(reqPath.slice('/memory/daily/'.length))
      const idx = dailyMemoriesStore.findIndex((m) => m.id === id)
      if (idx >= 0) dailyMemoriesStore.splice(idx, 1)
      res.writeHead(200)
      res.end(JSON.stringify({ code: 0, message: 'ok', data: { success: true } }))
      return
    }

    if (reqPath === '/memory/distill' && req.method === 'POST') {
      res.writeHead(200)
      res.end(
        JSON.stringify({
          code: 0,
          message: 'ok',
          data: {
            id: 'e2e-profile-1',
            userId: 'e2e-user-01',
            preferences: { language: 'zh-CN' },
            facts: { orm: 'TypeORM Migration Only' },
            rawSummary: coreProfileSummary,
            version: 3,
          },
        }),
      )
      return
    }

    if (reqPath === '/memory/code/recall' && req.method === 'POST') {
      res.writeHead(200)
      res.end(
        JSON.stringify({
          code: 0,
          message: 'ok',
          data: {
            promptAddition: '[云端编码长期记忆]\n- aiChatNode 严禁 synchronize: true',
            recalledMemories: dailyMemoriesStore,
            hasCoreProfile: true,
          },
        }),
      )
      return
    }

    if (reqPath === '/memory/code/extract' && req.method === 'POST') {
      void readJsonBody().then(() => {
        const extracted = {
          id: `mem-e2e-ext-${dailyMemoriesStore.length + 1}`,
          userId: 'e2e-user-01',
          dateKey: '2026-12-17',
          category: 'decision' as const,
          source: 'code' as const,
          workspaceKey: 'e2e-ws',
          content: '实机会话脱敏提炼：已确认 RAG 工具引用支持在分屏中只读查看前序/后续切片',
        }
        dailyMemoriesStore.unshift(extracted)
        res.writeHead(200)
        res.end(
          JSON.stringify({
            code: 0,
            message: 'ok',
            data: { queued: false, mode: 'inline', extractedCount: 1 },
          }),
        )
      })
      return
    }

    if (reqUrl.startsWith('/code-gateway/completions') && req.method === 'POST') {
      const chunks: Buffer[] = []
      req.on('data', (c: Buffer) => chunks.push(c))
      req.on('end', () => {
        const rawBody = Buffer.concat(chunks).toString('utf8')
        let parsedBody: {
          model?: string
          messages?: Array<{
            role?: string
            content?: string | Array<{ type?: string; text?: string; image_url?: { url?: string } }>
          }>
        } = {}
        try {
          parsedBody = JSON.parse(rawBody) as typeof parsedBody
        } catch {
          // 忽略解析异常
        }
        const msgs = parsedBody.messages || []
        const sysText = String(msgs[0]?.content || '')
        const hasToolReply = msgs.some((m) => m.role === 'tool')
        const extractText = (
          c?: string | Array<{ type?: string; text?: string; image_url?: { url?: string } }>,
        ): string => {
          if (typeof c === 'string') return c
          if (!Array.isArray(c)) return ''
          return c
            .filter((p) => p?.type === 'text' && typeof p.text === 'string')
            .map((p) => p.text || '')
            .join('\n')
        }
        const userText = msgs
          .filter((m) => m.role === 'user')
          .map((m) => extractText(m.content))
          .join('\n')
        const userImageUrls = msgs
          .filter((m) => m.role === 'user' && Array.isArray(m.content))
          .flatMap((m) =>
            (
              m.content as Array<{ type?: string; image_url?: { url?: string } }>
            )
              .filter((p) => p?.type === 'image_url' && typeof p.image_url?.url === 'string')
              .map((p) => p.image_url!.url!),
          )

        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        })
        const sendSse = (payload: unknown) => {
          res.write(`data: ${JSON.stringify(payload)}\n\n`)
        }
        const finishWithAnswer = (answer: string, delayMs: number) => {
          setTimeout(() => {
            sendSse({ type: 'answer_delta', content: answer })
            sendSse({
              type: 'done',
              finishReason: 'stop',
              usage: { promptTokens: 42, completionTokens: 18, totalTokens: 60 },
            })
            res.end()
          }, delayMs)
        }

        if (sysText.includes('派生的专项子代理')) {
          if (!hasToolReply) {
            setTimeout(() => {
              sendSse({
                type: 'tool_call_delta',
                toolCalls: [
                  {
                    index: 0,
                    id: 'sub_read_1',
                    function: {
                      name: 'read_file',
                      arguments: JSON.stringify({ path: 'src/index.ts' }),
                    },
                  },
                ],
              })
              sendSse({ type: 'done', finishReason: 'tool_calls' })
              res.end()
            }, 450)
          } else {
            finishWithAnswer('子代理核实：src/index.ts 导出了 greet 与 version。', 450)
          }
          return
        }

        if (userText.includes('CONCURRENT_SUBAGENT_E2E')) {
          if (!hasToolReply) {
            setTimeout(() => {
              sendSse({
                type: 'tool_call_delta',
                toolCalls: [
                  {
                    index: 0,
                    id: 'parent_sub_1',
                    function: {
                      name: 'delegate_subagent',
                      arguments: JSON.stringify({
                        role: '入口代码调研员',
                        task: '只读核查 src/index.ts 导出符号',
                        mode: 'research',
                      }),
                    },
                  },
                ],
              })
              sendSse({ type: 'done', finishReason: 'tool_calls' })
              res.end()
            }, 350)
          } else {
            finishWithAnswer('并发主任务汇总：入口代码调研员已核实 src/index.ts。', 450)
          }
          return
        }

        if (userText.includes('SECOND_CONCURRENT_E2E')) {
          finishWithAnswer('并发只读会话2响应完成。', 350)
          return
        }

        if (userText.includes('VISION_MULTIMODAL_E2E') && userImageUrls.length > 0) {
          const validDataUris = userImageUrls.filter((u) => u.startsWith('data:image/'))
          finishWithAnswer(
            `多模态视觉识别完成：已通过模型 ${parsedBody.model || ''} 接收 ${validDataUris.length} 张截图 Data URI。`,
            250,
          )
          return
        }

        if (userText.includes('CLOUD_RAG_E2E')) {
          if (!hasToolReply) {
            setTimeout(() => {
              sendSse({
                type: 'tool_call_delta',
                toolCalls: [
                  {
                    index: 0,
                    id: 'cloud_rag_search_1',
                    function: {
                      name: 'search_knowledge_base',
                      arguments: JSON.stringify({ query: 'TypeORM synchronize migration' }),
                    },
                  },
                ],
              })
              sendSse({ type: 'done', finishReason: 'tool_calls' })
              res.end()
            }, 250)
          } else {
            finishWithAnswer(
              '已结合云端知识库与作用域记忆核验：TypeORM 严禁开启 synchronize: true，全部结构变更通过显式 Migration 执行。',
              250,
            )
          }
          return
        }

        finishWithAnswer('模拟网关默认响应。', 100)
      })
      return
    }

    if (reqPath === '/api-keys' && req.method === 'POST') {
      void readJsonBody().then((body) => {
        const plainKey = `sk-erj-e2e-${crypto.randomBytes(16).toString('hex')}`
        const keyRecord = {
          id: `e2e-key-${apiKeysStore.length + 1}`,
          name: String(body.name || 'ERJ Code BYOK'),
          plainKey,
          keyPrefix: `${plainKey.slice(0, 11)}...${plainKey.slice(-4)}`,
          isActive: true,
        }
        apiKeysStore.unshift(keyRecord)
        res.writeHead(200)
        res.end(
          JSON.stringify({
            code: 0,
            message: 'ok',
            data: {
              plainKey,
              key: {
                id: keyRecord.id,
                name: keyRecord.name,
                keyPrefix: keyRecord.keyPrefix,
                isActive: true,
                revokedAt: null,
                expiresAt: null,
                lastUsedAt: null,
                lastUsedIp: null,
                allowedModels: null,
                rpmLimit: 60,
                creditLimit: null,
                creditsUsed: 0,
                requestCount: 0,
                totalPromptTokens: 0,
                totalCompletionTokens: 0,
                createdAt: '2026-12-17T09:00:00.000Z',
              },
            },
          }),
        )
      })
      return
    }

    if (reqPath === '/v1/chat/completions' && req.method === 'POST') {
      const authHeader = String(req.headers.authorization || '')
      const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim()
      const matchedKey = apiKeysStore.find(
        (item) => item.isActive && item.plainKey === bearerToken,
      )
      if (!matchedKey) {
        res.writeHead(401)
        res.end(JSON.stringify({ error: { message: 'Invalid personal API key' } }))
        return
      }
      void readJsonBody().then((body) => {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
        res.setHeader('Cache-Control', 'no-cache')
        res.writeHead(200)
        const modelId = String(body.model || 'glm-4-flash')
        const replyText = `OPEN_AI_BYOK_VERIFIED：已通过个人密钥 ${matchedKey.keyPrefix} 在模型 ${modelId} 完成 OpenAI /v1 网关流式推理。`
        const chunk1 = {
          id: 'chatcmpl-e2e-byok',
          object: 'chat.completion.chunk',
          choices: [{ index: 0, delta: { content: replyText }, finish_reason: null }],
        }
        const chunk2 = {
          id: 'chatcmpl-e2e-byok',
          object: 'chat.completion.chunk',
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
          usage: { prompt_tokens: 18, completion_tokens: 24, total_tokens: 42 },
        }
        res.write(`data: ${JSON.stringify(chunk1)}\n\n`)
        res.write(`data: ${JSON.stringify(chunk2)}\n\n`)
        res.end('data: [DONE]\n\n')
      })
      return
    }

    res.writeHead(404)
    res.end(JSON.stringify({ code: 404, message: 'Not Found' }))
  })

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const addr = server.address() as AddressInfo
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

/**
 * 在隔离缓存目录内初始化真实的本地 Git 仓库（含 master 与 feat/existing-branch 两个真实分支）
 */
async function createRealGitRepository(repoDir: string): Promise<void> {
  await fs.mkdir(path.join(repoDir, 'src'), { recursive: true })
  await fs.writeFile(
    path.join(repoDir, 'package.json'),
    JSON.stringify({ name: 'erj-real-git-repo', version: '1.0.0', type: 'module' }, null, 2),
    'utf8',
  )
  await fs.writeFile(
    path.join(repoDir, 'src', 'index.ts'),
    'export const greet = (name: string): string => `Hello ${name}`\n',
    'utf8',
  )
  await fs.mkdir(path.join(repoDir, '.agents', 'skills', 'code-audit', 'references'), {
    recursive: true,
  })
  await fs.writeFile(
    path.join(repoDir, '.agents', 'skills', 'code-audit', 'SKILL.md'),
    [
      '---',
      'name: code-audit',
      'description: 审计工作区 TypeScript 类型安全与未使用导入',
      'mode: ask',
      '---',
      '# 代码审计清单',
      '- 严禁静默兜底代码',
      '- 严格清理未使用的导入变量',
    ].join('\n'),
    'utf8',
  )
  await fs.writeFile(
    path.join(repoDir, '.agents', 'skills', 'code-audit', 'references', 'checklist.md'),
    '检查清单：类型窄化、边界异常处理与单测覆盖',
    'utf8',
  )

  try {
    execFileSync('git', ['init', '-b', 'master'], { cwd: repoDir, windowsHide: true })
  } catch {
    execFileSync('git', ['init'], { cwd: repoDir, windowsHide: true })
    execFileSync('git', ['checkout', '-b', 'master'], { cwd: repoDir, windowsHide: true })
  }
  execFileSync('git', ['config', 'user.email', 'e2e@erjchat.local'], {
    cwd: repoDir,
    windowsHide: true,
  })
  execFileSync('git', ['config', 'user.name', 'ERJ E2E'], {
    cwd: repoDir,
    windowsHide: true,
  })
  execFileSync('git', ['add', '.'], { cwd: repoDir, windowsHide: true })
  execFileSync('git', ['commit', '-m', 'chore: init e2e workspace'], {
    cwd: repoDir,
    windowsHide: true,
  })
  execFileSync('git', ['branch', 'feat/existing-branch'], {
    cwd: repoDir,
    windowsHide: true,
  })
}

function readDiskGitBranch(repoDir: string): string {
  return execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
    cwd: repoDir,
    encoding: 'utf8',
    windowsHide: true,
  }).trim()
}

/**
 * 启动零外网依赖的本地 Streamable HTTP MCP 服务端，供打包态桌面端验证真实握手与工具注册
 */
async function startLocalMcpHttpServer(): Promise<LocalMockServer> {
  const transports = new Map<string, StreamableHTTPServerTransport>()

  const readJson = async (req: http.IncomingMessage): Promise<unknown> => {
    const chunks: Buffer[] = []
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    }
    const raw = Buffer.concat(chunks).toString('utf8')
    return raw ? JSON.parse(raw) : undefined
  }

  const server: Server = http.createServer(async (req, res) => {
    if (req.url !== '/mcp') {
      res.writeHead(404).end('not found')
      return
    }
    const sidHeader = req.headers['mcp-session-id']
    const sid = typeof sidHeader === 'string' ? sidHeader : undefined
    if (sid && transports.has(sid)) {
      const body = req.method === 'POST' ? await readJson(req) : undefined
      await transports.get(sid)!.handleRequest(req, res, body)
      return
    }
    if (req.method === 'POST') {
      const body = await readJson(req)
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => crypto.randomUUID(),
        onsessioninitialized: (newSid) => {
          transports.set(newSid, transport)
        },
      })
      const mcp = new McpServer({ name: 'e2e-mcp-http', version: '1.0.0' })
      mcp.registerTool(
        'ping_workspace',
        {
          title: '工作区探活工具',
          description: '返回工作区探活确认文本',
          inputSchema: { note: z.string().optional() },
          annotations: { readOnlyHint: true, destructiveHint: false },
        },
        async ({ note }) => ({
          content: [{ type: 'text', text: `PONG:${note || 'ok'}` }],
        }),
      )
      mcp.registerResource(
        'e2e_arch_guide',
        'e2e://guide/architecture',
        {
          title: 'E2E 架构说明',
          description: '本地 E2E 测试只读资源',
          mimeType: 'text/markdown',
        },
        async (uri) => ({
          contents: [
            {
              uri: uri.href,
              mimeType: 'text/markdown',
              text: '# ERJ Architecture\n严格零兜底与双进程安全隔离。',
            },
          ],
        }),
      )
      mcp.registerPrompt(
        'e2e_review',
        {
          title: 'E2E 审查模板',
          description: '针对指定模块生成审查提示词',
          argsSchema: { module: z.string() },
        },
        async ({ module }) => ({
          description: '审查模板',
          messages: [
            {
              role: 'user',
              content: {
                type: 'text',
                text: `请重点审计模块 ${module} 的边界与安全策略`,
              },
            },
          ],
        }),
      )
      await mcp.connect(transport)
      await transport.handleRequest(req, res, body)
      return
    }
    res.writeHead(405).end('method not allowed')
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const addr = server.address() as AddressInfo
  return {
    baseUrl: `http://127.0.0.1:${addr.port}/mcp`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

/**
 * 启动与生产 cloud-notes-node/src/routes/mcp.js 契约一致的无状态 Streamable HTTP MCP 服务端，
 * 校验 PAT Bearer 鉴权、GET 405 无状态约束、5 工具 + 2 资源模板与 1-hop 双链正文读取
 */
async function startCloudNotesMcpServer(
  expectedToken = 'cn_pat_e2e_token_2026',
): Promise<CloudNotesMockMcpServer> {
  const readResourceUris: string[] = []
  const noteFixtures: Record<string, string> = {
    '6aa7a4916dabf8ff7ce16740': [
      '# 全栈架构闭环方案',
      '',
      '## 核心需求',
      '- 严禁 TypeORM 开启 synchronize: true，所有表结构变更均需幂等 Migration。',
      '- 打通云笔记 /erjcode 与 ERJ Code erjcode://task 双链自动载入。',
      '',
      '## 1-hop 关联笔记',
      '- 出链：[[AI-Chat 重型工具统一网关设计]]',
      '- 反链：[[ERJ Code 桌面端安全基线]]',
    ].join('\n'),
    '6aa7a4916dabf8ff7ce16741': [
      '# 阶段三真机回归清单',
      '',
      '## 验收项',
      '- 二次热启动 Deep Link 自动切出插件全舞台并更新输入框上下文。',
      '- 1-hop 反链：[[全栈架构闭环方案]]',
    ].join('\n'),
  }

  const readJson = async (req: http.IncomingMessage): Promise<Record<string, unknown>> => {
    const chunks: Buffer[] = []
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    }
    const raw = Buffer.concat(chunks).toString('utf8')
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
  }

  const server: Server = http.createServer(async (req, res) => {
    if (req.url !== '/api/mcp') {
      res.writeHead(404).end('not found')
      return
    }
    if (req.headers.authorization !== `Bearer ${expectedToken}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ code: 401, message: '未授权的云笔记 PAT' }))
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
      res.writeHead(204).end()
      return
    }
    if (req.method !== 'POST') {
      res.writeHead(405).end()
      return
    }

    const msg = await readJson(req)
    const id = msg.id ?? null
    const method = String(msg.method || '')
    const params = (msg.params as Record<string, unknown>) || {}

    if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
      res.writeHead(202).end()
      return
    }

    const reply = (result: unknown) => {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ jsonrpc: '2.0', id, result }))
    }

    if (method === 'initialize') {
      reply({
        protocolVersion:
          typeof params.protocolVersion === 'string' ? params.protocolVersion : '2025-03-26',
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
        },
        serverInfo: { name: 'cloud-notes-mcp', version: '1.0.0' },
      })
      return
    }

    if (method === 'tools/list') {
      reply({
        tools: [
          {
            name: 'search_notes',
            description: '混合语义与关键词检索云笔记正文',
            inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
            annotations: { readOnlyHint: true, destructiveHint: false },
          },
          {
            name: 'get_note_with_graph',
            description: '读取指定笔记 Markdown 正文与 1-hop 双链关联图谱',
            inputSchema: { type: 'object', properties: { noteId: { type: 'string' } } },
            annotations: { readOnlyHint: true, destructiveHint: false },
          },
          {
            name: 'list_notebooks',
            description: '列出云笔记全部非加密笔记本',
            inputSchema: { type: 'object', properties: {} },
            annotations: { readOnlyHint: true, destructiveHint: false },
          },
          {
            name: 'create_quick_memo',
            description: '写入一条随心记速记',
            inputSchema: { type: 'object', properties: { content: { type: 'string' } } },
            annotations: { readOnlyHint: false, destructiveHint: false },
          },
          {
            name: 'create_note',
            description: '创建正式云笔记文档',
            inputSchema: { type: 'object', properties: { title: { type: 'string' } } },
            annotations: { readOnlyHint: false, destructiveHint: false },
          },
        ],
      })
      return
    }

    if (method === 'resources/list') {
      reply({ resources: [] })
      return
    }

    if (method === 'resources/templates/list') {
      reply({
        resourceTemplates: [
          {
            uriTemplate: 'cloudnotes://note/{noteId}',
            name: '单篇云笔记与 1-hop 双链图谱',
            mimeType: 'text/markdown',
          },
          {
            uriTemplate: 'cloudnotes://notebook/{notebookId}',
            name: '笔记本目录摘要',
            mimeType: 'text/markdown',
          },
        ],
      })
      return
    }

    if (method === 'resources/read') {
      const uri = String(params.uri || '')
      readResourceUris.push(uri)
      const matched = /^cloudnotes:\/\/note\/([a-f0-9]{24})$/i.exec(uri)
      const noteText = matched ? noteFixtures[matched[1]] : undefined
      if (!noteText) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id,
            error: { code: -32002, message: `未找到云笔记资源: ${uri}` },
          }),
        )
        return
      }
      reply({
        contents: [
          {
            uri,
            mimeType: 'text/markdown',
            text: noteText,
          },
        ],
      })
      return
    }

    reply({})
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const addr = server.address() as AddressInfo
  return {
    baseUrl: `http://127.0.0.1:${addr.port}/api/mcp`,
    token: expectedToken,
    getReadResourceUris: () => [...readResourceUris],
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

/**
 * 拉起第二个同 userDataDir 进程向运行中主实例转发 erjcode:// Deep Link（真实触发 Electron second-instance）
 */
async function triggerSecondInstanceDeepLink(params: {
  packagedExe: string
  userDataDir: string
  deepLinkUrl: string
}): Promise<number | null> {
  const { packagedExe, userDataDir, deepLinkUrl } = params
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === 'string') env[k] = v
  }
  env['ERJ_CODE_USER_DATA_DIR'] = userDataDir

  const useDev = process.env['ERJ_E2E_DEV'] === '1'
  const command = useDev ? process.execPath : packagedExe
  const args = useDev
    ? [path.resolve(process.cwd(), 'dist-electron', 'main.js'), '--no-sandbox', deepLinkUrl]
    : ['--no-sandbox', deepLinkUrl]

  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env,
      windowsHide: true,
      stdio: 'ignore',
    })
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error(`second-instance 转发进程超时未退出: ${deepLinkUrl}`))
    }, 15_000)
    child.once('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
    child.once('exit', (code) => {
      clearTimeout(timer)
      resolve(code)
    })
  })
}

/**
 * 优先使用 Playwright _electron 原生驱动拉起真实打包产物；
 * 若打包后受 Inspect 参数限制，则自动无缝降级为真实 ERJ Code.exe + CDP 端口直连
 */
async function launchPackagedDesktop(params: {
  packagedExe: string
  userDataDir: string
  repoDir: string
  extraArgs?: string[]
}): Promise<DesktopHarness> {
  const { packagedExe, userDataDir, repoDir, extraArgs = [] } = params
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === 'string') env[k] = v
  }
  env['ERJ_CODE_USER_DATA_DIR'] = userDataDir
  env['ERJ_CODE_E2E_WORKSPACE'] = repoDir

  const useDev = process.env['ERJ_E2E_DEV'] === '1'
  try {
    const app: ElectronApplication = await electron.launch(
      useDev
        ? {
            args: [
              path.resolve(process.cwd(), 'dist-electron', 'main.js'),
              '--no-sandbox',
              ...extraArgs,
            ],
            env,
            timeout: 20_000,
          }
        : {
            executablePath: packagedExe,
            args: ['--no-sandbox', ...extraArgs],
            env,
            timeout: 20_000,
          },
    )
    const page = await app.firstWindow({ timeout: 20_000 })
    await app.evaluate(({ BrowserWindow }) => {
      const target = BrowserWindow.getAllWindows()[0]
      if (target) {
        target.setSize(1440, 900)
        target.center()
      }
    })
    return {
      page,
      mode: 'electron',
      close: async () => {
        await app.close().catch(() => undefined)
      },
    }
  } catch {
    const port = await allocateFreePort()
    const cdpUrl = `http://127.0.0.1:${port}`
    const child: ChildProcess = spawn(
      packagedExe,
      ['--no-sandbox', `--remote-debugging-port=${port}`, ...extraArgs],
      {
        env,
        windowsHide: false,
        stdio: 'ignore',
      },
    )
    await waitForCdpReady(cdpUrl)
    const browser: Browser = await chromium.connectOverCDP(cdpUrl)
    const ctx = browser.contexts()[0]
    const page = ctx?.pages()[0] || (await ctx.waitForEvent('page'))
    return {
      page,
      mode: 'cdp',
      close: async () => {
        await browser.close().catch(() => undefined)
        if (child.pid) {
          try {
            execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
              windowsHide: true,
              stdio: 'ignore',
            })
          } catch {
            child.kill()
          }
        }
      },
    }
  }
}

test.describe('ERJ Code 真实打包桌面产物 E2E 闭环验证', () => {
  let mockGateway: LocalMockServer | null = null
  let localMcpServer: LocalMockServer | null = null
  let cloudNotesMcpServer: CloudNotesMockMcpServer | null = null
  let tmpRoot = ''
  let userDataDir = ''
  let repoDir = ''
  let packagedExe = ''
  let harness: DesktopHarness | null = null

  test.beforeAll(async () => {
    const cacheRoot = path.join(process.cwd(), 'node_modules', '.cache')
    await fs.mkdir(cacheRoot, { recursive: true })
    tmpRoot = await fs.mkdtemp(path.join(cacheRoot, 'pw-e2e-'))
    userDataDir = path.join(tmpRoot, 'user-data')
    repoDir = path.join(tmpRoot, 'erj-real-git-repo')
    await fs.mkdir(userDataDir, { recursive: true })
    await fs.writeFile(
      path.join(userDataDir, 'credentials.json'),
      JSON.stringify({
        encrypted: false,
        payload: Buffer.from('e2e-real-desktop-jwt', 'utf8').toString('base64'),
      }),
      'utf8',
    )
    await createRealGitRepository(repoDir)

    const pkg = JSON.parse(
      await fs.readFile(path.resolve(process.cwd(), 'package.json'), 'utf8'),
    ) as { version?: string }
    const appVersion = pkg.version || '0.2.0'

    mockGateway = await startLocalMockGateway(appVersion)
    localMcpServer = await startLocalMcpHttpServer()
    cloudNotesMcpServer = await startCloudNotesMcpServer()

    packagedExe = path.resolve(
      process.cwd(),
      'release',
      appVersion,
      'win-unpacked',
      'ERJ Code.exe',
    )
    harness = await launchPackagedDesktop({
      packagedExe,
      userDataDir,
      repoDir,
    })
  })

  test.afterAll(async () => {
    if (harness) {
      await harness.close()
      harness = null
    }
    if (mockGateway) {
      await mockGateway.close()
      mockGateway = null
    }
    if (localMcpServer) {
      await localMcpServer.close()
      localMcpServer = null
    }
    if (cloudNotesMcpServer) {
      await cloudNotesMcpServer.close()
      cloudNotesMcpServer = null
    }
    if (tmpRoot) {
      await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => undefined)
    }
  })

  test('真实加载 app.asar、打开本地 Git 仓库、切分支/新建分支、运行 node-pty 终端并采集双主题窗口截图', async () => {
    expect(harness).not.toBeNull()
    expect(mockGateway).not.toBeNull()
    const win = harness!.page
    const gateway = mockGateway!
    console.log(`[E2E] 桌面附着通道: ${harness!.mode}`)

    const pageErrors: string[] = []
    win.on('pageerror', (err) => {
      console.error(`[E2E pageerror] ${err.message}`)
      pageErrors.push(err.message)
    })
    win.on('console', (msg) => {
      if (msg.type() === 'error') {
        console.error(`[E2E console.error] ${msg.text()}`)
      }
    })

    await win.waitForLoadState('domcontentloaded')
    if (process.env['ERJ_E2E_DEV'] !== '1') {
      expect(win.url()).toContain('app.asar/dist/index.html')
    }

    // 注入本地模拟网关与主题配置，使用 Playwright 原生 reload() 完整重载进入真实鉴权桌面模式
    await win.evaluate((apiBase) => {
      localStorage.setItem('erj_code_api_base', apiBase)
      localStorage.setItem('erj_code_jwt_fallback', 'e2e-real-desktop-jwt')
      localStorage.setItem(
        'erj_code_appearance_v1',
        JSON.stringify({
          themePreference: 'dark',
          contrast: 'default',
          sessionDetailMode: 'default',
          uiFontPreset: 'Instrument Sans',
          codeFontSize: 14,
          fontScaleVersion: 2,
          lightAccent: '#2F75C3',
          darkAccent: '#2F71E3',
        }),
      )
    }, gateway.baseUrl)
    await win.reload({ waitUntil: 'domcontentloaded' })

    await expect(win.locator('.workbench-shell')).toBeVisible()
    await expect(win.locator('.session-ctx-bar')).toBeVisible()
    await expect(win.locator('.empty-heading')).toBeVisible()
    await expect(win.locator('.empty-heading')).not.toHaveText('')
    await expect(win.locator('.project-hub .credits-ghost')).toContainText('4,880 cr')

    // 1. 走真实 Preload -> ipcMain(erj-code:select-workspace) -> UtilityProcess 打开本地 Git 仓库
    await win.locator('.ctx-pill.is-project').click()
    await win.locator('.is-project-panel .ctx-menu-item.is-action').click()

    await expect(win.locator('.ctx-pill.is-project')).toContainText('erj-real-git-repo')
    await expect(win.locator('.ctx-pill.is-branch')).toContainText('master')
    await expect(win.locator('.project-hub .project-head')).toContainText('erj-real-git-repo')

    // 展开右侧上下文检查器与文件树抽屉，核验真实磁盘目录与源码文件加载
    await win.locator('button[title="显示 / 隐藏上下文检查器"]').click()
    await expect(win.locator('.inspector-rail')).toBeVisible()
    await win.locator('button[title="展开 / 收起工作区文件树"]').click()
    await expect(win.locator('.inline-tree-wrap')).toContainText('package.json')
    await expect(win.locator('.inline-tree-wrap')).toContainText('src')

    // 2. 真实 Git 切换至既有分支 feat/existing-branch，并校验磁盘 .git/HEAD 真实切换
    await win.locator('.ctx-pill.is-branch').click()
    await win
      .locator('.is-branch-panel .ctx-menu-item', { hasText: 'feat/existing-branch' })
      .click()
    await expect(win.locator('.ctx-pill.is-branch')).toContainText('feat/existing-branch')
    await expect(win.locator('.is-branch-panel')).toBeHidden()
    expect(readDiskGitBranch(repoDir)).toBe('feat/existing-branch')

    // 新建并切换至新分支 feat/e2e-new-branch，校验磁盘真实创建分支
    await win.locator('.ctx-pill.is-branch').click()
    const branchInput = win.locator('.is-branch-panel .ctx-inline-input')
    await expect(branchInput).toBeVisible()
    await branchInput.fill('feat/e2e-new-branch')
    const createBranchBtn = win.locator('.is-branch-panel .ctx-menu-item.is-action')
    await expect(createBranchBtn).toBeEnabled()
    await createBranchBtn.click()
    await expect(win.locator('.ctx-pill.is-branch')).toContainText('feat/e2e-new-branch')
    expect(readDiskGitBranch(repoDir)).toBe('feat/e2e-new-branch')

    // 2.5 验证 Worktree 隔离创建 -> 真实 Git Diff 审查 -> 暂存提交 -> 提交历史只读审查 -> Squash 回流合并与自动清理
    await win.locator('.ctx-pill.is-worktree-pill').click()
    const wtBranchInput = win.locator('.is-worktree-panel .ctx-inline-input')
    await expect(wtBranchInput).toBeVisible()
    await wtBranchInput.fill('wt/e2e-delivery')
    await win.locator('.is-worktree-panel .wt-create-submit').click()
    await expect(win.locator('.ctx-pill.is-worktree-pill')).toContainText('WT · wt/e2e-delivery', {
      timeout: 15_000,
    })

    const wtListOut = execFileSync('git', ['worktree', 'list', '--porcelain'], {
      cwd: repoDir,
      encoding: 'utf8',
      windowsHide: true,
    })
    const wtDirLine = wtListOut
      .split(/\r?\n/)
      .filter((line) => line.startsWith('worktree '))
      .map((line) => line.slice('worktree '.length).trim())
      .find((p) => p.toLowerCase().includes('wt-e2e-delivery'))
    expect(wtDirLine).toBeTruthy()
    const wtDir = path.resolve(wtDirLine!)

    // 在隔离 Worktree 目录修改并新增文件（主仓保持完全干净不受污染）
    await fs.writeFile(
      path.join(wtDir, 'src', 'index.ts'),
      'export const greet = (name: string): string => `Hello Worktree ${name}`\nexport const version = 2\n',
      'utf8',
    )
    await fs.writeFile(
      path.join(wtDir, 'src', 'wt-note.ts'),
      'export const isolated = true\n',
      'utf8',
    )
    const mainStatusWhileWtDirty = execFileSync('git', ['status', '--porcelain'], {
      cwd: repoDir,
      encoding: 'utf8',
      windowsHide: true,
    }).trim()
    expect(mainStatusWhileWtDirty).toBe('')

    // 切换至分屏代码审查与 Git 交付大岛，校验真实 Git 变更、Diff、暂存提交与历史只读审阅
    await win.locator('button[title*="分屏代码审查与 Git 交付"]').click()
    await expect(win.locator('.split-review-island')).toBeVisible()
    await expect(win.locator('.git-sync-toolbar .branch-chip')).toContainText('wt/e2e-delivery')
    await expect(win.locator('.git-changes-sidebar')).toContainText('index.ts', {
      timeout: 15_000,
    })
    await expect(win.locator('.git-changes-sidebar')).toContainText('wt-note.ts')

    // 点击变更文件，验证复用 DiffReviewEditor 展示真实 Git Diff（git-working 模式）
    await win.locator('.git-changes-sidebar .git-file-row', { hasText: 'index.ts' }).click()
    await expect(win.locator('.diff-review-shell .diff-actions')).toContainText('暂存')
    await expect(win.locator('.diff-review-shell .diff-actions')).toContainText('丢弃')

    // 全部暂存并提交
    await win
      .locator('.git-changes-sidebar .group-act-btn', { hasText: '全部暂存' })
      .click()
    await expect(win.locator('.git-changes-sidebar')).toContainText('已暂存更改')

    await win.locator('.git-delivery-bar .commit-primary-btn').click()
    await win.locator('.commit-composer-bar .commit-input').fill('feat(e2e): 隔离 Worktree 真实提交验证')
    await win.locator('.commit-composer-bar .commit-primary-btn').click()
    await expect(win.locator('.git-changes-sidebar')).toContainText('工作区干净', {
      timeout: 15_000,
    })

    // 切换至「历史」Tab 展开刚生成的提交并打开只读 Commit Diff
    await win.locator('.side-mode-tabs .side-tab', { hasText: '历史' }).click()
    const latestCommitRow = win.locator('.git-history-sidebar .commit-row', {
      hasText: 'feat(e2e): 隔离 Worktree 真实提交验证',
    })
    await expect(latestCommitRow).toBeVisible({ timeout: 10_000 })
    await latestCommitRow.click()
    await win
      .locator('.git-history-sidebar .commit-file-row', { hasText: 'index.ts' })
      .click()
    await expect(win.locator('.diff-review-shell .diff-readonly-tag')).toHaveText('只读')
    await win.locator('.diff-review-shell .diff-ghost-btn', { hasText: '返回工作区' }).click()

    // 打开 Worktree 回流合并弹窗，执行 Squash 合并回 master 并自动清理 Worktree 目录
    await win.locator('.git-sync-toolbar .wt-merge-btn').click()
    await expect(win.locator('.wt-modal-card')).toBeVisible()
    await win.locator('#wt-target-branch').selectOption('master')
    await win.locator('.wt-modal-card .wt-primary-btn').click()
    await expect(win.locator('.wt-modal-card')).toBeHidden({ timeout: 15_000 })
    await expect(win.locator('.git-sync-toolbar .branch-chip')).toContainText('master', {
      timeout: 15_000,
    })

    // 磁盘级校验：主仓已包含合入文件，且隔离 Worktree 目录已无锁彻底移除
    expect(await fs.readFile(path.join(repoDir, 'src', 'wt-note.ts'), 'utf8')).toContain(
      'isolated = true',
    )
    await expect(fs.access(wtDir)).rejects.toThrow()

    // 返回全景视图继续验证多会话后台并发 + Subagent 委派编排闭环
    await win.locator('button[title*="返回全景视图"]').click()
    await expect(win.locator('.ctx-pill.is-branch')).toContainText('master')

    // 2.6 验证多会话后台并发流式与 Subagent 委派展开轨迹
    await win.locator('.composer-textarea').fill('CONCURRENT_SUBAGENT_E2E')
    await win.locator('.composer-textarea').press('Enter')
    await expect(win.locator('.concurrent-block')).toBeVisible({ timeout: 10_000 })

    // 在会话 1 后台执行子代理期间自由点击「新建会话」并启动会话 2（同目录只读 Ask 并发）
    await win.locator('.project-hub .new-session-btn').click()
    await expect(win.locator('.empty-heading')).toBeVisible()
    await win.locator('.ghost-mode-btn').click()
    await win.locator('.is-mode-menu .erj-sm-item', { hasText: 'Ask' }).click()
    await win.locator('.composer-textarea').fill('SECOND_CONCURRENT_E2E')
    await win.locator('.composer-textarea').press('Enter')
    await expect(win.locator('.message-list')).toContainText('并发只读会话2响应完成', {
      timeout: 15_000,
    })

    // 切回会话 1，校验后台持续收流完整保留汇总正文与 SubagentTraceDetail 子轨迹
    const session1Row = win.locator('.project-hub .session-row', {
      hasText: 'CONCURRENT_SUBAGENT_E2E',
    })
    await expect(session1Row).toBeVisible({ timeout: 15_000 })
    await session1Row.click()
    await expect(win.locator('.message-list')).toContainText(
      '并发主任务汇总：入口代码调研员已核实 src/index.ts',
      { timeout: 15_000 },
    )
    await expect(win.locator('.subagent-detail')).toContainText('入口代码调研员')
    await expect(win.locator('.subagent-detail')).toContainText('只读探索')
    await expect(win.locator('.subagent-detail')).toContainText('读取源码文件')
    await expect(win.locator('.subagent-detail')).toContainText('src/index.ts')

    // 2.7 验证多模态视觉输入：贴图/选图 -> 非视觉模型告警门控 -> 一键切换视觉模型 -> 真实 image_url 透传 -> 气泡图集与 1:1 灯箱预览
    await win.locator('.project-hub .new-session-btn').click()
    await expect(win.locator('.empty-heading')).toBeVisible()

    const visionSamplePath = path.join(tmpRoot, 'e2e-vision-sample.png')
    const samplePngBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAALUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    )
    await fs.writeFile(visionSamplePath, samplePngBytes)
    await win.locator('.hidden-file-input').setInputFiles(visionSamplePath)

    // 确认胶片轨出现、配额 1/4、非视觉模型（DeepSeek-R1）触发内联柔琥珀告警条且发送被禁
    await expect(win.locator('.image-strip')).toBeVisible({ timeout: 10_000 })
    await expect(win.locator('.image-strip .quota-pill')).toHaveText('1/4')
    await expect(win.locator('.vision-gate-banner')).toBeVisible()
    await expect(win.locator('.vision-gate-banner')).toContainText('DeepSeek-R1')
    await expect(win.locator('.circle-send-btn')).toBeDisabled()

    // 一键切换至视觉模型 GLM 5.4，告警条消失且解锁发送
    await win.locator('.vision-switch-btn').click()
    await expect(win.locator('.vision-gate-banner')).toBeHidden()
    await expect(win.locator('.circle-send-btn')).toBeEnabled()

    await win.locator('.composer-textarea').fill('VISION_MULTIMODAL_E2E 请检查这张截图')
    await win.locator('.composer-textarea').press('Enter')

    await expect(win.locator('.message-list')).toContainText(
      '多模态视觉识别完成：已通过模型 z-ai/glm-5.4 接收 1 张截图 Data URI',
      { timeout: 15_000 },
    )
    await expect(win.locator('.msg-image-gallery .gallery-card')).toBeVisible()

    // 点击消息内图片打开沉浸式无级缩放灯箱并验证 1:1 像素模式 + Esc 关闭
    await win.locator('.msg-image-gallery .gallery-card').first().click()
    await expect(win.locator('.lightbox-overlay')).toBeVisible()
    await expect(win.locator('.lightbox-overlay .meta-name')).toContainText('e2e-vision-sample.png')
    await win.locator('.lightbox-toolbar .mode-pill', { hasText: '1:1' }).click()
    await expect(win.locator('.lightbox-img')).toHaveClass(/pixel-mode/)

    const visionShotDir =
      process.env['ERJ_E2E_SCREENSHOT_DIR'] ||
      path.join(process.cwd(), 'node_modules', '.cache', 'playwright-screenshots')
    await fs.mkdir(visionShotDir, { recursive: true })
    await win.screenshot({ path: path.join(visionShotDir, 'erj_code_vision_lightbox_dark.png') })

    await win.keyboard.press('Escape')
    await expect(win.locator('.lightbox-overlay')).toBeHidden()

    // 切去其它会话再切回，验证图片独立落盘后可通过 session:read-attachment 懒加载完整恢复
    await session1Row.click()
    await expect(win.locator('.message-list')).toContainText('并发主任务汇总')
    const visionSessionRow = win.locator('.project-hub .session-row', {
      hasText: 'VISION_MULTIMODAL_E2E',
    })
    await expect(visionSessionRow).toBeVisible({ timeout: 10_000 })
    await visionSessionRow.click()
    await expect(win.locator('.msg-image-gallery .gallery-img')).toBeVisible({ timeout: 10_000 })

    // 打开全舞台「插件」中心验证真实 Streamable HTTP MCP 握手、工具发现与 .agents/skills 渐进式加载
    await win.locator('.project-hub .nav-row', { hasText: '插件' }).click()
    await expect(win.locator('.plugins-stage')).toBeVisible()
    await win.locator('.plugins-stage [role="tab"]', { hasText: '已安装' }).click()
    await win.locator('.plugins-stage button[title="新增或管理 MCP 服务器"]').click()
    await win.locator('.plugins-stage .primary-btn', { hasText: '新增服务' }).click()
    await win.getByRole('textbox', { name: '服务名称' }).fill('e2e-http-mcp')
    await win.locator('.plugins-stage .seg-btn', { hasText: 'Streamable HTTP' }).click()
    await win.locator('.plugins-stage input[type="url"]').fill(localMcpServer!.baseUrl)
    await win.locator('.plugins-stage button[type="submit"]').click()

    await expect(win.locator('.plugins-stage .server-row')).toContainText(
      '已连接 · 1 工具 · 1 资源 · 1 提示词',
      { timeout: 15_000 },
    )
    await expect(win.locator('.plugins-stage .mcp-tool-name')).toContainText('ping_workspace')

    // 返回已安装列表并进入「资源与提示词」预览 Resource 并一键引用到对话
    await win.locator('.plugins-stage .back-btn').click()
    await win.locator('.plugins-stage').getByRole('button', { name: '资源', exact: true }).click()
    await expect(win.locator('.plugins-stage')).toContainText('E2E 架构说明')
    await win.locator('.plugins-stage .row-btn', { hasText: '预览' }).first().click()
    await expect(win.locator('.plugins-stage .preview-pre')).toContainText('严格零兜底与双进程安全隔离')
    await win.locator('.plugins-stage .row-btn', { hasText: '引用到对话' }).first().click()
    await expect(win.locator('.plugins-stage')).toBeHidden()
    await expect(win.locator('.mentioned-strip')).toContainText('@mcp:E2E 架构说明')

    // 重新进入插件中心验证 Prompts 填参渲染载入与运行日志观测
    await win.locator('.project-hub .nav-row', { hasText: '插件' }).click()
    await win.locator('.plugins-stage').getByRole('button', { name: '资源', exact: true }).click()
    await win.locator('.plugins-stage [role="tab"]', { hasText: 'Prompts' }).click()
    await expect(win.locator('.plugins-stage')).toContainText('E2E 审查模板')
    await win.locator('.plugins-stage .row-btn', { hasText: '填写参数' }).first().click()
    await win.locator('.plugins-stage .param-input').first().fill('mcp-runtime')
    await win.locator('.plugins-stage .row-btn', { hasText: '渲染并载入' }).first().click()
    await expect(win.locator('.plugins-stage')).toBeHidden()
    await expect(win.locator('.composer-textarea')).toHaveValue(
      '请重点审计模块 mcp-runtime 的边界与安全策略',
    )
    await win.locator('.composer-textarea').fill('')

    // 打开「运行日志」核验连接生命周期与 readResource / getPrompt 实时埋点
    await win.locator('.project-hub .nav-row', { hasText: '插件' }).click()
    await win.locator('.plugins-stage').getByRole('button', { name: '日志', exact: true }).click()
    await expect(win.locator('.plugins-stage .log-stream')).toContainText('连接成功')
    await expect(win.locator('.plugins-stage .log-stream')).toContainText('readResource')
    await expect(win.locator('.plugins-stage .log-stream')).toContainText('getPrompt e2e_review')
    await win.locator('.plugins-stage .back-btn').click()
    await win.locator('.plugins-stage button[title="新增或管理 MCP 服务器"]').click()

    const screenshotDir =
      process.env['ERJ_E2E_SCREENSHOT_DIR'] ||
      path.join(process.cwd(), 'node_modules', '.cache', 'playwright-screenshots')
    await fs.mkdir(screenshotDir, { recursive: true })
    await win.screenshot({ path: path.join(screenshotDir, 'erj_code_mcp_modal_dark.png') })

    await win.locator('.plugins-stage .back-btn').click()
    await win.locator('.plugins-stage .head-link', { hasText: '管理技能' }).click()
    await expect(win.locator('.plugins-stage .skill-cmd', { hasText: '/code-audit' })).toBeVisible()
    await win.locator('.plugins-stage .row-btn', { hasText: '查看正文' }).first().click()
    await expect(win.locator('.plugins-stage .preview-pre')).toContainText('严禁静默兜底代码')
    await expect(win.locator('.plugins-stage .resource-strip')).toContainText('references/checklist.md')
    await win.screenshot({ path: path.join(screenshotDir, 'erj_code_skills_modal_dark.png') })
    await win.locator('.plugins-stage .apply-btn', { hasText: '填入输入框' }).first().click()
    await expect(win.locator('.plugins-stage')).toBeHidden()
    await expect(win.locator('.composer-textarea')).toHaveValue('/code-audit ')
    await win.locator('.composer-textarea').fill('')

    // 打开真实集成终端，验证 app.asar.unpacked 中的 node-pty 驱动加载与真实 Shell 双向执行
    await win.locator('button[title="显示 / 隐藏集成终端 (Ctrl+J)"]').click()
    await expect(win.locator('.bottom-dock')).toBeVisible()
    await expect(win.locator('.bottom-dock .backend-tag')).toHaveText('node-pty')

    // 等待 ConPTY PowerShell 完成 UTF-8 初始化后发送拼接输出命令（兼验中文 UTF-8 与零乱码/零 PSReadLine 报错）
    await win.waitForTimeout(1600)
    await win.locator('.xterm-host').click()
    await win.keyboard.type('Write-Output ("ERJ_PTY_" + "UTF8正常_9527")', { delay: 15 })
    await win.keyboard.press('Enter')

    await expect
      .poll(
        async () => {
          const text = await win.locator('.xterm-rows').innerText().catch(() => '')
          return text
        },
        { timeout: 15_000 },
      )
      .toContain('ERJ_PTY_UTF8正常_9527')

    const finalTermText = await win.locator('.xterm-rows').innerText()
    expect(finalTermText).not.toContain('HistorySavePath')
    expect(finalTermText).not.toContain('ưm')

    // 采集真实 Electron 桌面窗口深色（#111015）与浅色（#F4F6F9）双主题全屏截图
    const darkBg = await win.evaluate(() => ({
      theme: document.documentElement.getAttribute('data-theme'),
      bg: getComputedStyle(document.body).backgroundColor,
    }))
    expect(darkBg.theme).toBe('dark')
    expect(darkBg.bg).toBe('rgb(17, 16, 21)')
    await win.screenshot({ path: path.join(screenshotDir, 'erj_code_packaged_dark.png') })

    await win.locator('button[title*="切换为浅色主题"]').click()
    await expect
      .poll(async () =>
        win.evaluate(() => ({
          theme: document.documentElement.getAttribute('data-theme'),
          bg: getComputedStyle(document.body).backgroundColor,
        })),
      )
      .toEqual({ theme: 'light', bg: 'rgb(244, 246, 249)' })

    await win.waitForTimeout(250)
    await win.screenshot({ path: path.join(screenshotDir, 'erj_code_packaged_light.png') })

    expect(pageErrors).toEqual([])
  })

  test('云边协同 RAG 检索、@kb 上下文引用、分屏原文预览与作用域长期记忆端到端验证', async () => {
    expect(harness).not.toBeNull()
    expect(mockGateway).not.toBeNull()
    const win = harness!.page

    const pageErrors: string[] = []
    const consoleErrors: string[] = []
    win.on('pageerror', (err) => pageErrors.push(err.message))
    win.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text())
    })

    const screenshotDir =
      process.env['ERJ_E2E_SCREENSHOT_DIR'] ||
      path.join(process.cwd(), 'node_modules', '.cache', 'playwright-screenshots')
    await fs.mkdir(screenshotDir, { recursive: true })

    // 1. 确保在干净的新建会话视图中并收起集成终端
    const dock = win.locator('.bottom-dock')
    if (await dock.isVisible().catch(() => false)) {
      await win.locator('button[title="显示 / 隐藏集成终端 (Ctrl+J)"]').click()
      await expect(dock).toBeHidden()
    }
    await win.locator('.project-hub .new-session-btn').click()
    await expect(win.locator('.session-ctx-bar')).toBeVisible()

    // 2. 通过会话胶囊快速勾选默认挂载知识库
    await win.locator('.ctx-pill.is-cloud-kb').click()
    await expect(win.locator('.is-cloud-panel')).toContainText('aiChatProjects 架构规范库')
    await win
      .locator('.is-cloud-panel .ctx-menu-item', { hasText: 'aiChatProjects 架构规范库' })
      .click()
    await expect(win.locator('.ctx-pill.is-cloud-kb')).toContainText('知识库 · 1')
    await win
      .locator('.is-cloud-panel .ctx-menu-item.is-action', {
        hasText: '管理知识库与 RAG 测试',
      })
      .click()
    await expect(win.locator('.is-cloud-panel')).toBeHidden()

    // 在「知识库挂载」全舞台子页中浏览文档、运行 Hybrid RAG 沙盒检索并采集浅色截图
    await expect(win.locator('.plugins-stage')).toBeVisible()
    await expect(win.locator('.plugins-stage .section-title')).toHaveText('云端知识库挂载')
    await win.locator('.plugins-stage .kb-card .row-btn', { hasText: '浏览文档' }).first().click()
    await expect(win.locator('.plugins-stage .doc-list')).toContainText(
      'aiChatNode 混合 RAG 与记忆分层契约.md',
    )
    await win.locator('.plugins-stage .sandbox-form .field-input').fill('Prompt Cache')
    await win.locator('.plugins-stage .sandbox-form button[type="submit"]').click()
    await expect(win.locator('.plugins-stage .hit-row')).toContainText('0.934')
    await win.screenshot({ path: path.join(screenshotDir, 'erj_code_cloud_kb_light.png') })

    // 返回已安装插件列表并进入「跨会话长期记忆」验证 Layer 3 画像与手工写入记忆
    await win.locator('.plugins-stage .back-btn').click()
    await win.locator('.plugins-stage .plugin-row', { hasText: '跨会话长期记忆' }).click()
    await expect(win.locator('.plugins-stage .section-title')).toHaveText('跨会话长期记忆')
    await expect(win.locator('.plugins-stage .memory-list')).toContainText('synchronize: true')
    await win.locator('.plugins-stage .row-btn', { hasText: '记一条' }).click()
    await win
      .locator('.plugins-stage .create-box .field-textarea')
      .fill('E2E 新增规范：RAG 分数统一采用 tabular-nums 等宽呈现')
    await win.locator('.plugins-stage .create-box button[type="submit"]').click()
    await expect(win.locator('.plugins-stage .memory-list')).toContainText('tabular-nums')
    await win.screenshot({ path: path.join(screenshotDir, 'erj_code_cloud_memory_light.png') })

    await win.locator('.project-hub .new-session-btn').click()
    await expect(win.locator('.plugins-stage')).toBeHidden()

    // 5. 在 Composer 中输入 @kb 附加云端知识库上下文并发起 CLOUD_RAG_E2E 真实运行链路
    const composer = win.locator('.composer-textarea')
    await composer.fill('@kb:')
    await expect(win.locator('.mention-popover .mention-item').first()).toBeVisible()
    await win
      .locator('.mention-popover .mention-item', { hasText: 'aiChatProjects 架构规范库' })
      .first()
      .dispatchEvent('mousedown')
    await expect(win.locator('.mentioned-strip')).toContainText('KB:aiChatProjects 架构规范库')

    await composer.fill('CLOUD_RAG_E2E 请结合云端知识库核验数据库迁移规范')
    await composer.press('Enter')

    await expect(win.locator('.message-list')).toContainText(
      '已结合云端知识库与作用域记忆核验：TypeORM 严禁开启 synchronize: true',
      { timeout: 15_000 },
    )

    // 6. 校验内联 CloudRagTraceDetail 引用卡片，点击「分屏上下文」在 SplitReviewStage 打开邻接切片预览
    await expect(win.locator('.rag-trace-detail').first()).toBeVisible()
    await expect(win.locator('.rag-trace-detail').first()).toContainText('Chunk #4')
    await win.locator('.rag-trace-detail .cit-preview-btn').first().click()

    await expect(win.locator('.kb-preview-root')).toBeVisible()
    await expect(win.locator('.kb-preview-root')).toContainText('前序切片 · Chunk #3')
    await expect(win.locator('.kb-preview-root')).toContainText('命中主切片 · Chunk #4')
    await expect(win.locator('.kb-preview-root')).toContainText('后续切片 · Chunk #5')
    await win.screenshot({ path: path.join(screenshotDir, 'erj_code_cloud_rag_split_light.png') })

    // 切至深色主题核验 #111015 分屏知识库预览并留存截图
    await win.locator('button[title*="切换为深色主题"]').click()
    await expect
      .poll(async () =>
        win.evaluate(() => ({
          theme: document.documentElement.getAttribute('data-theme'),
          bg: getComputedStyle(document.body).backgroundColor,
        })),
      )
      .toEqual({ theme: 'dark', bg: 'rgb(17, 16, 21)' })
    await win.waitForTimeout(250)
    await win.screenshot({ path: path.join(screenshotDir, 'erj_code_cloud_rag_split_dark.png') })

    expect(pageErrors).toEqual([])
    expect(consoleErrors).toEqual([])
  })

  test('多租户个人 API Key：Settings BYOK 快捷签发、一次性明文展示、/v1 OpenAI 网关 SSE 闭环与双主题截图', async () => {
    expect(harness).not.toBeNull()
    expect(mockGateway).not.toBeNull()
    const win = harness!.page

    const pageErrors: string[] = []
    const consoleErrors: string[] = []
    win.on('pageerror', (err) => pageErrors.push(err.message))
    win.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text())
    })

    const screenshotDir =
      process.env['ERJ_E2E_SCREENSHOT_DIR'] ||
      path.join(process.cwd(), 'node_modules', '.cache', 'playwright-screenshots')
    await fs.mkdir(screenshotDir, { recursive: true })

    // 切回浅色主题以确保双主题截图顺序可预测
    const currentTheme = await win.evaluate(() =>
      document.documentElement.getAttribute('data-theme'),
    )
    if (currentTheme === 'dark') {
      await win.locator('button[title*="切换为浅色主题"]').click()
      await expect
        .poll(async () =>
          win.evaluate(() => document.documentElement.getAttribute('data-theme')),
        )
        .toBe('light')
    }

    // 等待前序用例的浮层提示消失，以免截图重叠
    await win
      .locator('.ant-message-notice')
      .waitFor({ state: 'hidden', timeout: 6000 })
      .catch(() => undefined)

    // 1. 打开设置面板 -> 切至「模型」分页，点击「使用当前 ERJ 账号快捷签发」
    await win.locator('button[aria-label="打开设置"]').click()
    await expect(win.locator('.settings-window')).toBeVisible()
    await win.locator('.settings-window .rail-item', { hasText: '模型' }).click()
    await expect(win.locator('.quick-issue-byok-btn')).toBeVisible()
    await win.locator('.quick-issue-byok-btn').click()

    await expect(win.locator('.issued-key-banner')).toBeVisible({ timeout: 10_000 })
    await win.locator('.issued-key-banner').scrollIntoViewIfNeeded()
    await win.waitForTimeout(220)
    const issuedPlain = (await win.locator('.issued-key-plain').textContent())?.trim() || ''
    expect(issuedPlain).toMatch(/^sk-erj-e2e-/)

    const byokInputs = win.locator('.byok-input')
    await expect(byokInputs.nth(0)).toHaveValue(/\/v1$/)
    await expect(byokInputs.nth(1)).toHaveValue(issuedPlain)
    await win.screenshot({ path: path.join(screenshotDir, 'erj_code_byok_quick_issue_light.png') })

    // 2. 切至深色主题截图验证设置弹窗无视觉瑕疵
    await win.locator('.settings-window .close-btn').click()
    await expect(win.locator('.settings-window')).toBeHidden()
    await win.locator('button[title*="切换为深色主题"]').click()
    await expect
      .poll(async () =>
        win.evaluate(() => document.documentElement.getAttribute('data-theme')),
      )
      .toBe('dark')
    await win.locator('button[aria-label="打开设置"]').click()
    await expect(win.locator('.settings-window')).toBeVisible()
    await win.locator('.settings-window .rail-item', { hasText: '模型' }).click()
    await expect(win.locator('.issued-key-banner')).toBeVisible()
    await win.locator('.issued-key-banner').scrollIntoViewIfNeeded()
    await win.waitForTimeout(220)
    await win.screenshot({ path: path.join(screenshotDir, 'erj_code_byok_quick_issue_dark.png') })
    await win.keyboard.press('Escape')
    await expect(win.locator('.settings-window')).toBeHidden()

    // 3. 在 Composer 发起对话，验证 Electron 主引擎真实携 sk-erj-* 请求 POST /v1/chat/completions
    await win.locator('.project-hub .new-session-btn').click()
    const composer = win.locator('.composer-textarea')
    await composer.fill('BYOK_GATEWAY_E2E 请通过已签发的 ERJ /v1 个人密钥完成对话')
    await composer.press('Enter')

    await expect(win.locator('.message-list')).toContainText('OPEN_AI_BYOK_VERIFIED', {
      timeout: 15_000,
    })

    expect(pageErrors).toEqual([])
    expect(consoleErrors).toEqual([])
  })

  test('云笔记产品闭环：未绑定引导、一键接入云笔记 MCP 预设、自动续接与 erjcode:// 热启动单实例双链载入', async () => {
    expect(harness).not.toBeNull()
    expect(cloudNotesMcpServer).not.toBeNull()
    const win = harness!.page
    const notesMcp = cloudNotesMcpServer!

    const pageErrors: string[] = []
    const consoleErrors: string[] = []
    win.on('pageerror', (err) => pageErrors.push(err.message))
    win.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text())
    })

    const screenshotDir =
      process.env['ERJ_E2E_SCREENSHOT_DIR'] ||
      path.join(process.cwd(), 'node_modules', '.cache', 'playwright-screenshots')
    await fs.mkdir(screenshotDir, { recursive: true })

    await win.locator('.project-hub .new-session-btn').click()
    await expect(win.locator('.composer-textarea')).toBeVisible()

    // 未绑定 cloud-notes MCP 时，真实拉起第二进程转发 erjcode://task 触发引导跳转
    const firstNoteId = '6aa7a4916dabf8ff7ce16740'
    const firstDeepLink = `erjcode://task?noteId=${firstNoteId}&title=${encodeURIComponent('全栈架构闭环方案')}&notebook=${encodeURIComponent('AI记录')}&endpoint=${encodeURIComponent(notesMcp.baseUrl)}`
    await triggerSecondInstanceDeepLink({
      packagedExe,
      userDataDir,
      deepLinkUrl: firstDeepLink,
    })

    await expect(win.locator('.plugins-stage')).toBeVisible({ timeout: 15_000 })
    await expect(win.locator('.plugins-stage .section-title')).toHaveText('MCP 服务')

    // 点击「接入云笔记」一键预填官方预设，并校验默认字段
    await win.locator('.plugins-stage button', { hasText: '接入云笔记' }).click()
    await expect(win.getByRole('textbox', { name: '服务名称' })).toHaveValue('cloud-notes')
    await expect(win.locator('.plugins-stage input[type="url"]')).toHaveValue(
      'https://notes.yanggenbwebsite.site/api/mcp',
    )
    await expect(win.locator('.plugins-stage .kv-key').first()).toHaveValue('Authorization')
    await expect(win.locator('.plugins-stage .kv-val').first()).toHaveValue('Bearer ')

    // 指向本地无状态 Cloud-Notes MCP 端点并填入 PAT 后保存连接，验证自动续接先前挂起的 Deep Link 任务
    await win.locator('.plugins-stage input[type="url"]').fill(notesMcp.baseUrl)
    await win.locator('.plugins-stage .kv-val').first().fill(`Bearer ${notesMcp.token}`)
    await win.locator('.plugins-stage button[type="submit"]').click()

    await expect(win.locator('.plugins-stage')).toBeHidden({ timeout: 15_000 })
    await expect(win.locator('.composer-textarea')).toHaveValue(/全栈架构闭环方案/, {
      timeout: 15_000,
    })
    await expect(win.locator('.composer-textarea')).toHaveValue(/1-hop 关联笔记/)
    await expect(win.locator('.composer-textarea')).toHaveValue(
      /AI-Chat 重型工具统一网关设计/,
    )
    expect(notesMcp.getReadResourceUris()).toContain(`cloudnotes://note/${firstNoteId}`)

    await win.screenshot({
      path: path.join(screenshotDir, 'erj_code_cloud_notes_deeplink_dark.png'),
    })

    // 已连接状态下停留在插件全舞台，再次触发第二篇笔记热启动 Deep Link，验证自动切回并更新正文
    await win.locator('.project-hub .nav-row', { hasText: '插件' }).click()
    await expect(win.locator('.plugins-stage')).toBeVisible()

    const secondNoteId = '6aa7a4916dabf8ff7ce16741'
    const secondDeepLink = `erjcode://task?noteId=${secondNoteId}&title=${encodeURIComponent('阶段三真机回归清单')}&notebook=${encodeURIComponent('云笔记')}&endpoint=${encodeURIComponent(notesMcp.baseUrl)}`
    await triggerSecondInstanceDeepLink({
      packagedExe,
      userDataDir,
      deepLinkUrl: secondDeepLink,
    })

    await expect(win.locator('.plugins-stage')).toBeHidden({ timeout: 15_000 })
    await expect(win.locator('.composer-textarea')).toHaveValue(/阶段三真机回归清单/, {
      timeout: 15_000,
    })
    await expect(win.locator('.composer-textarea')).toHaveValue(
      /二次热启动 Deep Link 自动切出插件全舞台/,
    )
    expect(notesMcp.getReadResourceUris()).toContain(`cloudnotes://note/${secondNoteId}`)

    expect(pageErrors).toEqual([])
    expect(consoleErrors).toEqual([])
  })
})

test.describe('ERJ Code erjcode:// 冷启动 argv 延迟消费闭环', () => {
  test('带 erjcode://task 参数冷启动登录后自动连接已持久化 cloud-notes MCP 并回填双链正文', async () => {
    const cacheRoot = path.join(process.cwd(), 'node_modules', '.cache')
    await fs.mkdir(cacheRoot, { recursive: true })
    const coldTmpRoot = await fs.mkdtemp(path.join(cacheRoot, 'pw-e2e-cold-'))
    const coldUserDataDir = path.join(coldTmpRoot, 'user-data')
    const coldRepoDir = path.join(coldTmpRoot, 'repo')
    await fs.mkdir(coldUserDataDir, { recursive: true })
    await createRealGitRepository(coldRepoDir)

    const pkg = JSON.parse(
      await fs.readFile(path.resolve(process.cwd(), 'package.json'), 'utf8'),
    ) as { version?: string }
    const appVersion = pkg.version || '0.2.0'
    const packagedExe = path.resolve(
      process.cwd(),
      'release',
      appVersion,
      'win-unpacked',
      'ERJ Code.exe',
    )

    const coldGateway = await startLocalMockGateway(appVersion)
    const coldNotesMcp = await startCloudNotesMcpServer('cn_pat_cold_boot_2026')
    await fs.writeFile(
      path.join(coldUserDataDir, 'mcp-servers.json'),
      JSON.stringify(
        [
          {
            id: 'mcp_cloud_notes_cold',
            name: 'cloud-notes',
            transport: 'streamable-http',
            url: coldNotesMcp.baseUrl,
            headers: { Authorization: `Bearer ${coldNotesMcp.token}` },
            enabled: true,
            autoApproveReadOnly: true,
            timeoutMs: 30_000,
          },
        ],
        null,
        2,
      ),
      'utf8',
    )

    const coldNoteId = '6aa7a4916dabf8ff7ce16740'
    const coldDeepLink = `erjcode://task?noteId=${coldNoteId}&title=${encodeURIComponent('冷启动双链任务')}&notebook=${encodeURIComponent('AI记录')}&endpoint=${encodeURIComponent(coldNotesMcp.baseUrl)}`

    let coldHarness: DesktopHarness | null = null
    try {
      // 首帧无本地凭据停留在登录页，主进程暂存冷启动 argv 载荷待登录后消费
      coldHarness = await launchPackagedDesktop({
        packagedExe,
        userDataDir: coldUserDataDir,
        repoDir: coldRepoDir,
        extraArgs: [coldDeepLink],
      })
      const win = coldHarness.page
      await win.waitForLoadState('domcontentloaded')

      const pageErrors: string[] = []
      win.on('pageerror', (err) => pageErrors.push(err.message))

      await win.evaluate((apiBase) => {
        localStorage.setItem('erj_code_api_base', apiBase)
        localStorage.setItem('erj_code_jwt_fallback', 'e2e-real-desktop-jwt')
      }, coldGateway.baseUrl)
      await win.reload({ waitUntil: 'domcontentloaded' })

      await expect(win.locator('.workbench-shell')).toBeVisible({ timeout: 20_000 })
      await expect(win.locator('.composer-textarea')).toHaveValue(/冷启动双链任务/, {
        timeout: 20_000,
      })
      await expect(win.locator('.composer-textarea')).toHaveValue(/全栈架构闭环方案/)
      await expect(win.locator('.composer-textarea')).toHaveValue(/1-hop 关联笔记/)
      expect(coldNotesMcp.getReadResourceUris()).toContain(`cloudnotes://note/${coldNoteId}`)
      expect(pageErrors).toEqual([])
    } finally {
      if (coldHarness) {
        await coldHarness.close()
      }
      await coldGateway.close()
      await coldNotesMcp.close()
      await fs.rm(coldTmpRoot, { recursive: true, force: true }).catch(() => undefined)
    }
  })
})
