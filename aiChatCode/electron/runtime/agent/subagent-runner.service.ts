import crypto from 'node:crypto'
import type { CodeCompletionMessage } from '@erj/shared'
import type {
  SubagentChildStep,
  SubagentExecutionSnapshot,
  SubagentMode,
  TelemetryEventRecord,
} from '../../ipc/protocol'
import { parseSshWorkspaceUri } from '../../ipc/workspace-uri'
import type { CheckpointService } from '../checkpoint/checkpoint.service'
import type { GitWorktreeService } from '../git/git-worktree.service'
import type { ILlmProvider, LlmStreamCallbacks } from '../llm/provider.interface'
import { WorkspaceGuard } from '../security/workspace-guard'
import type { RemoteWorkspaceDelegate } from '../ssh/remote-workspace.adapter'
import type { TerminalManagerService } from '../terminal/terminal-manager.service'
import type { SubagentDelegateInput, SubagentDelegateResult } from '../tools/tool.interface'
import type { ToolRegistryService } from '../tools/tool-registry.service'
import { runTrackedStreamCompletion } from './llm-telemetry'

const DEFAULT_SUBAGENT_STEPS = 8
const MAX_SUBAGENT_STEPS = 12
const RESEARCH_ALLOWED_TOOLS = new Set([
  'list_dir',
  'read_file',
  'grep_search',
  'git_inspect',
])
const WORKER_ALLOWED_TOOLS = new Set([
  'list_dir',
  'read_file',
  'grep_search',
  'git_inspect',
  'edit_file',
  'write_file',
])

export interface RunSubagentParams {
  input: SubagentDelegateInput
  parentGuard?: WorkspaceGuard
  remoteWorkspace?: RemoteWorkspaceDelegate
  provider: ILlmProvider
  modelId: string
  abortSignal: AbortSignal
  accountScope?: string
  sessionId?: string
  sessionTitle?: string
  workspaceRoot?: string
  projectName?: string
  parentTurnId?: string
  onCreditsUpdated?: LlmStreamCallbacks['onCreditsUpdated']
  onTelemetryEvent?: (record: TelemetryEventRecord) => void
  onSnapshot?: (snapshot: SubagentExecutionSnapshot) => void
}

function buildSubagentSystemPrompt(params: {
  role: string
  mode: SubagentMode
  workspaceRoot: string
  worktreeBranch?: string
}): string {
  const scopeNote =
    params.mode === 'worker'
      ? `当前运行于独立隔离 Git Worktree（分支 ${params.worktreeBranch || 'HEAD'}，目录 ${params.workspaceRoot}），可直接精准编辑文件，但禁止执行终端命令与嵌套派生子代理。`
      : `当前运行于只读探索模式（目录 ${params.workspaceRoot}），仅可使用只读工具核实源码并输出精炼、带文件路径与行号的调研结论。`

  return [
    `你是 ERJ Code 派生的专项子代理，担任角色「${params.role}」。`,
    scopeNote,
    '输出要求：紧扣委派任务，优先用工具验证事实后再回答；最终回复保持精炼结构化，列出关键文件路径、核实结论与风险点，无需客套。',
  ].join('\n')
}

function sanitizeBranchSlug(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._/-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
  return slug || 'task'
}

/**
 * 受控单层子代理执行内核（硬性限制 depth=1 防递归，支持 research 只读与 worker 独立 Worktree 隔离写入）
 */
export class SubagentRunnerService {
  constructor(
    private readonly toolRegistry: ToolRegistryService,
    private readonly checkpointService: CheckpointService,
    private readonly terminalManager: TerminalManagerService,
    private readonly gitWorktreeService?: GitWorktreeService,
  ) {}

