import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import type {
  LocalFileAttachmentInput,
  LocalFileAttachmentMeta,
  LocalGeneratedArtifact,
  LocalImageAttachmentInput,
  LocalImageAttachmentMeta,
  LocalImageMimeType,
  LocalSessionDetail,
  LocalSessionSummary,
} from '../../ipc/protocol'
import {
  DocumentParserService,
  MAX_FILE_ATTACHMENT_BYTES,
} from '../files/document-parser.service'
import { isSshWorkspaceUri, normalizeWorkspaceKey } from '../../ipc/workspace-uri'
import { redactSecrets } from '../security/secret-redactor'

const MIME_TO_EXT: Record<LocalImageMimeType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

const EXT_TO_MIME: Record<string, LocalImageMimeType> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
}

const MAX_ATTACHMENT_COUNT_PER_TURN = 4
const MAX_FILE_ATTACHMENT_COUNT_PER_TURN = 6
const MAX_SINGLE_ATTACHMENT_BYTES = 2 * 1024 * 1024
const STANDALONE_BUCKET_DIR = 'standalone'

/**
 * 本地会话持久化存储（按工作区路径哈希隔离，空路径归入 standalone 独立会话桶，原子写 JSON 防半写损坏）
 */
export class SessionStoreService {
  constructor(private readonly storageBaseDir: string) {}

  private getWorkspaceRootBucketDir(workspaceRoot: string): string {
    const trimmed = workspaceRoot.trim()
    if (!trimmed) {
      return path.join(this.storageBaseDir, STANDALONE_BUCKET_DIR)
    }
    // 本地路径保留原始斜杠与小写哈希以兼容既有会话桶；ssh:// URI 仅小写主机名并保留 Linux 大小写
    const hashInput = isSshWorkspaceUri(trimmed)
      ? normalizeWorkspaceKey(trimmed)
      : trimmed.toLowerCase()
    const hash = crypto
      .createHash('sha1')
      .update(hashInput)
      .digest('hex')
      .slice(0, 16)
    return path.join(this.storageBaseDir, 'workspaces', hash)
  }

  private getWorkspaceDir(workspaceRoot: string): string {
    return path.join(this.getWorkspaceRootBucketDir(workspaceRoot), 'sessions')
  }

  private sanitizeSafeId(raw: string): string {
    return raw.replace(/[^a-zA-Z0-9_-]/g, '')
  }

  private getSessionPath(workspaceRoot: string, sessionId: string): string {
    const safeId = this.sanitizeSafeId(sessionId)
    return path.join(this.getWorkspaceDir(workspaceRoot), `${safeId}.json`)
  }

  getSessionFilePath(workspaceRoot: string, sessionId: string): string {
    return this.getSessionPath(workspaceRoot, sessionId)
  }

  private getSessionAttachmentsDir(
    workspaceRoot: string,
    sessionId: string,
  ): string {
    const safeId = this.sanitizeSafeId(sessionId)
    return path.join(
      this.getWorkspaceRootBucketDir(workspaceRoot),
      'attachments',
      safeId,
    )
  }

  private sanitizeAttachmentFileName(fileName: string): string | null {
    const trimmed = fileName.trim()
    if (!trimmed || trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\')) {
      return null
    }
    if (!/^[a-zA-Z0-9._-]+$/.test(trimmed)) {
      return null
    }
    return trimmed
  }

