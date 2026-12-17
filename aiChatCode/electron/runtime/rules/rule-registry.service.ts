import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type {
  DiscoveredRuleSummary,
  RuleCatalogSnapshot,
  RuleDetailResult,
  RuleDiagnostic,
  RuleSaveInput,
  RuleScope,
  RuleTriggerMode,
} from '../../ipc/protocol'
import { matchAnyGlob, normalizePosixPath } from './glob-matcher'
import { parseRuleMarkdown, serializeRuleMarkdown } from './rule-frontmatter.parser'

const MAX_SINGLE_RULE_CHARS = 6_000
const MAX_TOTAL_RULES_CHARS = 18_000
const MAX_RULE_FILE_BYTES = 256 * 1024
const SAFE_RULE_FILENAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/

export interface RuleRootSpec {
  dir: string
  displayBase: string
  writable: boolean
}

export interface ResolvedActiveRule {
  id: string
  title: string
  scope: RuleScope
  trigger: RuleTriggerMode
  relativePath: string
  matchedReason?: string
  body: string
}

interface IndexedRuleRecord {
  summary: DiscoveredRuleSummary
  filePath: string
  body: string
  rawContent: string
  enabledByDefault: boolean
}

interface PersistedRuleOverrides {
  /** key = rule.id, value = 用户本地覆盖的启用状态（不修改仓库源文件） */
  overrides: Record<string, boolean>
}

function isInsideRoot(rootRealpath: string, targetPath: string): boolean {
  const rel = path.relative(rootRealpath, targetPath)
  return Boolean(
    rel === '' ||
      (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel)),
  )
}

function normalizeRuleFileName(raw: string): string {
  const base = raw.trim().replace(/\.md$/i, '')
  if (!base || !SAFE_RULE_FILENAME_RE.test(base)) {
    throw new Error(
      '规则文件名仅支持字母、数字、点号、中划线或下划线，且须以字母或数字开头（1-64 字符）',
    )
  }
  return `${base}.md`
}

/**
 * 分层作用域规则引擎（RulesRegistryService）
 * - 扫描全局（~/.gemini/config/rules、~/.agents/rules、~/.erj-code/rules）与工作区（.erj-code/rules、.agents/rules、AGENTS.md、CLAUDE.md）
 * - 严格 realpathSync 沙箱拦截符号链接越界，坏文件显式入诊断列表
 * - 本地启用/禁用状态持久化至 <storageBaseDir>/rules-state.json，避免弄脏团队 Git 仓库
 */
export class RuleRegistryService {
  private readonly globalRuleRoots: RuleRootSpec[]
  private readonly writableGlobalDir: string
  private readonly overridesFilePath: string
  private workspaceRoot = ''
  private readonly indexedById = new Map<string, IndexedRuleRecord>()
  private diagnostics: RuleDiagnostic[] = []
  private localOverrides: Record<string, boolean> = {}
  private overridesLoaded = false

  constructor(
    storageBaseDir: string,
    options?: {
      globalRuleRoots?: RuleRootSpec[]
      writableGlobalDir?: string
    },
  ) {
    this.overridesFilePath = path.join(storageBaseDir, 'rules-state.json')
    if (options?.globalRuleRoots) {
      this.globalRuleRoots = options.globalRuleRoots
      this.writableGlobalDir =
        options.writableGlobalDir ||
        options.globalRuleRoots.find((r) => r.writable)?.dir ||
        path.join(storageBaseDir, 'rules')
    } else {
      const home = os.homedir()
      const defaultWritable = path.join(home, '.erj-code', 'rules')
      this.writableGlobalDir = options?.writableGlobalDir || defaultWritable
      this.globalRuleRoots = [
        {
          dir: path.join(home, '.gemini', 'config', 'rules'),
          displayBase: '~/.gemini/config/rules',
          writable: false,
        },
        {
          dir: path.join(home, '.agents', 'rules'),
          displayBase: '~/.agents/rules',
          writable: false,
        },
        {
          dir: this.writableGlobalDir,
          displayBase: '~/.erj-code/rules',
          writable: true,
        },
      ]
    }
  }