  async runSubagent(params: RunSubagentParams): Promise<SubagentDelegateResult> {
    const subagentId = `sub_${crypto.randomUUID().slice(0, 8)}`
    const role = params.input.role.trim() || (params.input.mode === 'worker' ? '实现子代理' : '代码调研员')
    const task = params.input.task.trim()
    const mode: SubagentMode = params.input.mode === 'worker' ? 'worker' : 'research'
    const maxSteps = Math.min(
      MAX_SUBAGENT_STEPS,
      Math.max(2, Math.floor(params.input.maxSteps ?? DEFAULT_SUBAGENT_STEPS)),
    )

    if (!task) {
      throw new Error('委派子代理的任务说明不能为空')
    }

    const parentRootPath = params.parentGuard?.getRoot()
    const parentRemote = params.remoteWorkspace
    let executionGuard = params.parentGuard
    let activeRemote = params.remoteWorkspace
    if (!executionGuard && !activeRemote) {
      throw new Error('当前子代理未绑定有效工作区')
    }
    let worktreeBranch: string | undefined
    let worktreePath: string | undefined
    let createdBaseBranch: string | undefined

    if (mode === 'worker') {
      const requestedBranch = params.input.worktreeBranch?.trim()
        ? params.input.worktreeBranch.trim()
        : `wt/sub-${sanitizeBranchSlug(role)}-${subagentId.slice(-4)}`
      if (activeRemote) {
        const created = await activeRemote.createWorktree({ branch: requestedBranch })
        const parsed = parseSshWorkspaceUri(created.worktreePath)
        if (!parsed) {
          throw new Error(`远端 Worktree 返回了无效 URI: ${created.worktreePath}`)
        }
        worktreeBranch = created.branch
        worktreePath = created.worktreePath
        createdBaseBranch = created.baseBranch
        activeRemote = activeRemote.forRemotePath(parsed.remotePath)
      } else {
        if (!this.gitWorktreeService || !executionGuard) {
          throw new Error('当前运行时未启用 Git Worktree 服务，拒绝执行隔离写子代理')
        }
        const created = await this.gitWorktreeService.createWorktree({
          repoRoot: executionGuard.getRoot(),
          branch: requestedBranch,
        })
        worktreeBranch = created.branch
        worktreePath = created.worktreePath
        createdBaseBranch = created.baseBranch
        executionGuard = new WorkspaceGuard(created.worktreePath)
      }
    }

    const cleanupOrFinalizeWorktree = async (
      discard: boolean,
    ): Promise<{
      outcome: 'cleaned' | 'committed' | 'kept'
      commitHash?: string
      error?: string
    } | null> => {
      if (mode !== 'worker' || !worktreePath) return null
      try {
        const result = parentRemote
          ? await parentRemote.finalizeWorkerWorktree({
              worktreePath,
              baseBranch: createdBaseBranch,
              role,
              discard,
            })
          : this.gitWorktreeService && parentRootPath
            ? await this.gitWorktreeService.finalizeWorkerWorktree({
                repoRoot: parentRootPath,
                worktreePath,
                baseBranch: createdBaseBranch,
                role,
                discard,
              })
            : null
        if (result?.outcome === 'cleaned') {
          worktreeBranch = undefined
          worktreePath = undefined
          snapshot.worktreeBranch = undefined
          snapshot.worktreePath = undefined
        }
        return result
      } catch (cleanupErr) {
        return {
          outcome: 'kept',
          error: cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr),
        }
      }
    }

    const childSteps: SubagentChildStep[] = []
    const changedFilesSet = new Set<string>()
    let totalPromptTokens = 0
    let totalCompletionTokens = 0

    const snapshot: SubagentExecutionSnapshot = {
      subagentId,
      role,
      task,
      mode,
      status: 'running',
      currentStep: 0,
      maxSteps,
      worktreeBranch,
      worktreePath,
      changedFiles: [],
      childSteps: [],
      usage: null,
    }

    const emitSnapshot = () => {
      snapshot.changedFiles = Array.from(changedFilesSet)
      snapshot.childSteps = childSteps.map((s) => ({ ...s }))
      snapshot.usage =
        totalPromptTokens > 0 || totalCompletionTokens > 0
          ? {
              promptTokens: totalPromptTokens,
              completionTokens: totalCompletionTokens,
              totalTokens: totalPromptTokens + totalCompletionTokens,
            }
          : null
      params.onSnapshot?.({
        ...snapshot,
        changedFiles: [...snapshot.changedFiles],
        childSteps: snapshot.childSteps.map((s) => ({ ...s })),
      })
    }

    emitSnapshot()

