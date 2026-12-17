import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { RuntimeRequestPayload } from '../../../electron/ipc/protocol'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAuthStore } from '../auth'
import { useCloudSyncStore } from '../cloudSync'
import { useWorkbenchLayoutStore } from '../workbenchLayout'
import { useWorkspaceStore } from '../workspace'

describe('useCloudSyncStore', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
    setActivePinia(createPinia())
  })

  it('同步鉴权、管理默认挂载知识库并在分屏区打开上下文预览', async () => {
    const authStore = useAuthStore()
    authStore.apiBaseUrl = 'https://aichat.test'
    authStore.token = 'jwt-token-1'

    const workspaceStore = useWorkspaceStore()
    workspaceStore.workspaceRoot = 'D:/repo/demo'

    vi.spyOn(runtimeBridge, 'isElectronRuntimeAvailable').mockReturnValue(true)
    const invokeSpy = vi
      .spyOn(runtimeBridge, 'invoke')
      .mockImplementation(async (payload: RuntimeRequestPayload) => {
        if (payload.type === 'cloud:set-auth') {
          return { authenticated: true }
        }
        if (payload.type === 'cloud:list-knowledge-bases') {
          return [
            {
              id: 'kb-1',
              name: '工程规范库',
              description: '架构与迁移守则',
              documentCount: 3,
              chunkCount: 28,
            },
          ]
        }
        if (payload.type === 'cloud:update-workspace-prefs') {
          return {
            workspaceRoot: 'D:/repo/demo',
            boundKnowledgeBaseIds: payload.patch.boundKnowledgeBaseIds || [],
            memoryAutoRecall: true,
            memoryAutoExtract: true,
            includeGlobalChatMemory: false,
            updatedAt: 1700000000000,
          }
        }
        if (payload.type === 'cloud:get-chunk-context') {
          return {
            document: {
              id: 'd1',
              knowledgeBaseId: 'kb-1',
              title: 'migration.md',
              fileName: 'migration.md',
              fileType: 'md',
              chunkCount: 5,
              charCount: 120,
            },
            targetChunk: {
              id: 'c2',
              knowledgeBaseId: 'kb-1',
              documentId: 'd1',
              chunkIndex: 2,
              content: 'Target content',
              charCount: 14,
              isEnabled: true,
            },
            prevChunks: [
              {
                id: 'c1',
                knowledgeBaseId: 'kb-1',
                documentId: 'd1',
                chunkIndex: 1,
                content: 'Before content',
                charCount: 14,
                isEnabled: true,
              },
            ],
            nextChunks: [
              {
                id: 'c3',
                knowledgeBaseId: 'kb-1',
                documentId: 'd1',
                chunkIndex: 3,
                content: 'After content',
                charCount: 13,
                isEnabled: true,
              },
            ],
            window: 2,
          }
        }
        return {}
      })

    const cloudStore = useCloudSyncStore()
    const layoutStore = useWorkbenchLayoutStore()

    await cloudStore.loadKnowledgeBases(true)
    expect(cloudStore.authSynced).toBe(true)
    expect(cloudStore.knowledgeBases).toHaveLength(1)

    await cloudStore.toggleBoundKb('kb-1')
    expect(cloudStore.boundKbIds).toEqual(['kb-1'])

    await cloudStore.openChunkPreview({
      chunkId: 'c2',
      documentId: 'd1',
      documentTitle: 'migration.md',
      knowledgeBaseId: 'kb-1',
      knowledgeBaseName: '工程规范库',
      chunkIndex: 2,
      score: 0.91,
      content: 'Target content',
      hitSource: 'hybrid',
    })

    expect(layoutStore.viewMode).toBe('split')
    expect(layoutStore.splitCenterMode).toBe('editor')
    expect(cloudStore.activeKnowledgePreview?.loading).toBe(false)
    expect(cloudStore.activeKnowledgePreview?.context?.prevChunks).toHaveLength(1)
    expect(cloudStore.activeKnowledgePreview?.context?.targetChunk.content).toBe('Target content')
    expect(cloudStore.activeKnowledgePreview?.context?.nextChunks).toHaveLength(1)

    cloudStore.clearKnowledgePreview()
    expect(cloudStore.activeKnowledgePreview).toBeNull()
    expect(invokeSpy).toHaveBeenCalled()
  })

  it('支持写入/删除作用域记忆并响应 cloud:memory-extracted 运行时事件', async () => {
    const authStore = useAuthStore()
    authStore.token = 'jwt-token-2'

    vi.spyOn(runtimeBridge, 'isElectronRuntimeAvailable').mockReturnValue(true)
    vi.spyOn(runtimeBridge, 'invoke').mockImplementation(async (payload: RuntimeRequestPayload) => {
      if (payload.type === 'cloud:set-auth') return { authenticated: true }
      if (payload.type === 'cloud:create-daily-memory') {
        return {
          action: 'created',
          item: {
            id: 'mem-99',
            userId: 'u1',
            category: payload.category,
            content: payload.content,
            dateKey: '2026-12-17',
            source: 'code',
            workspaceKey: 'ws-key-1',
          },
        }
      }
      if (payload.type === 'cloud:list-daily-memories') {
        return {
          items: [
            {
              id: 'mem-99',
              userId: 'u1',
              category: 'fact',
              content: '禁止使用 synchronize: true',
              dateKey: '2026-12-17',
              source: 'code',
              workspaceKey: 'ws-key-1',
            },
          ],
          total: 1,
          page: 1,
          totalPages: 1,
        }
      }
      if (payload.type === 'cloud:delete-daily-memory') {
        return { success: true }
      }
      return {}
    })

    const cloudStore = useCloudSyncStore()
    const created = await cloudStore.createDailyMemory({
      category: 'fact',
      content: '禁止使用 synchronize: true',
    })
    expect(created.action).toBe('created')
    expect(cloudStore.dailyMemories).toHaveLength(1)

    await cloudStore.deleteDailyMemory('mem-99')
    expect(cloudStore.dailyMemories).toHaveLength(0)

    cloudStore.handleRuntimeEvent({
      kind: 'event',
      type: 'cloud:memory-extracted',
      sessionId: 'sess-abc',
      queued: true,
      extractedCount: 2,
    })
    expect(cloudStore.lastExtractedNotice?.sessionId).toBe('sess-abc')
    expect(cloudStore.lastExtractedNotice?.extractedCount).toBe(2)
  })
})
