import { execFile, spawn } from 'node:child_process'
import crypto from 'node:crypto'
import type {
  HookDefinition,
  HookDryRunInput,
  HookEventType,
  HookExecutionLogEntry,
} from '../../ipc/protocol'
import { matchAnyGlob, normalizePosixPath } from '../rules/glob-matcher'
import type { HookStoreService } from './hook-store.service'

const MAX_LOG_ENTRIES = 300
const MAX_OUTPUT_CHARS = 8_000
const DEFAULT_TIMEOUT_MS = 15_000

/** 敏感凭证脱敏匹配模式（避免 Hook stdout/stderr 意外泄露本地 Token/Key） */
const SECRET_PATTERNS: Array<{ re: RegExp; replace: string }> = [
  { re: /(Bearer\s+)[A-Za-z0-9._-]{12,}/gi, replace: '$1***REDACTED***' },
  { re: /\b(sk-[A-Za-z0-9_-]{12,})\b/g, replace: 'sk-***REDACTED***' },
  { re: /\b(gh[pousr]_[A-Za-z0-9]{16,})\b/g, replace: 'gh_***REDACTED***' },
  {
    re: /((?:api[_-]?key|token|secret|password)\s*[=:]\s*["']?)[^\s"';,]{8,}/gi,
    replace: '$1***REDACTED***',
  },
]

function redactText(raw: string): string {
  let out = raw
  for (const rule of SECRET_PATTERNS) {
    out = out.replace(rule.re, rule.replace)
  }
  if (out.length > MAX_OUTPUT_CHARS) {
    return `${out.slice(0, MAX_OUTPUT_CHARS)}\n... [输出已截断至 ${MAX_OUTPUT_CHARS} 字符]`
  }
  return out
}

function matchesToolName(toolName: string | undefined, matcher?: string): boolean {
  const cleanMatcher = matcher?.trim()
  if (!cleanMatcher || cleanMatcher === '*') return true
  if (!toolName) return false
  try {
    const regex = new RegExp(`^(?:${cleanMatcher})$`, 'i')
    return regex.test(toolName)
  } catch {
    return cleanMatcher
      .split('|')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .includes(toolName.toLowerCase())
  }
}

function matchesPathGlob(targetPath: string | undefined, pathGlob?: string): boolean {
  const cleanGlob = pathGlob?.trim()
  if (!cleanGlob) return true
  if (!targetPath) return false
  const patterns = cleanGlob
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
  return matchAnyGlob(targetPath, patterns)
}

interface ParsedHookJsonOutput {
  decision?: 'allow' | 'block'
  reason?: string
  feedback?: string
  additionalContext?: string
}

function tryParseHookJson(stdout: string): ParsedHookJsonOutput | null {
  const trimmed = stdout.trim()
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object') return null
    const decision =
      parsed.decision === 'block' || parsed.decision === 'allow'
        ? parsed.decision
        : undefined
    return {
      decision,
      reason: typeof parsed.reason === 'string' ? parsed.reason.trim() : undefined,
      feedback: typeof parsed.feedback === 'string' ? parsed.feedback.trim() : undefined,
      additionalContext:
        typeof parsed.additionalContext === 'string'
          ? parsed.additionalContext.trim()
          : undefined,
    }
  } catch {
    return null
  }
}

function killProcessTree(pid: number | undefined): Promise<void> {
  if (!pid) return Promise.resolve()
  if (process.platform === 'win32') {
    return new Promise((resolve) => {
      const done = () => resolve()
      const guard = setTimeout(done, 1200)
      execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => {
        clearTimeout(guard)
        done()
      })
    })
  }
  try {
    process.kill(pid, 'SIGTERM')
  } catch {
    // 忽略已退出进程
  }
  return Promise.resolve()
}

export interface HookRunContext {
  event: HookEventType
  sessionId?: string
  workspaceRoot?: string
  hasWorkspace: boolean
  toolName?: string
  targetPath?: string
  toolArgs?: Record<string, unknown>
  toolResult?: {
    ok: boolean
    summary: string
    changedFilePath?: string
  }
  abortSignal?: AbortSignal
}

