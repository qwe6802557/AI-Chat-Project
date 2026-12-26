import { execFile } from 'node:child_process'
import crypto from 'node:crypto'
import fsp from 'node:fs/promises'
import path from 'node:path'
import type { CodeCompletionMessage, CodeMessageContentPart } from '@erj/shared'
import type {
  CloudRagCitationItem,
  ContextMentionPayload,
  LocalAgentMessage,
  LocalFileAttachmentMeta,
  LocalToolStep,
  McpResourceContentResult,
  RuntimeEvent,
} from '../../ipc/protocol'
import type { CheckpointService } from '../checkpoint/checkpoint.service'
import type { CloudSyncClient } from '../cloud/cloud-sync.client'
import {
  type DocumentParserService,
  isStructuredDocumentPath,
} from '../files/document-parser.service'
import type { SessionStoreService } from '../persistence/session-store.service'
import type { WorkspaceGuard } from '../security/workspace-guard'
import type { SkillRegistryService } from '../skills/skill-registry.service'
import type { RemoteWorkspaceDelegate } from '../ssh/remote-workspace.adapter'
import type { ILocalFileAttachmentService } from '../tools/tool.interface'

/** 多轮对话最多保留真实图像块的含图用户轮数（当前轮 + 最近 1 个历史轮） */
const MAX_RETAINED_VISION_TURNS = 2
/** 多轮汇总携带给 LLM 的图像 Data URI 字符总预算，避免触发网关 5MB 请求体限制 */
const MAX_VISION_PAYLOAD_CHARS = 3.6 * 1024 * 1024
const MAX_HISTORY_TRAJECTORY_STEPS = 16

function compactSingleLine(raw: string, maxLen: number): string {
  const collapsed = raw.replace(/\s+/g, ' ').trim()
  return collapsed.length > maxLen ? `${collapsed.slice(0, maxLen)}...` : collapsed
}

function pickStepArgHint(args: Record<string, unknown> | undefined): string {
  if (!args) return ''
  for (const key of ['path', 'pattern', 'command', 'query', 'action', 'role', 'skill', 'name']) {
    const val = args[key]
    if (typeof val === 'string' && val.trim()) {
      return compactSingleLine(val, 72)
    }
  }
  return ''
}

/**
 * 将历史轮次工具调用压缩为轻量轨迹摘要，保持多轮连续性与 Prefix 缓存效率
 */
export function formatHistoricalToolTrajectory(steps: LocalToolStep[] | undefined): string {
  if (!steps || steps.length === 0) return ''
  const meaningful = steps.filter(
    (s) => s.name !== 'lifecycle_hook' || s.status === 'rejected' || s.status === 'error',
  )
  if (meaningful.length === 0) return ''

  const omittedCount = Math.max(0, meaningful.length - MAX_HISTORY_TRAJECTORY_STEPS)
  const retained = omittedCount > 0 ? meaningful.slice(-MAX_HISTORY_TRAJECTORY_STEPS) : meaningful

  const lines = retained.map((step) => {
    const argHint = pickStepArgHint(step.args)
    const callExpr = argHint ? `${step.name}(${argHint})` : `${step.name}()`
    const statusLabel = step.status === 'success' ? 'ok' : step.status
    const detail = step.changedFilePath
      ? `${step.changedFilePath} (+${step.additions ?? 0}/-${step.deletions ?? 0})`
      : compactSingleLine(step.error || step.summary || step.outputPreview || '', 96)
    return detail ? `- ${callExpr} -> ${statusLabel}: ${detail}` : `- ${callExpr} -> ${statusLabel}`
  })

  if (omittedCount > 0) {
    lines.unshift(`- ... 省略前 ${omittedCount} 步工具调用`)
  }
  return `[历史已执行工具轨迹]\n${lines.join('\n')}`
}

/**
 * 构造发送给 LLM 的多轮历史消息并执行多轮视觉衰减与工具轨迹延续策略：
 * 仅当前轮及最近 1 个含图历史轮附带真实图像块，更早轮次自动降级为轻量文本占位
 */