  /**
   * 将单轮用户图片独立落盘至会话附件目录，返回不含 Base64 的轻量元数据
   */
  async saveImageAttachments(
    workspaceRoot: string,
    sessionId: string,
    inputs: LocalImageAttachmentInput[],
  ): Promise<LocalImageAttachmentMeta[]> {
    if (!inputs.length) return []
    const capped = inputs.slice(0, MAX_ATTACHMENT_COUNT_PER_TURN)
    const dir = this.getSessionAttachmentsDir(workspaceRoot, sessionId)
    await fs.mkdir(dir, { recursive: true })

    const saved: LocalImageAttachmentMeta[] = []
    for (const item of capped) {
      const ext = MIME_TO_EXT[item.mimeType] || 'png'
      const safeImgId =
        this.sanitizeSafeId(item.id) || `img_${crypto.randomUUID().slice(0, 10)}`
      const fileName = `${safeImgId}.${ext}`
      const rawBase64 = item.dataBase64.replace(/^data:[^;]+;base64,/i, '').trim()
      const buf = Buffer.from(rawBase64, 'base64')
      if (buf.byteLength === 0 || buf.byteLength > MAX_SINGLE_ATTACHMENT_BYTES) {
        continue
      }
      const targetPath = path.join(dir, fileName)
      const tmpPath = `${targetPath}.${process.pid}.tmp`
      await fs.writeFile(tmpPath, buf)
      await fs.rename(tmpPath, targetPath)

      saved.push({
        id: safeImgId,
        name: item.name || fileName,
        mimeType: item.mimeType,
        sizeBytes: buf.byteLength,
        width: Math.max(0, Math.round(item.width || 0)),
        height: Math.max(0, Math.round(item.height || 0)),
        attachmentFileName: fileName,
        source: item.source,
        ...(item.workspaceRelativePath
          ? { workspaceRelativePath: item.workspaceRelativePath }
          : {}),
      })
    }
    return saved
  }

  /**
   * 按需读取已落盘的图片附件并转换为 Data URI（防路径穿越，文件缺失返回 null）
   */
  async readImageAttachmentDataUrl(
    workspaceRoot: string,
    sessionId: string,
    attachmentFileName: string,
    mimeType?: LocalImageMimeType,
  ): Promise<string | null> {
    const safeName = this.sanitizeAttachmentFileName(attachmentFileName)
    if (!safeName) return null
    const dir = this.getSessionAttachmentsDir(workspaceRoot, sessionId)
    const targetPath = path.join(dir, safeName)
    const resolvedDir = path.resolve(dir)
    const resolvedTarget = path.resolve(targetPath)
    if (!resolvedTarget.startsWith(`${resolvedDir}${path.sep}`)) {
      return null
    }

    try {
      const buf = await fs.readFile(resolvedTarget)
      const ext = path.extname(safeName).toLowerCase()
      const resolvedMime = mimeType || EXT_TO_MIME[ext] || 'image/png'
      return `data:${resolvedMime};base64,${buf.toString('base64')}`
    } catch {
      return null
    }
  }

  /**
   * 校验并解析会话附件目录（含 outputs/ 子目录）下的安全绝对路径，防目录穿越
   */
  resolveSessionAttachmentPath(
    workspaceRoot: string,
    sessionId: string,
    attachmentFileName: string,
    subdir?: 'outputs',
  ): string | null {
    const safeName = this.sanitizeAttachmentFileName(attachmentFileName)
    if (!safeName) return null
    const baseDir = this.getSessionAttachmentsDir(workspaceRoot, sessionId)
    const dir = subdir ? path.join(baseDir, subdir) : baseDir
    const resolvedDir = path.resolve(dir)
    const resolvedTarget = path.resolve(path.join(dir, safeName))
    if (!resolvedTarget.startsWith(`${resolvedDir}${path.sep}`)) {
      return null
    }
    return resolvedTarget
  }

