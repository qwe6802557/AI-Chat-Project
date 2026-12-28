import { requireWorkspaceGuard, type ILocalTool } from './tool.interface'

export const runCommandTool: ILocalTool = {
  name: 'run_command',
  title: '执行终端命令',
  readonly: false,
  definition: {
    type: 'function',
    function: {
      name: 'run_command',
      description:
        '在工作区目录下执行 Shell 命令（如运行测试、类型检查、构建脚本或后台启动 dev server）。支持同步执行（默认 60 秒超时）或后台异步/守护运行（传 background: true 或 waitMsBeforeAsync，转后台后可通过 manage_task 查询增量日志、发送交互输入或终止）。',
      parameters: {
        type: 'object',
        properties: {
          command: {
            type: 'string',
            description: '要执行的完整命令字符串',
          },
          cwd: {
            type: 'string',
            description: '可选子工作目录（相对工作区根目录，默认 "."）',
          },
          timeoutSec: {
            type: 'number',
            description: '超时秒数（同步模式默认 60 / 最大 180；非守护后台任务默认 600）',
          },
          background: {
            type: 'boolean',
            description: '是否允许转为后台异步任务（适合 dev server、watch 或耗时超过 60s 的长构建）',
          },
          isDaemon: {
            type: 'boolean',
            description: '后台守护服务标记（如 dev server，设为 true 时无超时并在当前轮结束后继续保活）',
          },
          waitMsBeforeAsync: {
            type: 'number',
            description: '转入后台前的初始等待毫秒数（200-15000，默认 1500；若在等待内结束则直接返回完整结果）',
          },
        },
        required: ['command'],
      },
    },
  },
  async execute(args, ctx) {
    const command = String(args.command || '').trim()
    if (!command) {
      return { ok: false, summary: '命令为空', content: 'command 参数不能为空' }
    }

    const relCwd = typeof args.cwd === 'string' && args.cwd.trim() ? args.cwd.trim() : '.'
    const guard = requireWorkspaceGuard(ctx)
    const { absolutePath: cwd } = guard.resolveSafeDir(relCwd)
    const workspaceRoot = guard.getRoot()
    const sandboxTag =
      ctx.sandboxConfig && ctx.sandboxConfig.mode !== 'off'
        ? ` [${ctx.sandboxConfig.mode === 'docker' ? 'docker' : 'sandbox'}]`
        : ''
    const isDaemon = Boolean(args.isDaemon)
    const wantsBackground =
      Boolean(args.background) || isDaemon || typeof args.waitMsBeforeAsync === 'number'
    const bgManager = ctx.backgroundTaskManager ?? ctx.terminalManager.backgroundTasks

    if (wantsBackground && bgManager) {
      const waitMs =
        typeof args.waitMsBeforeAsync === 'number' ? args.waitMsBeforeAsync : undefined
      const bgTimeoutMs =
        typeof args.timeoutSec === 'number' && Number.isFinite(args.timeoutSec)
          ? Math.min(1800, Math.max(10, Math.trunc(args.timeoutSec))) * 1000
          : undefined
      const bgRes = await bgManager.startTask({
        sessionId: ctx.runtimeSessionId || ctx.sessionId || 'default',
        command,
        cwd,
        workspaceRoot,
        isDaemon,
        waitMsBeforeAsync: waitMs,
        timeoutMs: bgTimeoutMs,
        sandbox: ctx.sandboxConfig,
        abortSignal: ctx.abortSignal,
        onOutput: ctx.onCommandOutput,
      })

      if (bgRes.backgrounded) {
        const modeHint = bgRes.isDaemon ? '后台守护服务' : '后台异步任务'
        return {
          ok: true,
          summary: `${command.slice(0, 42)} · 已转${modeHint}${sandboxTag} (${bgRes.taskId})`,
          content: [
            `命令已转入${modeHint}运行：`,
            `- taskId: ${bgRes.taskId}`,
            `- 状态: running${bgRes.isDaemon ? ' (daemon)' : ''}${sandboxTag}`,
            `- 后续可用 manage_task(action="status", taskId="${bgRes.taskId}", waitMs=2000) 拉取增量日志、send_input 发送交互输入或 kill 终止进程。`,
            '--- 初始输出 ---',
            bgRes.output || '(暂无初始输出)',
          ].join('\n'),
          backgroundTaskId: bgRes.taskId,
          backgroundTaskRunning: true,
        }
      }

      const ok = bgRes.exitCode === 0 && !bgRes.timedOut
      const statusLabel = bgRes.timedOut
        ? '超时终止'
        : ok
          ? `退出码 0 (${bgRes.durationMs}ms)`
          : `退出码 ${bgRes.exitCode ?? 1} (${bgRes.durationMs}ms)`
      return {
        ok,
        summary: `${command.slice(0, 48)} · ${statusLabel}${sandboxTag}`,
        content: `命令: ${command}\n状态: ${statusLabel}${sandboxTag}\n--- 输出 ---\n${bgRes.output || '(无输出)'}`,
        backgroundTaskId: bgRes.taskId,
        backgroundTaskRunning: false,
      }
    }

    const timeoutSec = Math.min(180, Math.max(5, Number(args.timeoutSec ?? 60)))

    const result = await ctx.terminalManager.execCommandOnce({
      command,
      cwd,
      workspaceRoot,
      timeoutMs: timeoutSec * 1000,
      sandbox: ctx.sandboxConfig,
      abortSignal: ctx.abortSignal,
      onOutput: (chunk) => ctx.onCommandOutput?.(chunk),
    })

    const ok = result.exitCode === 0 && !result.timedOut
    const statusLabel = result.timedOut
      ? '超时终止'
      : ok
        ? `退出码 0 (${result.durationMs}ms)`
        : `退出码 ${result.exitCode} (${result.durationMs}ms)`

    return {
      ok,
      summary: `${command.slice(0, 48)} · ${statusLabel}${sandboxTag}`,
      content: `命令: ${command}\n状态: ${statusLabel}${sandboxTag}\n--- 输出 ---\n${result.output || '(无输出)'}`,
    }
  },
}