  private async ensureOverridesLoaded(): Promise<void> {
    if (this.overridesLoaded) return
    this.overridesLoaded = true
    try {
      const raw = await fsp.readFile(this.overridesFilePath, 'utf8')
      const parsed = JSON.parse(raw) as Partial<PersistedRuleOverrides>
      if (parsed && typeof parsed.overrides === 'object' && parsed.overrides) {
        this.localOverrides = { ...parsed.overrides }
      }
    } catch {
      this.localOverrides = {}
    }
  }

  private async saveOverrides(): Promise<void> {
    await fsp.mkdir(path.dirname(this.overridesFilePath), { recursive: true })
    const tmpPath = `${this.overridesFilePath}.${process.pid}.tmp`
    const payload: PersistedRuleOverrides = { overrides: this.localOverrides }
    await fsp.writeFile(tmpPath, JSON.stringify(payload, null, 2), 'utf8')
    await fsp.rename(tmpPath, this.overridesFilePath)
  }

  getCatalogSnapshot(): RuleCatalogSnapshot {
    const triggerRank: Record<RuleTriggerMode, number> = {
      always_on: 0,
      glob: 1,
      manual: 2,
    }
    const rules = Array.from(this.indexedById.values())
      .map((rec) => rec.summary)
      .sort((a, b) => {
        if (a.scope !== b.scope) return a.scope === 'workspace' ? -1 : 1
        if (a.trigger !== b.trigger) return triggerRank[a.trigger] - triggerRank[b.trigger]
        return a.title.localeCompare(b.title)
      })

    const totalEnabledAlwaysChars = rules
      .filter((r) => r.enabled && r.trigger === 'always_on')
      .reduce((sum, r) => sum + Math.min(r.charCount, MAX_SINGLE_RULE_CHARS), 0)

    return {
      workspaceRoot: this.workspaceRoot,
      rules,
      diagnostics: [...this.diagnostics],
      totalEnabledAlwaysChars,
    }
  }

  /**
   * 扫描全局规则与指定工作区规则，重建索引并合并本地启停覆盖状态
   */
  async scan(workspaceRoot: string): Promise<RuleCatalogSnapshot> {
    await this.ensureOverridesLoaded()
    this.workspaceRoot = workspaceRoot.trim()
    this.indexedById.clear()
    this.diagnostics = []

    for (const root of this.globalRuleRoots) {
      await this.scanDirectory(root.dir, 'global', root.displayBase, root.writable)
    }

    if (this.workspaceRoot) {
      await this.scanDirectory(
        path.join(this.workspaceRoot, '.erj-code', 'rules'),
        'workspace',
        '.erj-code/rules',
        false,
      )
      await this.scanDirectory(
        path.join(this.workspaceRoot, '.agents', 'rules'),
        'workspace',
        '.agents/rules',
        true,
      )
      await this.scanLegacyWorkspaceGuides(this.workspaceRoot)
    }

    return this.getCatalogSnapshot()
  }

  /**
   * 合并本机全局规则与 SSH 远端工作区规则快照（保留本机 rules-state.json 启停覆盖）
   */
  async applyRemoteWorkspaceSnapshot(
    workspaceUri: string,
    remoteSnapshot: RuleCatalogSnapshot,
    details: Record<string, RuleDetailResult>,
  ): Promise<RuleCatalogSnapshot> {
    await this.scan('')
    this.workspaceRoot = workspaceUri.trim()

    for (const rule of remoteSnapshot.rules) {
      if (rule.scope !== 'workspace') continue
      const detail = details[rule.id]
      const enabledByDefault = rule.enabled
      const enabled =
        rule.id in this.localOverrides ? Boolean(this.localOverrides[rule.id]) : enabledByDefault
      this.indexedById.set(rule.id, {
        summary: { ...rule, enabled },
        filePath: rule.relativePath,
        body: detail?.body ?? '',
        rawContent: detail?.rawContent ?? '',
        enabledByDefault,
      })
    }

    for (const diag of remoteSnapshot.diagnostics) {
      if (diag.scope === 'workspace') {
        this.diagnostics.push({ ...diag })
      }
    }

    return this.getCatalogSnapshot()
  }

