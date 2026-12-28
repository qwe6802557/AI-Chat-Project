import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { isSshWorkspaceUri } from '../../ipc/workspace-uri'
import {
  isLoopbackBrowserUrl,
  parseAllowedBrowserUrl,
} from '../browser/browser-bridge.types'
import { matchGlob, normalizePosixPath } from '../rules/glob-matcher'
import type { BridgedMcpToolMeta } from '../tools/tool.interface'

export interface PersistedPermissionRulesFile {
  version: 1
  allow: string[]
  deny: string[]
  updatedAt?: number
}

export interface ParsedPermissionRule {
  raw: string
  tool: string
  pattern: string
}

const VALID_RULE_TOOLS = new Set([
  'run_command',
  'mcp',
  'browser_open',
  'browser_act',
  'edit_file',
  'write_file',
])

const SHELL_CHAINING_RE = /[;&|`$<>\r\n\u2028\u2029]/

/**
 * 禁止自动生成「始终允许前缀」的高风险解释器或破坏性命令首词
 */
const UNSAFE_PREFIX_BINARIES = new Set([
  'rm',
  'rmdir',
  'del',
  'erase',
  'remove-item',
  'ri',
  'format',
  'mkfs',
  'fdisk',
  'diskpart',
  'reg',
  'shutdown',
  'reboot',
  'sudo',
  'su',
  'doas',
  'eval',
  'exec',
  'powershell',
  'powershell.exe',
  'pwsh',
  'pwsh.exe',
  'cmd',
  'cmd.exe',
  'bash',
  'sh',
  'zsh',
  'curl',
  'wget',
  'iwr',
  'invoke-webrequest',
  'invoke-expression',
  'iex',
])

const SUBCOMMAND_RUNNERS = new Set([
  'npm',
  'pnpm',
  'yarn',
  'bun',
  'npx',
  'pnpx',
  'git',
  'cargo',
  'go',
  'docker',
  'kubectl',
  'pip',
  'pip3',
  'uv',
  'poetry',
  'flutter',
  'dotnet',
  'composer',
])

const SCRIPT_INTERPRETERS = new Set(['node', 'node.exe', 'python', 'python3', 'py', 'deno', 'ruby', 'php'])

/**
 * 检测命令中是否包含管道、分号、重定向、变量替换或换行拼接符
 */
export function hasShellChaining(command: string): boolean {
  return SHELL_CHAINING_RE.test(command)
}

/**
 * 解析单条 Claude Code 风格权限规则：tool(pattern)
 */
export function parsePermissionRule(raw: string): ParsedPermissionRule | null {
  const clean = raw.trim()
  const match = clean.match(/^([a-z_]+)\((.+)\)$/i)
  if (!match) return null
  const tool = match[1].toLowerCase()
  const pattern = match[2].trim()
  if (!VALID_RULE_TOOLS.has(tool) || !pattern) return null
  return { raw: `${tool}(${pattern})`, tool, pattern }
}

/**
 * 规范化单条权限规则字符串，非法规则返回 null
 */
export function normalizePermissionRule(raw: string): string | null {
  const parsed = parsePermissionRule(raw)
  return parsed ? parsed.raw : null
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * 轻量通配符匹配（仅支持 * 通配；对 "foo *" 结尾规则同步兼容无参数 exact "foo"）
 */
export function matchSimpleWildcard(
  pattern: string,
  value: string,
  caseInsensitive = false,
): boolean {
  const normPattern = pattern.trim().replace(/\s+/g, ' ')
  const normValue = value.trim().replace(/\s+/g, ' ')
  if (!normPattern || !normValue) return false

  const flags = caseInsensitive ? 'i' : ''
  const regexBody = normPattern
    .split('*')
    .map(escapeRegExp)
    .join('.*')
  if (new RegExp(`^${regexBody}$`, flags).test(normValue)) {
    return true
  }
  // 允许 "npm test *" 同步匹配无额外参数的 "npm test"
  if (normPattern.endsWith(' *')) {
    const base = normPattern.slice(0, -2).trim()
    if (base && new RegExp(`^${base.split('*').map(escapeRegExp).join('.*')}$`, flags).test(normValue)) {
      return true
    }
  }
  return false
}

/**
 * 判断单条规则是否命中当前工具调用
 */
export function doesRuleMatchToolCall(
  ruleRaw: string,
  toolName: string,
  args: Record<string, unknown>,
  meta?: {
    source?: string
    mcpMeta?: BridgedMcpToolMeta
    activeBrowserUrl?: string
  },
): boolean {
  const parsed = parsePermissionRule(ruleRaw)
  if (!parsed) return false

  if (parsed.tool === 'run_command' && toolName === 'run_command') {
    const command = typeof args.command === 'string' ? args.command.trim() : ''
    if (!command) return false
    return matchSimpleWildcard(parsed.pattern, command, process.platform === 'win32')
  }

  if (parsed.tool === 'mcp' && meta?.source === 'mcp' && meta.mcpMeta) {
    const qualified = `${meta.mcpMeta.serverName}/${meta.mcpMeta.originalName}`
    return matchSimpleWildcard(parsed.pattern, qualified, true)
  }

  if (
    (parsed.tool === 'browser_open' && toolName === 'browser_open') ||
    (parsed.tool === 'browser_act' && toolName === 'browser_act')
  ) {
    const rawUrl =
      toolName === 'browser_open' && typeof args.url === 'string' && args.url.trim()
        ? args.url.trim()
        : meta?.activeBrowserUrl || ''
    const urlObj = parseAllowedBrowserUrl(rawUrl)
    if (!urlObj) return false
    return (
      matchSimpleWildcard(parsed.pattern, urlObj.origin, true) ||
      matchSimpleWildcard(parsed.pattern, urlObj.href, true)
    )
  }

  if (
    (parsed.tool === 'edit_file' && toolName === 'edit_file') ||
    (parsed.tool === 'write_file' && toolName === 'write_file')
  ) {
    const targetPath = typeof args.path === 'string' ? args.path.trim() : ''
    if (!targetPath) return false
    return matchGlob(parsed.pattern, normalizePosixPath(targetPath))
  }

  return false
}

/**
 * 在规则列表中寻找第一条命中当前工具调用的规则原文
 */
export function findMatchingPersistedRule(
  rules: string[] | undefined,
  toolName: string,
  args: Record<string, unknown>,
  meta?: {
    source?: string
    mcpMeta?: BridgedMcpToolMeta
    activeBrowserUrl?: string
  },
): string | null {
  if (!rules || rules.length === 0) return null
  for (const rule of rules) {
    if (doesRuleMatchToolCall(rule, toolName, args, meta)) {
      return rule
    }
  }
  return null
}

/**
 * 针对待审批步骤推荐安全的持久化「始终允许」规则；存在命令拼接或脚本注入风险时返回 undefined
 */
export function suggestPersistentRuleForStep(
  toolName: string,
  args: Record<string, unknown>,
  meta?: {
    source?: string
    mcpMeta?: BridgedMcpToolMeta
    activeBrowserUrl?: string
  },
): string | undefined {
  if (toolName === 'run_command') {
    const rawCmd = typeof args.command === 'string' ? args.command.trim() : ''
    if (!rawCmd || hasShellChaining(rawCmd)) return undefined
    const normalized = rawCmd.replace(/\s+/g, ' ')
    const tokens = normalized.split(' ').filter(Boolean)
    if (tokens.length === 0) return undefined

    const t0 = tokens[0]
    const lower0 = t0.toLowerCase()
    if (UNSAFE_PREFIX_BINARIES.has(lower0)) return undefined

    // 解释器类命令禁止对 -e / -c 一次性代码片段建议通配规则
    if (SCRIPT_INTERPRETERS.has(lower0)) {
      const t1 = tokens[1] || ''
      const lower1 = t1.toLowerCase()
      if (!t1 || lower1 === '-e' || lower1 === '--eval' || lower1 === '-c' || lower1 === '-p') {
        return undefined
      }
      if (lower1 === '-m' && tokens[2] && !tokens[2].startsWith('-')) {
        return `run_command(${t0} -m ${tokens[2]}*)`
      }
      return `run_command(${t0} ${t1}*)`
    }

    if (SUBCOMMAND_RUNNERS.has(lower0)) {
      const t1 = tokens[1] || ''
      const t2 = tokens[2] || ''
      if (
        (lower0 === 'npm' || lower0 === 'pnpm' || lower0 === 'bun') &&
        t1.toLowerCase() === 'run' &&
        t2 &&
        !t2.startsWith('-')
      ) {
        return `run_command(${t0} run ${t2}*)`
      }
      if (t1 && !t1.startsWith('-')) {
        return `run_command(${t0} ${t1}*)`
      }
      return undefined
    }

    // 常见单命令检查工具（pytest / vitest / tsc / eslint / ruff 等）
    if (tokens.length >= 2 && !tokens[1].startsWith('-') && !tokens[1].includes('/') && !tokens[1].includes('\\')) {
      return `run_command(${t0} ${tokens[1]}*)`
    }
    return `run_command(${t0}*)`
  }

  if (meta?.source === 'mcp' && meta.mcpMeta) {
    const { serverName, originalName, readOnlyHint, destructiveHint } = meta.mcpMeta
    if (readOnlyHint && !destructiveHint) {
      return `mcp(${serverName}/*)`
    }
    return `mcp(${serverName}/${originalName})`
  }

  if (toolName === 'browser_open' || toolName === 'browser_act') {
    const rawUrl =
      toolName === 'browser_open' && typeof args.url === 'string' && args.url.trim()
        ? args.url.trim()
        : meta?.activeBrowserUrl || ''
    const parsed = parseAllowedBrowserUrl(rawUrl)
    if (!parsed || isLoopbackBrowserUrl(rawUrl)) return undefined
    return `${toolName}(${parsed.origin})`
  }

  return undefined
}

/**
 * 工作区级细粒度权限规则持久化服务（默认落盘于 <workspaceRoot>/.erj/permissions.local.json）
 */
export class PermissionRulesStore {
  constructor(private readonly storageBaseDir: string) {}

  resolveRulesFilePath(workspaceRoot?: string): {
    filePath: string
    scope: 'workspace' | 'global'
    displayPath: string
  } {
    const clean = workspaceRoot?.trim() || ''
    if (clean && !isSshWorkspaceUri(clean)) {
      const resolved = path.join(path.resolve(clean), '.erj', 'permissions.local.json')
      return {
        filePath: resolved,
        scope: 'workspace',
        displayPath: '.erj/permissions.local.json',
      }
    }
    if (clean && isSshWorkspaceUri(clean)) {
      const hash = crypto.createHash('sha1').update(clean.toLowerCase()).digest('hex').slice(0, 12)
      return {
        filePath: path.join(this.storageBaseDir, 'permissions', `ssh-${hash}.local.json`),
        scope: 'workspace',
        displayPath: `ssh-permissions/${hash}.local.json`,
      }
    }
    return {
      filePath: path.join(this.storageBaseDir, 'global-permissions.local.json'),
      scope: 'global',
      displayPath: 'global-permissions.local.json',
    }
  }

  async loadRules(workspaceRoot?: string): Promise<PersistedPermissionRulesFile> {
    const { filePath } = this.resolveRulesFilePath(workspaceRoot)
    try {
      const raw = await fs.readFile(filePath, 'utf8')
      const parsed = JSON.parse(raw) as Partial<PersistedPermissionRulesFile>
      const allow = Array.isArray(parsed.allow)
        ? Array.from(
            new Set(
              parsed.allow
                .map((item) => (typeof item === 'string' ? normalizePermissionRule(item) : null))
                .filter((item): item is string => Boolean(item)),
            ),
          )
        : []
      const deny = Array.isArray(parsed.deny)
        ? Array.from(
            new Set(
              parsed.deny
                .map((item) => (typeof item === 'string' ? normalizePermissionRule(item) : null))
                .filter((item): item is string => Boolean(item)),
            ),
          )
        : []
      return {
        version: 1,
        allow,
        deny,
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : undefined,
      }
    } catch {
      return { version: 1, allow: [], deny: [] }
    }
  }

  private async saveRules(
    workspaceRoot: string | undefined,
    data: PersistedPermissionRulesFile,
  ): Promise<PersistedPermissionRulesFile> {
    const { filePath } = this.resolveRulesFilePath(workspaceRoot)
    const next: PersistedPermissionRulesFile = {
      version: 1,
      allow: Array.from(new Set(data.allow)),
      deny: Array.from(new Set(data.deny)),
      updatedAt: Date.now(),
    }
    await fs.mkdir(path.dirname(filePath), { recursive: true })
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`
    await fs.writeFile(tmpPath, JSON.stringify(next, null, 2), 'utf8')
    await fs.rename(tmpPath, filePath)
    return next
  }

  async addRule(
    workspaceRoot: string | undefined,
    list: 'allow' | 'deny',
    rawRule: string,
  ): Promise<PersistedPermissionRulesFile> {
    const normalized = normalizePermissionRule(rawRule)
    if (!normalized) {
      throw new Error(
        `无效的权限规则格式: "${rawRule}"（示例：run_command(npm test*)、mcp(context7/*)、browser_open(https://example.com)）`,
      )
    }
    const current = await this.loadRules(workspaceRoot)
    const opposite: 'allow' | 'deny' = list === 'allow' ? 'deny' : 'allow'
    const nextTarget = current[list].includes(normalized)
      ? current[list]
      : [...current[list], normalized]
    const nextOpposite = current[opposite].filter((item) => item !== normalized)
    return this.saveRules(workspaceRoot, {
      version: 1,
      allow: list === 'allow' ? nextTarget : nextOpposite,
      deny: list === 'deny' ? nextTarget : nextOpposite,
    })
  }

  async removeRule(
    workspaceRoot: string | undefined,
    list: 'allow' | 'deny',
    rawRule: string,
  ): Promise<PersistedPermissionRulesFile> {
    const normalized = normalizePermissionRule(rawRule) || rawRule.trim()
    const current = await this.loadRules(workspaceRoot)
    return this.saveRules(workspaceRoot, {
      version: 1,
      allow:
        list === 'allow'
          ? current.allow.filter((item) => item !== normalized && item !== rawRule.trim())
          : current.allow,
      deny:
        list === 'deny'
          ? current.deny.filter((item) => item !== normalized && item !== rawRule.trim())
          : current.deny,
    })
  }
}
