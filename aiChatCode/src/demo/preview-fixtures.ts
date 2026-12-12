import type { SharedAiModel } from '@erj/shared'
import type {
  FileDiffRecord,
  LocalAgentMessage,
  LocalSessionDetail,
  LocalSessionSummary,
  LocalToolStep,
  WorkspaceGitSummary,
  WorkspaceTreeNode,
} from '../../electron/ipc/protocol'

/**
 * 离线 UI 预览沙盒数据（仅用于前端本地视觉检视与交互体验，不触碰真实鉴权或磁盘）
 */
export const PREVIEW_WORKSPACE_ROOT = 'D:/webstormProjects/aiChatProjects'
export const PREVIEW_SECONDARY_WORKSPACE_ROOT = 'D:/webstormProjects/Cloud-Notes-Software'

export const PREVIEW_MODELS: SharedAiModel[] = [
  {
    id: 'preview-claude-sonnet',
    modelId: 'deepseek-r1',
    modelName: 'DeepSeek-R1',
    category: 'chat',
    contextLength: 128000,
    supportsReasoning: true,
    plazaMeta: {
      shortName: 'DeepSeek-R1',
      supportsToolCalling: true,
    },
  },
  {
    id: 'preview-claude-code',
    modelId: 'claude-3-5-sonnet',
    modelName: 'Claude 3.5 Sonnet',
    category: 'chat',
    contextLength: 200000,
    supportsReasoning: true,
    plazaMeta: {
      shortName: 'Claude 3.5 Sonnet',
      supportsToolCalling: true,
    },
  },
]

export const PREVIEW_FILE_TREE: WorkspaceTreeNode[] = [
  {
    name: 'aiChatNode',
    path: `${PREVIEW_WORKSPACE_ROOT}/aiChatNode`,
    relativePath: 'aiChatNode',
    type: 'directory',
    children: [
      {
        name: 'src/modules/code-gateway',
        path: `${PREVIEW_WORKSPACE_ROOT}/aiChatNode/src/modules/code-gateway`,
        relativePath: 'aiChatNode/src/modules/code-gateway',
        type: 'directory',
        children: [
          {
            name: 'code-gateway.service.ts',
            path: `${PREVIEW_WORKSPACE_ROOT}/aiChatNode/src/modules/code-gateway/code-gateway.service.ts`,
            relativePath: 'aiChatNode/src/modules/code-gateway/code-gateway.service.ts',
            type: 'file',
          },
          {
            name: 'code-gateway.controller.ts',
            path: `${PREVIEW_WORKSPACE_ROOT}/aiChatNode/src/modules/code-gateway/code-gateway.controller.ts`,
            relativePath: 'aiChatNode/src/modules/code-gateway/code-gateway.controller.ts',
            type: 'file',
          },
        ],
      },
    ],
  },
  {
    name: 'aiChatCode',
    path: `${PREVIEW_WORKSPACE_ROOT}/aiChatCode`,
    relativePath: 'aiChatCode',
    type: 'directory',
    children: [
      {
        name: 'electron/runtime/security/workspace-guard.ts',
        path: `${PREVIEW_WORKSPACE_ROOT}/aiChatCode/electron/runtime/security/workspace-guard.ts`,
        relativePath: 'aiChatCode/electron/runtime/security/workspace-guard.ts',
        type: 'file',
      },
    ],
  },
  {
    name: 'packages',
    path: `${PREVIEW_WORKSPACE_ROOT}/packages`,
    relativePath: 'packages',
    type: 'directory',
    children: [
      {
        name: 'erj-shared/src/sse/sse-parser.ts',
        path: `${PREVIEW_WORKSPACE_ROOT}/packages/erj-shared/src/sse/sse-parser.ts`,
        relativePath: 'packages/erj-shared/src/sse/sse-parser.ts',
        type: 'file',
      },
    ],
  },
]

export const PREVIEW_GIT_SUMMARY: WorkspaceGitSummary = {
  isGitRepo: true,
  branch: 'master',
  dirtyCount: 2,
  fileStatuses: {
    'aiChatNode/src/modules/code-gateway/code-gateway.service.ts': 'M',
    'aiChatCode/electron/runtime/security/workspace-guard.ts': 'A',
  },
  stagedPaths: ['aiChatCode/electron/runtime/security/workspace-guard.ts'],
  unstagedPaths: ['aiChatNode/src/modules/code-gateway/code-gateway.service.ts'],
}