  /**
   * 读取单条规则详情（供可视化查看与编辑）
   */
  async readRuleDetail(ruleId: string): Promise<RuleDetailResult> {
    const rec = this.indexedById.get(ruleId)
    if (!rec) {
      throw new Error(`未找到指定规则: ${ruleId}`)
    }
    return {
      summary: { ...rec.summary },
      body: rec.body,
      rawContent: rec.rawContent,
    }
  }

  /**
   * 本地启停单条规则（仅记录本地覆盖状态，不修改仓库内原始 Markdown 文件）
   */
  async toggleRule(ruleId: string, enabled: boolean): Promise<RuleCatalogSnapshot> {
    await this.ensureOverridesLoaded()
    const rec = this.indexedById.get(ruleId)
    if (!rec) {
      throw new Error(`未找到指定规则: ${ruleId}`)
    }
    if (enabled === rec.enabledByDefault) {
      delete this.localOverrides[ruleId]
    } else {
      this.localOverrides[ruleId] = enabled
    }
    rec.summary.enabled = enabled
    await this.saveOverrides()
    return this.getCatalogSnapshot()
  }

  /**
   * 可视化新建或保存规则文件（写入 ~/.erj-code/rules/ 或 <workspace>/.agents/rules/）
   */
  async saveRule(input: RuleSaveInput): Promise<{
    catalog: RuleCatalogSnapshot
    savedRule: DiscoveredRuleSummary
  }> {
    const title = input.title.trim()
    const body = input.body.trim()
    if (!title) throw new Error('规则标题不能为空')
    if (!body) throw new Error('规则正文不能为空')
    if (input.trigger === 'glob') {
      const cleanGlobs = (input.globs || []).map((g) => g.trim()).filter(Boolean)
      if (cleanGlobs.length === 0) {
        throw new Error('路径匹配模式至少需要填写一条 Glob 规则（如 src/**/*.vue）')
      }
    }

    const fileName = normalizeRuleFileName(input.fileName)
    let targetDir: string
    let displayBase: string
    if (input.scope === 'workspace') {
      if (!this.workspaceRoot) {
        throw new Error('当前未关联本地项目工作区，无法创建工作区级规则；请改选「全局规则」')
      }
      targetDir = path.join(this.workspaceRoot, '.agents', 'rules')
      displayBase = '.agents/rules'
    } else {
      targetDir = this.writableGlobalDir
      displayBase = '~/.erj-code/rules'
    }

    // 若是更新已有规则且更换了文件名，校验原规则可写并在新文件落盘后清理旧文件
    let previousFilePath: string | null = null
    if (input.id) {
      const prev = this.indexedById.get(input.id)
      if (prev) {
        if (prev.summary.readonly) {
          throw new Error('该规则为只读兼容规范，暂不支持直接覆写，可新建同名规则覆盖或禁用')
        }
        previousFilePath = prev.filePath
      }
    }

    await fsp.mkdir(targetDir, { recursive: true })
    const canonicalDir = fs.realpathSync(targetDir)
    const targetPath = path.join(canonicalDir, fileName)
    if (!isInsideRoot(canonicalDir, targetPath)) {
      throw new Error('安全拦截：规则目标路径越出允许目录')
    }

    const serialized = serializeRuleMarkdown({
      ...input,
      title,
      description: input.description.trim() || title,
      fileName,
      body,
    })
    const tmpPath = `${targetPath}.${process.pid}.tmp`
    await fsp.writeFile(tmpPath, serialized, 'utf8')
    await fsp.rename(tmpPath, targetPath)

    if (
      previousFilePath &&
      path.resolve(previousFilePath).toLowerCase() !== path.resolve(targetPath).toLowerCase()
    ) {
      await fsp.rm(previousFilePath, { force: true }).catch(() => undefined)
    }

    const catalog = await this.scan(this.workspaceRoot)
    const expectedId = `${input.scope}:${displayBase}/${fileName}`
    const savedRule =
      catalog.rules.find((r) => r.id === expectedId) ||
      catalog.rules.find((r) => r.scope === input.scope && r.name === fileName.replace(/\.md$/i, ''))
    if (!savedRule) {
      throw new Error('规则已写入但未通过扫描校验，请检查诊断提示')
    }
    return { catalog, savedRule }
  }

