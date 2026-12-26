import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { killProcessTree } from '../terminal/terminal-manager.service'

const DIAGNOSTICS_TIMEOUT_MS = 25_000
const MAX_ERROR_OUTPUT_CHARS = 3600
const MAX_DIAGNOSTIC_PACKAGES = 4

export interface DiagnosticsGateResult {
  passed: boolean
  skipped?: boolean
  commandLabel: string
  summary: string
  errorOutput: string
  durationMs: number
}

interface CommandAttemptResult {
  exitCode: number
  timedOut: boolean
  output: string
  spawnErrorCode?: string
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.access(target)
    return true
  } catch {
    return false
  }
}

function runBoundedProcess(
  command: string,
  args: string[],
  options: {
    cwd: string
    shell?: boolean
    env?: NodeJS.ProcessEnv
    stdinText?: string
    abortSignal?: AbortSignal
    timeoutMs?: number
  },
): Promise<CommandAttemptResult> {
  const timeoutMs = options.timeoutMs ?? DIAGNOSTICS_TIMEOUT_MS
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      shell: Boolean(options.shell),
      windowsHide: true,
      env: options.env ?? process.env,
      stdio: [options.stdinText !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    })

    if (options.stdinText !== undefined && child.stdin) {
      child.stdin.end(options.stdinText)
    }

    let combined = ''
    let settled = false
    let timedOut = false
    let spawnErrorCode: string | undefined

    const finish = (exitCode: number) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      options.abortSignal?.removeEventListener('abort', onAbort)
      resolve({ exitCode, timedOut, output: combined.trim(), spawnErrorCode })
    }

    const onAbort = () => {
      if (child.pid) killProcessTree(child.pid)
      finish(130)
    }

    const timer = setTimeout(() => {
      timedOut = true
      if (child.pid) killProcessTree(child.pid)
      finish(124)
    }, timeoutMs)

    options.abortSignal?.addEventListener('abort', onAbort, { once: true })

    child.stdout?.on('data', (chunk: Buffer) => {
      if (combined.length < 24_000) combined += chunk.toString('utf8')
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      if (combined.length < 24_000) combined += chunk.toString('utf8')
    })
    child.on('error', (err) => {
      spawnErrorCode = (err as NodeJS.ErrnoException).code
      combined += `\n${err.message}`
      finish(1)
    })
    child.on('close', (code) => {
      finish(code ?? 1)
    })
  })
}