const GATEWAY_BEFORE = `import { Injectable } from '@nestjs/common'
import { CreditsService } from '../credits/credits.service'

export interface StreamChargeContext {
  chargeId: string
  userId: string
  hasPayload: boolean
}

@Injectable()
export class CodeGatewayService {
  constructor(private readonly creditsService: CreditsService) {}

  async finalizeStreamCharge(ctx: StreamChargeContext, aborted: boolean): Promise<void> {
    if (aborted) {
      await this.creditsService.releaseChatCharge(ctx.chargeId, ctx.userId)
      return
    }

    await this.creditsService.captureChatCharge(ctx.chargeId, ctx.userId)
  }

  estimateFallbackTokens(rawText: string): number {
    return Math.ceil(rawText.length / 4)
  }
}
`

const GATEWAY_AFTER = `import { Injectable, Logger } from '@nestjs/common'
import { CreditsService } from '../credits/credits.service'

export interface StreamChargeContext {
  chargeId: string
  userId: string
  hasPayload: boolean
  toolCallCount: number
}

@Injectable()
export class CodeGatewayService {
  private readonly logger = new Logger(CodeGatewayService.name)

  constructor(private readonly creditsService: CreditsService) {}

  /**
   * 客户端断连或流式空输出时自动释放预扣积分，防止异常扣费
   */
  async finalizeStreamCharge(ctx: StreamChargeContext, aborted: boolean): Promise<void> {
    const hasEffectiveOutput = ctx.hasPayload || ctx.toolCallCount > 0
    if (aborted || !hasEffectiveOutput) {
      this.logger.warn(\`释放预扣积分 chargeId=\${ctx.chargeId} aborted=\${aborted}\`)
      await this.creditsService.releaseChatCharge(ctx.chargeId, ctx.userId)
      return
    }

    await this.creditsService.captureChatCharge(ctx.chargeId, ctx.userId)
  }

  estimateFallbackTokens(rawText: string): number {
    if (!rawText.trim()) return 0
    return Math.max(1, Math.ceil(rawText.length / 3.5))
  }
}
`

export const PREVIEW_FILE_CONTENTS: Record<string, string> = {
  'aiChatNode/src/modules/code-gateway/code-gateway.service.ts': GATEWAY_AFTER,
  'aiChatNode/src/modules/code-gateway/code-gateway.controller.ts': `import { Body, Controller, Post, Req, Res, UseGuards } from '@nestjs/common'
import type { Request, Response } from 'express'
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard'
import { CreateCodeCompletionDto } from './dto/code-completion.dto'
import { CodeGatewayService } from './code-gateway.service'

@Controller('code-gateway')
@UseGuards(JwtAuthGuard)
export class CodeGatewayController {
  constructor(private readonly gatewayService: CodeGatewayService) {}

  @Post('completions')
  async streamCompletions(
    @Req() req: Request,
    @Res() res: Response,
    @Body() dto: CreateCodeCompletionDto,
  ): Promise<void> {
    const controller = new AbortController()
    req.on('close', () => controller.abort())
    await this.gatewayService.streamToResponse(req, res, dto, controller.signal)
  }
}
`,
  'aiChatCode/electron/runtime/security/workspace-guard.ts': `import fs from 'node:fs/promises'
import path from 'node:path'

/**
 * 工作区安全路径守卫：基于 realpath 阻断符号链接逃逸与敏感配置覆写
 */
export class WorkspaceGuard {
  private readonly realRoot: string

  constructor(realRoot: string) {
    this.realRoot = path.resolve(realRoot)
  }

  async resolveContainedPath(inputPath: string): Promise<string> {
    const candidate = path.resolve(this.realRoot, inputPath)
    const realCandidate = await fs.realpath(candidate).catch(() => candidate)
    const relative = path.relative(this.realRoot, realCandidate)
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error(\`路径越界拒绝访问: \${inputPath}\`)
    }
    return realCandidate
  }
}
`,
  'packages/erj-shared/src/sse/sse-parser.ts': `/**
 * 支持跨 chunk 边界拼接的通用 SSE 流式解析器
 */
export class SseLineParser {
  private buffer = ''

  push(chunk: string, onData: (payload: string) => void): void {
    this.buffer += chunk
    const lines = this.buffer.split(/\\r?\\n/)
    this.buffer = lines.pop() ?? ''

    for (const line of lines) {
      if (line.startsWith('data:')) {
        const payload = line.slice(5).trim()
        if (payload && payload !== '[DONE]') onData(payload)
      }
    }
  }
}
`,
}

export const PREVIEW_DIFF_RECORD: FileDiffRecord = {
  turnId: 'preview-turn-01',
  filePath: `${PREVIEW_WORKSPACE_ROOT}/aiChatNode/src/modules/code-gateway/code-gateway.service.ts`,
  relativePath: 'aiChatNode/src/modules/code-gateway/code-gateway.service.ts',
  existedBefore: true,
  beforeContent: GATEWAY_BEFORE,
  afterContent: GATEWAY_AFTER,
  additions: 12,
  deletions: 4,
  patch: '',
  updatedAt: Date.now(),
}

