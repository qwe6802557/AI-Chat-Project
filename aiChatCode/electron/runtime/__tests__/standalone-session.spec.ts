import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { CodeCompletionRequest } from '@erj/shared'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { LocalImageAttachmentInput, RuntimeEvent } from '../../ipc/protocol'
import { AgentLoopEngine } from '../agent/agent-loop.engine'
import { CheckpointService } from '../checkpoint/checkpoint.service'
import type { ILlmProvider, LlmStreamCallbacks, LlmStreamResult } from '../llm/provider.interface'
import { SessionStoreService } from '../persistence/session-store.service'
import { SkillRegistryService } from '../skills/skill-registry.service'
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
    width: 640,
    height: 360,
    source: 'paste',
  }
}

describe('不关联项目独立自由会话运行时闭环', () => {
  let tempDir: string
  let storageDir: string
  let workspaceDir: string
  let globalSkillsDir: string

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-standalone-'))
    storageDir = path.join(tempDir, 'storage')
    workspaceDir = path.join(tempDir, 'workspace')
    globalSkillsDir = path.join(tempDir, 'global-skills')
    await fs.mkdir(storageDir, { recursive: true })
    await fs.mkdir(workspaceDir, { recursive: true })
    await fs.mkdir(path.join(globalSkillsDir, 'global-helper'), { recursive: true })
    await fs.mkdir(path.join(workspaceDir, '.agents', 'skills', 'repo-only'), {
      recursive: true,
    })

    await fs.writeFile(
      path.join(globalSkillsDir, 'global-helper', 'SKILL.md'),
      [
        '---',
        'name: global-helper',
        'description: 全局通用问答技能',
        '---',
        '# 全局助手规范',
        '请提供精炼的架构建议。',
      ].join('\n'),
      'utf8',
    )
    await fs.writeFile(
      path.join(workspaceDir, '.agents', 'skills', 'repo-only', 'SKILL.md'),
      [
        '---',
        'name: repo-only',
        'description: 仅限该项目仓库使用的私有技能',
        '---',
        '# 仓库私有技能',
      ].join('\n'),
      'utf8',
    )
  })

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  it('SessionStoreService 应将空工作区会话落盘至 standalone 桶并自动合并进跨项目列表', async () => {
    const store = new SessionStoreService(storageDir)
    const metas = await store.saveImageAttachments('', 'free_sess_1', [
      makeImageInput('img_free_1', 'ui.png'),
    ])
    expect(metas).toHaveLength(1)

    await store.saveSession({
      id: 'free_sess_1',
      title: '随手问一个问题',
      workspaceRoot: '',
      updatedAt: 2000,
      messageCount: 2,
      messages: [
        {
          id: 'm1',
          turnId: 't1',
          role: 'user',
          content: '你好',
          images: metas,
          timestamp: 1999,
          status: 'done',
        },
      ],
    })

    await store.saveSession({
      id: 'proj_sess_1',
      title: '项目内会话',
      workspaceRoot: workspaceDir,
      updatedAt: 1000,
      messageCount: 1,
      messages: [],
    })

    // 即使不传任何工作区路径，也应返回独立会话
    const onlyStandalone = await store.listSessionsAcrossWorkspaces([])
    expect(onlyStandalone.map((s) => s.id)).toEqual(['free_sess_1'])
    expect(onlyStandalone[0]?.workspaceRoot).toBe('')

    // 传入项目工作区路径时，合并项目会话与独立会话并按更新时间降序
    const combined = await store.listSessionsAcrossWorkspaces([workspaceDir])
    expect(combined.map((s) => s.id)).toEqual(['free_sess_1', 'proj_sess_1'])

    // 独立会话置顶、读附件与级联删除
    expect(await store.togglePinSession('', 'free_sess_1')).toBe(true)
    const dataUrl = await store.readImageAttachmentDataUrl(
      '',
      'free_sess_1',
      metas[0]!.attachmentFileName,
      'image/png',
    )
    expect(dataUrl).toBe(`data:image/png;base64,${SAMPLE_PNG_BASE64}`)

    await store.deleteSession('', 'free_sess_1')
    expect(await store.loadSession('', 'free_sess_1')).toBeNull()
    expect(
      await store.readImageAttachmentDataUrl('', 'free_sess_1', metas[0]!.attachmentFileName),
    ).toBeNull()
  })

  it('无工作区模式下 ToolRegistryService 仅暴露全局 load_skill 与 MCP 工具，隐藏工作区文件与命令工具', () => {
    const registry = new ToolRegistryService()
    registry.replaceMcpServerTools('srv-demo', [
      {
        name: 'mcp__demo__ping',
        title: 'Demo Ping',
        readonly: true,
        source: 'mcp',
        definition: {
          type: 'function',
          function: { name: 'mcp__demo__ping', description: 'ping', parameters: {} },
        },
        async execute() {
          return { ok: true, summary: 'pong', content: 'pong' }
        },
      },
    ])

    const standaloneTools = registry.getToolDefinitions('agent', {
      hasSkills: true,
      hasWorkspace: false,
    })
    const names = standaloneTools.map((t) => t.function.name)
    expect(names).toContain('load_skill')
    expect(names).toContain('mcp__demo__ping')
    expect(names).not.toContain('read_file')
    expect(names).not.toContain('edit_file')
    expect(names).not.toContain('run_command')
    expect(names).not.toContain('delegate_subagent')
  })

  it('AgentLoopEngine 在无 workspaceGuard 下可执行自由对话、隔离项目私有技能并拦截幻觉工作区工具调用', async () => {
    const store = new SessionStoreService(storageDir)
    const registry = new ToolRegistryService()
    const skills = new SkillRegistryService({
      globalSkillsRoots: [{ dir: globalSkillsDir, displayBase: '~/.erj-code/skills' }],
    })
    // 故意先扫描一次项目目录，验证独立会话不会泄露 repo-only 项目私有技能
    await skills.scan(workspaceDir)

    const events: RuntimeEvent[] = []
    const capturedRequests: CodeCompletionRequest[] = []
    let turn = 0

    const mockProvider: ILlmProvider = {
      name: 'mock-standalone',
      async streamCompletion(
        request: CodeCompletionRequest,
        callbacks: LlmStreamCallbacks,
      ): Promise<LlmStreamResult> {
        capturedRequests.push(request)
        turn += 1
        if (turn === 1) {
          // 模拟模型幻觉强行调用工作区只读工具 read_file，引擎应优雅拦截而非崩溃
          return {
            answer: '',
            reasoning: '',
            toolCalls: [
              {
                id: 'call_hallucinated_1',
                name: 'read_file',
                arguments: JSON.stringify({ path: 'package.json' }),
              },
            ],
            finishReason: 'tool_calls',
            usage: { promptTokens: 20, completionTokens: 10, totalTokens: 30 },
            charge: null,
            creditsSnapshot: null,
          }
        }
        callbacks.onAnswerDelta?.('无需打开项目也可以直接为你解答。')
        return {
          answer: '无需打开项目也可以直接为你解答。',
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: { promptTokens: 30, completionTokens: 15, totalTokens: 45 },
          charge: null,
          creditsSnapshot: null,
        }
      },
    }

    const engine = new AgentLoopEngine(
      registry,
      new CheckpointService(),
      new TerminalManagerService(),
      store,
      (evt) => events.push(evt),
      undefined,
      skills,
    )

    await engine.executeRun({
      sessionId: 'standalone_run_1',
      prompt: '帮我分析这张图 /global-helper',
      modelId: 'glm-4v-flash',
      mode: 'agent',
      provider: mockProvider,
      workspaceGuard: undefined,
      images: [makeImageInput('img_s1', 'shot.png')],
    })

    // 第一轮请求中系统提示词只包含全局技能、不含项目私有技能，且不暴露工作区工具
    const firstReq = capturedRequests[0]
    const systemPrompt = String(firstReq?.messages[0]?.content || '')
    expect(systemPrompt).toContain('不关联项目')
    expect(systemPrompt).toContain('global-helper')
    expect(systemPrompt).not.toContain('repo-only')
    expect(firstReq?.tools?.map((t) => t.function.name)).toEqual([
      'load_skill',
      'export_file_artifact',
    ])

    // 第二轮中幻觉工具被优雅拒绝并返回中文提示，最终完成回复
    const finished = events.find((e) => e.type === 'agent:run-finished')
    expect(finished && finished.type === 'agent:run-finished' ? finished.status : '').toBe('done')

    const saved = await store.loadSession('', 'standalone_run_1')
    expect(saved?.workspaceRoot).toBe('')
    expect(saved?.messages[0]?.images).toHaveLength(1)
    expect(saved?.messages[1]?.toolSteps?.[0]?.status).toBe('rejected')
    expect(saved?.messages[1]?.content).toContain('无需打开项目也可以直接为你解答')
  })
})
