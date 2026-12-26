import fs from 'node:fs/promises'
import path from 'node:path'
import fg from 'fast-glob'
import type { WorkspaceGuard } from '../security/workspace-guard'
import { resolveRipgrepBinary, runRipgrep } from './ripgrep.helper'
import { requireWorkspaceGuard, type ILocalTool } from './tool.interface'

const MAX_GREP_MATCHES = 80
const MAX_GREP_BYTES = 24 * 1024
/** 单条命中行最大字符护栏，避免压缩包或 minified 文件单行污染检索输出 */
const MAX_GREP_LINE_CHARS = 360

function resolveRipgrepLineWorkspacePath(
  line: string,
  baseRelativeDir: string,
): string | null {
  const match = /^(.+?):\d+:/.exec(line)
  if (!match?.[1]) return null
  const rel = match[1].replace(/\\/g, '/').replace(/^(\.\/)+/, '')
  if (!rel) return null
  if (baseRelativeDir && baseRelativeDir !== '.') {
    const base = baseRelativeDir.replace(/\\/g, '/').replace(/\/+$/, '')
    return `${base}/${rel}`
  }
  return rel
}

async function fallbackNodeGrep(
  searchTarget: string,
  guard: WorkspaceGuard,
  pattern: string,
  isRegex: boolean,
  caseSensitive: boolean,
  fileGlob?: string,
  isSingleFile = false,
): Promise<string[]> {
  const filePaths = isSingleFile
    ? [searchTarget]
    : (
        await fg(fileGlob || '**/*', {
          cwd: searchTarget,
          onlyFiles: true,
          ignore: [
            '**/.git/**',
            '**/.ssh/**',
            '**/node_modules/**',
            '**/dist/**',
            '**/dist-electron/**',
          ],
        })
      ).map((rel) => path.join(searchTarget, rel))

  const flags = caseSensitive ? 'g' : 'gi'
  const regex = isRegex
    ? new RegExp(pattern, flags)
    : new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags)

  const hits: string[] = []
  for (const abs of filePaths) {
    if (hits.length >= MAX_GREP_MATCHES) break
    const displayRel = path
      .relative(guard.getRoot(), abs)
      .split(path.sep)
      .join('/')
    // 目录扫描在读取磁盘前跳过受保护与敏感文件，防止通配符泄露凭据
    if (!isSingleFile && guard.isBlockedOrSensitivePath(displayRel)) {
      continue
    }
    try {
      const content = await fs.readFile(abs, 'utf8')
      if (content.includes('\0')) continue
      const lines = content.split(/\r?\n/)
      for (let i = 0; i < lines.length; i += 1) {
        regex.lastIndex = 0
        if (regex.test(lines[i] ?? '')) {
          hits.push(`${displayRel}:${i + 1}:${(lines[i] ?? '').slice(0, 240)}`)
          if (hits.length >= MAX_GREP_MATCHES) break
        }
      }
    } catch {
      // 跳过不可读文件
    }
  }
  return hits
}

