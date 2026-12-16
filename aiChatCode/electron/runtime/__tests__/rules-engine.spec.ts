import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { CodeCompletionRequest } from '@erj/shared'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { RuntimeEvent } from '../../ipc/protocol'
import { AgentLoopEngine } from '../agent/agent-loop.engine'
import { CheckpointService } from '../checkpoint/checkpoint.service'
import type { ILlmProvider, LlmStreamCallbacks, LlmStreamResult } from '../llm/provider.interface'
import { SessionStoreService } from '../persistence/session-store.service'
import { matchAnyGlob, matchGlob } from '../rules/glob-matcher'
import { parseRuleMarkdown, serializeRuleMarkdown } from '../rules/rule-frontmatter.parser'
import { RuleRegistryService } from '../rules/rule-registry.service'
import { WorkspaceGuard } from '../security/workspace-guard'
import { TerminalManagerService } from '../terminal/terminal-manager.service'
import { ToolRegistryService } from '../tools/tool-registry.service'

describe('方向 3：分层作用域规则引擎（Rules Engine）', () => {
  let tempDir: string
  let storageDir: string
  let workspaceDir: string
  let globalRulesDir: string

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-rules-'))
    storageDir = path.join(tempDir, 'storage')
    workspaceDir = path.join(tempDir, 'workspace')
    globalRulesDir = path.join(tempDir, 'global-rules')
    await fs.mkdir(storageDir, { recursive: true })
    await fs.mkdir(path.join(workspaceDir, '.agents', 'rules'), { recursive: true })
    await fs.mkdir(path.join(workspaceDir, 'src', 'views'), { recursive: true })
    await fs.mkdir(globalRulesDir, { recursive: true })
  })

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  it('glob-matcher 支持 *、**、?、{a,b}、Windows 反斜杠与 ! 排除规则', () => {
    expect(matchGlob('src/views/Login.vue', 'src/**/*.vue')).toBe(true)
    expect(matchGlob('src\\views\\Login.vue', 'src/**/*.vue')).toBe(true)
    expect(matchGlob('App.vue', '**/*.vue')).toBe(true)
    expect(matchGlob('src/utils/a.ts', 'src/**/*.{ts,tsx,vue}')).toBe(true)
    expect(matchGlob('src/utils/a.css', 'src/**/*.{ts,tsx,vue}')).toBe(false)
    expect(
      matchAnyGlob('src/views/Login.spec.ts', ['src/**/*.ts', '!**/*.spec.ts']),
    ).toBe(false)
    expect(matchAnyGlob('src/views/Login.ts', ['src/**/*.ts', '!**/*.spec.ts'])).toBe(true)
  })

  it('rule-frontmatter.parser 严格校验语法、兼容纯 Markdown 并支持序列化往返', () => {
    const legacy = parseRuleMarkdown('# 项目约定\n\n统一使用中文回复。', 'AGENTS.md')
    expect(legacy.ok).toBe(true)
    if (legacy.ok) {
      expect(legacy.data.trigger).toBe('always_on')
      expect(legacy.data.title).toBe('项目约定')
    }

    const badGlob = parseRuleMarkdown(
      '---\ntitle: 缺少路径\ntrigger: glob\n---\n正文内容',
      'bad.md',
    )
    expect(badGlob.ok).toBe(false)

    const serialized = serializeRuleMarkdown({
      scope: 'workspace',
      fileName: 'vue-guide',
      title: 'Vue 组件约束: 双主题',
      description: '使用 CSS 变量',
      trigger: 'glob',
      globs: ['src/**/*.vue', 'src/**/*.scss'],
      body: '严禁硬编码背景色。',
    })
    const reparsed = parseRuleMarkdown(serialized, 'vue-guide.md')
    expect(reparsed.ok).toBe(true)
    if (reparsed.ok) {
      expect(reparsed.data.trigger).toBe('glob')
      expect(reparsed.data.globs).toEqual(['src/**/*.vue', 'src/**/*.scss'])
      expect(reparsed.data.body).toBe('严禁硬编码背景色。')
    }
  })

  it('RuleRegistryService 纳管 AGENTS.md、支持本地无痕开关、可视化 CRUD 与独立会话隔离', async () => {
    const agentsContent = '# 团队核心守则\n\n务必清理未使用导入变量。'
    await fs.writeFile(path.join(workspaceDir, 'AGENTS.md'), agentsContent, 'utf8')
    await fs.writeFile(
      path.join(globalRulesDir, 'global-base.md'),
      '---\ntitle: 全局代码品味\ntrigger: always_on\n---\n全局始终优先保持简洁实现。',
      'utf8',
    )
    // 写入一条语法错误的规则验证诊断显式上报
    await fs.writeFile(
      path.join(workspaceDir, '.agents', 'rules', 'broken.md'),
      '---\ntitle: 坏规则\ntrigger: invalid_mode\n---\n内容',
      'utf8',
    )

    const registry = new RuleRegistryService(storageDir, {
      globalRuleRoots: [
        { dir: globalRulesDir, displayBase: '~/.erj-code/rules', writable: true },
      ],
      writableGlobalDir: globalRulesDir,
    })

    const initial = await registry.scan(workspaceDir)
    expect(initial.diagnostics).toHaveLength(1)
    expect(initial.rules.some((r) => r.id === 'workspace:AGENTS.md' && r.legacy)).toBe(true)

    // 本地禁用 AGENTS.md 不得修改仓库源文件
    await registry.toggleRule('workspace:AGENTS.md', false)
    expect(await fs.readFile(path.join(workspaceDir, 'AGENTS.md'), 'utf8')).toBe(agentsContent)

    // 可视化保存新工作区 Glob 规则
    const { savedRule } = await registry.saveRule({
      scope: 'workspace',
      fileName: 'vue-rules',
      title: 'Vue 视图规则',
      description: '仅 Vue 文件激活',
      trigger: 'glob',
      globs: ['src/**/*.vue'],
      body: '组件统一采用 Composition API。',
    })
    expect(savedRule.relativePath).toBe('.agents/rules/vue-rules.md')

    // 独立会话模式下仅返回全局规则，隔离工作区规则
    const standaloneResolved = registry.resolveRulesForContext({
      hasWorkspace: false,
      targetPaths: ['src/views/Demo.vue'],
    })
    expect(standaloneResolved.map((r) => r.scope)).toEqual(['global'])

    // 删除可写规则成功，删除只读遗留规则被拒绝
    await expect(registry.deleteRule('workspace:AGENTS.md')).rejects.toThrow('只读')
    const afterDel = await registry.deleteRule(savedRule.id)
    expect(afterDel.rules.some((r) => r.id === savedRule.id)).toBe(false)
  })

  it('AgentLoopEngine 在首轮注入常驻与手动规则，并在多步读取匹配文件时动态增量激活 Glob 规则且去重', async () => {
    await fs.writeFile(
      path.join(workspaceDir, 'src', 'views', 'Card.vue'),
      '<template><div>Card</div></template>\n',
      'utf8',
    )

    const registry = new RuleRegistryService(storageDir, {
      globalRuleRoots: [
        { dir: globalRulesDir, displayBase: '~/.erj-code/rules', writable: true },
      ],
      writableGlobalDir: globalRulesDir,
    })
    await registry.scan(workspaceDir)
    await registry.saveRule({
      scope: 'workspace',
      fileName: 'always-rule',
      title: '常驻约束',
      description: '常驻',
      trigger: 'always_on',
      body: 'ALWAYS_RULE_TOKEN_991',
    })
    const { savedRule: manualRule } = await registry.saveRule({
      scope: 'workspace',
      fileName: 'manual-rule',
      title: '手动安全清单',
      description: '手动',
      trigger: 'manual',
      body: 'MANUAL_RULE_TOKEN_772',
    })
    await registry.saveRule({
      scope: 'workspace',
      fileName: 'vue-glob',
      title: 'Vue 路径规范',
      description: '命中 .vue 文件时动态激活',
      trigger: 'glob',
      globs: ['src/**/*.vue'],
      body: 'VUE_GLOB_RULE_TOKEN_553',
    })

    const capturedRequests: CodeCompletionRequest[] = []
    const events: RuntimeEvent[] = []
    let step = 0

    const mockProvider: ILlmProvider = {
      name: 'mock-rules-loop',
      async streamCompletion(
        request: CodeCompletionRequest,
        callbacks: LlmStreamCallbacks,
      ): Promise<LlmStreamResult> {
        capturedRequests.push(JSON.parse(JSON.stringify(request)) as CodeCompletionRequest)
        step += 1
        if (step <= 2) {
          // 连续两步读取同一个 .vue 文件，验证 Glob 规则只在第一次动态注入，第二次不重复
          return {
            answer: '',
            reasoning: '',
            toolCalls: [
              {
                id: `call_read_${step}`,
                name: 'read_file',
                arguments: JSON.stringify({ path: 'src/views/Card.vue' }),
              },
            ],
            finishReason: 'tool_calls',
            usage: { promptTokens: 20, completionTokens: 10, totalTokens: 30 },
            charge: null,
            creditsSnapshot: null,
          }
        }
        callbacks.onAnswerDelta?.('已完成检查。')
        return {
          answer: '已完成检查。',
          reasoning: '',
          toolCalls: [],
          finishReason: 'stop',
          usage: { promptTokens: 25, completionTokens: 10, totalTokens: 35 },
          charge: null,
          creditsSnapshot: null,
        }
      },
    }

    const engine = new AgentLoopEngine(
      new ToolRegistryService(),
      new CheckpointService(),
      new TerminalManagerService(),
      new SessionStoreService(storageDir),
      (evt) => events.push(evt),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      registry,
    )

    await engine.executeRun({
      sessionId: 'sess_rules_dyn_1',
      prompt: '检查卡片组件',
      modelId: 'glm-5.4',
      mode: 'ask',
      provider: mockProvider,
      workspaceGuard: new WorkspaceGuard(workspaceDir),
      manualRuleIds: [manualRule.id],
    })

    // 第 1 轮系统提示词包含常驻与手动规则，但不含尚未触及的 Vue Glob 规则
    const sysPrompt = String(capturedRequests[0]?.messages[0]?.content || '')
    expect(sysPrompt).toContain('ALWAYS_RULE_TOKEN_991')
    expect(sysPrompt).toContain('MANUAL_RULE_TOKEN_772')
    expect(sysPrompt).not.toContain('VUE_GLOB_RULE_TOKEN_553')

    // 第 2 轮（读取 Card.vue 之后）tool 返回内容中动态注入了 Vue Glob 规则
    const toolMsgsInStep2 = capturedRequests[1]?.messages.filter((m) => m.role === 'tool') || []
    expect(String(toolMsgsInStep2[0]?.content || '')).toContain('VUE_GLOB_RULE_TOKEN_553')

    // 第 3 轮（再次读取 Card.vue 之后）第二条 tool 返回内容不再重复注入该 Glob 规则
    const toolMsgsInStep3 = capturedRequests[2]?.messages.filter((m) => m.role === 'tool') || []
    expect(String(toolMsgsInStep3[1]?.content || '')).not.toContain('VUE_GLOB_RULE_TOKEN_553')
  })
})
