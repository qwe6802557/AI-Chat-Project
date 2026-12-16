import { execFile } from 'node:child_process'
import { requireWorkspaceGuard, type ILocalTool } from './tool.interface'

const MAX_GIT_OUTPUT = 20 * 1024

function runGitSafe(args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      { cwd, maxBuffer: 2 * 1024 * 1024, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error(String(stderr || err.message).trim()))
          return
        }
        resolve(String(stdout || ''))
      },
    )
  })
}

export const gitInspectTool: ILocalTool = {
  name: 'git_inspect',
  title: '查看 Git 状态与差异',
  readonly: true,
  definition: {
    type: 'function',
    function: {
      name: 'git_inspect',
      description:
        '只读查询工作区 Git 状态、分支、近期提交或指定文件 Diff（无 Shell 注入风险）。',
      parameters: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['status', 'diff', 'log'],
            description: '查询动作：status（状态与分支）、diff（工作区差异）、log（最近 10 条提交）',
          },
          path: {
            type: 'string',
            description: '当 action=diff 时可选限定相对文件路径',
          },
        },
        required: ['action'],
      },
    },
  },
  async execute(args, ctx) {
    const action = String(args.action || 'status')
    const guard = requireWorkspaceGuard(ctx)
    const root = guard.getRoot()

    let gitArgs: string[]
    if (action === 'diff') {
      if (typeof args.path === 'string' && args.path.trim()) {
        const { relativePath } = guard.resolveSafePath(args.path.trim(), {
          allowSensitive: true,
        })
        gitArgs = ['diff', '--', relativePath]
      } else {
        gitArgs = ['diff', '--stat']
      }
    } else if (action === 'log') {
      gitArgs = ['log', '-n', '10', '--oneline']
    } else {
      gitArgs = ['status', '--porcelain', '-b']
    }

    try {
      let stdout = await runGitSafe(gitArgs, root)
      if (Buffer.byteLength(stdout, 'utf8') > MAX_GIT_OUTPUT) {
        stdout = `${Buffer.from(stdout, 'utf8').subarray(0, MAX_GIT_OUTPUT).toString('utf8')}\n... [Git 输出超 20 KB 已截断]`
      }
      return {
        ok: true,
        summary: `git ${action}`,
        content: stdout.trim() || '(无变更或输出为空)',
      }
    } catch (err) {
      return {
        ok: false,
        summary: `git ${action} 失败`,
        content: `Git 查询失败: ${(err as Error).message}`,
      }
    }
  },
}