  /**
   * 将单轮用户附带的通用文件持久化至会话附件目录并返回轻量元数据（支持零拷贝路径与跨会话引用复用）
   */
  async saveFileAttachments(
    workspaceRoot: string,
    sessionId: string,
    inputs: LocalFileAttachmentInput[],
    parser: DocumentParserService,
  ): Promise<Array<{ meta: LocalFileAttachmentMeta; absolutePath: string }>> {
    if (!inputs.length) return []
    const capped = inputs.slice(0, MAX_FILE_ATTACHMENT_COUNT_PER_TURN)
    const dir = this.getSessionAttachmentsDir(workspaceRoot, sessionId)
    await fs.mkdir(dir, { recursive: true })

    const saved: Array<{ meta: LocalFileAttachmentMeta; absolutePath: string }> = []
    for (const item of capped) {
      const safeFileId =
        this.sanitizeSafeId(item.id) || `file_${crypto.randomUUID().slice(0, 10)}`
      const displayName = path.basename(item.name || `${safeFileId}.txt`)
      const rawExt = path.extname(displayName).toLowerCase().replace(/[^a-z0-9.]/g, '')
      const safeExt = rawExt && rawExt.length <= 16 ? rawExt : '.txt'
      const attachmentFileName = `${safeFileId}${safeExt}`
      const targetPath = path.join(dir, attachmentFileName)

      let sourceDiskPath: string | null = null
      if (item.existingSessionId && item.existingAttachmentFileName) {
        sourceDiskPath = this.resolveSessionAttachmentPath(
          item.existingWorkspaceRoot ?? workspaceRoot,
          item.existingSessionId,
          item.existingAttachmentFileName,
        )
      } else if (item.sourcePath?.trim()) {
        sourceDiskPath = path.resolve(item.sourcePath.trim())
      }

      if (sourceDiskPath) {
        const stat = await fs.stat(sourceDiskPath)
        if (!stat.isFile() || stat.size === 0 || stat.size > MAX_FILE_ATTACHMENT_BYTES) {
          continue
        }
        if (path.resolve(sourceDiskPath) !== path.resolve(targetPath)) {
          const tmpPath = `${targetPath}.${process.pid}.tmp`
          await fs.copyFile(sourceDiskPath, tmpPath)
          await fs.rename(tmpPath, targetPath)
        }
      } else if (item.dataBase64) {
        const rawBase64 = item.dataBase64.replace(/^data:[^;]+;base64,/i, '').trim()
        const buf = Buffer.from(rawBase64, 'base64')
        if (buf.byteLength === 0 || buf.byteLength > MAX_FILE_ATTACHMENT_BYTES) {
          continue
        }
        const tmpPath = `${targetPath}.${process.pid}.tmp`
        await fs.writeFile(tmpPath, buf)
        await fs.rename(tmpPath, targetPath)
      } else {
        continue
      }

      try {
        const inspected = await parser.inspectFile(targetPath, displayName)
        saved.push({
          absolutePath: targetPath,
          meta: {
            id: safeFileId,
            name: displayName,
            ext: inspected.ext,
            mimeType: inspected.mimeType,
            category: inspected.category,
            sizeBytes: inspected.sizeBytes,
            attachmentFileName,
            source: item.source,
            ...(item.workspaceRelativePath
              ? { workspaceRelativePath: item.workspaceRelativePath }
              : {}),
            summaryLabel: inspected.summaryLabel,
            ...(inspected.sheetNames ? { sheetNames: inspected.sheetNames } : {}),
            ...(inspected.pageCount !== undefined ? { pageCount: inspected.pageCount } : {}),
            ...(inspected.lineCount !== undefined ? { lineCount: inspected.lineCount } : {}),
            ...(inspected.encoding ? { encoding: inspected.encoding } : {}),
            estimatedTokens: inspected.estimatedTokens,
          },
        })
      } catch (err) {
        const stat = await fs.stat(targetPath).catch(() => null)
        const errorMsg = err instanceof Error ? err.message : String(err)
        saved.push({
          absolutePath: targetPath,
          meta: {
            id: safeFileId,
            name: displayName,
            ext: safeExt,
            mimeType: item.mimeType || 'application/octet-stream',
            category: 'text',
            sizeBytes: stat?.size ?? item.sizeBytes ?? 0,
            attachmentFileName,
            source: item.source,
            ...(item.workspaceRelativePath
              ? { workspaceRelativePath: item.workspaceRelativePath }
              : {}),
            summaryLabel: '解析失败',
            parseError: errorMsg,
          },
        })
      }
    }
    return saved
  }

  /**
   * 将 Agent 处理生成的产物落盘至当前会话 outputs 目录，随会话生命周期统一复制与清理
   */
  async saveArtifactOutput(
    workspaceRoot: string,
    sessionId: string,
    params: {
      fileName: string
      ext: string
      category: LocalGeneratedArtifact['category']
      summaryLabel: string
      buffer: Buffer
    },
  ): Promise<LocalGeneratedArtifact> {
    const dir = path.join(this.getSessionAttachmentsDir(workspaceRoot, sessionId), 'outputs')
    await fs.mkdir(dir, { recursive: true })
    const artifactId = `art_${crypto.randomUUID().slice(0, 10)}`
    const safeExt = params.ext.startsWith('.') ? params.ext.toLowerCase() : `.${params.ext.toLowerCase()}`
    const storageFileName = `${artifactId}${safeExt}`
    const targetPath = path.join(dir, storageFileName)
    const tmpPath = `${targetPath}.${process.pid}.tmp`
    await fs.writeFile(tmpPath, params.buffer)
    await fs.rename(tmpPath, targetPath)

    const displayName = path.basename(params.fileName).endsWith(safeExt)
      ? path.basename(params.fileName)
      : `${path.basename(params.fileName)}${safeExt}`

    return {
      id: artifactId,
      name: displayName,
      ext: safeExt,
      category: params.category,
      sizeBytes: params.buffer.byteLength,
      summaryLabel: params.summaryLabel,
      absolutePath: targetPath,
      storageFileName,
      createdAt: Date.now(),
    }
  }

