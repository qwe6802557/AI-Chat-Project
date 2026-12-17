import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CloudSyncClient } from '../cloud/cloud-sync.client'
import {
  buildSanitizedMemoryDigestMessages,
  sanitizeMemoryDigestText,
} from '../cloud/coding-memory.sanitizer'
import { WorkspaceCloudPrefsStore } from '../cloud/workspace-cloud-prefs.store'
import {
  normalizeGitRemoteIdentifier,
  resolveAnonymousWorkspaceKey,
} from '../cloud/workspace-scope.util'
import { AgentLoopEngine } from '../agent/agent-loop.engine'
import { CheckpointService } from '../checkpoint/checkpoint.service'
import type { ILlmProvider } from '../llm/provider.interface'
import { SessionStoreService } from '../persistence/session-store.service'
import { PermissionPolicyEngine } from '../security/permission-policy'
import { TerminalManagerService } from '../terminal/terminal-manager.service'
import { readKnowledgeChunkContextTool } from '../tools/read-knowledge-chunk-context.tool'
import { recallCloudMemoryTool } from '../tools/recall-cloud-memory.tool'
import { saveCodingMemoryTool } from '../tools/save-coding-memory.tool'
import { searchKnowledgeBaseTool } from '../tools/search-knowledge-base.tool'
import { ToolRegistryService } from '../tools/tool-registry.service'
import type { LocalAgentMessage, RuntimeEvent } from '../../ipc/protocol'