export const PREVIEW_PENDING_APPROVAL_STEP: LocalToolStep = {
  id: 'preview-step-3',
  name: 'run_command',
  title: '执行终端校验命令',
  status: 'pending_approval',
  args: {
    command: 'npm --prefix aiChatNode test -- code-gateway.service.spec.ts',
  },
  summary: 'npm --prefix aiChatNode test -- code-gateway.service.spec.ts',
  riskLevel: 'medium',
  riskReason: '命令将启动本地 Jest 测试进程校验网关计费释放逻辑，请确认参数无误后放行。',
  approvalId: 'preview-approval-01',
}

const PREVIEW_PRIMARY_MESSAGES: LocalAgentMessage[] = [
  {
    id: 'preview-msg-user-1',
    turnId: 'preview-turn-01',
    role: 'user',
    content:
      '检查 @aiChatNode/src/modules/code-gateway/code-gateway.service.ts 在流式空输出或客户端提前断连时是否正确退还预扣积分，并补齐日志与回退估算边界。',
    timestamp: Date.now() - 120_000,
    status: 'done',
  },
  {
    id: 'preview-msg-asst-1',
    turnId: 'preview-turn-01',
    role: 'assistant',
    reasoning:
      '1. 先定位 code-gateway.service.ts 的 finalizeStreamCharge 实现。\n2. 当前仅在 aborted 为 true 时调用 releaseChatCharge，若上游返回空流且无 tool_calls，仍会误触发 captureChatCharge。\n3. 补充 hasEffectiveOutput 判定与结构化警告日志，同时修正 estimateFallbackTokens 对空字符串的边界返回值，随后申请运行单测验证。',
    reasoningStatus: 'done',
    toolSteps: [
      {
        id: 'preview-step-1',
        name: 'read_file',
        title: '读取源码文件',
        status: 'success',
        args: {
          path: 'aiChatNode/src/modules/code-gateway/code-gateway.service.ts',
          startLine: 1,
          endLine: 40,
        },
        summary: 'aiChatNode/src/modules/code-gateway/code-gateway.service.ts (1-40)',
        outputPreview: 'async finalizeStreamCharge(ctx, aborted) { ... }',
        durationMs: 14,
      },
      {
        id: 'preview-step-2',
        name: 'edit_file',
        title: '应用精准补丁',
        status: 'success',
        args: {
          path: 'aiChatNode/src/modules/code-gateway/code-gateway.service.ts',
        },
        summary: '+12 / -4 行',
        changedFilePath: 'aiChatNode/src/modules/code-gateway/code-gateway.service.ts',
        additions: 12,
        deletions: 4,
        durationMs: 28,
      },
      PREVIEW_PENDING_APPROVAL_STEP,
    ],
    content:
      '已在 `code-gateway.service.ts` 中补齐空输出与断连场景的积分预扣释放保护：\n\n- 新增 `hasEffectiveOutput` 判定（结合 `hasPayload` 与 `toolCallCount`），流式无有效产出时自动回滚预扣积分；\n- 为 `estimateFallbackTokens` 增加空白文本早退保护，避免异常估算；\n- 请在下方授权运行针对性 Jest 单元测试完成闭环验证。',
    usage: {
      promptTokens: 1180,
      completionTokens: 420,
      totalTokens: 1600,
    },
    charge: {
      id: 'preview-charge-01',
      clientRequestId: 'cg_preview_s2',
      modelId: 'deepseek-r1',
      billingMode: 'per_call',
      credits: 4,
      status: 'captured',
    },
    timestamp: Date.now() - 60_000,
    status: 'streaming',
  },
]

const PREVIEW_SECONDARY_MESSAGES: LocalAgentMessage[] = [
  {
    id: 'preview-msg-user-2',
    turnId: 'preview-turn-02',
    role: 'user',
    content: '说明 WorkspaceGuard 如何防御符号链接越界读写。',
    timestamp: Date.now() - 600_000,
    status: 'done',
  },
  {
    id: 'preview-msg-asst-2',
    turnId: 'preview-turn-02',
    role: 'assistant',
    mode: 'plan',
    modelId: 'deepseek-r1',
    content:
      '`WorkspaceGuard` 在所有文件工具访问前都会对目标路径执行 `fs.realpath` 规范化，并通过 `path.relative(realRoot, realCandidate)` 校验相对路径不以 `..` 开头且不为跨盘绝对路径，从而阻断目录穿越与软链接逃逸。以下为建议的加固实施方案：',
    proposedPlan: {
      summary: '加固 WorkspaceGuard 软链接逃逸防护并补齐跨盘与敏感文件单测',
      targetFiles: [
        'aiChatCode/electron/runtime/security/workspace-guard.ts',
        'aiChatCode/electron/runtime/agent/diagnostics-gate.service.ts',
      ],
      steps: [
        '在 resolveSafePath 入口统一归一化路径分隔符并拦截敏感密钥文件',
        '对目标文件父目录同步执行 realpath 检查，阻断不存在子路径的软链接绕过',
        '运行写后静态诊断门禁与 workspace-guard.spec.ts 验证边界用例全通过',
      ],
      verificationCommand: 'npx vitest run workspace-guard.spec.ts',
      status: 'pending',
    },
    timestamp: Date.now() - 590_000,
    status: 'done',
  },
]

