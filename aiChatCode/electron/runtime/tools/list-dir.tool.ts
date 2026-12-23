import fg from 'fast-glob'
import { createNestedGitignoreMatcher } from '../workspace-fs.helpers'
import { requireWorkspaceGuard, type ILocalTool } from './tool.interface'

const MAX_LIST_ENTRIES = 200
const DEFAULT_IGNORES = [
  '**/.git/**',
  '**/node_modules/**',
  '**/dist/**',
  '**/dist-electron/**',
  '**/release/**',
  '**/coverage/**',
]

export const listDirTool: ILocalTool = {
  name: 'list_dir',
  title: '浏览工作区目录',
  readonly: true,
  definition: {
    type: 'function',
    function: {
      name: 'list_dir',
      description:
        '列出工作区内指定目录的文件结构，或使用 glob 模式查找文件路径（自动遵循 .gitignore 并跳过 node_modules/.git）。',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: '相对工作区的目标目录路径，默认为根目录 "."',
          },
          pattern: {
            type: 'string',
            description: '可选 glob 匹配模式（如 "**/*.ts" 或 "src/**/*.vue"）',
          },
          maxDepth: {
            type: 'number',
            description: '目录遍历最大深度（默认 3，最大 6）',
          },
        },
      },
    },
  },
  async execute(args, ctx) {
    const relTarget = typeof args.path === 'string' && args.path.trim() ? args.path.trim() : '.'
    const guard = requireWorkspaceGuard(ctx)
    const { absolutePath, relativePath } = guard.resolveSafeDir(relTarget)
    const pattern =
      typeof args.pattern === 'string' && args.pattern.trim()
        ? args.pattern.trim()
        : '**/*'
    const maxDepth = Math.min(6, Math.max(1, Number(args.maxDepth ?? 3)))

    const gitignore = await createNestedGitignoreMatcher(
      guard.getRoot(),
      absolutePath,
      maxDepth,
    )

    const entries = await fg(pattern, {
      cwd: absolutePath,
      deep: maxDepth,
      onlyFiles: false,
      markDirectories: true,
      dot: false,
      ignore: DEFAULT_IGNORES,
    })

    const filtered = entries
      .filter((entry) => {
        const isDir = entry.endsWith('/')
        const clean = isDir ? entry.slice(0, -1) : entry
        if (!clean) return true
        const workspaceRel =
          relativePath === '.' ? clean : `${relativePath}/${clean}`
        return (
          !guard.isBlockedPath(workspaceRel) &&
          !gitignore.isIgnored(workspaceRel, isDir)
        )
      })
      .sort((a, b) => a.localeCompare(b))

    const truncated = filtered.length > MAX_LIST_ENTRIES
    const visible = filtered.slice(0, MAX_LIST_ENTRIES)
    const header = `目录 ${relativePath}（共 ${filtered.length} 项${truncated ? `，仅展示前 ${MAX_LIST_ENTRIES} 项` : ''}）：`

    return {
      ok: true,
      summary: `${relativePath} · ${filtered.length} 项`,
      content: `${header}\n${visible.join('\n') || '(空目录)'}`,
    }
  },
}