export async function buildLlmConversationMessages(params: {
  sessionStore: SessionStoreService
  sessionStorageRoot: string
  sessionId: string
  historyMessages: LocalAgentMessage[]
  combinedExtraContext: string
  currentTurnDataUrls: Map<string, string>
}): Promise<CodeCompletionMessage[]> {
  const {
    sessionStore,
    sessionStorageRoot,
    sessionId,
    historyMessages,
    combinedExtraContext,
    currentTurnDataUrls,
  } = params

  const imageMsgIndices: number[] = []
  for (let i = 0; i < historyMessages.length; i += 1) {
    const msg = historyMessages[i]
    if (msg?.role === 'user' && msg.images && msg.images.length > 0) {
      imageMsgIndices.push(i)
    }
  }

  const retainedIndices = new Set(imageMsgIndices.slice(-MAX_RETAINED_VISION_TURNS))

  // 先倒序按预算加载需要保留真实图像块的轮次，优先确保当前轮不因历史图超预算被裁掉
  const resolvedImagePartsByIndex = new Map<number, CodeMessageContentPart[]>()
  const downgradedNoticesByIndex = new Map<number, string[]>()
  let accumulatedVisionChars = 0

  for (let i = historyMessages.length - 1; i >= 0; i -= 1) {
    const msg = historyMessages[i]
    if (!msg || msg.role !== 'user' || !msg.images?.length) continue

    const isCurrentTurn = i === historyMessages.length - 1
    if (!retainedIndices.has(i)) {
      downgradedNoticesByIndex.set(
        i,
        msg.images.map(
          (img) =>
            `[历史截图占位: ${img.name}${img.width && img.height ? ` (${img.width}×${img.height})` : ''}]`,
        ),
      )
      continue
    }

    const loadedParts: CodeMessageContentPart[] = []
    const fallbackNotices: string[] = []
    for (const img of msg.images) {
      const dataUrl =
        (isCurrentTurn ? currentTurnDataUrls.get(img.attachmentFileName) : null) ||
        (await sessionStore.readImageAttachmentDataUrl(
          sessionStorageRoot,
          sessionId,
          img.attachmentFileName,
          img.mimeType,
        ))

      if (!dataUrl) {
        fallbackNotices.push(
          `[历史截图占位(文件已不可用): ${img.name}${img.width && img.height ? ` (${img.width}×${img.height})` : ''}]`,
        )
        continue
      }

      if (
        !isCurrentTurn &&
        accumulatedVisionChars + dataUrl.length > MAX_VISION_PAYLOAD_CHARS
      ) {
        fallbackNotices.push(
          `[历史截图占位(因载荷预算折叠): ${img.name}${img.width && img.height ? ` (${img.width}×${img.height})` : ''}]`,
        )
        continue
      }

      accumulatedVisionChars += dataUrl.length
      loadedParts.push({
        type: 'image_url',
        image_url: { url: dataUrl, detail: 'auto' },
      })
    }

    if (loadedParts.length > 0) {
      resolvedImagePartsByIndex.set(i, loadedParts)
    }
    if (fallbackNotices.length > 0) {
      downgradedNoticesByIndex.set(i, fallbackNotices)
    }
  }

  return historyMessages.map((m, idx) => {
    const isLast = idx === historyMessages.length - 1
    let textContent =
      isLast && combinedExtraContext
        ? `${m.content}\n\n${combinedExtraContext}`.trim()
        : m.content

    if (!isLast && m.role === 'user' && m.files && m.files.length > 0) {
      const fileRefs = m.files
        .map(
          (f) =>
            `[历史附件索引: fileId="${f.id}" name="${f.name}" (${f.summaryLabel})，如需复查请调用 read_attachment_file]`,
        )
        .join('\n')
      textContent = [textContent, fileRefs].filter(Boolean).join('\n\n')
    }

    if (!isLast && m.role === 'assistant' && m.toolSteps && m.toolSteps.length > 0) {
      const trajectory = formatHistoricalToolTrajectory(m.toolSteps)
      if (trajectory) {
        textContent = [textContent.trim(), trajectory].filter(Boolean).join('\n\n')
      }
    }

    const notices = downgradedNoticesByIndex.get(idx)
    if (notices && notices.length > 0) {
      textContent = [textContent, notices.join('\n')].filter(Boolean).join('\n\n')
    }

    const imageParts = resolvedImagePartsByIndex.get(idx)
    if (!imageParts || imageParts.length === 0) {
      const fallbackPrompt =
        m.role === 'user' && m.files && m.files.length > 0 && !textContent.trim()
          ? '请结合用户附带的文件进行分析与处理。'
          : textContent
      return {
        role: m.role,
        content: fallbackPrompt,
      }
    }

    const effectiveText = textContent.trim() || '请结合用户附带的图片进行分析与处理。'
    return {
      role: m.role,
      content: [{ type: 'text', text: effectiveText }, ...imageParts],
    }
  })
}