const PREVIEW_CLOUD_NOTES_MESSAGES: LocalAgentMessage[] = [
  {
    id: 'preview-msg-user-3',
    turnId: 'preview-turn-03',
    role: 'user',
    content: '检查云笔记同步队列在弱网断连后是否会自动重放本地草稿。',
    timestamp: Date.now() - 1_800_000,
    status: 'done',
  },
  {
    id: 'preview-msg-asst-3',
    turnId: 'preview-turn-03',
    role: 'assistant',
    content:
      '已核查同步队列实现：弱网断连时未送达批次会持久化在本地 IndexedDB 待发槽中，并在 `online` 事件触发后按递增序号幂等重放。',
    usage: {
      promptTokens: 640,
      completionTokens: 210,
      totalTokens: 850,
    },
    charge: {
      id: 'preview-charge-03',
      clientRequestId: 'cg_preview_s3',
      modelId: 'deepseek-r1',
      billingMode: 'per_call',
      credits: 2,
      status: 'captured',
    },
    timestamp: Date.now() - 1_780_000,
    status: 'done',
  },
]

export const PREVIEW_SESSIONS: LocalSessionSummary[] = [
  {
    id: 'preview-session-01',
    title: '加固 code-gateway 预扣积分释放保护',
    workspaceRoot: PREVIEW_WORKSPACE_ROOT,
    updatedAt: Date.now() - 60_000,
    messageCount: 2,
    pinned: true,
  },
  {
    id: 'preview-session-02',
    title: '审阅 WorkspaceGuard 符号链接防越界实现',
    workspaceRoot: PREVIEW_WORKSPACE_ROOT,
    updatedAt: Date.now() - 590_000,
    messageCount: 2,
    pinned: false,
  },
  {
    id: 'preview-session-03',
    title: '核查离线草稿同步队列弱网重放机制',
    workspaceRoot: PREVIEW_SECONDARY_WORKSPACE_ROOT,
    updatedAt: Date.now() - 1_780_000,
    messageCount: 2,
    pinned: false,
  },
  {
    id: 'preview-session-04',
    title: '重构 SSE 流式跨块边界解析器',
    workspaceRoot: PREVIEW_WORKSPACE_ROOT,
    updatedAt: Date.now() - 5_400_000,
    messageCount: 2,
    pinned: false,
  },
  {
    id: 'preview-session-05',
    title: '优化 CodeMirror 6 双主题 Compartment 热切换',
    workspaceRoot: PREVIEW_WORKSPACE_ROOT,
    updatedAt: Date.now() - 18_000_000,
    messageCount: 2,
    pinned: false,
  },
  {
    id: 'preview-session-06',
    title: '排查 node-pty Windows 终端尺寸同步',
    workspaceRoot: PREVIEW_WORKSPACE_ROOT,
    updatedAt: Date.now() - 86_400_000,
    messageCount: 2,
    pinned: false,
  },
  {
    id: 'preview-session-07',
    title: '补齐云笔记附件上传签名校验单测',
    workspaceRoot: PREVIEW_SECONDARY_WORKSPACE_ROOT,
    updatedAt: Date.now() - 172_800_000,
    messageCount: 2,
    pinned: false,
  },
]

export const PREVIEW_SESSION_DETAILS: Record<string, LocalSessionDetail> = {
  'preview-session-01': {
    ...PREVIEW_SESSIONS[0],
    messages: PREVIEW_PRIMARY_MESSAGES,
  },
  'preview-session-02': {
    ...PREVIEW_SESSIONS[1],
    messages: PREVIEW_SECONDARY_MESSAGES,
  },
  'preview-session-03': {
    ...PREVIEW_SESSIONS[2],
    messages: PREVIEW_CLOUD_NOTES_MESSAGES,
  },
  'preview-session-04': {
    ...PREVIEW_SESSIONS[3],
    messages: PREVIEW_SECONDARY_MESSAGES,
  },
  'preview-session-05': {
    ...PREVIEW_SESSIONS[4],
    messages: PREVIEW_SECONDARY_MESSAGES,
  },
  'preview-session-06': {
    ...PREVIEW_SESSIONS[5],
    messages: PREVIEW_SECONDARY_MESSAGES,
  },
  'preview-session-07': {
    ...PREVIEW_SESSIONS[6],
    messages: PREVIEW_CLOUD_NOTES_MESSAGES,
  },
}