    const allowedNames = mode === 'worker' ? WORKER_ALLOWED_TOOLS : RESEARCH_ALLOWED_TOOLS
    const toolDefs = this.toolRegistry
      .getToolDefinitions(mode === 'worker' ? 'agent' : 'ask', { hasSkills: false })
      .filter((def) => allowedNames.has(def.function.name))

    const llmMessages: CodeCompletionMessage[] = [
      {
        role: 'system',
        content: buildSubagentSystemPrompt({
          role,
          mode,
          workspaceRoot: activeRemote?.workspaceUri || executionGuard!.getRoot(),
          worktreeBranch,
        }),
      },
      {
        role: 'user',
        content: task,
      },
    ]

    let finalAnswer = ''
    try {
      for (let step = 1; step <= maxSteps; step += 1) {
        if (params.abortSignal.aborted) {
          await cleanupOrFinalizeWorktree(true)
          snapshot.status = 'stopped'
          emitSnapshot()
          return {
            ok: false,
            summary: `子代理「${role}」已随父任务中止`,
            content: '子代理执行已被中止。',
            snapshot: { ...snapshot },
          }
        }

        snapshot.currentStep = step
        emitSnapshot()

        const stepResult = await runTrackedStreamCompletion({
          provider: params.provider,
          request: {
            model: params.modelId,
            messages: llmMessages,
            tools: toolDefs,
            toolChoice: toolDefs.length > 0 ? 'auto' : undefined,
            clientRequestId: `cg_sub_${subagentId.slice(-8)}_s${step}`,
          },
          callbacks: {
            onCreditsUpdated: params.onCreditsUpdated,
          },
          abortSignal: params.abortSignal,
          telemetry: {
            id: `tel_${subagentId}_s${step}`,
            accountScope: params.accountScope,
            sessionId: params.sessionId || '',
            sessionTitle: params.sessionTitle || `子代理 · ${role}`,
            workspaceRoot:
              params.workspaceRoot ??
              (activeRemote?.workspaceUri || executionGuard?.getRoot() || ''),
            projectName: params.projectName || '未归属项目',
            turnId: params.parentTurnId ? `${params.parentTurnId}:${subagentId}` : subagentId,
            stepIndex: step,
            onTelemetryEvent: params.onTelemetryEvent,
          },
        })

        const stepAnswer = stepResult.answer || ''
        const stepToolCalls = stepResult.toolCalls || []
        if (stepResult.usage) {
          totalPromptTokens += stepResult.usage.promptTokens || 0
          totalCompletionTokens += stepResult.usage.completionTokens || 0
        }

        if (stepAnswer.trim()) {
          finalAnswer = stepAnswer.trim()
        }

        if (stepToolCalls.length === 0) {
          snapshot.status = 'done'
          emitSnapshot()
          break
        }

        llmMessages.push({
          role: 'assistant',
          content: stepAnswer,
          tool_calls: stepToolCalls.map((tc) => ({
            id: tc.id,
            type: 'function',
            function: { name: tc.name, arguments: tc.arguments },
          })),
        })

        for (const call of stepToolCalls) {
          if (params.abortSignal.aborted) {
            snapshot.status = 'stopped'
            emitSnapshot()
            break
          }

          let parsedArgs: Record<string, unknown> = {}
          try {
            parsedArgs = call.arguments ? JSON.parse(call.arguments) : {}
          } catch {
            parsedArgs = { raw: call.arguments }
          }

          const tool = this.toolRegistry.getTool(call.name)
          const childStep: SubagentChildStep = {
            id: call.id,
            name: call.name,
            title: tool?.title || call.name,
            status: 'executing',
          }
          childSteps.push(childStep)
          emitSnapshot()

          if (!tool || !allowedNames.has(call.name)) {
            childStep.status = 'rejected'
            childStep.summary = `子代理 ${mode} 模式不允许调用工具 ${call.name}`
            emitSnapshot()
            llmMessages.push({
              role: 'tool',
              tool_call_id: call.id,
              name: call.name,
              content: childStep.summary,
            })
            continue
          }

          const startedAt = Date.now()
          try {
            const res = activeRemote
              ? (
                  await activeRemote.executeTool({
                    toolName: call.name,
                    args: parsedArgs,
                    turnId: `${subagentId}_s${step}`,
                    parentMode: mode === 'worker' ? 'agent' : 'ask',
                    abortSignal: params.abortSignal,
                  })
                ).result
              : await tool.execute(parsedArgs, {
                  turnId: `${subagentId}_s${step}`,
                  parentMode: mode === 'worker' ? 'agent' : 'ask',
                  workspaceGuard: executionGuard,
                  checkpointService: this.checkpointService,
                  terminalManager: this.terminalManager,
                  abortSignal: params.abortSignal,
                })
            childStep.durationMs = Date.now() - startedAt
            childStep.status = res.ok ? 'success' : 'error'
            childStep.summary = res.summary
            childStep.changedFilePath = res.changedFilePath
            if (res.ok && res.changedFilePath) {
              changedFilesSet.add(res.changedFilePath)
            }
            emitSnapshot()
            llmMessages.push({
              role: 'tool',
              tool_call_id: call.id,
              name: call.name,
              content: res.content,
            })
          } catch (toolErr) {
            childStep.durationMs = Date.now() - startedAt
            childStep.status = 'error'
            childStep.summary = toolErr instanceof Error ? toolErr.message : String(toolErr)
            emitSnapshot()
            llmMessages.push({
              role: 'tool',
              tool_call_id: call.id,
              name: call.name,
              content: `工具执行失败: ${childStep.summary}`,
            })
          }
        }
      }

      const wtFinal =
        snapshot.status === 'stopped'
          ? await cleanupOrFinalizeWorktree(true)
          : await cleanupOrFinalizeWorktree(false)

      if (snapshot.status === 'running') {
        snapshot.status = 'done'
      }
      emitSnapshot()

      const changedList = Array.from(changedFilesSet)
      const summaryParts = [
        `子代理「${role}」完成（${snapshot.currentStep} 步，${childSteps.length} 次工具调用）`,
      ]
      if (worktreeBranch) {
        summaryParts.push(`分支 ${worktreeBranch}`)
      }
      if (wtFinal?.outcome === 'committed' && wtFinal.commitHash) {
        summaryParts.push(`已提交 ${wtFinal.commitHash}`)
      } else if (wtFinal?.outcome === 'cleaned') {
        summaryParts.push('无净改动已清理 Worktree')
      }
      if (changedList.length > 0) {
        summaryParts.push(`改动 ${changedList.length} 文件`)
      }

      const worktreeNote =
        wtFinal?.outcome === 'cleaned'
          ? '隔离 Worktree 无净改动，已自动卸载清理。'
          : worktreeBranch
            ? [
                `隔离分支：${worktreeBranch}`,
                `隔离目录：${worktreePath}`,
                wtFinal?.outcome === 'committed' && wtFinal.commitHash
                  ? `自动快照提交：${wtFinal.commitHash}（可直接回流合并）`
                  : '',
                wtFinal?.error ? `Worktree 收尾异常：${wtFinal.error}` : '',
              ]
                .filter(Boolean)
                .join('\n')
            : ''

      const contentSections = [
        `[子代理「${role}」(${mode === 'worker' ? '隔离写' : '只读探索'}) 返回结果]`,
        worktreeNote,
        changedList.length > 0 ? `改动文件：${changedList.join(', ')}` : '',
        finalAnswer || '子代理已完成工具探索，未输出额外总结文本。',
      ].filter(Boolean)

      return {
        ok: true,
        summary: summaryParts.join(' · '),
        content: contentSections.join('\n\n'),
        snapshot: { ...snapshot },
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err)
      const wtCleanup = await cleanupOrFinalizeWorktree(true)
      const cleanupNote = wtCleanup?.error ? `（Worktree 清理异常: ${wtCleanup.error}）` : ''
      snapshot.status = params.abortSignal.aborted ? 'stopped' : 'error'
      snapshot.error = `${errMsg}${cleanupNote}`
      emitSnapshot()
      return {
        ok: false,
        summary: `子代理「${role}」执行失败：${errMsg}`,
        content: `子代理执行失败: ${errMsg}${cleanupNote}`,
        snapshot: { ...snapshot },
      }
    }
  }
}
