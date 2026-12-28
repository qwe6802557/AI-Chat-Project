import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { CodeCompletionRequest } from '@erj/shared'
import { afterEach, describe, expect, it } from 'vitest'
import type { RuntimeEvent } from '../../ipc/protocol'
import { AgentLoopEngine } from '../agent/agent-loop.engine'
import { CheckpointService } from '../checkpoint/checkpoint.service'
import type { ILlmProvider, LlmStreamCallbacks } from '../llm/provider.interface'
import { SessionStoreService } from '../persistence/session-store.service'
import {
  buildSandboxedSpawnSpec,
  probeOsSandboxCapabilities,
} from '../security/os-sandbox.service'
import { PermissionPolicyEngine } from '../security/permission-policy'
import {
  PermissionRulesStore,
  suggestPersistentRuleForStep,
} from '../security/permission-rules.store'
import { redactSecrets } from '../security/secret-redactor'
import { WorkspaceGuard } from '../security/workspace-guard'
import { TerminalManagerService } from '../terminal/terminal-manager.service'
import { ToolRegistryService } from '../tools/tool-registry.service'

const tempDirs: string[] = []

async function createTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

describe('P1-2: 持久化权限规则、Secret 脱敏与 OS 级执行沙箱', () => {
  it('PermissionRulesStore 与 PermissionPolicyEngine 应满足优先级铁律、防拼接绕过及 WorkspaceGuard 自改拦截', async () => {
    const wsDir = await createTempDir('erj-p12-rules-')
    const storeDir = await createTempDir('erj-p12-store-')
    const rulesStore = new PermissionRulesStore(storeDir)
    const policy = new PermissionPolicyEngine()

    // 1. WorkspaceGuard 必须拦截 Agent 直接读写 .erj/permissions.local.json 防提权
    const guard = new WorkspaceGuard(wsDir)
    expect(() => guard.resolveSafePath('.erj/permissions.local.json')).toThrow(/安全策略拦截/)
    expect(guard.isBlockedPath('.erj/permissions.local.json')).toBe(true)

    // 2. 持久化写入 allow 与 deny 规则，跨实例重载依然生效
    await rulesStore.addRule(wsDir, 'allow', 'run_command(npm run type-check*)')
    await rulesStore.addRule(wsDir, 'allow', 'run_command(git push*)')
    await rulesStore.addRule(wsDir, 'deny', 'run_command(git push --force*)')
    const persisted = await new PermissionRulesStore(storeDir).loadRules(wsDir)

    const diskFile = path.join(wsDir, '.erj', 'permissions.local.json')
    const rawDisk = JSON.parse(await fs.readFile(diskFile, 'utf8')) as {
      allow: string[]
      deny: string[]
    }
    expect(rawDisk.allow).toContain('run_command(npm run type-check*)')
    expect(rawDisk.deny).toContain('run_command(git push --force*)')

    // allow 规则放行合法命令
    expect(
      policy.evaluate(
        'run_command',
        { command: 'npm run type-check' },
        { permissionMode: 'balanced', persistedRules: persisted },
      ).decision,
    ).toBe('auto')

    // 严禁命令拼接绕过 allow 规则
    expect(
      policy.evaluate(
        'run_command',
        { command: 'npm run type-check; whoami' },
        { permissionMode: 'balanced', persistedRules: persisted },
      ).decision,
    ).toBe('ask')
    expect(
      policy.evaluate(
        'run_command',
        { command: 'npm run type-check\nwhoami' },
        { permissionMode: 'balanced', persistedRules: persisted },
      ).decision,
    ).toBe('ask')

    // deny 规则压制 allow 与 turbo 模式
    expect(
      policy.evaluate(
        'run_command',
        { command: 'git push --force origin master' },
        { permissionMode: 'turbo', persistedRules: persisted },
      ).decision,
    ).toBe('deny')

    // 硬编码毁灭性黑名单永远无法被 allow(*) 绕过
    const wildAllow = { version: 1 as const, allow: ['run_command(*)'], deny: [] }
    expect(
      policy.evaluate(
        'run_command',
        { command: 'rm -rf /' },
        { permissionMode: 'turbo', persistedRules: wildAllow },
      ),
    ).toMatchObject({ level: 'critical', decision: 'deny' })

    // 安全前缀推荐策略：合理提取子命令，对拼接与一次性脚本拒绝推荐
    expect(
      suggestPersistentRuleForStep('run_command', { command: 'npm run type-check --watch' }),
    ).toBe('run_command(npm run type-check*)')
    expect(
      suggestPersistentRuleForStep('run_command', { command: 'npx vitest run a.spec.ts' }),
    ).toBe('run_command(npx vitest*)')
    expect(
      suggestPersistentRuleForStep('run_command', { command: 'node -e "console.log(1)"' }),
    ).toBeUndefined()
    expect(
      suggestPersistentRuleForStep('run_command', { command: 'npm test && rm -rf dist' }),
    ).toBeUndefined()
    expect(
      suggestPersistentRuleForStep('browser_open', { url: 'https://docs.vuejs.org/guide/' }),
    ).toBe('browser_open(https://docs.vuejs.org)')
  })

  it('SecretRedactor 应精准脱敏各类高置信度密钥、私钥与连接串密码，且不误伤占位示例', () => {
    const fakeKey = 'sk-proj-' + 'AbCdEf1234567890XyZaBcDeFg12'
    const fakeGh = 'ghp_' + '1234567890abcdef1234567890ABCDEF'
    const fakeJwt =
      'eyJhbGciOiJIUzI1NiJ9.eyJ1c2VySWQiOiJhZG1pbiJ9.SignatureSegment1234567890abcd'
    const fakePem = [
      '-----BEGIN RSA PRIVATE KEY-----',
      'MIIEowIBAAKCAQEAnFakePrivateKeyMaterialLine1234567890',
      '-----END RSA PRIVATE KEY-----',
    ].join('\n')

    const sample = [
      `OPENAI=${fakeKey}`,
      `GH=${fakeGh}`,
      `Authorization: Bearer ${fakeJwt}`,
      `postgres://dbadmin:SuperSecretPass99@10.0.0.5:5432/prod`,
      `JWT_SECRET=MyProdJwtSecretValue2026!`,
      fakePem,
      `SAFE_PLACEHOLDER_KEY=your_api_key_here`,
      `const x = process.env.OPENAI_API_KEY`,
    ].join('\n')

    const res = redactSecrets(sample)
    expect(res.redactedCount).toBeGreaterThanOrEqual(6)
    expect(res.text).not.toContain(fakeKey)
    expect(res.text).not.toContain(fakeGh)
    expect(res.text).not.toContain(fakeJwt)
    expect(res.text).not.toContain('SuperSecretPass99')
    expect(res.text).not.toContain('MyProdJwtSecretValue2026!')
    expect(res.text).not.toContain('MIIEowIBAAKCAQEA')
    expect(res.text).toContain('[REDACTED:API_KEY]')
    expect(res.text).toContain('[REDACTED:GITHUB_TOKEN]')
    expect(res.text).toContain('Bearer [REDACTED:BEARER_TOKEN]')
    expect(res.text).toContain('postgres://dbadmin:[REDACTED:DB_PASSWORD]@10.0.0.5:5432/prod')
    expect(res.text).toContain('[REDACTED:PRIVATE_KEY]')
    // 占位符与代码引用不被误伤
    expect(res.text).toContain('SAFE_PLACEHOLDER_KEY=your_api_key_here')
    expect(res.text).toContain('process.env.OPENAI_API_KEY')
  })

  it('OsSandboxService 应正确生成多平台隔离规格并在本机真实剥离敏感环境变量', async () => {
    const wsDir = await createTempDir('erj-p12-sbx-')
    const caps = probeOsSandboxCapabilities()
    expect(caps.platform).toBe(process.platform)

    // macOS Seatbelt 规格校验
    const macSpec = buildSandboxedSpawnSpec({
      command: 'echo hi',
      cwd: wsDir,
      workspaceRoot: wsDir,
      platform: 'darwin',
      sandbox: { mode: 'workspace-write', allowNetwork: false },
      capabilitiesOverride: { workspaceWriteAvailable: true },
      env: { PATH: '/usr/bin', OPENAI_API_KEY: 'sk-should-be-stripped' },
    })
    expect(macSpec.command).toBe('/usr/bin/sandbox-exec')
    expect(macSpec.args[1]).toContain('(deny file-write*)')
    expect(macSpec.args[1]).toContain('(deny network*)')
    expect(macSpec.env.OPENAI_API_KEY).toBeUndefined()

    // Linux bwrap 规格校验
    const linuxSpec = buildSandboxedSpawnSpec({
      command: 'echo hi',
      cwd: wsDir,
      workspaceRoot: wsDir,
      platform: 'linux',
      sandbox: { mode: 'workspace-write', allowNetwork: false },
      capabilitiesOverride: { workspaceWriteAvailable: true },
      env: { PATH: '/usr/bin', AWS_SECRET_ACCESS_KEY: 'secret-val' },
    })
    expect(linuxSpec.command).toBe('bwrap')
    expect(linuxSpec.args).toContain('--ro-bind')
    expect(linuxSpec.args).toContain('--unshare-net')
    expect(linuxSpec.env.AWS_SECRET_ACCESS_KEY).toBeUndefined()

    // Docker 规格 + Fail-Closed 校验
    const dockerSpec = buildSandboxedSpawnSpec({
      command: 'npm test',
      cwd: wsDir,
      workspaceRoot: wsDir,
      sandbox: { mode: 'docker', allowNetwork: false, dockerImage: 'node:22-alpine' },
      capabilitiesOverride: { dockerAvailable: true },
    })
    expect(dockerSpec.command).toBe('docker')
    expect(dockerSpec.args).toContain('--network')
    expect(dockerSpec.args).toContain('none')
    expect(() =>
      buildSandboxedSpawnSpec({
        command: 'npm test',
        cwd: wsDir,
        workspaceRoot: wsDir,
        sandbox: { mode: 'docker' },
        capabilitiesOverride: { dockerAvailable: false },
      }),
    ).toThrow(/Fail-Closed/)

    // Windows 沙箱应阻断敏感凭据路径引用
    expect(() =>
      buildSandboxedSpawnSpec({
        command: 'Get-Content ~/.ssh/id_rsa',
        cwd: wsDir,
        workspaceRoot: wsDir,
        platform: 'win32',
        sandbox: { mode: 'workspace-write' },
      }),
    ).toThrow(/安全拦截/)

    // 在当前宿主机真实执行一次 workspace-write 沙箱命令，验证敏感环境变量已剥离且隔离 TEMP 生效
    const prevSecret = process.env.OPENAI_API_KEY
    process.env.OPENAI_API_KEY = 'sk-proj-HostLeakTest1234567890abcdef'
    try {
      const terminal = new TerminalManagerService()
      const probeCmd =
        process.platform === 'win32'
          ? 'Write-Output ("KEY=" + $env:OPENAI_API_KEY + "|MODE=" + $env:ERJ_SANDBOX_MODE)'
          : 'printf "KEY=%s|MODE=%s" "$OPENAI_API_KEY" "$ERJ_SANDBOX_MODE"'
      const execRes = await terminal.execCommandOnce({
        command: probeCmd,
        cwd: wsDir,
        workspaceRoot: wsDir,
        sandbox: { mode: 'workspace-write' },
      })
      expect(execRes.exitCode).toBe(0)
      expect(execRes.output).toContain('KEY=|MODE=workspace-write')
      expect(execRes.output).not.toContain('HostLeakTest')
    } finally {
      if (prevSecret === undefined) delete process.env.OPENAI_API_KEY
      else process.env.OPENAI_API_KEY = prevSecret
    }
  })

  it('AgentLoopEngine 应完整打通「始终允许持久化 -> 下一轮免批」与「命令输出 Secret 全出口自动脱敏」', async () => {
    const wsDir = await createTempDir('erj-p12-loop-ws-')
    const storageDir = await createTempDir('erj-p12-loop-store-')
    const checkpointsDir = await createTempDir('erj-p12-loop-cp-')

    const toolRegistry = new ToolRegistryService()
    const checkpointService = new CheckpointService(checkpointsDir)
    const terminalManager = new TerminalManagerService()
    const sessionStore = new SessionStoreService(storageDir)
    const permissionRulesStore = new PermissionRulesStore(storageDir)
    const events: RuntimeEvent[] = []
    let approvalCount = 0

    const engine = new AgentLoopEngine(
      toolRegistry,
      checkpointService,
      terminalManager,
      sessionStore,
      (evt) => {
        events.push(evt)
        if (evt.type === 'agent:approval-required' && evt.step.approvalId) {
          approvalCount += 1
          // 第 1 次触发审批时，模拟用户点击「始终允许该前缀」
          engine.decideApproval(
            evt.step.approvalId,
            'approved',
            false,
            undefined,
            evt.step.suggestedAllowRule,
          )
        }
      },
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      permissionRulesStore,
    )

    const makeCmdProvider = (command: string, captured: CodeCompletionRequest[]): ILlmProvider => {
      let step = 0
      return {
        name: 'mock-p12',
        async streamCompletion(req: CodeCompletionRequest, callbacks: LlmStreamCallbacks) {
          captured.push(structuredClone(req))
          step += 1
          if (step === 1) {
            return {
              answer: '',
              reasoning: '',
              toolCalls: [
                {
                  id: `tc_${Date.now()}_${step}`,
                  name: 'run_command',
                  arguments: JSON.stringify({ command }),
                },
              ],
              finishReason: 'tool_calls',
              usage: { promptTokens: 300, completionTokens: 40, totalTokens: 340 },
              charge: null,
              creditsSnapshot: null,
            }
          }
          const ans = '执行完成。'
          callbacks.onAnswerDelta?.(ans)
          return {
            answer: ans,
            reasoning: '',
            toolCalls: [],
            finishReason: 'stop',
            usage: { promptTokens: 320, completionTokens: 20, totalTokens: 340 },
            charge: null,
            creditsSnapshot: null,
          }
        },
      }
    }

    // 第 1 轮：运行 node --version -> 触发审批并持久化 run_command(node --version*)
    const reqs1: CodeCompletionRequest[] = []
    await engine.executeRun({
      sessionId: 'sess-p12-1',
      prompt: '检查 node 版本',
      modelId: 'test-model',
      mode: 'agent',
      provider: makeCmdProvider('node --version', reqs1),
      workspaceGuard: new WorkspaceGuard(wsDir),
      permissionMode: 'balanced',
    })
    expect(approvalCount).toBe(1)

    // 第 2 轮（全新会话）：再次运行 node --version -> 命中 .erj/permissions.local.json，0 审批弹窗
    const reqs2: CodeCompletionRequest[] = []
    await engine.executeRun({
      sessionId: 'sess-p12-2',
      prompt: '再次检查 node 版本',
      modelId: 'test-model',
      mode: 'agent',
      provider: makeCmdProvider('node --version', reqs2),
      workspaceGuard: new WorkspaceGuard(wsDir),
      permissionMode: 'balanced',
    })
    expect(approvalCount).toBe(1)

    // 第 3 轮：输出包含模拟密钥，验证 LLM 上下文、流式 delta 与持久化 session.json 均零明文残留
    const leakedKey = 'sk-proj-LiveLeak9876543210abcdefghij'
    const leakedGh = 'ghp_99887766554433221100aabbccddeeff'
    const printCmd = `node -e "console.log('K1=${leakedKey} K2=${leakedGh}')"`
    const reqs3: CodeCompletionRequest[] = []
    await engine.executeRun({
      sessionId: 'sess-p12-secret',
      prompt: '打印模拟凭据检验脱敏',
      modelId: 'test-model',
      mode: 'agent',
      provider: makeCmdProvider(printCmd, reqs3),
      workspaceGuard: new WorkspaceGuard(wsDir),
      permissionMode: 'turbo',
      secretRedactionEnabled: true,
    })

    const toolMsgToLlm = (reqs3[1]?.messages || []).find((m) => m.role === 'tool')
    const llmToolText = String(toolMsgToLlm?.content || '')
    expect(llmToolText).not.toContain(leakedKey)
    expect(llmToolText).not.toContain(leakedGh)
    expect(llmToolText).toContain('[REDACTED:API_KEY]')
    expect(llmToolText).toContain('[REDACTED:GITHUB_TOKEN]')

    const deltaChunks = events
      .filter((e) => e.type === 'agent:tool-output-delta')
      .map((e) => e.chunk)
      .join('')
    expect(deltaChunks).not.toContain(leakedKey)
    expect(deltaChunks).not.toContain(leakedGh)

    const sessionJsonPath = sessionStore.getSessionFilePath(wsDir, 'sess-p12-secret')
    const sessionDiskRaw = await fs.readFile(sessionJsonPath, 'utf8')
    expect(sessionDiskRaw).not.toContain(leakedKey)
    expect(sessionDiskRaw).not.toContain(leakedGh)
  })
})