export interface HookSingleExecutionOutcome {
  hook: HookDefinition
  log: HookExecutionLogEntry
  blocked: boolean
  reason?: string
  feedback?: string
  additionalContext?: string
}

export interface HookBatchOutcome {
  blocked: boolean
  blockedBy?: HookSingleExecutionOutcome
  outcomes: HookSingleExecutionOutcome[]
  feedbackMessages: string[]
  additionalContexts: string[]
}

/**
 * 工具生命周期 Hooks 执行器（支持超时熔断、stdin JSON 协议、退出码 2 确定性阻断与脱敏日志流）
 */
export class HookRunnerService {
  private readonly logs: HookExecutionLogEntry[] = []

  constructor(
    private readonly hookStore: HookStoreService,
    private readonly onLogsAppended?: (entries: HookExecutionLogEntry[]) => void,
  ) {}

  listLogs(limit = MAX_LOG_ENTRIES): HookExecutionLogEntry[] {
    const safeLimit = Math.max(1, Math.min(MAX_LOG_ENTRIES, limit))
    return this.logs.slice(-safeLimit)
  }

  clearLogs(): void {
    this.logs.length = 0
  }

  /**
   * 归档并推送外部（如 SSH 远端代理）返回的脱敏 Hook 执行轨迹
   */
  recordExternalLogs(entries: HookExecutionLogEntry[]): void {
    this.appendLogs(entries)
  }

  private appendLogs(entries: HookExecutionLogEntry[]): void {
    if (entries.length === 0) return
    this.logs.push(...entries)
    if (this.logs.length > MAX_LOG_ENTRIES) {
      this.logs.splice(0, this.logs.length - MAX_LOG_ENTRIES)
    }
    this.onLogsAppended?.(entries)
  }

  /**
   * 执行调用方已显式校验信任的 Hook 列表（供 SSH 远端代理执行本机已批准的工作区 Hooks）
   */
  async runExplicitHooks(
    hooks: HookDefinition[],
    ctx: HookRunContext,
  ): Promise<HookBatchOutcome> {
    const candidates = hooks.filter((hook) => {
      if (!hook.enabled || hook.event !== ctx.event) return false
      if (ctx.event === 'PreToolUse' || ctx.event === 'PostToolUse') {
        if (!matchesToolName(ctx.toolName, hook.toolMatcher)) return false
        if (!matchesPathGlob(ctx.targetPath, hook.pathGlob)) return false
      }
      return true
    })
    return this.executeCandidateHooks(candidates, ctx)
  }

  /**
   * 试运行调用方显式传入的单条 Hook（供 SSH 远端代理使用）
   */
  async dryRunExplicitHook(
    hook: HookDefinition,
    input: HookDryRunInput,
    workspaceRoot: string,
  ): Promise<HookExecutionLogEntry> {
    const outcome = await this.executeSingleHook(hook, {
      event: hook.event,
      sessionId: 'dry-run',
      workspaceRoot: workspaceRoot || undefined,
      hasWorkspace: Boolean(workspaceRoot),
      toolName:
        input.toolName ||
        (hook.event === 'PreToolUse' || hook.event === 'PostToolUse' ? 'edit_file' : undefined),
      targetPath: input.targetPath ? normalizePosixPath(input.targetPath) : undefined,
      toolArgs: input.sampleArgs || (input.targetPath ? { path: input.targetPath } : {}),
    })
    this.appendLogs([outcome.log])
    return outcome.log
  }

  private async executeCandidateHooks(
    candidates: HookDefinition[],
    ctx: HookRunContext,
  ): Promise<HookBatchOutcome> {
    const outcomes: HookSingleExecutionOutcome[] = []
    const feedbackMessages: string[] = []
    const additionalContexts: string[] = []
    let blockedBy: HookSingleExecutionOutcome | undefined

    for (const hook of candidates) {
      if (ctx.abortSignal?.aborted) break
      const outcome = await this.executeSingleHook(hook, ctx)
      outcomes.push(outcome)
      this.appendLogs([outcome.log])

      if (outcome.feedback) {
        feedbackMessages.push(`[Hook:${hook.name}] ${outcome.feedback}`)
      }
      if (outcome.additionalContext) {
        additionalContexts.push(`[Hook:${hook.name}]\n${outcome.additionalContext}`)
      }
      if (outcome.blocked && ctx.event === 'PreToolUse') {
        blockedBy = outcome
        break
      }
    }

    return {
      blocked: Boolean(blockedBy),
      blockedBy,
      outcomes,
      feedbackMessages,
      additionalContexts,
    }
  }