export const grepSearchTool: ILocalTool = {
  name: 'grep_search',
  title: '全局代码检索',
  readonly: true,
  definition: {
    type: 'function',
    function: {
      name: 'grep_search',
      description:
        '使用 ripgrep 在工作区内毫秒级检索文本或正则匹配，返回文件路径与行号（上限 80 条 / 24 KB）。',
      parameters: {
        type: 'object',
        properties: {
          pattern: {
            type: 'string',
            description: '要搜索的字面量文本或正则表达式',
          },
          path: {
            type: 'string',
            description: '限定搜索的子目录或单文件路径（相对工作区，默认 "."）',
          },
          glob: {
            type: 'string',
            description: '可选文件通配过滤（如 "*.ts" 或 "*.vue"）',
          },
          regex: {
            type: 'boolean',
            description: '是否按正则表达式匹配（默认 false 字面量搜索）',
          },
          caseSensitive: {
            type: 'boolean',
            description: '是否区分大小写（默认 false）',
          },
        },
        required: ['pattern'],
      },
    },
  },
  async execute(args, ctx) {
    const pattern = String(args.pattern || '').trim()
    if (!pattern) {
      return { ok: false, summary: '搜索词为空', content: 'pattern 不能为空' }
    }

    const relTarget = typeof args.path === 'string' && args.path.trim() ? args.path.trim() : '.'
    const guard = requireWorkspaceGuard(ctx)
    const dirChecked = guard.resolveSafeDir(relTarget)

    let stat: Awaited<ReturnType<typeof fs.stat>>
    try {
      stat = await fs.stat(dirChecked.absolutePath)
    } catch {
      return {
        ok: false,
        summary: '路径不存在',
        content: `检索路径不存在: ${relTarget}`,
      }
    }

    const isSingleFile = stat.isFile()
    if (!isSingleFile && !stat.isDirectory()) {
      return {
        ok: false,
        summary: '路径类型不支持',
        content: `仅支持检索目录或普通文件: ${relTarget}`,
      }
    }

    // 单文件检索复用敏感路径拦截，防止通过 grep_search 绕过 read_file 访问 .env 或私钥
    const resolved = isSingleFile ? guard.resolveSafePath(relTarget) : dirChecked
    const isRegex = Boolean(args.regex)
    const caseSensitive = Boolean(args.caseSensitive)
    const fileGlob =
      !isSingleFile && typeof args.glob === 'string' && args.glob.trim()
        ? args.glob.trim()
        : undefined

    const rgBinary = await resolveRipgrepBinary()
    let lines: string[] = []

    if (rgBinary) {
      const rgArgs = ['--line-number', '--no-heading', '--color=never', '--max-count=20']
      if (!isRegex) rgArgs.push('--fixed-strings')
      if (!caseSensitive) rgArgs.push('--ignore-case')
      if (fileGlob) rgArgs.push('--glob', fileGlob)
      if (isSingleFile) {
        rgArgs.push('--with-filename')
      } else {
        // 否定规则须排在用户 glob 之后，防止显式传入 id_rsa 或 .env* 覆盖拦截规则
        rgArgs.push(
          '--glob=!.git/**',
          '--glob=!.ssh/**',
          '--glob=!node_modules/**',
          '--glob=!dist/**',
          '--glob=!dist-electron/**',
          '--glob=!.env',
          '--glob=!.env.local',
          '--glob=!.env.production',
          '--glob=!.env.production.local',
          '--glob=!id_rsa',
          '--glob=!**/id_rsa',
          '--glob=!id_ed25519',
          '--glob=!**/id_ed25519',
        )
      }
      // 单文件以工作区根目录为 cwd 并传入相对路径，避免 execFile/fast-glob 对文件执行 cwd/scandir 报 ENOTDIR
      const rgCwd = isSingleFile ? guard.getRoot() : resolved.absolutePath
      const rgTarget = isSingleFile ? resolved.relativePath : '.'
      rgArgs.push('--', pattern, rgTarget)

      try {
        const { stdout } = await runRipgrep(rgBinary, rgArgs, rgCwd)
        lines = stdout
          .split(/\r?\n/)
          .filter((line) => {
            if (!line) return false
            if (isSingleFile) return true
            const relPath = resolveRipgrepLineWorkspacePath(line, resolved.relativePath)
            return relPath !== null && !guard.isBlockedOrSensitivePath(relPath)
          })
          .slice(0, MAX_GREP_MATCHES)
          .map((line) =>
            line.length > MAX_GREP_LINE_CHARS
              ? `${line.slice(0, MAX_GREP_LINE_CHARS)} ... [行过长已截断]`
              : line,
          )
      } catch {
        lines = await fallbackNodeGrep(
          resolved.absolutePath,
          guard,
          pattern,
          isRegex,
          caseSensitive,
          fileGlob,
          isSingleFile,
        )
      }
    } else {
      lines = await fallbackNodeGrep(
        resolved.absolutePath,
        guard,
        pattern,
        isRegex,
        caseSensitive,
        fileGlob,
        isSingleFile,
      )
    }

    let output = lines.join('\n')
    if (Buffer.byteLength(output, 'utf8') > MAX_GREP_BYTES) {
      output = `${Buffer.from(output, 'utf8').subarray(0, MAX_GREP_BYTES).toString('utf8')}\n... [结果超过 24 KB 已截断]`
    }

    return {
      ok: true,
      summary: `"${pattern}" · 命中 ${lines.length} 条`,
      content: lines.length > 0 ? output : `未找到与 "${pattern}" 匹配的内容。`,
    }
  },
}