  /**
   * 将超长工具原始输出原子溢写至当前会话隔离 spills 目录，避免污染工作区 Git 状态并支持按需翻阅
   */
  async saveToolSpillOutput(
    workspaceRoot: string,
    sessionId: string,
    toolCallId: string,
    toolName: string,
    content: string,
  ): Promise<{
    spillFileName: string
    absolutePath: string
    totalChars: number
    totalLines: number
  }> {
    const dir = path.join(this.getSessionAttachmentsDir(workspaceRoot, sessionId), 'spills')
    await fs.mkdir(dir, { recursive: true })
    const safeCall = this.sanitizeSafeId(toolCallId).slice(0, 28) || crypto.randomUUID().slice(0, 10)
    const safeTool = this.sanitizeSafeId(toolName).slice(0, 24) || 'tool'
    const spillFileName = `${safeCall}_${safeTool}.log`
    const targetPath = path.join(dir, spillFileName)
    const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`
    await fs.writeFile(tmpPath, content, 'utf8')
    await fs.rename(tmpPath, targetPath)
    const totalLines = content ? content.split(/\r?\n/).length : 0
    return {
      spillFileName,
      absolutePath: targetPath,
      totalChars: content.length,
      totalLines,
    }
  }

  /**
   * 安全分页或按关键词检索当前会话 spills 目录中的工具溢写日志（防目录穿越）
   */
  async readToolSpillSlice(
    workspaceRoot: string,
    sessionId: string,
    spillFileName: string,
    options?: { startLine?: number; endLine?: number; query?: string },
  ): Promise<{ ok: boolean; summary: string; content: string }> {
    const safeName = this.sanitizeAttachmentFileName(spillFileName)
    if (!safeName) {
      return {
        ok: false,
        summary: `溢写文件名无效: ${spillFileName}`,
        content: `无效的溢写日志文件名: ${spillFileName}`,
      }
    }
    const dir = path.join(this.getSessionAttachmentsDir(workspaceRoot, sessionId), 'spills')
    const resolvedDir = path.resolve(dir)
    const resolvedTarget = path.resolve(path.join(dir, safeName))
    if (!resolvedTarget.startsWith(`${resolvedDir}${path.sep}`)) {
      return {
        ok: false,
        summary: '溢写文件路径越界',
        content: '拒绝访问会话溢写目录之外的文件。',
      }
    }

    let raw: string
    try {
      raw = await fs.readFile(resolvedTarget, 'utf8')
    } catch {
      return {
        ok: false,
        summary: `未找到溢写日志 ${safeName}`,
        content: `当前会话未找到溢写日志文件 ${safeName}。`,
      }
    }

    const lines = raw.split(/\r?\n/)
    const totalLines = lines.length
    const query = options?.query?.trim()
    if (query) {
      const lowerQ = query.toLowerCase()
      const hits: string[] = []
      for (let i = 0; i < lines.length; i += 1) {
        if ((lines[i] ?? '').toLowerCase().includes(lowerQ)) {
          const lineText = (lines[i] ?? '').slice(0, 800)
          hits.push(`${i + 1} | ${lineText}`)
          if (hits.length >= 120) break
        }
      }
      return {
        ok: true,
        summary: `spill:${safeName} 关键词 "${query}" 命中 ${hits.length} 行`,
        content:
          hits.length > 0
            ? `溢写日志: ${safeName}（共 ${totalLines} 行，关键词 "${query}" 命中 ${hits.length} 行）\n${hits.join('\n')}`
            : `溢写日志 ${safeName}（共 ${totalLines} 行）中未命中关键词 "${query}"。`,
      }
    }

    const startLine = Math.max(1, Math.trunc(options?.startLine ?? 1))
    const requestedEnd =
      options?.endLine !== undefined ? Math.trunc(options.endLine) : startLine + 149
    const endLine = Math.min(totalLines, Math.max(startLine, Math.min(requestedEnd, startLine + 249)))
    const sliced = lines
      .slice(startLine - 1, endLine)
      .map((line, idx) => `${startLine + idx} | ${line.slice(0, 1200)}`)
      .join('\n')
    return {
      ok: true,
      summary: `spill:${safeName} L${startLine}-${endLine}/${totalLines}`,
      content: `溢写日志: ${safeName}（显示第 ${startLine}-${endLine} 行 / 共 ${totalLines} 行）\n${sliced}`,
    }
  }

  /**
   * 压缩前将完整原始会话快照原子备份至会话隔离目录，确保压缩结果可回溯不丢数据
   */
  async savePreCompactBackup(
    workspaceRoot: string,
    sessionId: string,
    payload: {
      reason: 'manual' | 'auto'
      focus?: string
      messages: unknown[]
    },
  ): Promise<string> {
    const dir = path.join(
      this.getSessionAttachmentsDir(workspaceRoot, sessionId),
      'compaction-backups',
    )
    await fs.mkdir(dir, { recursive: true })
    const backupFileName = `compact_${payload.reason}_${Date.now()}_${crypto.randomUUID().slice(0, 6)}.json`
    const targetPath = path.join(dir, backupFileName)
    const tmpPath = `${targetPath}.${process.pid}.tmp`
    await fs.writeFile(
      tmpPath,
      JSON.stringify(
        {
          sessionId,
          createdAt: Date.now(),
          reason: payload.reason,
          ...(payload.focus ? { focus: payload.focus } : {}),
          messageCount: payload.messages.length,
          messages: payload.messages,
        },
        null,
        2,
      ),
      'utf8',
    )
    await fs.rename(tmpPath, targetPath)
    return backupFileName
  }

  async saveSession(detail: LocalSessionDetail): Promise<void> {
    const dir = this.getWorkspaceDir(detail.workspaceRoot)
    await fs.mkdir(dir, { recursive: true })
    // 落盘前剥离仅用于运行态渲染的 previewDataUrl，并对工具步骤中的高置信度密钥做落盘脱敏兜底
    const redactArgsValue = (val: unknown): unknown => {
      if (typeof val === 'string') return redactSecrets(val).text
      if (Array.isArray(val)) return val.map(redactArgsValue)
      if (val && typeof val === 'object') {
        const out: Record<string, unknown> = {}
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
          out[k] = redactArgsValue(v)
        }
        return out
      }
      return val
    }
    const sanitizedDetail: LocalSessionDetail = {
      ...detail,
      messages: detail.messages.map((msg) => {
        const hasImages = Boolean(msg.images?.length)
        const hasToolSteps = Boolean(msg.toolSteps?.length)
        if (!hasImages && !hasToolSteps) return msg
        return {
          ...msg,
          ...(hasImages && msg.images
            ? {
                images: msg.images.map(({ previewDataUrl: _omit, ...meta }) => meta),
              }
            : {}),
          ...(hasToolSteps && msg.toolSteps
            ? {
                toolSteps: msg.toolSteps.map((step) => {
                  const nextShot = step.browserScreenshot
                    ? (() => {
                        const { previewDataUrl: _omit, ...shotMeta } = step.browserScreenshot
                        return shotMeta
                      })()
                    : undefined
                  return {
                    ...step,
                    args: redactArgsValue(step.args) as Record<string, unknown>,
                    ...(typeof step.summary === 'string'
                      ? { summary: redactSecrets(step.summary).text }
                      : {}),
                    ...(typeof step.outputPreview === 'string'
                      ? { outputPreview: redactSecrets(step.outputPreview).text }
                      : {}),
                    ...(nextShot ? { browserScreenshot: nextShot } : {}),
                  }
                }),
              }
            : {}),
        }
      }),
    }
    const filePath = this.getSessionPath(detail.workspaceRoot, detail.id)
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`
    await fs.writeFile(tmpPath, JSON.stringify(sanitizedDetail, null, 2), 'utf8')
    const retryableCodes = new Set(['EPERM', 'EBUSY', 'EACCES'])
    const backoffs = [30, 60, 120, 200]
    let lastErr: unknown
    for (let attempt = 0; attempt <= backoffs.length; attempt += 1) {
      try {
        await fs.rename(tmpPath, filePath)
        return
      } catch (err) {
        lastErr = err
        const code = (err as NodeJS.ErrnoException)?.code || ''
        if (!retryableCodes.has(code) || attempt === backoffs.length) break
        await new Promise((resolve) => setTimeout(resolve, backoffs[attempt]))
      }
    }
    await fs.rm(tmpPath, { force: true }).catch(() => undefined)
    throw lastErr
  }