  /**
   * 顺序执行命中当前生命周期事件的全部可信 Hook；PreToolUse 任一阻断立即短路返回
   */
  async runLifecycleEvent(ctx: HookRunContext): Promise<HookBatchOutcome> {
    const candidates = this.hookStore
      .getExecutableHooks(ctx.hasWorkspace)
      .filter((hook) => {
        if (hook.event !== ctx.event) return false
        if (ctx.event === 'PreToolUse' || ctx.event === 'PostToolUse') {
          if (!matchesToolName(ctx.toolName, hook.toolMatcher)) return false
          if (!matchesPathGlob(ctx.targetPath, hook.pathGlob)) return false
        }
        return true
      })

    return this.executeCandidateHooks(candidates, ctx)
  }

  /**
   * 面板手动试运行（Dry-run）指定 Hook，即使该 Hook 尚未启用或处于工作区待审核态也可单独测试输出
   */
  async dryRunHook(
    input: HookDryRunInput,
    workspaceRoot: string,
  ): Promise<HookExecutionLogEntry> {
    const hook = this.hookStore.findHookById(input.hookId)
    if (!hook) {
      throw new Error(`未找到指定 Hook: ${input.hookId}`)
    }
    const outcome = await this.executeSingleHook(hook, {
      event: hook.event,
      sessionId: 'dry-run',
      workspaceRoot: workspaceRoot || undefined,
      hasWorkspace: Boolean(workspaceRoot),
      toolName: input.toolName || (hook.event === 'PreToolUse' || hook.event === 'PostToolUse' ? 'edit_file' : undefined),
      targetPath: input.targetPath ? normalizePosixPath(input.targetPath) : undefined,
      toolArgs: input.sampleArgs || (input.targetPath ? { path: input.targetPath } : {}),
    })
    this.appendLogs([outcome.log])
    return outcome.log
  }

  private async executeSingleHook(
    hook: HookDefinition,
    ctx: HookRunContext,
  ): Promise<HookSingleExecutionOutcome> {
    const startedAt = Date.now()
    const timeoutMs = hook.timeoutMs || DEFAULT_TIMEOUT_MS
    const cwd = ctx.workspaceRoot?.trim() || process.cwd()
    const cleanTargetPath = ctx.targetPath ? normalizePosixPath(ctx.targetPath) : ''

    const stdinPayload = JSON.stringify({
      event: ctx.event,
      hookId: hook.id,
      hookName: hook.name,
      sessionId: ctx.sessionId || '',
      workspaceRoot: ctx.workspaceRoot || '',
      toolName: ctx.toolName || '',
      targetPath: cleanTargetPath,
      toolArgs: ctx.toolArgs || {},
      toolResult: ctx.toolResult,
    })

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      ERJ_HOOK_EVENT: ctx.event,
      ERJ_HOOK_NAME: hook.name,
      ERJ_WORKSPACE_ROOT: ctx.workspaceRoot || '',
      ERJ_TOOL_NAME: ctx.toolName || '',
      ERJ_TARGET_PATH: cleanTargetPath,
    }

