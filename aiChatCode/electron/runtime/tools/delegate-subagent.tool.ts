import type { SubagentMode } from '../../ipc/protocol'
import type { ILocalTool } from './tool.interface'

/**
 * 委派子代理内置工具（支持只读探索与独立 Worktree 隔离写入，硬性禁止嵌套递归）
 */
export const delegateSubagentTool: ILocalTool = {
  name: 'delegate_subagent',
  title: '委派子代理',
  readonly: true,
  source: 'subagent',
  definition: {
    type: 'function',
    function: {
      name: 'delegate_subagent',
      description:
        '派生受控子代理执行独立子任务（避免污染主上下文）。mode="research" 仅使用只读检索工具调研代码库并返回精炼结论；mode="worker" 会创建独立 Git Worktree 隔离分支执行代码修改（仅 Agent 模式可用）。同一轮可并行发起多个委派（最多 3 个并发）。',
      parameters: {
        type: 'object',
        properties: {
          role: {
            type: 'string',
            description: '简短职责角色名，例如「路由代码调研员」「认证模块审计员」「单测实现子代理」',
          },
          task: {
            type: 'string',
            description: '明确、自包含的任务说明与期望返回的结论格式',
          },
          mode: {
            type: 'string',
            enum: ['research', 'worker'],
            description: '子代理模式：research（只读探索，默认）或 worker（独立 Worktree 隔离写入）',
          },
          maxSteps: {
            type: 'number',
            description: '最大步数上限（2-12，默认 8）',
          },
          worktreeBranch: {
            type: 'string',
            description: '仅 worker 模式可选：自定义隔离分支名（留空自动生成）',
          },
        },
        required: ['role', 'task'],
      },
    },
  },
  async execute(args, ctx) {
    if (!ctx.delegateSubagent) {
      return {
        ok: false,
        summary: '当前上下文不支持派生子代理（禁止嵌套递归）',
        content: '子代理内部禁止再次调用 delegate_subagent。',
      }
    }

    const role = typeof args.role === 'string' ? args.role.trim() : ''
    const task = typeof args.task === 'string' ? args.task.trim() : ''
    const rawMode = args.mode === 'worker' ? 'worker' : 'research'
    const mode: SubagentMode = rawMode
    const maxSteps = typeof args.maxSteps === 'number' ? args.maxSteps : undefined
    const worktreeBranch =
      typeof args.worktreeBranch === 'string' ? args.worktreeBranch.trim() : undefined

    if (!task) {
      return {
        ok: false,
        summary: '委派任务说明不能为空',
        content: '请提供清晰的 task 参数说明子代理要完成的目标。',
      }
    }

    if (mode === 'worker' && ctx.parentMode !== 'agent') {
      return {
        ok: false,
        summary: '当前处于只读模式，禁止派生隔离写子代理',
        content: '当前会话非 Agent 写入模式，仅允许使用 mode="research" 只读子代理。',
      }
    }

    const res = await ctx.delegateSubagent({
      role: role || (mode === 'worker' ? '隔离实现子代理' : '代码调研子代理'),
      task,
      mode,
      maxSteps,
      worktreeBranch,
    })

    return {
      ok: res.ok,
      summary: res.summary,
      content: res.content,
      subagent: res.snapshot,
    }
  },
}