  async loadSession(
    workspaceRoot: string,
    sessionId: string,
  ): Promise<LocalSessionDetail | null> {
    try {
      const raw = await fs.readFile(
        this.getSessionPath(workspaceRoot, sessionId),
        'utf8',
      )
      return JSON.parse(raw) as LocalSessionDetail
    } catch {
      return null
    }
  }

  async listSessions(workspaceRoot: string): Promise<LocalSessionSummary[]> {
    const dir = this.getWorkspaceDir(workspaceRoot)
    try {
      const files = await fs.readdir(dir)
      const summaries: LocalSessionSummary[] = []
      for (const file of files) {
        if (!file.endsWith('.json')) continue
        try {
          const raw = await fs.readFile(path.join(dir, file), 'utf8')
          const parsed = JSON.parse(raw) as LocalSessionDetail
          summaries.push({
            id: parsed.id,
            title: parsed.title,
            workspaceRoot: parsed.workspaceRoot || '',
            updatedAt: parsed.updatedAt,
            messageCount: parsed.messages.length,
            pinned: Boolean(parsed.pinned),
            archived: Boolean(parsed.archived),
            unread: Boolean(parsed.unread),
            worktree: parsed.worktree,
          })
        } catch {
          // 忽略损坏单文件
        }
      }
      return summaries.sort((a, b) => b.updatedAt - a.updatedAt)
    } catch {
      return []
    }
  }

