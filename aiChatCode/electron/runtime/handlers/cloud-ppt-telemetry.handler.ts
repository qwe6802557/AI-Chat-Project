import type { RuntimeRequest } from '../../ipc/protocol'
import { buildSanitizedMemoryDigestMessages } from '../cloud/coding-memory.sanitizer'
import { resolveAnonymousWorkspaceKey } from '../cloud/workspace-scope.util'
import { NOT_HANDLED, type RuntimeContext } from './runtime-context'

/**
 * 云端知识库 RAG、工程记忆、插件偏好、PPT 演示文稿与本地遥测 RPC 处理器
 */
export function handleCloudPptTelemetryRequest(
  req: RuntimeRequest,
  ctx: RuntimeContext,
): Promise<unknown> | typeof NOT_HANDLED {
  switch (req.type) {
    case 'cloud:set-auth':
      ctx.cloudSyncClient.setAuthContext({
        apiBaseUrl: req.apiBaseUrl,
        jwtToken: req.jwtToken,
      })
      return Promise.resolve({ authenticated: ctx.cloudSyncClient.hasCredentials() })

    case 'cloud:get-workspace-prefs': {
      const targetRoot =
        req.workspaceRoot !== undefined
          ? req.workspaceRoot
          : ctx.getActiveWorkspaceIdentifier()
      return ctx.workspaceCloudPrefsStore.getPrefs(targetRoot)
    }

    case 'cloud:update-workspace-prefs': {
      const targetRoot =
        req.workspaceRoot !== undefined
          ? req.workspaceRoot
          : ctx.getActiveWorkspaceIdentifier()
      return ctx.workspaceCloudPrefsStore.updatePrefs(targetRoot, req.patch)
    }

    case 'cloud:list-knowledge-bases':
      return ctx.cloudSyncClient.listKnowledgeBases()

    case 'cloud:list-knowledge-documents':
      return ctx.cloudSyncClient.listKnowledgeDocuments(req.kbId)

    case 'cloud:search-knowledge-bases':
      return (async () => {
        const [kbList, hits] = await Promise.all([
          ctx.cloudSyncClient.listKnowledgeBases().catch(() => []),
          ctx.cloudSyncClient.searchKnowledgeBases({
            query: req.query,
            knowledgeBaseIds: req.knowledgeBaseIds,
            documentIds: req.documentIds,
            limit: req.limit,
            mode: req.mode,
            enableRerank: true,
          }),
        ])
        const kbMap = new Map(kbList.map((k) => [k.id, k.name]))
        return hits.map((hit) => ({
          ...hit,
          knowledgeBaseName:
            hit.knowledgeBaseName || kbMap.get(hit.knowledgeBaseId) || '云端知识库',
        }))
      })()

    case 'cloud:get-chunk-context':
      return ctx.cloudSyncClient.getKnowledgeChunkContext(req.chunkId, req.window ?? 2)

    case 'cloud:get-memory-profile':
      return ctx.cloudSyncClient.getCoreProfile()

    case 'cloud:update-memory-profile':
      return ctx.cloudSyncClient.updateCoreProfile({
        rawSummary: req.rawSummary,
        preferences: req.preferences,
        facts: req.facts,
      })

    case 'cloud:list-daily-memories':
      return (async () => {
        const scopeMode = req.scopeMode || 'workspace'
        let workspaceKey: string | undefined
        if (scopeMode === 'workspace') {
          const targetRoot =
            req.workspaceRoot !== undefined
              ? req.workspaceRoot
              : ctx.getActiveWorkspaceIdentifier()
          const resolved = await resolveAnonymousWorkspaceKey({
            workspaceRoot: targetRoot,
            standalone: Boolean(req.standalone) || !targetRoot,
          })
          workspaceKey = resolved === 'standalone' ? undefined : resolved
        }
        return ctx.cloudSyncClient.listDailyMemories({
          keyword: req.keyword,
          category: req.category,
          source: scopeMode === 'all' ? undefined : 'code',
          workspaceKey: scopeMode === 'workspace' ? workspaceKey : undefined,
          page: req.page,
          limit: req.limit,
        })
      })()

    case 'cloud:create-daily-memory':
      return (async () => {
        const source = req.source ?? 'code'
        const targetRoot =
          req.workspaceRoot !== undefined
            ? req.workspaceRoot
            : ctx.getActiveWorkspaceIdentifier()
        const workspaceKey =
          source === 'code'
            ? await resolveAnonymousWorkspaceKey({
                workspaceRoot: targetRoot,
                standalone: Boolean(req.standalone) || !targetRoot,
              })
            : null
        return ctx.cloudSyncClient.createDailyMemory({
          category: req.category,
          content: req.content,
          source,
          workspaceKey: workspaceKey === 'standalone' ? null : workspaceKey,
        })
      })()

    case 'cloud:delete-daily-memory':
      return ctx.cloudSyncClient.deleteDailyMemory(req.memoryId)

    case 'cloud:distill-memory':
      return ctx.cloudSyncClient.distillCoreProfile()

    case 'cloud:extract-session-memory':
      return (async () => {
        const storageRoot = ctx.resolveSessionStorageRoot(req.workspaceRoot)
        const session = await ctx.sessionStore.loadSession(storageRoot, req.sessionId)
        if (!session) {
          throw new Error('未找到指定会话，无法沉淀记忆')
        }
        const digest = buildSanitizedMemoryDigestMessages(session.messages)
        if (digest.length < 2) {
          throw new Error('当前会话有效对话不足，暂无可提炼的工程记忆')
        }
        const workspaceKey = await resolveAnonymousWorkspaceKey({
          workspaceRoot: storageRoot,
          standalone: Boolean(req.standalone) || !storageRoot,
        })
        const result = await ctx.cloudSyncClient.extractCodeMemories({
          sessionId: req.sessionId,
          workspaceKey: workspaceKey === 'standalone' ? null : workspaceKey,
          messages: digest,
          immediate: req.immediate ?? true,
        })
        ctx.emitEvent({
          kind: 'event',
          type: 'cloud:memory-extracted',
          sessionId: req.sessionId,
          queued: result.queued,
          extractedCount: result.extractedCount,
        })
        return result
      })()

    case 'plugins:get-prefs':
      return ctx.pluginPrefsStore.getPrefs()

    case 'plugins:update-prefs':
      return ctx.pluginPrefsStore.updatePrefs(req.patch)

    case 'ppt:list-themes':
      return ctx.cloudSyncClient.listPresentationThemes()

    case 'ppt:list':
      return ctx.cloudSyncClient.listPresentations(req.limit ?? 50)

    case 'ppt:delete':
      return ctx.cloudSyncClient.deletePresentation(req.presentationId)

    case 'ppt:retheme':
      return ctx.cloudSyncClient.rethemePresentation(req.presentationId, req.payload)

    case 'ppt:get-editor-data':
      return ctx.cloudSyncClient.getPresentationEditorData(req.presentationId)

    case 'ppt:edit-slides':
      return ctx.cloudSyncClient.editPresentationSlides(req.presentationId, req.payload)

    case 'ppt:get-slides-summary':
      return ctx.cloudSyncClient.getPresentationSlidesSummary(req.presentationId)

    case 'ppt:revisual':
      return (async () => {
        const res = await ctx.cloudSyncClient.revisualPresentationSlide(
          req.presentationId,
          req.payload,
        )
        ctx.emitEvent({
          kind: 'event',
          type: 'ppt:generated',
          presentation: res.presentation,
        })
        return res
      })()

    case 'ppt:list-brand-presets':
      return ctx.cloudSyncClient.listBrandPresets()

    case 'ppt:create-brand-preset':
      return ctx.cloudSyncClient.createBrandPreset(req.payload)

    case 'ppt:update-brand-preset':
      return ctx.cloudSyncClient.updateBrandPreset(req.presetId, req.payload)

    case 'ppt:delete-brand-preset':
      return ctx.cloudSyncClient.deleteBrandPreset(req.presetId)

    case 'ppt:upload-brand-logo':
      return ctx.cloudSyncClient.uploadBrandLogo({
        fileBase64: req.fileBase64,
        fileName: req.fileName,
        mimeType: req.mimeType,
        scope: req.scope,
      })

    case 'ppt:delete-brand-logo':
      return ctx.cloudSyncClient.deleteBrandLogo()

    case 'telemetry:query':
      return ctx.telemetryStore.queryTelemetry(req.filter)

    case 'telemetry:export':
      return ctx.telemetryStore.exportTelemetry(req.filter, req.format)

    case 'telemetry:clear':
      return ctx.telemetryStore.clearTelemetry(req.accountScope)

    default:
      return NOT_HANDLED
  }
}