  /**
   * 删除用户可写规则文件（仅允许删除非只读规则）
   */
  async deleteRule(ruleId: string): Promise<RuleCatalogSnapshot> {
    await this.ensureOverridesLoaded()
    const rec = this.indexedById.get(ruleId)
    if (!rec) {
      throw new Error(`未找到指定规则: ${ruleId}`)
    }
    if (rec.summary.readonly) {
      throw new Error('该规则为只读文件或遗留兼容规范，不支持直接删除，请改为禁用')
    }
    await fsp.rm(rec.filePath, { force: true })
    if (ruleId in this.localOverrides) {
      delete this.localOverrides[ruleId]
      await this.saveOverrides()
    }
    return this.scan(this.workspaceRoot)
  }

  /**
   * 按当前会话上下文解析需要注入的激活规则（支持总字符预算控制、独立会话隔离与增量去重）
   */
  resolveRulesForContext(params: {
    hasWorkspace: boolean
    targetPaths?: string[]
    manualRuleIds?: string[]
    alreadyInjectedIds?: Set<string>
    includeAlwaysOn?: boolean
  }): ResolvedActiveRule[] {
    const {
      hasWorkspace,
      targetPaths = [],
      manualRuleIds = [],
      alreadyInjectedIds,
      includeAlwaysOn = true,
    } = params
    const manualSet = new Set(manualRuleIds)
    const cleanPaths = Array.from(
      new Set(targetPaths.map((p) => normalizePosixPath(p)).filter(Boolean)),
    )

    const candidates: Array<{ rec: IndexedRuleRecord; reason: string; priority: number }> = []
    for (const rec of this.indexedById.values()) {
      const { summary } = rec
      if (!summary.enabled) continue
      if (!hasWorkspace && summary.scope !== 'global') continue
      if (alreadyInjectedIds?.has(summary.id)) continue

      if (summary.trigger === 'always_on') {
        if (!includeAlwaysOn) continue
        candidates.push({
          rec,
          reason: summary.legacy ? '工作区兼容常驻规范' : '常驻规则',
          priority: summary.scope === 'workspace' ? 0 : 1,
        })
      } else if (summary.trigger === 'manual') {
        if (!includeAlwaysOn || !manualSet.has(summary.id)) continue
        candidates.push({
          rec,
          reason: '本会话手动启用',
          priority: 2,
        })
      } else if (summary.trigger === 'glob') {
        const hitPath = cleanPaths.find((p) => matchAnyGlob(p, summary.globs))
        if (!hitPath) continue
        candidates.push({
          rec,
          reason: `命中路径 ${hitPath}`,
          priority: summary.scope === 'workspace' ? 3 : 4,
        })
      }
    }

    candidates.sort((a, b) => a.priority - b.priority)

    const resolved: ResolvedActiveRule[] = []
    let usedChars = 0
    for (const item of candidates) {
      const remaining = MAX_TOTAL_RULES_CHARS - usedChars
      if (remaining < 160) break

      const cap = Math.min(MAX_SINGLE_RULE_CHARS, remaining)
      const body =
        item.rec.body.length > cap
          ? `${item.rec.body.slice(0, cap)}\n... [规则正文已按上下文预算截断至 ${cap} 字符]`
          : item.rec.body
      usedChars += body.length
      resolved.push({
        id: item.rec.summary.id,
        title: item.rec.summary.title,
        scope: item.rec.summary.scope,
        trigger: item.rec.summary.trigger,
        relativePath: item.rec.summary.relativePath,
        matchedReason: item.reason,
        body,
      })
    }

    return resolved
  }