  async listSessionsAcrossWorkspaces(
    workspaceRoots: string[],
  ): Promise<LocalSessionSummary[]> {
    const uniqueRoots = Array.from(
      new Set(workspaceRoots.map((r) => r.trim()).filter(Boolean)),
    )
    const seenIds = new Set<string>()
    const all: LocalSessionSummary[] = []
    const appendUnique = (items: LocalSessionSummary[]) => {
      for (const item of items) {
        if (seenIds.has(item.id)) continue
        seenIds.add(item.id)
        all.push(item)
      }
    }
    for (const root of uniqueRoots) {
      appendUnique(await this.listSessions(root))
    }
    // 始终合并「不关联项目」独立会话桶，确保跨项目视图与冷启动都能完整展示历史自由对话
    appendUnique(await this.listSessions(''))
    return all.sort((a, b) => b.updatedAt - a.updatedAt)
  }

  async togglePinSession(
    workspaceRoot: string,
    sessionId: string,
  ): Promise<boolean> {
    const detail = await this.loadSession(workspaceRoot, sessionId)
    if (!detail) return false
    const nextPinned = !detail.pinned
    await this.saveSession({
      ...detail,
      pinned: nextPinned,
    })
    return nextPinned
  }

  async renameSession(
    workspaceRoot: string,
    sessionId: string,
    title: string,
  ): Promise<LocalSessionSummary | null> {
    const cleanTitle = title.trim().slice(0, 120)
    if (!cleanTitle) {
      throw new Error('会话名称不能为空')
    }
    const detail = await this.loadSession(workspaceRoot, sessionId)
    if (!detail) return null
    const updated: LocalSessionDetail = {
      ...detail,
      title: cleanTitle,
    }
    await this.saveSession(updated)
    return {
      id: updated.id,
      title: updated.title,
      workspaceRoot: updated.workspaceRoot || '',
      updatedAt: updated.updatedAt,
      messageCount: updated.messages.length,
      pinned: Boolean(updated.pinned),
      archived: Boolean(updated.archived),
      unread: Boolean(updated.unread),
      worktree: updated.worktree,
    }
  }

  async setSessionUnread(
    workspaceRoot: string,
    sessionId: string,
    unread: boolean,
  ): Promise<boolean> {
    const detail = await this.loadSession(workspaceRoot, sessionId)
    if (!detail) return false
    await this.saveSession({
      ...detail,
      unread,
    })
    return unread
  }