export interface ContextMentionsResolution {
  textBlock: string
  kbCitations: CloudRagCitationItem[]
  mentionKbIds: string[]
  mentionDocIds: string[]
}

/**
 * 组装 @folder / @symbol / @diff / @terminal / @mcp-resource / @kb 多维引用上下文块
 */
export async function buildContextMentionsBlock(params: {
  workspaceGuard?: WorkspaceGuard
  remoteWorkspace?: RemoteWorkspaceDelegate
  readMcpResource?: (serverId: string, uri: string) => Promise<McpResourceContentResult>
  cloudSyncClient?: CloudSyncClient
  mentions?: ContextMentionPayload[]
  userPrompt?: string
  abortSignal?: AbortSignal
}): Promise<ContextMentionsResolution> {
  const {
    workspaceGuard,
    remoteWorkspace,
    readMcpResource,
    cloudSyncClient,
    mentions,
    userPrompt = '',
    abortSignal,
  } = params
  if (!mentions || mentions.length === 0) {
    return { textBlock: '', kbCitations: [], mentionKbIds: [], mentionDocIds: [] }
  }
  const blocks: string[] = []
  const kbCitations: CloudRagCitationItem[] = []
  const mentionKbIds: string[] = []
  const mentionDocIds: string[] = []
  const hasWorkspace = Boolean(workspaceGuard || remoteWorkspace)

  for (const item of mentions.slice(0, 8)) {
    if (item.kind === 'folder') {
      if (!hasWorkspace) continue
      try {
        if (remoteWorkspace) {
          const rel = path.posix.normalize(item.value.replace(/\\/g, '/'))
          const names = await remoteWorkspace.listDirNames(rel)
          blocks.push(`[引用目录 @folder:${rel}]\n包含项：${names.join(', ') || '(空目录)'}`)
        } else if (workspaceGuard) {
          const { absolutePath, relativePath } = workspaceGuard.resolveSafePath(item.value)
          const entries = await fsp.readdir(absolutePath, { withFileTypes: true })
          const listing = entries
            .filter((e) => !['.git', 'node_modules', 'dist'].includes(e.name))
            .slice(0, 40)
            .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
            .join(', ')
          blocks.push(`[引用目录 @folder:${relativePath}]\n包含项：${listing || '(空目录)'}`)
        }
      } catch {
        // 跳过非法或不存在的目录
      }
    } else if (item.kind === 'symbol') {
      if (!hasWorkspace) {
        if (item.inlineContent) {
          blocks.push(`[引用符号 ${item.label}]\n${item.inlineContent.slice(0, 1200)}`)
        }
        continue
      }
      const [relFile, lineRaw] = item.value.split(':')
      const lineNum = Number.parseInt(lineRaw || '1', 10) || 1
      try {
        let raw = ''
        let relativePath = relFile
        if (remoteWorkspace) {
          const readRes = await remoteWorkspace.readFile(relFile)
          raw = readRes.content
          relativePath = readRes.relativePath
        } else if (workspaceGuard) {
          const resolved = workspaceGuard.resolveSafePath(relFile)
          relativePath = resolved.relativePath
          raw = await fsp.readFile(resolved.absolutePath, 'utf8')
        }
        const lines = raw.split(/\r?\n/)
        const start = Math.max(0, lineNum - 4)
        const end = Math.min(lines.length, lineNum + 18)
        const snippet = lines
          .slice(start, end)
          .map((l, idx) => `${start + idx + 1}: ${l}`)
          .join('\n')
        blocks.push(`[引用符号 ${item.label} (${relativePath}:${lineNum})]\n${snippet}`)
      } catch {
        if (item.inlineContent) {
          blocks.push(`[引用符号 ${item.label}]\n${item.inlineContent.slice(0, 1200)}`)
        }
      }
    } else if (item.kind === 'diff') {
      if (!hasWorkspace) continue
      const diffText = remoteWorkspace
        ? (await remoteWorkspace.getHeadDiff().catch(() => '')) || item.inlineContent || ''
        : await new Promise<string>((resolve) => {
            execFile(
              'git',
              ['diff', '--stat', '--patch', 'HEAD'],
              { cwd: workspaceGuard!.getRoot(), windowsHide: true, maxBuffer: 2 * 1024 * 1024 },
              (err, stdout) => {
                if (err) {
                  resolve(item.inlineContent || '')
                  return
                }
                resolve(String(stdout || '').trim() || item.inlineContent || '')
              },
            )
          })
      if (diffText) {
        blocks.push(`[引用未提交 Diff (@diff)]\n${diffText.slice(0, 8000)}`)
      }
    } else if (item.kind === 'terminal' && item.inlineContent?.trim()) {
      blocks.push(
        `[引用最近终端输出 (@terminal)]\n${item.inlineContent.trim().slice(-6000)}`,
      )
    } else if (item.kind === 'mcp-resource') {
      if (item.inlineContent?.trim()) {
        blocks.push(
          `[引用 MCP 资源 ${item.label}]\n${item.inlineContent.trim().slice(0, 16000)}`,
        )
      } else if (readMcpResource) {
        const sepIdx = item.value.indexOf('::')
        if (sepIdx > 0) {
          const serverId = item.value.slice(0, sepIdx)
          const uri = item.value.slice(sepIdx + 2)
          try {
            const res = await readMcpResource(serverId, uri)
            const body = res.items
              .map((chunk) =>
                typeof chunk.text === 'string'
                  ? chunk.text
                  : `[二进制资源 ${chunk.mimeType || 'binary'}, ${chunk.byteLength || 0} bytes]`,
              )
              .join('\n\n')
              .trim()
            if (body) {
              blocks.push(
                `[引用 MCP 资源 ${item.label} (${res.serverName} · ${res.uri})]\n${body.slice(0, 16000)}`,
              )
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err)
            blocks.push(`[引用 MCP 资源失败 ${item.label}]: ${msg}`)
          }
        }
      }
    } else if (item.kind === 'kb') {
      const rawVal = item.value.trim()
      let kbId = ''
      let docId = ''
      if (rawVal.startsWith('kbdoc:')) {
        const rest = rawVal.slice(6)
        const sep = rest.indexOf('::')
        if (sep > 0) {
          kbId = rest.slice(0, sep)
          docId = rest.slice(sep + 2)
        }
      } else if (rawVal.startsWith('kb:')) {
        kbId = rawVal.slice(3)
      } else {
        kbId = rawVal
      }
      if (kbId && !mentionKbIds.includes(kbId)) mentionKbIds.push(kbId)
      if (docId && !mentionDocIds.includes(docId)) mentionDocIds.push(docId)
    } else if (item.kind === 'file' && hasWorkspace) {
      blocks.push(`[引用工作区文件]: ${path.posix.normalize(item.value.replace(/\\/g, '/'))}`)
    }
  }

  if (
    (mentionKbIds.length > 0 || mentionDocIds.length > 0) &&
    cloudSyncClient?.hasCredentials()
  ) {
    const searchQuery = userPrompt.trim().slice(0, 300) || '架构规范与核心设计'
    try {
      const [kbList, hits] = await Promise.all([
        cloudSyncClient.listKnowledgeBases(undefined, abortSignal).catch(() => []),
        cloudSyncClient.searchKnowledgeBases(
          {
            query: searchQuery,
            knowledgeBaseIds: mentionKbIds.length > 0 ? mentionKbIds : undefined,
            documentIds: mentionDocIds.length > 0 ? mentionDocIds : undefined,
            limit: 5,
            mode: 'hybrid',
            enableRerank: true,
          },
          undefined,
          abortSignal,
        ),
      ])
      const kbNameMap = new Map(kbList.map((k) => [k.id, k.name]))
      if (hits.length > 0) {
        const mapped: CloudRagCitationItem[] = hits.map((hit) => ({
          chunkId: hit.chunkId,
          documentId: hit.documentId,
          documentTitle: hit.documentTitle || '未命名文档',
          knowledgeBaseId: hit.knowledgeBaseId,
          knowledgeBaseName:
            hit.knowledgeBaseName || kbNameMap.get(hit.knowledgeBaseId) || '云端知识库',
          chunkIndex: hit.chunkIndex,
          content: hit.content,
          score: Number(hit.score ?? 0),
          hitSource: hit.hitSource || 'hybrid',
          highlights: hit.highlights,
          pageNumber: hit.pageNumber ?? null,
        }))
        kbCitations.push(...mapped)
        const formattedHits = mapped
          .map(
            (c, idx) =>
              `- [云端引用 #${idx + 1} · ${c.knowledgeBaseName} / ${c.documentTitle} #${c.chunkIndex}, chunkId=${c.chunkId}, 相关度=${c.score.toFixed(3)}]\n${c.content}`,
          )
          .join('\n\n')
        blocks.push(`[引用云端知识库 @kb 检索上下文]\n${formattedHits}`)
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      blocks.push(`[引用云端知识库 @kb 检索失败]: ${msg}`)
    }
  }

  return {
    textBlock: blocks.join('\n\n'),
    kbCitations,
    mentionKbIds,
    mentionDocIds,
  }
}

/**
 * 当用户通过句首或句中 /<skill-name> 显式触发工程技能时，首轮直接执行 Stage 2 正文注入
 */
export async function buildActivatedSkillsBlock(params: {
  skillRegistry?: SkillRegistryService
  prompt: string
  explicitNames?: string[]
  onlyGlobalSkills?: boolean
}): Promise<string> {
  const { skillRegistry, prompt, explicitNames, onlyGlobalSkills = false } = params
  if (!skillRegistry || !skillRegistry.hasSkills()) return ''

  const catalogNames = new Set(
    skillRegistry
      .getCatalogSnapshot()
      .skills.filter((s) => (!onlyGlobalSkills ? true : s.scope === 'global'))
      .map((s) => s.name),
  )
  const requested = new Set<string>(
    (explicitNames || []).map((name) => name.trim().toLowerCase()).filter(Boolean),
  )

  const slashTokenRe =
    /(?:^|\s)\/([a-z0-9][a-z0-9_-]{0,63})(?=$|[\s,，。；;!?！？)）])/gi
  let match: RegExpExecArray | null
  while ((match = slashTokenRe.exec(prompt)) !== null) {
    const candidate = match[1].toLowerCase()
    if (catalogNames.has(candidate)) {
      requested.add(candidate)
    }
  }

  if (requested.size === 0) return ''

  const blocks: string[] = []
  for (const skillName of Array.from(requested).slice(0, 3)) {
    if (!catalogNames.has(skillName)) continue
    const detail = await skillRegistry.loadSkillDetail(skillName)
    const resourceHint =
      detail.resourceFiles.length > 0
        ? `\n[附属参考文件（可按需用 load_skill 读取）]: ${detail.resourceFiles.join(', ')}`
        : ''
    blocks.push(
      `[已显式激活工程技能: /${detail.summary.name} (${detail.summary.relativePath})]\n${detail.body}${resourceHint}`,
    )
  }
  return blocks.join('\n\n')
}