  private async scanDirectory(
    rulesDir: string,
    scope: RuleScope,
    displayBase: string,
    writable: boolean,
  ): Promise<void> {
    if (!fs.existsSync(rulesDir)) return

    let canonicalDir: string
    try {
      canonicalDir = fs.realpathSync(rulesDir)
    } catch {
      return
    }

    let entries: fs.Dirent[]
    try {
      entries = await fsp.readdir(canonicalDir, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      if (entry.name.startsWith('.') || !entry.name.toLowerCase().endsWith('.md')) {
        continue
      }
      const entryPath = path.join(canonicalDir, entry.name)
      const displayRel = `${displayBase}/${entry.name}`

      let realFile: string
      try {
        const stat = await fsp.stat(entryPath)
        if (!stat.isFile()) continue
        if (stat.size > MAX_RULE_FILE_BYTES) {
          this.diagnostics.push({
            relativePath: displayRel,
            scope,
            reason: `规则文件超过 ${Math.round(MAX_RULE_FILE_BYTES / 1024)}KB 上限，已跳过`,
          })
          continue
        }
        realFile = fs.realpathSync(entryPath)
      } catch {
        continue
      }

      if (!isInsideRoot(canonicalDir, realFile)) {
        this.diagnostics.push({
          relativePath: displayRel,
          scope,
          reason: '规则文件符号链接越出规则根目录，已拒绝加载',
        })
        continue
      }

      await this.indexSingleRuleFile({
        filePath: realFile,
        fileName: entry.name,
        relativePath: displayRel,
        scope,
        readonly: !writable,
        legacy: false,
      })
    }
  }

  /**
   * 向下兼容纳管根目录 AGENTS.md / CLAUDE.md（保持只读展示，支持本地禁用）
   */
  private async scanLegacyWorkspaceGuides(workspaceRoot: string): Promise<void> {
    let canonicalRoot: string
    try {
      canonicalRoot = fs.realpathSync(workspaceRoot)
    } catch {
      return
    }

    for (const guideFile of ['AGENTS.md', 'CLAUDE.md']) {
      const candidate = path.join(canonicalRoot, guideFile)
      if (!fs.existsSync(candidate)) continue

      let realFile: string
      try {
        const stat = await fsp.stat(candidate)
        if (!stat.isFile() || stat.size > MAX_RULE_FILE_BYTES) continue
        realFile = fs.realpathSync(candidate)
      } catch {
        continue
      }

      if (!isInsideRoot(canonicalRoot, realFile)) continue

      await this.indexSingleRuleFile({
        filePath: realFile,
        fileName: guideFile,
        relativePath: guideFile,
        scope: 'workspace',
        readonly: true,
        legacy: true,
      })
    }
  }

  private async indexSingleRuleFile(params: {
    filePath: string
    fileName: string
    relativePath: string
    scope: RuleScope
    readonly: boolean
    legacy: boolean
  }): Promise<void> {
    const { filePath, fileName, relativePath, scope, readonly, legacy } = params
    let rawContent: string
    try {
      rawContent = await fsp.readFile(filePath, 'utf8')
    } catch (err) {
      this.diagnostics.push({
        relativePath,
        scope,
        reason: `读取失败: ${err instanceof Error ? err.message : String(err)}`,
      })
      return
    }

    if (rawContent.includes('\u0000')) {
      this.diagnostics.push({
        relativePath,
        scope,
        reason: '检测到二进制内容，已跳过加载',
      })
      return
    }

    const parsed = parseRuleMarkdown(rawContent, fileName)
    if (!parsed.ok) {
      this.diagnostics.push({
        relativePath,
        scope,
        reason: parsed.reason,
      })
      return
    }

    const id = `${scope}:${relativePath}`
    const override = this.localOverrides[id]
    const enabled = override !== undefined ? override : parsed.data.enabledByDefault

    const summary: DiscoveredRuleSummary = {
      id,
      name: fileName.replace(/\.md$/i, ''),
      title: parsed.data.title,
      description: parsed.data.description,
      scope,
      trigger: parsed.data.trigger,
      globs: parsed.data.globs,
      relativePath,
      enabled,
      readonly,
      legacy: legacy || undefined,
      charCount: parsed.data.body.length,
    }

    this.indexedById.set(id, {
      summary,
      filePath,
      body: parsed.data.body,
      rawContent,
      enabledByDefault: parsed.data.enabledByDefault,
    })
  }
}
