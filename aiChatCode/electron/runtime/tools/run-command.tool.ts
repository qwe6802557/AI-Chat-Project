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
        '在工作区目录下执行 Shell 命令（如运行单元测试、类型检查、构建脚本等）。命令执行需通过本地权限策略审批，默认 60 秒超时且输出截断在 24 KB 以内。',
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
            description: '超时秒数（默认 60，最大 180）',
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
    const { absolutePath: cwd } = requireWorkspaceGuard(ctx).resolveSafeDir(relCwd)
    const timeoutSec = Math.min(180, Math.max(5, Number(args.timeoutSec ?? 60)))

    const result = await ctx.terminalManager.execCommandOnce({
      command,
      cwd,
      timeoutMs: timeoutSec * 1000,
      abortSignal: ctx.abortSignal,
      onOutput: ctx.onCommandOutput,
    })

    const ok = result.exitCode === 0 && !result.timedOut
    const statusLabel = result.timedOut
      ? '超时终止'
      : ok
        ? `退出码 0 (${result.durationMs}ms)`
        : `退出码 ${result.exitCode} (${result.durationMs}ms)`

    return {
      ok,
      summary: `${command.slice(0, 48)} · ${statusLabel}`,
      content: `命令: ${command}\n状态: ${statusLabel}\n--- 输出 ---\n${result.output || '(无输出)'}`,
    }
  },
}
