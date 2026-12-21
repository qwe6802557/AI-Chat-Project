import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import fg from 'fast-glob'
import { requireWorkspaceGuard, type ILocalTool } from './tool.interface'

const MAX_GREP_MATCHES = 80
const MAX_GREP_BYTES = 24 * 1024

async function probeSystemBinary(binary: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(binary, ['--version'], { timeout: 2500, windowsHide: true }, (err) => {
      resolve(!err)
    })
  })
}

async function resolveRipgrepBinary(): Promise<string | null> {
  if (process.env.ERJ_REMOTE_RUNTIME === '1') {
    return (await probeSystemBinary('rg')) ? 'rg' : null
  }
  try {
    const mod = await import('@vscode/ripgrep')
    const raw = (mod as { rgPath?: string }).rgPath
    if (!raw) return null
    // 兼容 Electron ASAR 打包解包路径，防止线上 ENOENT
    return raw.replace('app.asar', 'app.asar.unpacked')
  } catch {
    return (await probeSystemBinary('rg')) ? 'rg' : null
  }
}

function runRipgrep(
  rgBinary: string,
  args: string[],
  cwd: string,
): Promise<{ stdout: string; exitCode: number }> {
  return new Promise((resolve, reject) => {
    execFile(
      rgBinary,
      args,
      { cwd, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
      (err, stdout) => {
        if (!err) {
          resolve({ stdout: String(stdout || ''), exitCode: 0 })
          return
        }
        const code = (err as { code?: number | string }).code
        // ripgrep 无命中时退出码为 1，并非错误
        if (code === 1) {
          resolve({ stdout: '', exitCode: 1 })
          return
        }
        reject(err)
      },
    )
  })
}

async function fallbackNodeGrep(
  searchTarget: string,
  workspaceRoot: string,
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
          ignore: ['**/.git/**', '**/node_modules/**', '**/dist/**', '**/dist-electron/**'],
        })
      ).map((rel) => path.join(searchTarget, rel))

  const flags = caseSensitive ? 'g' : 'gi'
  const regex = isRegex
    ? new RegExp(pattern, flags)
    : new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags)

  const hits: string[] = []
  for (const abs of filePaths) {
    if (hits.length >= MAX_GREP_MATCHES) break
    try {
      const content = await fs.readFile(abs, 'utf8')
      if (content.includes('\0')) continue
      const lines = content.split(/\r?\n/)
      const displayRel = path
        .relative(workspaceRoot, abs)
        .split(path.sep)
        .join('/')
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
      if (isSingleFile) {
        rgArgs.push('--with-filename')
      } else {
        rgArgs.push(
          '--glob=!.git/**',
          '--glob=!node_modules/**',
          '--glob=!dist/**',
          '--glob=!dist-electron/**',
        )
      }
      if (!isRegex) rgArgs.push('--fixed-strings')
      if (!caseSensitive) rgArgs.push('--ignore-case')
      if (fileGlob) rgArgs.push('--glob', fileGlob)
      // 单文件以工作区根目录为 cwd 并传入相对路径，避免 execFile/fast-glob 对文件执行 cwd/scandir 报 ENOTDIR
      const rgCwd = isSingleFile ? guard.getRoot() : resolved.absolutePath
      const rgTarget = isSingleFile ? resolved.relativePath : '.'
      rgArgs.push('--', pattern, rgTarget)

      try {
        const { stdout } = await runRipgrep(rgBinary, rgArgs, rgCwd)
        lines = stdout
          .split(/\r?\n/)
          .filter(Boolean)
          .slice(0, MAX_GREP_MATCHES)
      } catch {
        lines = await fallbackNodeGrep(
          resolved.absolutePath,
          guard.getRoot(),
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
        guard.getRoot(),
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
