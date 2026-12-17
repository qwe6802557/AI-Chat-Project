import crypto from 'node:crypto'
import fsp from 'node:fs/promises'
import path from 'node:path'
import type { WorkspaceCloudPrefs } from '../../ipc/protocol'
import { normalizeWorkspaceKey } from '../../ipc/workspace-uri'

const PREFS_FILE_NAME = 'workspace-cloud-prefs.json'

function createDefaultPrefs(workspaceRoot: string): WorkspaceCloudPrefs {
  return {
    workspaceRoot,
    boundKnowledgeBaseIds: [],
    memoryAutoRecall: true,
    memoryAutoExtract: true,
    includeGlobalChatMemory: false,
    updatedAt: Date.now(),
  }
}

/**
 * 按项目工作区存储云端知识库绑定与记忆策略（落盘于 <userData>，绝不污染 Git 仓）
 */
export class WorkspaceCloudPrefsStore {
  private readonly filePath: string
  private cache: Record<string, WorkspaceCloudPrefs> | null = null

  constructor(private readonly storageDir: string) {
    this.filePath = path.join(storageDir, PREFS_FILE_NAME)
  }

  private resolveBucketKey(workspaceRoot?: string): { key: string; normalizedRoot: string } {
    const trimmed = workspaceRoot?.trim() || ''
    if (!trimmed) {
      return { key: '__standalone__', normalizedRoot: '' }
    }
    return {
      key: normalizeWorkspaceKey(trimmed),
      normalizedRoot: trimmed,
    }
  }

  private async ensureLoaded(): Promise<Record<string, WorkspaceCloudPrefs>> {
    if (this.cache) return this.cache
    try {
      const raw = await fsp.readFile(this.filePath, 'utf8')
      const parsed = JSON.parse(raw) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        this.cache = parsed as Record<string, WorkspaceCloudPrefs>
        return this.cache
      }
    } catch {
      // 文件不存在或损坏时初始化为空表
    }
    this.cache = {}
    return this.cache
  }

  private async flush(): Promise<void> {
    const data = await this.ensureLoaded()
    await fsp.mkdir(this.storageDir, { recursive: true })
    const tmpPath = `${this.filePath}.tmp.${crypto.randomUUID().slice(0, 8)}`
    await fsp.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8')
    await fsp.rename(tmpPath, this.filePath)
  }

  async getPrefs(workspaceRoot?: string): Promise<WorkspaceCloudPrefs> {
    const map = await this.ensureLoaded()
    const { key, normalizedRoot } = this.resolveBucketKey(workspaceRoot)
    const existing = map[key]
    if (!existing) {
      return createDefaultPrefs(normalizedRoot)
    }
    return {
      workspaceRoot: existing.workspaceRoot ?? normalizedRoot,
      boundKnowledgeBaseIds: Array.isArray(existing.boundKnowledgeBaseIds)
        ? [...existing.boundKnowledgeBaseIds]
        : [],
      memoryAutoRecall: existing.memoryAutoRecall !== false,
      memoryAutoExtract: existing.memoryAutoExtract !== false,
      includeGlobalChatMemory: Boolean(existing.includeGlobalChatMemory),
      updatedAt: existing.updatedAt || Date.now(),
    }
  }

  async updatePrefs(
    workspaceRoot: string | undefined,
    patch: Partial<Omit<WorkspaceCloudPrefs, 'workspaceRoot' | 'updatedAt'>>,
  ): Promise<WorkspaceCloudPrefs> {
    const map = await this.ensureLoaded()
    const { key, normalizedRoot } = this.resolveBucketKey(workspaceRoot)
    const current = await this.getPrefs(normalizedRoot)
    const dedupedKbIds =
      patch.boundKnowledgeBaseIds !== undefined
        ? Array.from(
            new Set(
              patch.boundKnowledgeBaseIds
                .map((id) => String(id).trim())
                .filter(Boolean),
            ),
          )
        : current.boundKnowledgeBaseIds

    const next: WorkspaceCloudPrefs = {
      workspaceRoot: normalizedRoot,
      boundKnowledgeBaseIds: dedupedKbIds,
      memoryAutoRecall:
        patch.memoryAutoRecall !== undefined
          ? Boolean(patch.memoryAutoRecall)
          : current.memoryAutoRecall,
      memoryAutoExtract:
        patch.memoryAutoExtract !== undefined
          ? Boolean(patch.memoryAutoExtract)
          : current.memoryAutoExtract,
      includeGlobalChatMemory:
        patch.includeGlobalChatMemory !== undefined
          ? Boolean(patch.includeGlobalChatMemory)
          : current.includeGlobalChatMemory,
      updatedAt: Date.now(),
    }

    map[key] = next
    await this.flush()
    return { ...next, boundKnowledgeBaseIds: [...next.boundKnowledgeBaseIds] }
  }
}
