import crypto from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import type {
  HookCatalogSnapshot,
  HookDefinition,
  HookDiagnostic,
  HookSaveInput,
  HookScope,
  WorkspaceHookTrustState,
} from '../../ipc/protocol'
import { normalizePathKey } from '../git/git-exec'

const MIN_TIMEOUT_MS = 1_000
const DEFAULT_TIMEOUT_MS = 15_000
const MAX_TIMEOUT_MS = 60_000

const HookItemSchema = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  name: z.string().trim().min(1).max(80),
  event: z.enum(['SessionStart', 'PreToolUse', 'PostToolUse', 'Stop']),
  enabled: z.boolean().optional().default(true),
  toolMatcher: z.string().max(240).optional(),
  pathGlob: z.string().max(320).optional(),
  command: z.string().trim().min(1).max(4000),
  timeoutMs: z.number().int().min(MIN_TIMEOUT_MS).max(MAX_TIMEOUT_MS).optional(),
  failOpen: z.boolean().optional(),
  description: z.string().max(300).optional(),
})

const HookConfigFileSchema = z.object({
  version: z.number().int().optional(),
  hooks: z.array(HookItemSchema),
})

interface PersistedTrustedWorkspaces {
  /** key = 归一化工作区路径, value = 已信任的 .agents/hooks.json SHA-256 哈希 */
  trustedHashes: Record<string, string>
}

function sha256Text(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex')
}

function clampTimeout(raw?: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return DEFAULT_TIMEOUT_MS
  return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.round(raw)))
}

/**
 * Hooks 双作用域存储与工作区 SHA-256 供应链信任管理器
 * - 全局 Hooks：存放在 <storageBaseDir>/hooks.json（用户本机维护，默认信任执行）
 * - 工作区 Hooks：存放在 <workspace>/.agents/hooks.json（随仓共享，首次发现或文件内容变化时须显式信任）
 */
export class HookStoreService {
  private readonly globalHooksPath: string
  private readonly trustStorePath: string
  private workspaceRoot = ''
  private globalHooks: HookDefinition[] = []
  private workspaceHooks: HookDefinition[] = []
  private workspaceConfigHash = ''
  private trustedHashes: Record<string, string> = {}
  private trustLoaded = false
  private diagnostics: HookDiagnostic[] = []

  constructor(private readonly storageBaseDir: string) {
    this.globalHooksPath = path.join(storageBaseDir, 'hooks.json')
    this.trustStorePath = path.join(storageBaseDir, 'trusted-hook-workspaces.json')
  }

  private getWorkspaceHooksPath(root: string): string {
    return path.join(root, '.agents', 'hooks.json')
  }

  private async ensureTrustLoaded(): Promise<void> {
    if (this.trustLoaded) return
    this.trustLoaded = true
    try {
      const raw = await fsp.readFile(this.trustStorePath, 'utf8')
      const parsed = JSON.parse(raw) as Partial<PersistedTrustedWorkspaces>
      if (parsed && typeof parsed.trustedHashes === 'object' && parsed.trustedHashes) {
        this.trustedHashes = { ...parsed.trustedHashes }
      }
    } catch {
      this.trustedHashes = {}
    }
  }

  private async persistTrustedHashes(): Promise<void> {
    await fsp.mkdir(path.dirname(this.trustStorePath), { recursive: true })
    const tmpPath = `${this.trustStorePath}.${process.pid}.tmp`
    const payload: PersistedTrustedWorkspaces = { trustedHashes: this.trustedHashes }
    await fsp.writeFile(tmpPath, JSON.stringify(payload, null, 2), 'utf8')
    await fsp.rename(tmpPath, this.trustStorePath)
  }