  async setSessionArchived(
    workspaceRoot: string,
    sessionId: string,
    archived: boolean,
  ): Promise<boolean> {
    const detail = await this.loadSession(workspaceRoot, sessionId)
    if (!detail) return false
    await this.saveSession({
      ...detail,
      archived,
      pinned: archived ? false : detail.pinned,
    })
    return archived
  }

  /**
   * 从既有会话深拷贝生成独立分支副本（含图片附件目录隔离复制）
   */
  async forkSession(
    workspaceRoot: string,
    sessionId: string,
    options?: {
      title?: string
      worktree?: LocalSessionSummary['worktree']
    },
  ): Promise<LocalSessionDetail | null> {
    const source = await this.loadSession(workspaceRoot, sessionId)
    if (!source) return null
    const nextId = `sess_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`
    const nextTitle =
      options?.title?.trim().slice(0, 120) ||
      `${source.title.replace(/\s*·\s*分支(?:\s*\d+)?$/, '')} · 分支`

    const forked: LocalSessionDetail = {
      ...source,
      id: nextId,
      title: nextTitle,
      updatedAt: Date.now(),
      pinned: false,
      archived: false,
      unread: false,
      worktree: options?.worktree ?? source.worktree,
      messages: JSON.parse(JSON.stringify(source.messages)),
    }
    await this.saveSession(forked)

    // 若源会话包含本地图片附件目录，完整复制至新会话隔离目录确保图床引用不断链
    const srcAttachDir = this.getSessionAttachmentsDir(workspaceRoot, sessionId)
    const dstAttachDir = this.getSessionAttachmentsDir(workspaceRoot, nextId)
    try {
      await fs.cp(srcAttachDir, dstAttachDir, { recursive: true })
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        throw err
      }
    }
    return forked
  }

  /**
   * 原子截断指定会话至目标消息之前（用于「撤回至此处」与「编辑消息重发」）
   */
  async rewindSession(
    workspaceRoot: string,
    sessionId: string,
    targetMessageId: string,
  ): Promise<{ messages: LocalSessionDetail['messages']; removedCount: number } | null> {
    const detail = await this.loadSession(workspaceRoot, sessionId)
    if (!detail) return null
    const targetIdx = detail.messages.findIndex((msg) => msg.id === targetMessageId)
    if (targetIdx === -1) {
      throw new Error('目标消息不存在，无法撤回')
    }
    const nextMessages = detail.messages.slice(0, targetIdx)
    const removedCount = detail.messages.length - targetIdx
    await this.saveSession({
      ...detail,
      updatedAt: Date.now(),
      messageCount: nextMessages.length,
      unread: false,
      messages: nextMessages,
    })
    return { messages: nextMessages, removedCount }
  }

  async deleteSession(workspaceRoot: string, sessionId: string): Promise<void> {
    await fs.rm(this.getSessionPath(workspaceRoot, sessionId), { force: true })
    await fs.rm(this.getSessionAttachmentsDir(workspaceRoot, sessionId), {
      recursive: true,
      force: true,
    })
  }

  /**
   * 当隔离 Worktree 被合并清理或移除后，为归属父仓的关联会话打上 cleanedAt 标记，保留完整对话记录
   */
  async markWorktreeCleaned(workspaceRoot: string, worktreePath: string): Promise<number> {
    const dir = this.getWorkspaceDir(workspaceRoot)
    const targetKey = path.resolve(worktreePath).replace(/\\/g, '/').toLowerCase()
    let updatedCount = 0
    let files: string[]
    try {
      files = await fs.readdir(dir)
    } catch {
      return 0
    }
    for (const file of files) {
      if (!file.endsWith('.json')) continue
      try {
        const fullPath = path.join(dir, file)
        const parsed = JSON.parse(await fs.readFile(fullPath, 'utf8')) as LocalSessionDetail
        if (!parsed.worktree?.worktreePath) continue
        const itemKey = path
          .resolve(parsed.worktree.worktreePath)
          .replace(/\\/g, '/')
          .toLowerCase()
        if (itemKey === targetKey && !parsed.worktree.cleanedAt) {
          parsed.worktree = {
            ...parsed.worktree,
            cleanedAt: Date.now(),
          }
          await this.saveSession(parsed)
          updatedCount += 1
        }
      } catch {
        // 忽略损坏单文件
      }
    }
    return updatedCount
  }
}
