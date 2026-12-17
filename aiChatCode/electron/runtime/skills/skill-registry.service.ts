import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type {
  DiscoveredSkillSummary,
  SkillCatalogSnapshot,
  SkillDetailResult,
  SkillDiagnostic,
  SkillScope,
} from '../../ipc/protocol'
import { parseSkillMarkdown } from './skill-frontmatter.parser'

const MAX_SKILL_CONTENT_CHARS = 24_000
const MAX_RESOURCE_FILES = 30
const MAX_RESOURCE_FILE_BYTES = 256 * 1024
const IGNORED_SKILL_ENTRIES = new Set(['node_modules', '.git', '.DS_Store'])

interface IndexedSkillRecord {
  summary: DiscoveredSkillSummary
  skillDirRealpath: string
  skillFilePath: string
}

function isInsideRoot(rootRealpath: string, targetPath: string): boolean {
  const rel = path.relative(rootRealpath, targetPath)
  return Boolean(rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel)))
}

async function listSkillResources(
  skillDirRealpath: string,
): Promise<string[]> {
  const files: string[] = []

  const walk = async (dirPath: string, depth: number): Promise<void> => {
    if (depth > 3 || files.length >= MAX_RESOURCE_FILES) return
    let entries: fs.Dirent[]
    try {
      entries = await fsp.readdir(dirPath, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      if (files.length >= MAX_RESOURCE_FILES) return
      if (entry.name.startsWith('.') || IGNORED_SKILL_ENTRIES.has(entry.name)) {
        continue
      }
      const fullPath = path.join(dirPath, entry.name)
      const relPosix = path
        .relative(skillDirRealpath, fullPath)
        .split(path.sep)
        .join('/')
      if (relPosix.toLowerCase() === 'skill.md') continue

      if (entry.isDirectory()) {
        await walk(fullPath, depth + 1)
        continue
      }

      if (entry.isFile()) {
        files.push(relPosix)
      }
    }
  }

  await walk(skillDirRealpath, 1)
  return files.sort((a, b) => a.localeCompare(b))
}

export interface SkillRootSpec {
  dir: string
  displayBase: string
}

export interface RemoteSkillReader {
  readDetail: (name: string) => Promise<SkillDetailResult>
  readResource: (
    name: string,
    resourcePath: string,
  ) => Promise<{ relativePath: string; content: string }>
}

/**
 * `.agents/skills/<name>/SKILL.md` 两阶段渐进式技能引擎
 * - Stage 1：低开销扫描 Frontmatter 索引（供 System Prompt 与 UI 展示），非法文件显式记录诊断
 * - Stage 2：按需读取完整 SKILL.md 正文与受目录边界校验保护的附属参考文件
 */
export class SkillRegistryService {
  private readonly globalSkillsRoots: SkillRootSpec[]
  private workspaceRoot = ''
  private readonly indexedByName = new Map<string, IndexedSkillRecord>()
  private diagnostics: SkillDiagnostic[] = []
  private remoteReader: RemoteSkillReader | null = null

  constructor(options?: {
    globalSkillsRoot?: string | null
    globalSkillsRoots?: SkillRootSpec[]
  }) {
    if (options?.globalSkillsRoots !== undefined) {
      this.globalSkillsRoots = options.globalSkillsRoots
    } else if (options?.globalSkillsRoot === null) {
      this.globalSkillsRoots = []
    } else if (typeof options?.globalSkillsRoot === 'string') {
      this.globalSkillsRoots = [
        { dir: options.globalSkillsRoot, displayBase: '~/.erj-code/skills' },
      ]
    } else {
      const home = os.homedir()
      // 按优先级升序扫描：Antigravity 全局技能 -> 通用 ~/.agents/skills -> ~/.erj-code/skills（后者与工作区覆盖前者）
      this.globalSkillsRoots = [
        {
          dir: path.join(home, '.gemini', 'config', 'skills'),
          displayBase: '~/.gemini/config/skills',
        },
        {
          dir: path.join(home, '.agents', 'skills'),
          displayBase: '~/.agents/skills',
        },
        {
          dir: path.join(home, '.erj-code', 'skills'),
          displayBase: '~/.erj-code/skills',
        },
      ]
    }
  }

  getCatalogSnapshot(): SkillCatalogSnapshot {
    const skills = Array.from(this.indexedByName.values())
      .map((item) => item.summary)
      .sort((a, b) => {
        if (a.scope !== b.scope) return a.scope === 'workspace' ? -1 : 1
        return a.name.localeCompare(b.name)
      })
    return {
      workspaceRoot: this.workspaceRoot,
      skills,
      diagnostics: [...this.diagnostics],
    }
  }

  hasSkills(): boolean {
    return this.indexedByName.size > 0
  }

  /**
   * 扫描指定工作区及可选全局技能目录，重建 Stage 1 索引（工作区同名技能优先覆盖全局技能）
   */
  async scan(workspaceRoot: string): Promise<SkillCatalogSnapshot> {
    this.remoteReader = null
    this.workspaceRoot = workspaceRoot
    this.indexedByName.clear()
    this.diagnostics = []

    const roots: Array<{ dir: string; scope: SkillScope; displayBase: string }> =
      this.globalSkillsRoots.map((root) => ({
        dir: root.dir,
        scope: 'global',
        displayBase: root.displayBase,
      }))
    if (workspaceRoot) {
      roots.push({
        dir: path.join(workspaceRoot, '.agents', 'skills'),
        scope: 'workspace',
        displayBase: '.agents/skills',
      })
    }

    for (const target of roots) {
      await this.scanRootDirectory(target.dir, target.scope, target.displayBase)
    }

    return this.getCatalogSnapshot()
  }

  /**
   * 合并本机全局技能与 SSH 远端工作区技能索引（远端同名覆盖本机全局）
   */
  async applyRemoteWorkspaceSnapshot(
    workspaceUri: string,
    remoteSnapshot: SkillCatalogSnapshot,
    remoteReader: RemoteSkillReader,
  ): Promise<SkillCatalogSnapshot> {
    await this.scan('')
    this.workspaceRoot = workspaceUri.trim()
    this.remoteReader = remoteReader

    for (const skill of remoteSnapshot.skills) {
      if (skill.scope !== 'workspace') continue
      this.indexedByName.set(skill.name, {
        summary: { ...skill, resourceFiles: [...skill.resourceFiles] },
        skillDirRealpath: '',
        skillFilePath: '',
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
   * Stage 2：按需加载指定技能的完整 SKILL.md 正文
   */
  async loadSkillDetail(name: string): Promise<SkillDetailResult> {
    const cleanName = name.trim()
    const record = this.indexedByName.get(cleanName)
    if (!record) {
      const available = Array.from(this.indexedByName.keys())
      const hint =
        available.length > 0
          ? `可用技能: ${available.join(', ')}`
          : '当前工作区尚未发现任何可用技能'
      throw new Error(`未找到技能 "${cleanName}"。${hint}`)
    }

    if (record.summary.scope === 'workspace' && this.remoteReader && !record.skillFilePath) {
      return this.remoteReader.readDetail(cleanName)
    }

    const raw = await fsp.readFile(record.skillFilePath, 'utf8')
    const parsed = parseSkillMarkdown(raw)
    if (!parsed.ok) {
      throw new Error(`技能 "${cleanName}" 解析失败: ${parsed.reason}`)
    }

    const body =
      parsed.data.body.length > MAX_SKILL_CONTENT_CHARS
        ? `${parsed.data.body.slice(0, MAX_SKILL_CONTENT_CHARS)}\n\n... [技能正文已截断至 ${MAX_SKILL_CONTENT_CHARS} 字符]`
        : parsed.data.body

    return {
      summary: record.summary,
      body,
      resourceFiles: [...record.summary.resourceFiles],
    }
  }

  /**
   * Stage 2：在技能目录沙箱内安全读取附属参考文件（严格阻止 ../ 与符号链接越狱）
   */
  async loadSkillResource(
    name: string,
    resourcePath: string,
  ): Promise<{ relativePath: string; content: string }> {
    const cleanName = name.trim()
    const record = this.indexedByName.get(cleanName)
    if (!record) {
      throw new Error(`未找到技能 "${cleanName}"`)
    }

    if (record.summary.scope === 'workspace' && this.remoteReader && !record.skillDirRealpath) {
      return this.remoteReader.readResource(cleanName, resourcePath)
    }

    const cleanRel = resourcePath.trim()
    if (!cleanRel || path.isAbsolute(cleanRel)) {
      throw new Error(`技能附属文件路径必须为相对路径: ${resourcePath}`)
    }

    const candidate = path.resolve(record.skillDirRealpath, cleanRel)
    if (!isInsideRoot(record.skillDirRealpath, candidate)) {
      throw new Error(`安全拦截: 禁止越界访问技能目录外文件 (${resourcePath})`)
    }

    let realFile: string
    try {
      realFile = fs.realpathSync(candidate)
    } catch {
      throw new Error(`技能 "${cleanName}" 内未找到参考文件: ${resourcePath}`)
    }

    if (!isInsideRoot(record.skillDirRealpath, realFile)) {
      throw new Error(`安全拦截: 符号链接指向技能目录外部 (${resourcePath})`)
    }

    const stat = await fsp.stat(realFile)
    if (!stat.isFile()) {
      throw new Error(`目标路径不是可读文件: ${resourcePath}`)
    }
    if (stat.size > MAX_RESOURCE_FILE_BYTES) {
      throw new Error(
        `参考文件超过单次读取上限 (${Math.round(MAX_RESOURCE_FILE_BYTES / 1024)}KB): ${resourcePath}`,
      )
    }

    const content = await fsp.readFile(realFile, 'utf8')
    if (content.includes('\u0000')) {
      throw new Error(`不支持将二进制文件作为技能参考正文加载: ${resourcePath}`)
    }

    const normalizedRel = path
      .relative(record.skillDirRealpath, realFile)
      .split(path.sep)
      .join('/')

    return {
      relativePath: normalizedRel,
      content:
        content.length > MAX_SKILL_CONTENT_CHARS
          ? `${content.slice(0, MAX_SKILL_CONTENT_CHARS)}\n\n... [参考文档已截断至 ${MAX_SKILL_CONTENT_CHARS} 字符]`
          : content,
    }
  }

  private async scanRootDirectory(
    skillsRootDir: string,
    scope: SkillScope,
    displayBase: string,
  ): Promise<void> {
    if (!fs.existsSync(skillsRootDir)) return

    let canonicalSkillsRoot: string
    try {
      canonicalSkillsRoot = fs.realpathSync(skillsRootDir)
    } catch {
      return
    }

    let entries: fs.Dirent[]
    try {
      entries = await fsp.readdir(canonicalSkillsRoot, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      if (entry.name.startsWith('.') || IGNORED_SKILL_ENTRIES.has(entry.name)) {
        continue
      }
      const entryPath = path.join(canonicalSkillsRoot, entry.name)
      const displayRel = `${displayBase}/${entry.name}/SKILL.md`

      let skillDirRealpath: string
      try {
        const stat = await fsp.stat(entryPath)
        if (!stat.isDirectory()) continue
        skillDirRealpath = fs.realpathSync(entryPath)
      } catch {
        continue
      }

      if (!isInsideRoot(canonicalSkillsRoot, skillDirRealpath)) {
        this.diagnostics.push({
          relativePath: displayRel,
          scope,
          reason: '技能目录符号链接越出技能根目录，已拒绝加载',
        })
        continue
      }

      const skillFilePath = path.join(skillDirRealpath, 'SKILL.md')
      if (!fs.existsSync(skillFilePath)) continue

      let skillFileRealpath: string
      try {
        skillFileRealpath = fs.realpathSync(skillFilePath)
      } catch {
        this.diagnostics.push({
          relativePath: displayRel,
          scope,
          reason: '无法解析 SKILL.md 真实路径',
        })
        continue
      }

      if (!isInsideRoot(skillDirRealpath, skillFileRealpath)) {
        this.diagnostics.push({
          relativePath: displayRel,
          scope,
          reason: 'SKILL.md 符号链接越出当前技能目录，已拒绝加载',
        })
        continue
      }

      let rawContent: string
      try {
        rawContent = await fsp.readFile(skillFileRealpath, 'utf8')
      } catch (err) {
        this.diagnostics.push({
          relativePath: displayRel,
          scope,
          reason: `读取失败: ${err instanceof Error ? err.message : String(err)}`,
        })
        continue
      }

      const parsed = parseSkillMarkdown(rawContent)
      if (!parsed.ok) {
        this.diagnostics.push({
          relativePath: displayRel,
          scope,
          reason: parsed.reason,
        })
        continue
      }

      const resourceFiles = await listSkillResources(skillDirRealpath)
      const summary: DiscoveredSkillSummary = {
        name: parsed.data.name,
        description: parsed.data.description,
        scope,
        relativePath: displayRel,
        mode: parsed.data.mode,
        tags: parsed.data.tags,
        resourceFiles,
      }

      this.indexedByName.set(summary.name, {
        summary,
        skillDirRealpath,
        skillFilePath: skillFileRealpath,
      })
    }
  }
}