const ANSI_ESCAPE_RE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[a-zA-Z]`, 'g')

/**
 * 跨平台识别外部诊断 CLI 未安装特征（覆盖 POSIX ENOENT、Windows 中英文 cmd/PowerShell 与 Store Python 占位别名）
 */
function isMissingCliBinaryResult(res: CommandAttemptResult): boolean {
  if (res.exitCode === 0) return false
  if (res.spawnErrorCode === 'ENOENT' || res.exitCode === 9009 || res.exitCode === 127) {
    return true
  }
  return /ENOENT|not recognized|command not found|不是内部或外部命令|无法将.+项识别|Python was not found|Microsoft Store|找不到\s*Python/i.test(
    res.output,
  )
}

function focusDiagnosticsOutput(
  raw: string,
  editedRelativePaths: string[],
): string {
  const clean = raw.replace(ANSI_ESCAPE_RE, '').trim()
  if (clean.length <= MAX_ERROR_OUTPUT_CHARS) return clean

  const lines = clean.split(/\r?\n/)
  const basenames = editedRelativePaths.map((p) => path.basename(p).toLowerCase())
  const prioritized = lines.filter((line) => {
    const lower = line.toLowerCase()
    return (
      lower.includes('error ts') ||
      lower.includes('syntaxerror') ||
      basenames.some((name) => name && lower.includes(name))
    )
  })

  if (prioritized.length > 0) {
    const joined = prioritized.slice(0, 60).join('\n')
    if (joined.length <= MAX_ERROR_OUTPUT_CHARS) return joined
    return `${joined.slice(0, MAX_ERROR_OUTPUT_CHARS)}\n... [诊断输出已截断]`
  }

  return `${clean.slice(0, MAX_ERROR_OUTPUT_CHARS)}\n... [诊断输出已截断]`
}

interface PackageDiagnosticGroup {
  pkgDir: string
  files: string[]
}

/**
 * Monorepo 感知的写后静态诊断门禁服务
 * 在 Agent 完成文件改动尝试收敛前自动并发校验所有受影响子包的类型/语法，失败时回注精简报错触发自愈
 */
export class DiagnosticsGateService {
  /**
   * 从被修改文件向上定位最近的含 package.json 或 tsconfig.json 的子工程根目录
   */
  async resolveNearestPackageDir(
    workspaceRoot: string,
    editedRelativePaths: string[],
  ): Promise<string> {
    const normalizedRoot = path.resolve(workspaceRoot)
    const firstEdited = editedRelativePaths[0]
    if (!firstEdited) return normalizedRoot
    return this.resolvePackageDirForFile(normalizedRoot, firstEdited)
  }

  private async resolvePackageDirForFile(
    normalizedRoot: string,
    relativePath: string,
  ): Promise<string> {
    let cursor = path.dirname(path.resolve(normalizedRoot, relativePath))
    while (cursor.length >= normalizedRoot.length) {
      const rel = path.relative(normalizedRoot, cursor)
      if (rel.startsWith('..') || path.isAbsolute(rel)) break
      if (
        (await pathExists(path.join(cursor, 'package.json'))) ||
        (await pathExists(path.join(cursor, 'tsconfig.json'))) ||
        (await pathExists(path.join(cursor, 'go.mod'))) ||
        (await pathExists(path.join(cursor, 'Cargo.toml'))) ||
        (await pathExists(path.join(cursor, 'pyproject.toml')))
      ) {
        return cursor
      }
      const parent = path.dirname(cursor)
      if (parent === cursor) break
      cursor = parent
    }
    return normalizedRoot
  }

  /**
   * 将跨子包改动的文件按所属最近包目录去重分组（上限 4 个子包并发校验）
   */
  async resolveAffectedPackageGroups(
    workspaceRoot: string,
    editedRelativePaths: string[],
  ): Promise<PackageDiagnosticGroup[]> {
    const normalizedRoot = path.resolve(workspaceRoot)
    const groupsByDir = new Map<string, string[]>()
    for (const relPath of editedRelativePaths) {
      const pkgDir = await this.resolvePackageDirForFile(normalizedRoot, relPath)
      const existing = groupsByDir.get(pkgDir)
      if (existing) {
        existing.push(relPath)
      } else if (groupsByDir.size < MAX_DIAGNOSTIC_PACKAGES) {
        groupsByDir.set(pkgDir, [relPath])
      }
    }
    return Array.from(groupsByDir.entries()).map(([pkgDir, files]) => ({ pkgDir, files }))
  }

  /**
   * 按改动文件类型与受影响子包工具链并发执行确定性只读静态诊断
   */
  async runPostEditDiagnostics(params: {
    workspaceRoot: string
    editedRelativePaths: string[]
    abortSignal?: AbortSignal
  }): Promise<DiagnosticsGateResult> {
    const startedAt = Date.now()
    const { workspaceRoot, editedRelativePaths, abortSignal } = params
    if (editedRelativePaths.length === 0) {
      return {
        passed: true,
        skipped: true,
        commandLabel: 'none',
        summary: '本回合无文件修改，跳过诊断',
        errorOutput: '',
        durationMs: 0,
      }
    }

    const jsonFiles = editedRelativePaths.filter((p) => p.toLowerCase().endsWith('.json'))
    for (const relPath of jsonFiles) {
      const absPath = path.resolve(workspaceRoot, relPath)
      try {
        const raw = await fs.readFile(absPath, 'utf8')
        JSON.parse(raw)
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        return {
          passed: false,
          commandLabel: `JSON.parse (${relPath})`,
          summary: `${relPath} JSON 语法校验失败`,
          errorOutput: `${relPath}: ${msg}`,
          durationMs: Date.now() - startedAt,
        }
      }
    }

    const groups = await this.resolveAffectedPackageGroups(workspaceRoot, editedRelativePaths)
    if (groups.length === 1) {
      return this.runPackageDiagnostics(
        workspaceRoot,
        groups[0].pkgDir,
        groups[0].files,
        jsonFiles.length,
        abortSignal,
        startedAt,
      )
    }

    const results = await Promise.all(
      groups.map(async (group) => {
        const relPkg = path.relative(path.resolve(workspaceRoot), group.pkgDir).replace(/\\/g, '/') || '.'
        const pkgJsonCount = group.files.filter((p) => p.toLowerCase().endsWith('.json')).length
        const outcome = await this.runPackageDiagnostics(
          workspaceRoot,
          group.pkgDir,
          group.files,
          pkgJsonCount,
          abortSignal,
          startedAt,
        )
        return { relPkg, outcome }
      }),
    )

    const failed = results.filter((item) => !item.outcome.passed)
    const active = results.filter((item) => !item.outcome.skipped)
    const durationMs = Date.now() - startedAt
    if (active.length === 0) {
      return {
        passed: true,
        skipped: true,
        commandLabel: 'syntax-skip',
        summary: '无适用静态检查器，跳过门禁',
        errorOutput: '',
        durationMs,
      }
    }

    const commandLabel = active
      .map((item) => `[${item.relPkg}] ${item.outcome.commandLabel}`)
      .join(' + ')

    if (failed.length === 0) {
      return {
        passed: true,
        commandLabel,
        summary: `多子包静态校验全部通过 (${active.length} 个子包 · 0 错误 · ${durationMs}ms)`,
        errorOutput: '',
        durationMs,
      }
    }

    const combinedErrors = failed
      .map((item) => `=== [${item.relPkg}] ${item.outcome.commandLabel} ===\n${item.outcome.errorOutput}`)
      .join('\n\n')
    const focused =
      combinedErrors.length <= MAX_ERROR_OUTPUT_CHARS
        ? combinedErrors
        : `${combinedErrors.slice(0, MAX_ERROR_OUTPUT_CHARS)}\n... [诊断输出已截断]`
    return {
      passed: false,
      commandLabel,
      summary: `检测到 ${failed.length}/${active.length} 个子包静态校验失败`,
      errorOutput: focused,
      durationMs,
    }
  }

  private async runPackageDiagnostics(
    workspaceRoot: string,
    pkgDir: string,
    editedRelativePaths: string[],
    jsonFileCount: number,
    abortSignal: AbortSignal | undefined,
    startedAt: number,
  ): Promise<DiagnosticsGateResult> {
    const pkgJsonPath = path.join(pkgDir, 'package.json')
    const tsconfigPath = path.join(pkgDir, 'tsconfig.json')
    const hasTsChanges = editedRelativePaths.some((p) =>
      /\.(ts|tsx|mts|cts|vue)$/i.test(p),
    )

    if (hasTsChanges && (await pathExists(pkgJsonPath))) {
      try {
        const pkg = JSON.parse(await fs.readFile(pkgJsonPath, 'utf8')) as {
          scripts?: Record<string, string>
        }
        if (pkg.scripts?.['type-check']) {
          const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm'
          const res = await runBoundedProcess(npmBin, ['run', 'type-check'], {
            cwd: pkgDir,
            shell: process.platform === 'win32',
            abortSignal,
          })
          const durationMs = Date.now() - startedAt
          if (res.exitCode === 0) {
            return {
              passed: true,
              commandLabel: 'npm run type-check',
              summary: `静态类型校验通过 (0 错误 · ${durationMs}ms)`,
              errorOutput: '',
              durationMs,
            }
          }
          const focused = focusDiagnosticsOutput(
            res.timedOut ? `校验超时 (25s)\n${res.output}` : res.output,
            editedRelativePaths,
          )
          return {
            passed: false,
            commandLabel: 'npm run type-check',
            summary: res.timedOut ? '静态类型校验超时' : '检测到静态类型错误',
            errorOutput: focused || 'npm run type-check 返回非零退出码',
            durationMs,
          }
        }
      } catch {
        // 忽略读取 package.json 异常，继续检查本地 tsc
      }
    }

    if (hasTsChanges && (await pathExists(tsconfigPath))) {
      const binExt = process.platform === 'win32' ? '.cmd' : ''
      const vueTscBin = path.join(pkgDir, 'node_modules', '.bin', `vue-tsc${binExt}`)
      const tscBin = path.join(pkgDir, 'node_modules', '.bin', `tsc${binExt}`)
      const chosenBin = (await pathExists(vueTscBin))
        ? vueTscBin
        : (await pathExists(tscBin))
          ? tscBin
          : null

      if (chosenBin) {
        const isPureTsc = path.basename(chosenBin).toLowerCase().startsWith('tsc')
        let label = `${path.basename(chosenBin)} --noEmit`
        let res: CommandAttemptResult

        if (isPureTsc) {
          // 为纯 tsc 启用临时目录增量 tsBuildInfoFile，二次及后续写后诊断显著提速且不污染项目 Git 工作树
          const cacheDir = path.join(os.tmpdir(), 'erj-diag-cache')
          await fs.mkdir(cacheDir, { recursive: true }).catch(() => undefined)
          const pkgHash = crypto
            .createHash('sha1')
            .update(path.resolve(pkgDir).toLowerCase())
            .digest('hex')
            .slice(0, 12)
          const buildInfoFile = path.join(cacheDir, `${pkgHash}.tsbuildinfo`)
          label = `${path.basename(chosenBin)} --noEmit --incremental`
          res = await runBoundedProcess(
            chosenBin,
            ['--noEmit', '--incremental', '--tsBuildInfoFile', buildInfoFile],
            {
              cwd: pkgDir,
              shell: process.platform === 'win32',
              abortSignal,
            },
          )
          // 部分项目 tsconfig 开启 composite/incompatible flags 拒绝 CLI --incremental，静默降级普通 --noEmit
          if (
            res.exitCode !== 0 &&
            /TS5069|TS5074|tsBuildInfoFile|incremental/i.test(res.output)
          ) {
            label = `${path.basename(chosenBin)} --noEmit`
            res = await runBoundedProcess(chosenBin, ['--noEmit'], {
              cwd: pkgDir,
              shell: process.platform === 'win32',
              abortSignal,
            })
          }
        } else {
          res = await runBoundedProcess(chosenBin, ['--noEmit'], {
            cwd: pkgDir,
            shell: process.platform === 'win32',
            abortSignal,
          })
        }

        const durationMs = Date.now() - startedAt
        if (res.exitCode === 0) {
          return {
            passed: true,
            commandLabel: label,
            summary: `静态类型校验通过 (0 错误 · ${durationMs}ms)`,
            errorOutput: '',
            durationMs,
          }
        }
        return {
          passed: false,
          commandLabel: label,
          summary: res.timedOut ? '静态类型校验超时' : '检测到静态类型错误',
          errorOutput: focusDiagnosticsOutput(res.output, editedRelativePaths),
          durationMs,
        }
      }
    }

    const pyFiles = editedRelativePaths.filter((p) => /\.py$/i.test(p))
    if (pyFiles.length > 0) {
      const absPyFiles = pyFiles.map((rel) => path.resolve(workspaceRoot, rel))
      const ruffRes = await runBoundedProcess('ruff', ['check', ...absPyFiles], {
        cwd: pkgDir,
        shell: false,
        abortSignal,
        timeoutMs: 15_000,
      })
      if (!isMissingCliBinaryResult(ruffRes)) {
        const durationMs = Date.now() - startedAt
        if (ruffRes.exitCode === 0) {
          return {
            passed: true,
            commandLabel: `ruff check (${pyFiles.length} 文件)`,
            summary: `Python 静态校验通过 (${pyFiles.length} 个文件 · ${durationMs}ms)`,
            errorOutput: '',
            durationMs,
          }
        }
        return {
          passed: false,
          commandLabel: 'ruff check',
          summary: '检测到 Python 静态检查问题',
          errorOutput: focusDiagnosticsOutput(ruffRes.output, pyFiles),
          durationMs,
        }
      }

      const pyBins = process.platform === 'win32' ? ['python', 'py'] : ['python3', 'python']
      for (const pyBin of pyBins) {
        const pyRes = await runBoundedProcess(pyBin, ['-m', 'py_compile', ...absPyFiles], {
          cwd: pkgDir,
          shell: false,
          abortSignal,
          timeoutMs: 12_000,
        })
        if (isMissingCliBinaryResult(pyRes)) continue
        const durationMs = Date.now() - startedAt
        if (pyRes.exitCode === 0) {
          return {
            passed: true,
            commandLabel: `${pyBin} -m py_compile (${pyFiles.length} 文件)`,
            summary: `Python 语法校验通过 (${pyFiles.length} 个文件 · ${durationMs}ms)`,
            errorOutput: '',
            durationMs,
          }
        }
        return {
          passed: false,
          commandLabel: `${pyBin} -m py_compile`,
          summary: '检测到 Python 语法错误',
          errorOutput: focusDiagnosticsOutput(pyRes.output, pyFiles),
          durationMs,
        }
      }
    }

    const goFiles = editedRelativePaths.filter((p) => /\.go$/i.test(p))
    if (goFiles.length > 0 && (await pathExists(path.join(pkgDir, 'go.mod')))) {
      const goRes = await runBoundedProcess('go', ['vet', './...'], {
        cwd: pkgDir,
        shell: false,
        abortSignal,
      })
      if (!isMissingCliBinaryResult(goRes)) {
        const durationMs = Date.now() - startedAt
        if (goRes.exitCode === 0) {
          return {
            passed: true,
            commandLabel: 'go vet ./...',
            summary: `Go 静态检查通过 (0 错误 · ${durationMs}ms)`,
            errorOutput: '',
            durationMs,
          }
        }
        return {
          passed: false,
          commandLabel: 'go vet ./...',
          summary: '检测到 Go 静态诊断错误',
          errorOutput: focusDiagnosticsOutput(goRes.output, goFiles),
          durationMs,
        }
      }
    }

    const rustFiles = editedRelativePaths.filter((p) => /\.rs$/i.test(p))
    if (rustFiles.length > 0 && (await pathExists(path.join(pkgDir, 'Cargo.toml')))) {
      const cargoRes = await runBoundedProcess(
        'cargo',
        ['check', '--message-format=short'],
        {
          cwd: pkgDir,
          shell: false,
          abortSignal,
        },
      )
      if (!isMissingCliBinaryResult(cargoRes)) {
        const durationMs = Date.now() - startedAt
        if (cargoRes.exitCode === 0) {
          return {
            passed: true,
            commandLabel: 'cargo check',
            summary: `Rust 静态编译检查通过 (0 错误 · ${durationMs}ms)`,
            errorOutput: '',
            durationMs,
          }
        }
        return {
          passed: false,
          commandLabel: 'cargo check',
          summary: '检测到 Rust 编译检查错误',
          errorOutput: focusDiagnosticsOutput(cargoRes.output, rustFiles),
          durationMs,
        }
      }
    }

    const jsFiles = editedRelativePaths.filter((p) => /\.(js|mjs|cjs)$/i.test(p))
    if (jsFiles.length > 0) {
      const failures: string[] = []
      for (const relPath of jsFiles) {
        const absPath = path.resolve(workspaceRoot, relPath)
        let res = await runBoundedProcess(process.execPath, ['--check', absPath], {
          cwd: pkgDir,
          env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
          abortSignal,
          timeoutMs: 10_000,
        })
        // Node.js 22 在缺失 "type":"module" 的目录下对含 import/export 的 .js 直接 --check 会静默返回 0，需追加 ESM 语法复检
        if (res.exitCode === 0 && relPath.toLowerCase().endsWith('.js')) {
          const rawCode = await fs.readFile(absPath, 'utf8').catch(() => '')
          if (/^\s*(?:import|export)\b/m.test(rawCode)) {
            res = await runBoundedProcess(
              process.execPath,
              ['--check', '--input-type=module'],
              {
                cwd: pkgDir,
                env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
                stdinText: rawCode,
                abortSignal,
                timeoutMs: 10_000,
              },
            )
          }
        }
        if (res.exitCode !== 0) {
          failures.push(`${relPath}:\n${res.output}`)
        }
      }
      const durationMs = Date.now() - startedAt
      if (failures.length === 0) {
        return {
          passed: true,
          commandLabel: `node --check (${jsFiles.length} 文件)`,
          summary: `JS 语法校验通过 (${jsFiles.length} 个文件 · ${durationMs}ms)`,
          errorOutput: '',
          durationMs,
        }
      }
      return {
        passed: false,
        commandLabel: 'node --check',
        summary: `检测到 ${failures.length} 个 JS 文件语法错误`,
        errorOutput: focusDiagnosticsOutput(failures.join('\n\n'), jsFiles),
        durationMs,
      }
    }

    if (jsonFileCount > 0) {
      const durationMs = Date.now() - startedAt
      return {
        passed: true,
        commandLabel: `JSON.parse (${jsonFileCount} 文件)`,
        summary: `JSON 语法校验通过 (${jsonFileCount} 个文件)`,
        errorOutput: '',
        durationMs,
      }
    }

    return {
      passed: true,
      skipped: true,
      commandLabel: 'syntax-skip',
      summary: '无适用静态检查器，跳过门禁',
      errorOutput: '',
      durationMs: Date.now() - startedAt,
    }
  }
}