  private async writeHookConfigFile(
    filePath: string,
    hooks: HookDefinition[],
  ): Promise<string> {
    await fsp.mkdir(path.dirname(filePath), { recursive: true })
    const cleanHooks = hooks.map((item) => ({
      id: item.id,
      name: item.name,
      event: item.event,
      enabled: item.enabled,
      ...(item.toolMatcher?.trim() ? { toolMatcher: item.toolMatcher.trim() } : {}),
      ...(item.pathGlob?.trim() ? { pathGlob: item.pathGlob.trim() } : {}),
      command: item.command.trim(),
      timeoutMs: clampTimeout(item.timeoutMs),
      failOpen: item.failOpen !== false,
      ...(item.description?.trim() ? { description: item.description.trim() } : {}),
    }))
    const content = `${JSON.stringify({ version: 1, hooks: cleanHooks }, null, 2)}\n`
    const tmpPath = `${filePath}.${process.pid}.tmp`
    await fsp.writeFile(tmpPath, content, 'utf8')
    await fsp.rename(tmpPath, filePath)
    return sha256Text(content)
  }

  private async readHookConfigFile(
    filePath: string,
    scope: HookScope,
    displayPath: string,
  ): Promise<{ hooks: HookDefinition[]; hash: string }> {
    if (!fs.existsSync(filePath)) {
      return { hooks: [], hash: '' }
    }
    let raw: string
    try {
      raw = await fsp.readFile(filePath, 'utf8')
    } catch (err) {
      this.diagnostics.push({
        scope,
        sourcePath: displayPath,
        reason: `读取失败: ${err instanceof Error ? err.message : String(err)}`,
      })
      return { hooks: [], hash: '' }
    }

    const hash = sha256Text(raw)
    let json: unknown
    try {
      json = JSON.parse(raw)
    } catch (err) {
      this.diagnostics.push({
        scope,
        sourcePath: displayPath,
        reason: `JSON 语法无效: ${err instanceof Error ? err.message : String(err)}`,
      })
      return { hooks: [], hash }
    }

    const parsed = HookConfigFileSchema.safeParse(json)
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]
      this.diagnostics.push({
        scope,
        sourcePath: displayPath,
        reason: `配置字段校验失败: ${firstIssue?.path.join('.') || 'hooks'} ${firstIssue?.message || ''}`.trim(),
      })
      return { hooks: [], hash }
    }

    const hooks: HookDefinition[] = parsed.data.hooks.map((item, idx) => ({
      id: item.id || `${scope}_hook_${idx + 1}`,
      name: item.name,
      event: item.event,
      scope,
      enabled: item.enabled !== false,
      toolMatcher: item.toolMatcher?.trim() || undefined,
      pathGlob: item.pathGlob?.trim() || undefined,
      command: item.command.trim(),
      timeoutMs: clampTimeout(item.timeoutMs),
      failOpen: item.failOpen !== false,
      description: item.description?.trim() || undefined,
    }))
    return { hooks, hash }
  }

  isWorkspaceTrusted(): boolean {
    if (!this.workspaceRoot || !this.workspaceConfigHash) return true
    const key = normalizePathKey(this.workspaceRoot)
    return this.trustedHashes[key] === this.workspaceConfigHash
  }

  getSnapshot(): HookCatalogSnapshot {
    const hasWorkspaceHooks = this.workspaceHooks.length > 0
    const trusted = !hasWorkspaceHooks || this.isWorkspaceTrusted()
    const trustState: WorkspaceHookTrustState = {
      workspaceRoot: this.workspaceRoot,
      hasWorkspaceHooks,
      trusted,
      configHash: this.workspaceConfigHash,
      pendingHooks: trusted ? [] : this.workspaceHooks.map((h) => ({ ...h })),
    }
    return {
      workspaceRoot: this.workspaceRoot,
      globalHooks: this.globalHooks.map((h) => ({ ...h })),
      workspaceHooks: this.workspaceHooks.map((h) => ({ ...h })),
      trustState,
      diagnostics: [...this.diagnostics],
    }
  }

  /**
   * 扫描全局与工作区 Hooks 配置并核对信任指纹
   */
  async reload(workspaceRoot: string): Promise<HookCatalogSnapshot> {
    await this.ensureTrustLoaded()
    this.workspaceRoot = workspaceRoot.trim()
    this.diagnostics = []

    const globalLoaded = await this.readHookConfigFile(
      this.globalHooksPath,
      'global',
      '~/.erj-code/hooks.json',
    )
    this.globalHooks = globalLoaded.hooks

    if (this.workspaceRoot) {
      const wsLoaded = await this.readHookConfigFile(
        this.getWorkspaceHooksPath(this.workspaceRoot),
        'workspace',
        '.agents/hooks.json',
      )
      this.workspaceHooks = wsLoaded.hooks
      this.workspaceConfigHash = wsLoaded.hash
    } else {
      this.workspaceHooks = []
      this.workspaceConfigHash = ''
    }

    return this.getSnapshot()
  }

  /**
   * 合并本机全局 Hooks 与 SSH 远端工作区 Hooks 快照（信任指纹统一落盘在本机 trusted-hook-workspaces.json）
   */
  async applyRemoteWorkspaceSnapshot(
    workspaceUri: string,
    remote: {
      workspaceHooks: HookDefinition[]
      configHash: string
      diagnostics: HookDiagnostic[]
    },
    options?: { autoTrust?: boolean },
  ): Promise<HookCatalogSnapshot> {
    await this.reload('')
    this.workspaceRoot = workspaceUri.trim()
    this.workspaceHooks = remote.workspaceHooks.map((h) => ({ ...h }))
    this.workspaceConfigHash = remote.configHash || ''
    for (const diag of remote.diagnostics) {
      this.diagnostics.push({ ...diag })
    }
    if (options?.autoTrust && this.workspaceRoot && this.workspaceConfigHash) {
      this.trustedHashes[normalizePathKey(this.workspaceRoot)] = this.workspaceConfigHash
      await this.persistTrustedHashes()
    }
    return this.getSnapshot()
  }

  /**
   * 仅返回当前已信任且启用的工作区级 Hooks（供 SSH 远程会话使用，避免下发 Windows 本机全局 Hook）
   */
  getExecutableWorkspaceHooksOnly(expectedWorkspaceUri?: string): HookDefinition[] {
    if (!this.workspaceRoot || !this.isWorkspaceTrusted()) return []
    if (
      expectedWorkspaceUri &&
      normalizePathKey(expectedWorkspaceUri) !== normalizePathKey(this.workspaceRoot)
    ) {
      return []
    }
    return this.workspaceHooks.filter((h) => h.enabled)
  }

  /**
   * 获取当前允许执行的全部 Hooks（不关联项目或仓库未信任时仅返回全局 Hooks）
   */
  getExecutableHooks(hasWorkspace: boolean): HookDefinition[] {
    const activeGlobal = this.globalHooks.filter((h) => h.enabled)
    if (!hasWorkspace || !this.workspaceRoot || !this.isWorkspaceTrusted()) {
      return activeGlobal
    }
    const activeWorkspace = this.workspaceHooks.filter((h) => h.enabled)
    return [...activeGlobal, ...activeWorkspace]
  }

  /**
   * 按 ID 查找 Hook 定义（供试运行 Dry-run 使用）
   */
  findHookById(hookId: string): HookDefinition | undefined {
    return (
      this.globalHooks.find((h) => h.id === hookId) ||
      this.workspaceHooks.find((h) => h.id === hookId)
    )
  }

  /**
   * 用户显式信任当前工作区的 .agents/hooks.json 配置指纹
   */
  async trustCurrentWorkspace(): Promise<HookCatalogSnapshot> {
    await this.ensureTrustLoaded()
    if (!this.workspaceRoot) {
      throw new Error('当前未关联本地项目工作区')
    }
    if (this.workspaceConfigHash) {
      this.trustedHashes[normalizePathKey(this.workspaceRoot)] = this.workspaceConfigHash
      await this.persistTrustedHashes()
    }
    return this.getSnapshot()
  }

  /**
   * 新增或更新全局 / 工作区 Hook（用户在 UI 中亲手保存工作区 Hook 时自动更新信任指纹）
   */
  async saveHook(input: HookSaveInput): Promise<{
    catalog: HookCatalogSnapshot
    savedHook: HookDefinition
  }> {
    await this.ensureTrustLoaded()
    const cleanName = input.name.trim()
    const cleanCmd = input.command.trim()
    if (!cleanName) throw new Error('Hook 名称不能为空')
    if (!cleanCmd) throw new Error('Hook 执行命令不能为空')
    if (input.scope === 'workspace' && !this.workspaceRoot) {
      throw new Error('当前未关联本地项目工作区，无法创建工作区级 Hook；请改选「全局 Hook」')
    }

    const nextHook: HookDefinition = {
      id: input.id?.trim() || `hk_${crypto.randomUUID().slice(0, 10)}`,
      name: cleanName,
      event: input.event,
      scope: input.scope,
      enabled: input.enabled !== false,
      toolMatcher: input.toolMatcher?.trim() || undefined,
      pathGlob: input.pathGlob?.trim() || undefined,
      command: cleanCmd,
      timeoutMs: clampTimeout(input.timeoutMs),
      failOpen: input.failOpen !== false,
      description: input.description?.trim() || undefined,
    }

    const targetList =
      input.scope === 'workspace' ? [...this.workspaceHooks] : [...this.globalHooks]
    const existingIdx = targetList.findIndex((item) => item.id === nextHook.id)
    if (existingIdx >= 0) {
      targetList[existingIdx] = nextHook
    } else {
      targetList.push(nextHook)
    }

    if (input.scope === 'workspace') {
      const nextHash = await this.writeHookConfigFile(
        this.getWorkspaceHooksPath(this.workspaceRoot),
        targetList,
      )
      this.workspaceHooks = targetList
      this.workspaceConfigHash = nextHash
      this.trustedHashes[normalizePathKey(this.workspaceRoot)] = nextHash
      await this.persistTrustedHashes()
    } else {
      await this.writeHookConfigFile(this.globalHooksPath, targetList)
      this.globalHooks = targetList
    }

    return {
      catalog: this.getSnapshot(),
      savedHook: nextHook,
    }
  }

  async toggleHook(
    hookId: string,
    scope: HookScope,
    enabled: boolean,
  ): Promise<HookCatalogSnapshot> {
    const list = scope === 'workspace' ? this.workspaceHooks : this.globalHooks
    const hit = list.find((h) => h.id === hookId)
    if (!hit) {
      throw new Error(`未找到指定 Hook: ${hookId}`)
    }
    const { catalog } = await this.saveHook({ ...hit, enabled })
    return catalog
  }

  async deleteHook(hookId: string, scope: HookScope): Promise<HookCatalogSnapshot> {
    await this.ensureTrustLoaded()
    const sourceList = scope === 'workspace' ? this.workspaceHooks : this.globalHooks
    const nextList = sourceList.filter((h) => h.id !== hookId)
    if (nextList.length === sourceList.length) {
      return this.getSnapshot()
    }

    if (scope === 'workspace') {
      if (!this.workspaceRoot) throw new Error('当前未关联本地项目工作区')
      const nextHash = await this.writeHookConfigFile(
        this.getWorkspaceHooksPath(this.workspaceRoot),
        nextList,
      )
      this.workspaceHooks = nextList
      this.workspaceConfigHash = nextHash
      this.trustedHashes[normalizePathKey(this.workspaceRoot)] = nextHash
      await this.persistTrustedHashes()
    } else {
      await this.writeHookConfigFile(this.globalHooksPath, nextList)
      this.globalHooks = nextList
    }

    return this.getSnapshot()
  }
}