    const execResult = await new Promise<{
      exitCode: number | null
      stdout: string
      stderr: string
      timedOut: boolean
      spawnError?: string
    }>((resolve) => {
      let stdout = ''
      let stderr = ''
      let timedOut = false
      let settled = false

      const child = spawn(hook.command, {
        cwd,
        env,
        shell: true,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      })

      const finish = (payload: {
        exitCode: number | null
        timedOut: boolean
        spawnError?: string
      }) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        ctx.abortSignal?.removeEventListener('abort', onAbort)
        resolve({
          exitCode: payload.exitCode,
          stdout,
          stderr,
          timedOut: payload.timedOut,
          spawnError: payload.spawnError,
        })
      }

      const onAbort = () => {
        void killProcessTree(child.pid).finally(() => {
          finish({ exitCode: -1, timedOut: false, spawnError: '任务已中止' })
        })
      }
      ctx.abortSignal?.addEventListener('abort', onAbort, { once: true })

      const timer = setTimeout(() => {
        timedOut = true
        void killProcessTree(child.pid).finally(() => {
          finish({ exitCode: -1, timedOut: true })
        })
      }, timeoutMs)

      child.stdout?.on('data', (chunk: Buffer) => {
        if (stdout.length < MAX_OUTPUT_CHARS * 2) {
          stdout += chunk.toString('utf8')
        }
      })
      child.stderr?.on('data', (chunk: Buffer) => {
        if (stderr.length < MAX_OUTPUT_CHARS * 2) {
          stderr += chunk.toString('utf8')
        }
      })
      child.on('error', (err) => {
        finish({ exitCode: -1, timedOut: false, spawnError: err.message })
      })
      child.on('close', (code) => {
        finish({ exitCode: code, timedOut })
      })

      try {
        child.stdin?.write(stdinPayload, 'utf8')
        child.stdin?.end()
      } catch {
        // 忽略命令提前退出导致的 EPIPE
      }
    })

    const durationMs = Date.now() - startedAt
    const safeStdout = redactText(execResult.stdout.trim())
    const safeStderr = redactText(execResult.stderr.trim())
    const parsedJson = tryParseHookJson(safeStdout)

    let status: HookExecutionLogEntry['status'] = 'passed'
    let blocked = false
    let reason: string | undefined
    let feedback: string | undefined
    let additionalContext: string | undefined

    if (execResult.timedOut) {
      status = 'timeout'
      reason = `Hook "${hook.name}" 执行超过 ${Math.round(timeoutMs / 1000)}s 已超时终止`
      blocked = hook.failOpen === false && ctx.event === 'PreToolUse'
    } else if (execResult.spawnError) {
      status = 'error'
      reason = `Hook "${hook.name}" 启动失败: ${execResult.spawnError}`
      blocked = hook.failOpen === false && ctx.event === 'PreToolUse'
    } else if (execResult.exitCode === 2) {
      status = 'blocked'
      reason =
        parsedJson?.reason ||
        safeStderr ||
        safeStdout ||
        `Hook "${hook.name}" 返回退出码 2，已阻断本次操作`
      blocked = ctx.event === 'PreToolUse'
      if (ctx.event === 'PostToolUse') {
        feedback = reason
      }
    } else if (execResult.exitCode === 0) {
      if (parsedJson?.decision === 'block') {
        status = 'blocked'
        reason =
          parsedJson.reason ||
          safeStderr ||
          `Hook "${hook.name}" 返回 decision=block，已阻断本次操作`
        blocked = ctx.event === 'PreToolUse'
        if (ctx.event === 'PostToolUse') {
          feedback = reason
        }
      } else {
        status = 'passed'
        additionalContext = parsedJson?.additionalContext
        feedback =
          parsedJson?.feedback ||
          (ctx.event === 'PostToolUse' && !parsedJson && safeStdout ? safeStdout : undefined)
        if (ctx.event === 'SessionStart' && !parsedJson && safeStdout) {
          additionalContext = safeStdout
        }
      }
    } else {
      status = 'error'
      reason =
        safeStderr ||
        safeStdout ||
        `Hook "${hook.name}" 异常退出（退出码 ${execResult.exitCode ?? 'unknown'}）`
      blocked = hook.failOpen === false && ctx.event === 'PreToolUse'
      if (ctx.event === 'PostToolUse' && !blocked) {
        feedback = reason
      }
    }

    const log: HookExecutionLogEntry = {
      id: `hklog_${crypto.randomUUID().slice(0, 10)}`,
      timestamp: Date.now(),
      event: ctx.event,
      hookId: hook.id,
      hookName: hook.name,
      scope: hook.scope,
      sessionId: ctx.sessionId,
      toolName: ctx.toolName,
      targetPath: cleanTargetPath || undefined,
      status,
      exitCode: execResult.exitCode ?? undefined,
      durationMs,
      stdout: safeStdout || undefined,
      stderr: safeStderr || undefined,
      reason,
    }

    return {
      hook,
      log,
      blocked,
      reason,
      feedback,
      additionalContext,
    }
  }
}
