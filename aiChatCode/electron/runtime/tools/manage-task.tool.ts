import type { ILocalTool } from './tool.interface'

/**
 * 后台异步与守护任务生命周期管理工具：支持列表查询、增量日志拉取、标准输入交互与进程树强杀
 */
export const manageTaskTool: ILocalTool = {
  name: 'manage_task',
  title: '管理后台进程任务',
  readonly: false,
  definition: {
    type: 'function',
    function: {
      name: 'manage_task',
      description:
        '管理由 run_command 转入后台的异步长任务或守护服务：list 列出当前会话任务；status 读取最新状态与增量输出日志（可选 waitMs 短等待新日志）；send_input 向交互式进程写入标准输入；kill 终止进程树。',
      parameters: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['list', 'status', 'send_input', 'kill'],
            description: '管理动作类型',
          },
          taskId: {
            type: 'string',
            description: '目标后台任务 ID（status / send_input / kill 必填）',
          },
          input: {
            type: 'string',
            description: '写入标准输入的文本内容（send_input 必填，如需回车请包含 \\n）',
          },
          waitMs: {
            type: 'number',
            description: 'status 动作可选等待新输出毫秒数（0-15000，默认 0）',
          },
          includeFullTail: {
            type: 'boolean',
            description: 'status 动作是否返回最近完整尾部日志而非仅返回上次未读增量（默认 false）',
          },
        },
        required: ['action'],
      },
    },
  },
  async execute(args, ctx) {
    const manager = ctx.backgroundTaskManager
    if (!manager) {
      return {
        ok: false,
        summary: '后台任务管理器未就绪',
        content: '当前运行环境未挂载后台任务管理器。',
      }
    }

    const action = String(args.action || '').trim()
    const taskId = typeof args.taskId === 'string' ? args.taskId.trim() : ''

    if (action === 'list') {
      const list = manager.listTasks(ctx.runtimeSessionId || ctx.sessionId)
      if (list.length === 0) {
        return {
          ok: true,
          summary: '当前无后台任务',
          content: '当前会话暂无活跃或历史后台任务。',
        }
      }
      const lines = list.map(
        (t) =>
          `- ${t.taskId} [${t.status}${t.isDaemon ? ' · daemon' : ''}] pid=${t.pid} exit=${t.exitCode ?? '-'} (${t.durationMs}ms, 未读=${t.unreadChars}字符): ${t.command}`,
      )
      return {
        ok: true,
        summary: `共 ${list.length} 个后台任务`,
        content: `当前会话后台任务列表：\n${lines.join('\n')}`,
      }
    }

    if (!taskId) {
      return {
        ok: false,
        summary: '缺少 taskId',
        content: `动作 ${action} 需要提供有效的 taskId（可先调用 manage_task(action="list") 查看）。`,
      }
    }

    if (action === 'status') {
      const res = await manager.getTaskStatus(taskId, {
        waitMs: typeof args.waitMs === 'number' ? args.waitMs : 0,
        includeFullTail: Boolean(args.includeFullTail),
      })
      if (!res) {
        return {
          ok: false,
          summary: `未找到任务 ${taskId}`,
          content: `未找到后台任务 ${taskId}，可能已清理或 ID 错误。`,
        }
      }
      const { snapshot, outputDelta } = res
      const meta = `任务 ${snapshot.taskId} | 状态: ${snapshot.status}${snapshot.isDaemon ? ' (daemon)' : ''} | 退出码: ${snapshot.exitCode ?? '-'} | 耗时: ${snapshot.durationMs}ms | 命令: ${snapshot.command}`
      return {
        ok: snapshot.status === 'running' || snapshot.exitCode === 0,
        summary: `${snapshot.taskId} · ${snapshot.status}`,
        content: `${meta}\n--- ${args.includeFullTail ? '尾部日志' : '增量输出'} ---\n${outputDelta || '(本次无新增输出)'}`,
        backgroundTaskId: snapshot.taskId,
        backgroundTaskRunning: snapshot.status === 'running',
      }
    }

    if (action === 'send_input') {
      const input = typeof args.input === 'string' ? args.input : ''
      if (!input) {
        return {
          ok: false,
          summary: 'input 不能为空',
          content: 'send_input 需要非空的 input 字符串（例如 "y\\n"）。',
        }
      }
      const sent = manager.sendInput(taskId, input)
      if (!sent.ok) {
        return {
          ok: false,
          summary: `输入写入失败 ${taskId}`,
          content: sent.error || '写入标准输入失败',
        }
      }
      return {
        ok: true,
        summary: `已向 ${taskId} 写入输入`,
        content: `已向后台任务 ${taskId} 写入 ${input.length} 字符标准输入，可随后调用 manage_task(action="status", taskId="${taskId}", waitMs=2000) 查看响应输出。`,
        backgroundTaskId: taskId,
        backgroundTaskRunning: true,
      }
    }

    if (action === 'kill') {
      const res = manager.killTask(taskId)
      if (!res.killed) {
        return {
          ok: false,
          summary: `未找到任务 ${taskId}`,
          content: `未找到后台任务 ${taskId}，无法终止。`,
        }
      }
      return {
        ok: true,
        summary: `已终止后台任务 ${taskId}`,
        content: `已终止后台任务 ${taskId} 及其子进程树（命令: ${res.snapshot?.command || ''}）。`,
        backgroundTaskId: taskId,
        backgroundTaskRunning: false,
      }
    }

    return {
      ok: false,
      summary: `不支持的 action: ${action}`,
      content: `未知 action "${action}"，仅支持 list / status / send_input / kill。`,
    }
  },
}
