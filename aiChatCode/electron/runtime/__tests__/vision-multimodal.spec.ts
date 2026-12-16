import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { CodeCompletionMessage, CodeCompletionRequest } from '@erj/shared'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { LocalImageAttachmentInput, RuntimeEvent } from '../../ipc/protocol'
import { AgentLoopEngine } from '../agent/agent-loop.engine'
import { compactConversationMessages } from '../agent/context-compactor'
import { CheckpointService } from '../checkpoint/checkpoint.service'
import type { ILlmProvider, LlmStreamCallbacks, LlmStreamResult } from '../llm/provider.interface'
import { SessionStoreService } from '../persistence/session-store.service'
import { WorkspaceGuard } from '../security/workspace-guard'
import { TerminalManagerService } from '../terminal/terminal-manager.service'
import { ToolRegistryService } from '../tools/tool-registry.service'

const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function makeImageInput(id: string, name: string): LocalImageAttachmentInput {
  return {
    id,
    name,
    mimeType: 'image/png',
    dataBase64: SAMPLE_PNG_BASE64,
    sizeBytes: Buffer.from(SAMPLE_PNG_BASE64, 'base64').byteLength,
    width: 1440,
    height: 900,
    source: 'paste',
  }
}

describe('多模态视觉附件持久化、衰减与上下文压缩', () => {
  let tempDir: string
  let workspaceDir: string
  let storageDir: string

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-vision-'))
    workspaceDir = path.join(tempDir, 'workspace')
    storageDir = path.join(tempDir, 'storage')
    await fs.mkdir(workspaceDir, { recursive: true })
    await fs.mkdir(storageDir, { recursive: true })
  })

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  it('SessionStoreService 应独立落盘图片、在会话 JSON 剥离 previewDataUrl 并在删会话时连带清理', async () => {
    const store = new SessionStoreService(storageDir)
    const metas = await store.saveImageAttachments(workspaceDir, 'sess_vis_1', [
      makeImageInput('img_a1', 'error.png'),
    ])
    expect(metas).toHaveLength(1)
    expect(metas[0]?.attachmentFileName).toBe('img_a1.png')
    expect(metas[0]?.previewDataUrl).toBeUndefined()

    const loadedDataUrl = await store.readImageAttachmentDataUrl(
      workspaceDir,
      'sess_vis_1',
      metas[0]!.attachmentFileName,
      'image/png',
    )
    expect(loadedDataUrl).toBe(`data:image/png;base64,${SAMPLE_PNG_BASE64}`)

    // 路径穿越防护
    const escaped = await store.readImageAttachmentDataUrl(
      workspaceDir,
      'sess_vis_1',
      '../other.png',
    )
    expect(escaped).toBeNull()

    await store.saveSession({
      id: 'sess_vis_1',
      title: '视觉测试',
      workspaceRoot: workspaceDir,
      updatedAt: Date.now(),
      messageCount: 1,
      messages: [
        {
          id: 'm1',
          turnId: 't1',
          role: 'user',
          content: '检查报错',
          images: [{ ...metas[0]!, previewDataUrl: loadedDataUrl! }],
          timestamp: Date.now(),
          status: 'done',
        },
      ],
    })

    const persisted = await store.loadSession(workspaceDir, 'sess_vis_1')
    expect(persisted?.messages[0]?.images?.[0]?.previewDataUrl).toBeUndefined()
    expect(persisted?.messages[0]?.images?.[0]?.attachmentFileName).toBe('img_a1.png')

    await store.deleteSession(workspaceDir, 'sess_vis_1')
    const afterDelete = await store.readImageAttachmentDataUrl(
      workspaceDir,
      'sess_vis_1',
      metas[0]!.attachmentFileName,
    )
    expect(afterDelete).toBeNull()
  })

  it('AgentLoopEngine 多轮含图对话应仅保留当前轮与最近 1 轮真实 image_url，更早轮次降级为文本占位', async () => {
    const store = new SessionStoreService(storageDir)
    const guard = new WorkspaceGuard(workspaceDir)
    const events: RuntimeEvent[] = []
    const capturedRequests: CodeCompletionRequest[] = []

    const mockProvider: ILlmProvider = {
      name: 'mock-vision',
      async streamCompletion(
        request: CodeCompletionRequest,
        callbacks: LlmStreamCallbacks,
      ): Promise<LlmStreamResult> {
        capturedRequests.push(request)
        callbacks.onAnswerDelta?.('已查收截图。')
        return {
          answer: '已查收截图。',
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: { promptTokens: 1300, completionTokens: 20, totalTokens: 1320 },
          charge: null,
          creditsSnapshot: null,
        }
      },
    }

    const engine = new AgentLoopEngine(
      new ToolRegistryService(),
      new CheckpointService(),
      new TerminalManagerService(),
      store,
      (evt) => events.push(evt),
    )

    for (let turn = 1; turn <= 3; turn += 1) {
      await engine.executeRun({
        sessionId: 'sess_decay_1',
        prompt: `第 ${turn} 轮排查截图`,
        images: [makeImageInput(`img_t${turn}`, `shot-${turn}.png`)],
        modelId: 'openai/gpt-4o',
        mode: 'ask',
        provider: mockProvider,
        workspaceGuard: guard,
      })
    }

    const thirdReq = capturedRequests[2]
    expect(thirdReq).toBeDefined()
    const userMsgs = thirdReq!.messages.filter((m) => m.role === 'user')
    expect(userMsgs).toHaveLength(3)

    // 第 1 轮：应已衰减为纯文本占位，不再带 image_url
    expect(typeof userMsgs[0]?.content).toBe('string')
    expect(String(userMsgs[0]?.content)).toContain('[历史截图占位: shot-1.png (1440×900)]')

    // 第 2 轮与第 3 轮：保留真实多模态数组与 image_url
    expect(Array.isArray(userMsgs[1]?.content)).toBe(true)
    expect(
      (userMsgs[1]?.content as Array<Record<string, unknown>>).some(
        (p) => p.type === 'image_url',
      ),
    ).toBe(true)

    expect(Array.isArray(userMsgs[2]?.content)).toBe(true)
    expect(
      (userMsgs[2]?.content as Array<Record<string, unknown>>).some(
        (p) => p.type === 'image_url',
      ),
    ).toBe(true)
  })

  it('compactConversationMessages 应对 image_url 按等效权重计量，不因 Base64 体积误裁历史', () => {
    const hugeBase64 = 'A'.repeat(300_000)
    const messages: CodeCompletionMessage[] = [
      { role: 'system', content: 'system prompt' },
      { role: 'user', content: '早期问题 1' },
      { role: 'assistant', content: '早期回答 1' },
      { role: 'user', content: '早期问题 2' },
      { role: 'assistant', content: '早期回答 2' },
      { role: 'user', content: '早期问题 3' },
      { role: 'assistant', content: '早期回答 3' },
      {
        role: 'user',
        content: [
          { type: 'text', text: '最新带图请求' },
          {
            type: 'image_url',
            image_url: { url: `data:image/png;base64,${hugeBase64}` },
          },
        ],
      },
    ]

    const compacted = compactConversationMessages(messages, 120_000)
    // 若按 JSON.stringify 原长度会 > 300k 触发裁切，按等效 4000 字符应完整保留全部 8 条
    expect(compacted).toHaveLength(8)
  })
})