const tempDirs: string[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

describe('Phase 2: 云边协同 RAG 与编码记忆 Runtime 测试', () => {
  it('normalizeGitRemoteIdentifier 与 resolveAnonymousWorkspaceKey 保证跨端同仓哈希一致且不泄露路径', async () => {
    expect(
      normalizeGitRemoteIdentifier('https://token@github.com/org/ai-chat.git'),
    ).toBe('github.com/org/ai-chat')
    expect(
      normalizeGitRemoteIdentifier('git@github.com:org/ai-chat.git'),
    ).toBe('github.com/org/ai-chat')

    const k1 = await resolveAnonymousWorkspaceKey({
      workspaceRoot: 'D:\\work\\repo-a',
      remoteOriginOverride: 'https://github.com/org/ai-chat.git',
    })
    const k2 = await resolveAnonymousWorkspaceKey({
      workspaceRoot: '/home/ubuntu/repo-a',
      remoteOriginOverride: 'git@github.com:org/ai-chat.git',
    })
    expect(k1).toBe(k2)
    expect(k1).toMatch(/^ws_[a-f0-9]{16}$/)

    expect(
      await resolveAnonymousWorkspaceKey({ standalone: true, workspaceRoot: '' }),
    ).toBe('standalone')
  })

  it('CodingMemorySanitizer 剥离大段代码块与常见凭据并保留结论摘要', () => {
    const largeCode = Array.from({ length: 12 }, (_, i) => `const line${i} = ${i}`).join('\n')
    const raw = `排查结论：接口使用了 sk-secretkey1234567890 与 Bearer abcdefghijklmnop123。\n\`\`\`ts\n${largeCode}\n\`\`\`\n最终改为 JWT 鉴权。`
    const sanitized = sanitizeMemoryDigestText(raw)

    expect(sanitized).toContain('[API_KEY_REDACTED]')
    expect(sanitized).toContain('Bearer [TOKEN_REDACTED]')
    expect(sanitized).toContain('[代码块已脱敏 · 12 行]')
    expect(sanitized).toContain('最终改为 JWT 鉴权')
    expect(sanitized).not.toContain('sk-secretkey1234567890')

    const digest = buildSanitizedMemoryDigestMessages([
      {
        id: 'm0',
        turnId: 't0',
        role: 'assistant',
        content: '历史压缩摘要',
        compactedDigest: true,
        timestamp: 1,
      },
      {
        id: 'm1',
        turnId: 't1',
        role: 'user',
        content: 'password=mySuperSecret99 怎么修',
        timestamp: 2,
      },
      {
        id: 'm2',
        turnId: 't1',
        role: 'assistant',
        content: '已迁移至内存 Broker 传输。',
        timestamp: 3,
      },
    ] as LocalAgentMessage[])

    expect(digest).toHaveLength(2)
    expect(digest[0]?.content).toContain('password=[SECRET_REDACTED]')
  })

  it('WorkspaceCloudPrefsStore 在 userData 隔离持久化并自动去重 knowledgeBaseIds', async () => {
    const dir = await makeTempDir('erj-cloud-prefs-')
    const store = new WorkspaceCloudPrefsStore(dir)

    const initial = await store.getPrefs('D:\\project\\demo')
    expect(initial.boundKnowledgeBaseIds).toEqual([])
    expect(initial.memoryAutoRecall).toBe(true)

    const updated = await store.updatePrefs('D:\\project\\demo', {
      boundKnowledgeBaseIds: ['kb-1', 'kb-2', 'kb-1'],
      memoryAutoExtract: false,
    })
    expect(updated.boundKnowledgeBaseIds).toEqual(['kb-1', 'kb-2'])
    expect(updated.memoryAutoExtract).toBe(false)

    const reloaded = await new WorkspaceCloudPrefsStore(dir).getPrefs('D:\\project\\demo')
    expect(reloaded.boundKnowledgeBaseIds).toEqual(['kb-1', 'kb-2'])
    expect(reloaded.memoryAutoExtract).toBe(false)
  })

  it('searchKnowledgeBaseTool 未绑定默认库时仅列库不盲搜，绑定后精准检索并返回 citations', async () => {
    const searchMock = vi.fn().mockResolvedValue([
      {
        chunkId: 'chk-1',
        documentId: 'doc-1',
        knowledgeBaseId: 'kb-1',
        documentTitle: '架构规范.md',
        content: '所有后台异步任务必须走 BullMQ',
        chunkIndex: 3,
        score: 0.912,
        hitSource: 'hybrid',
      },
    ])
    const clientMock = {
      hasCredentials: () => true,
      listKnowledgeBases: vi.fn().mockResolvedValue([
        { id: 'kb-1', name: '全栈规范库', documentCount: 4, chunkCount: 42 },
      ]),
      searchKnowledgeBases: searchMock,
    } as unknown as CloudSyncClient

    const baseCtx = {
      turnId: 't1',
      checkpointService: {} as CheckpointService,
      terminalManager: {} as TerminalManagerService,
      cloudSyncClient: clientMock,
      abortSignal: new AbortController().signal,
    }

    const unboundRes = await searchKnowledgeBaseTool.execute(
      { query: '队列规范' },
      { ...baseCtx, boundKnowledgeBaseIds: [] },
    )
    expect(unboundRes.ok).toBe(true)
    expect(unboundRes.summary).toContain('未绑定默认库')
    expect(unboundRes.content).toContain('全栈规范库')
    expect(searchMock).not.toHaveBeenCalled()

    const boundRes = await searchKnowledgeBaseTool.execute(
      { query: '队列规范' },
      { ...baseCtx, boundKnowledgeBaseIds: ['kb-1'] },
    )
    expect(boundRes.ok).toBe(true)
    expect(searchMock).toHaveBeenCalledWith(
      expect.objectContaining({
        query: '队列规范',
        knowledgeBaseIds: ['kb-1'],
      }),
      undefined,
      expect.any(AbortSignal),
    )
    expect(boundRes.cloudCitations?.[0]?.knowledgeBaseName).toBe('全栈规范库')
  })

  it('readKnowledgeChunkContextTool、recallCloudMemoryTool 与 saveCodingMemoryTool 正常校验并透传', async () => {
    const createMemoryMock = vi.fn().mockResolvedValue({
      action: 'created',
      item: {
        id: 'mem-1',
        dateKey: '2026-12-17',
        category: 'decision',
        content: '采用内存 Broker 认证',
      },
    })
    const clientMock = {
      hasCredentials: () => true,
      getKnowledgeChunkContext: vi.fn().mockResolvedValue({
        document: {
          id: 'doc-1',
          knowledgeBaseId: 'kb-1',
          title: '认证设计',
          fileName: 'auth.md',
          fileType: 'md',
          chunkCount: 8,
          charCount: 4000,
        },
        prevChunks: [],
        targetChunk: {
          id: 'chk-2',
          knowledgeBaseId: 'kb-1',
          documentId: 'doc-1',
          chunkIndex: 2,
          content: '回环 Broker 仅监听 127.0.0.1',
          charCount: 18,
          isEnabled: true,
        },
        nextChunks: [],
        window: 2,
      }),
      recallCodeMemories: vi.fn().mockResolvedValue({
        hasCoreProfile: false,
        promptAddition: '',
        recalledMemories: [
          {
            id: 'm-1',
            dateKey: '2026-12-17',
            category: 'decision',
            source: 'code',
            workspaceKey: 'ws_1234',
            content: '严禁密码落盘',
            score: 0.88,
          },
        ],
      }),
      createDailyMemory: createMemoryMock,
    } as unknown as CloudSyncClient

    const ctx = {
      turnId: 't2',
      checkpointService: {} as CheckpointService,
      terminalManager: {} as TerminalManagerService,
      cloudSyncClient: clientMock,
      workspaceKey: 'ws_1234',
      abortSignal: new AbortController().signal,
    }

    const chunkRes = await readKnowledgeChunkContextTool.execute({ chunkId: 'chk-2' }, ctx)
    expect(chunkRes.ok).toBe(true)
    expect(chunkRes.cloudCitations?.[0]?.chunkId).toBe('chk-2')

    const recallRes = await recallCloudMemoryTool.execute({ query: '密码存储' }, ctx)
    expect(recallRes.ok).toBe(true)
    expect(recallRes.content).toContain('严禁密码落盘')

    const saveRes = await saveCodingMemoryTool.execute(
      { category: 'decision', content: 'sk-1234567890abcdef 采用内存 Broker 认证' },
      ctx,
    )
    expect(saveRes.ok).toBe(true)
    expect(createMemoryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'code',
        workspaceKey: 'ws_1234',
        content: '[API_KEY_REDACTED] 采用内存 Broker 认证',
      }),
      undefined,
      expect.any(AbortSignal),
    )
  })

  it('ToolRegistryService 与 PermissionPolicyEngine 按云端鉴权、模式和权限档位精准控制', () => {
    const registry = new ToolRegistryService()
    const offlinePlan = registry.getToolDefinitions('plan', {
      hasWorkspace: false,
      hasCloudAuth: false,
    })
    expect(offlinePlan.map((t) => t.function.name)).not.toContain('search_knowledge_base')

    const onlinePlan = registry.getToolDefinitions('plan', {
      hasWorkspace: false,
      hasCloudAuth: true,
    })
    const planNames = onlinePlan.map((t) => t.function.name)
    expect(planNames).toContain('search_knowledge_base')
    expect(planNames).toContain('read_knowledge_chunk_context')
    expect(planNames).toContain('recall_cloud_memory')
    expect(planNames).not.toContain('save_coding_memory')

    const onlineAgent = registry.getToolDefinitions('agent', {
      hasWorkspace: false,
      hasCloudAuth: true,
    })
    expect(onlineAgent.map((t) => t.function.name)).toContain('save_coding_memory')

    const policy = new PermissionPolicyEngine()
    expect(policy.evaluate('search_knowledge_base', {}, { permissionMode: 'strict' }).decision).toBe(
      'auto',
    )
    expect(policy.evaluate('save_coding_memory', {}, { permissionMode: 'balanced' }).decision).toBe(
      'ask',
    )
    expect(policy.evaluate('save_coding_memory', {}, { permissionMode: 'turbo' }).decision).toBe(
      'auto',
    )
  })

  it('AgentLoopEngine 首轮自动注入云端记忆并挂载 @kb 引用切片溯源卡', async () => {
    const userDataDir = await makeTempDir('erj-agent-cloud-')
    const sessionStore = new SessionStoreService(userDataDir)
    const prefsStore = new WorkspaceCloudPrefsStore(userDataDir)
    await prefsStore.updatePrefs('', { memoryAutoRecall: true, memoryAutoExtract: false })

    const events: RuntimeEvent[] = []
    const recallMock = vi.fn().mockResolvedValue({
      hasCoreProfile: true,
      promptAddition: '<user_core_profile>\n严格中文回复\n</user_core_profile>',
      recalledMemories: [],
    })
    const searchKbMock = vi.fn().mockResolvedValue([
      {
        chunkId: 'chk-kb-1',
        documentId: 'doc-kb-1',
        knowledgeBaseId: 'kb-9',
        documentTitle: '设计规范.md',
        content: '单强调色使用 #2F75C3',
        chunkIndex: 1,
        score: 0.94,
        hitSource: 'hybrid',
      },
    ])
    const cloudClient = {
      hasCredentials: () => true,
      recallCodeMemories: recallMock,
      listKnowledgeBases: vi.fn().mockResolvedValue([{ id: 'kb-9', name: '设计规范库' }]),
      searchKnowledgeBases: searchKbMock,
    } as unknown as CloudSyncClient

    const capturedPrompts: string[] = []
    const provider: ILlmProvider = {
      name: 'mock-provider',
      async streamCompletion(req, callbacks) {
        for (const m of req.messages) {
          if (typeof m.content === 'string') capturedPrompts.push(m.content)
        }
        callbacks.onAnswerDelta?.('已按规范库确认。')
        return {
          answer: '已按规范库确认。',
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: { promptTokens: 100, completionTokens: 20, totalTokens: 120 },
          charge: null,
          creditsSnapshot: null,
        }
      },
    }

    const engine = new AgentLoopEngine(
      new ToolRegistryService(),
      new CheckpointService(),
      new TerminalManagerService(),
      sessionStore,
      (evt) => events.push(evt),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      cloudClient,
      prefsStore,
    )

    await engine.executeRun({
      sessionId: 'ses_cloud_test_1',
      prompt: '检查强调色规范',
      modelId: 'mock-model',
      mode: 'ask',
      provider,
      contextMentions: [{ kind: 'kb', label: '@kb:设计规范库', value: 'kb:kb-9' }],
    })

    expect(recallMock).toHaveBeenCalledTimes(1)
    expect(searchKbMock).toHaveBeenCalledTimes(1)
    const combinedUserPayload = capturedPrompts.join('\n')
    expect(combinedUserPayload).toContain('<user_core_profile>')
    expect(combinedUserPayload).toContain('单强调色使用 #2F75C3')

    const kbStepEvent = events.find(
      (e) => e.type === 'agent:tool-step' && e.step.name === 'kb_context_attach',
    )
    expect(kbStepEvent).toBeDefined()
    if (kbStepEvent && kbStepEvent.type === 'agent:tool-step') {
      expect(kbStepEvent.step.cloudCitations?.[0]?.knowledgeBaseName).toBe('设计规范库')
    }
  })
})