/**
 * 构建供工具层调用的会话附件深读与产物导出服务
 */
export function createSessionFileAttachmentService(params: {
  sessionStore: SessionStoreService
  checkpointService: CheckpointService
  documentParser: DocumentParserService
  sessionStorageRoot: string
  sessionId: string
  turnId: string
  executionRoot: string
  workspaceGuard?: WorkspaceGuard
  remoteWorkspace?: RemoteWorkspaceDelegate
  sessionFilesById: Map<string, LocalFileAttachmentMeta>
  emitEvent: (event: RuntimeEvent) => void
}): ILocalFileAttachmentService {
  const {
    sessionStore,
    checkpointService,
    documentParser,
    sessionStorageRoot,
    sessionId,
    turnId,
    executionRoot,
    workspaceGuard,
    remoteWorkspace,
    sessionFilesById,
    emitEvent,
  } = params

  return {
    isStructuredDocumentPath,
    readAttachmentSlice: async (sliceParams) => {
      const queryKey = sliceParams.fileId.trim()
      if (queryKey.startsWith('spill:')) {
        const spillName = queryKey.slice('spill:'.length).trim()
        return sessionStore.readToolSpillSlice(sessionStorageRoot, sessionId, spillName, {
          startLine: sliceParams.startLine,
          endLine: sliceParams.endLine,
          query: sliceParams.query,
        })
      }
      let matched = sessionFilesById.get(queryKey)
      if (!matched) {
        const lower = queryKey.toLowerCase()
        for (const candidate of sessionFilesById.values()) {
          if (
            candidate.name.toLowerCase() === lower ||
            candidate.attachmentFileName.toLowerCase() === lower
          ) {
            matched = candidate
            break
          }
        }
      }
      if (!matched) {
        const available = Array.from(sessionFilesById.values())
          .map((f) => `${f.id} (${f.name})`)
          .join(', ')
        return {
          ok: false,
          summary: `未找到附件 ${queryKey}`,
          content: `未在本会话中找到 fileId="${queryKey}" 的附件。可用附件：${available || '(无)'}`,
        }
      }
      const diskPath = sessionStore.resolveSessionAttachmentPath(
        sessionStorageRoot,
        sessionId,
        matched.attachmentFileName,
      )
      if (!diskPath) {
        return {
          ok: false,
          summary: `附件路径无效 ${matched.name}`,
          content: `附件 ${matched.name} 的本地存储路径校验失败。`,
        }
      }
      const sliced = await documentParser.readDocumentSlice(diskPath, matched.name, sliceParams)
      return { ok: true, ...sliced }
    },
    readStructuredWorkspaceDocument: (filePath, displayName, sliceParams) =>
      documentParser.readDocumentSlice(filePath, displayName, sliceParams),
    exportArtifact: async (exportParams) => {
      const built = documentParser.buildExportBuffer({
        format: exportParams.format,
        content: exportParams.content,
        sheets: exportParams.sheets,
      })
      if (exportParams.workspaceRelativePath && remoteWorkspace) {
        const normalizedRel = exportParams.workspaceRelativePath.endsWith(built.ext)
          ? exportParams.workspaceRelativePath
          : `${exportParams.workspaceRelativePath}${built.ext}`
        const remoteWritten = await remoteWorkspace.writeBinaryFile({
          relativePath: normalizedRel,
          dataBase64: built.buffer.toString('base64'),
          turnId,
          summaryLabel: built.summaryLabel,
        })
        if (remoteWritten.diff) {
          emitEvent({
            kind: 'event',
            type: 'workspace:file-changed-by-agent',
            diff: remoteWritten.diff,
            sessionId,
            workspaceRoot: executionRoot,
          })
        }
        const localCopy = await sessionStore.saveArtifactOutput(sessionStorageRoot, sessionId, {
          fileName: exportParams.fileName || path.posix.basename(remoteWritten.relativePath),
          ext: built.ext,
          category: built.category,
          summaryLabel: `${built.summaryLabel} · SSH:${remoteWritten.relativePath}`,
          buffer: built.buffer,
        })
        return {
          ...localCopy,
          relativePath: remoteWritten.relativePath,
        }
      }
      if (exportParams.workspaceRelativePath && workspaceGuard) {
        const normalizedRel = exportParams.workspaceRelativePath.endsWith(built.ext)
          ? exportParams.workspaceRelativePath
          : `${exportParams.workspaceRelativePath}${built.ext}`
        const { absolutePath, relativePath } = workspaceGuard.resolveSafePath(normalizedRel)
        const baseline = await checkpointService.captureBaseline(
          turnId,
          absolutePath,
          relativePath,
        )
        await fsp.mkdir(path.dirname(absolutePath), { recursive: true })
        await fsp.writeFile(absolutePath, built.buffer)
        const diffRecord = checkpointService.recordDiff(
          turnId,
          baseline,
          built.ext === '.xlsx'
            ? `[表格产物 ${built.summaryLabel} · ${built.buffer.byteLength} bytes]`
            : built.buffer.toString('utf8'),
        )
        emitEvent({
          kind: 'event',
          type: 'workspace:file-changed-by-agent',
          diff: diffRecord,
          sessionId,
          workspaceRoot: executionRoot,
        })
        return {
          id: `art_${crypto.randomUUID().slice(0, 10)}`,
          name: path.basename(absolutePath),
          ext: built.ext,
          category: built.category,
          sizeBytes: built.buffer.byteLength,
          summaryLabel: built.summaryLabel,
          absolutePath,
          relativePath,
          createdAt: Date.now(),
        }
      }
      return sessionStore.saveArtifactOutput(sessionStorageRoot, sessionId, {
        fileName: exportParams.fileName,
        ext: built.ext,
        category: built.category,
        summaryLabel: built.summaryLabel,
        buffer: built.buffer,
      })
    },
  }
}
