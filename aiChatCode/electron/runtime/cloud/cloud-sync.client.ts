import type {
  ResponseData,
  SharedCodeMemoryExtractPayload,
  SharedCodeMemoryRecallResponse,
  SharedCoreProfile,
  SharedDailyMemoryPage,
  SharedKnowledgeBaseSummary,
  SharedKnowledgeChunkContext,
  SharedKnowledgeDocumentSummary,
  SharedMemoryCategory,
  SharedMemoryItem,
  SharedMemorySource,
  SharedRagChunkHit,
} from '@erj/shared'

const DEFAULT_TIMEOUT_MS = 15000

export interface CloudAuthContext {
  apiBaseUrl: string
  jwtToken: string
}

/**
 * Runtime 与 Renderer 共用的 aiChatNode 知识库与三层记忆强类型客户端
 */
export class CloudSyncClient {
  private authContext: CloudAuthContext = { apiBaseUrl: '', jwtToken: '' }

  setAuthContext(ctx: Partial<CloudAuthContext>): void {
    if (typeof ctx.apiBaseUrl === 'string') {
      this.authContext.apiBaseUrl = ctx.apiBaseUrl.trim().replace(/\/+$/, '')
    }
    if (typeof ctx.jwtToken === 'string') {
      this.authContext.jwtToken = ctx.jwtToken.trim()
    }
  }

  getAuthContext(): CloudAuthContext {
    return { ...this.authContext }
  }

  hasCredentials(override?: Partial<CloudAuthContext>): boolean {
    const baseUrl = (override?.apiBaseUrl ?? this.authContext.apiBaseUrl).trim()
    const token = (override?.jwtToken ?? this.authContext.jwtToken).trim()
    return Boolean(baseUrl && token)
  }

  private async requestJson<T>(
    path: string,
    options: {
      method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
      body?: unknown
      query?: Record<string, string | number | undefined>
      abortSignal?: AbortSignal
      authOverride?: Partial<CloudAuthContext>
      timeoutMs?: number
    } = {},
  ): Promise<T> {
    const baseUrl = (options.authOverride?.apiBaseUrl ?? this.authContext.apiBaseUrl)
      .trim()
      .replace(/\/+$/, '')
    const token = (options.authOverride?.jwtToken ?? this.authContext.jwtToken).trim()

    if (!baseUrl || !token) {
      throw new Error('当前未登录主站云端账号或未配置服务端地址，无法访问云端知识库与记忆服务')
    }

    const url = new URL(`${baseUrl}${path.startsWith('/') ? path : `/${path}`}`)
    if (options.query) {
      for (const [k, v] of Object.entries(options.query)) {
        if (v !== undefined && v !== '') {
          url.searchParams.set(k, String(v))
        }
      }
    }

    const timeoutController = new AbortController()
    const timeoutId = setTimeout(
      () => timeoutController.abort(),
      options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    )
    const onOuterAbort = () => timeoutController.abort()
    options.abortSignal?.addEventListener('abort', onOuterAbort, { once: true })

    try {
      const response = await fetch(url.toString(), {
        method: options.method ?? 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: timeoutController.signal,
      })

      const text = await response.text()
      let parsed: ResponseData<T> | { message?: string } | null = null
      try {
        parsed = text ? (JSON.parse(text) as ResponseData<T>) : null
      } catch {
        parsed = null
      }

      if (!response.ok) {
        const errMsg =
          (parsed && 'message' in parsed && typeof parsed.message === 'string' && parsed.message) ||
          `云端接口请求失败 (HTTP ${response.status})`
        throw new Error(errMsg)
      }

      if (parsed && typeof parsed === 'object' && 'code' in parsed && 'data' in parsed) {
        if (parsed.code !== 0) {
          throw new Error(parsed.message || `云端业务处理失败 (code=${parsed.code})`)
        }
        return parsed.data
      }

      return parsed as unknown as T
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error(
          options.abortSignal?.aborted ? '请求已中止' : '连接云端知识库/记忆服务超时',
        )
      }
      throw error
    } finally {
      clearTimeout(timeoutId)
      options.abortSignal?.removeEventListener('abort', onOuterAbort)
    }
  }

  async listKnowledgeBases(
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<SharedKnowledgeBaseSummary[]> {
    const list = await this.requestJson<SharedKnowledgeBaseSummary[]>('/knowledge-bases', {
      authOverride,
      abortSignal,
    })
    return Array.isArray(list) ? list : []
  }

  async listKnowledgeDocuments(
    kbId: string,
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<SharedKnowledgeDocumentSummary[]> {
    const list = await this.requestJson<SharedKnowledgeDocumentSummary[]>(
      `/knowledge-bases/${encodeURIComponent(kbId)}/documents`,
      { authOverride, abortSignal },
    )
    return Array.isArray(list) ? list : []
  }

  async searchKnowledgeBases(
    params: {
      query: string
      knowledgeBaseIds?: string[]
      documentIds?: string[]
      limit?: number
      mode?: 'hybrid' | 'dense' | 'sparse'
      minScore?: number
      enableRerank?: boolean
    },
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<SharedRagChunkHit[]> {
    const hits = await this.requestJson<SharedRagChunkHit[]>('/knowledge-bases/search', {
      method: 'POST',
      body: {
        query: params.query,
        ...(params.knowledgeBaseIds?.length ? { knowledgeBaseIds: params.knowledgeBaseIds } : {}),
        ...(params.documentIds?.length ? { documentIds: params.documentIds } : {}),
        limit: params.limit ?? 5,
        mode: params.mode ?? 'hybrid',
        ...(params.minScore !== undefined ? { minScore: params.minScore } : {}),
        enableRerank: params.enableRerank !== false,
      },
      authOverride,
      abortSignal,
    })
    return Array.isArray(hits) ? hits : []
  }

  async getKnowledgeChunkContext(
    chunkId: string,
    window = 2,
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<SharedKnowledgeChunkContext> {
    return this.requestJson<SharedKnowledgeChunkContext>(
      `/knowledge-bases/chunks/${encodeURIComponent(chunkId)}/context`,
      {
        query: { window },
        authOverride,
        abortSignal,
      },
    )
  }

  async recallCodeMemories(
    params: {
      query?: string
      workspaceKey?: string | null
      includeCoreProfile?: boolean
      includeGlobalChatMemory?: boolean
      limit?: number
    },
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<SharedCodeMemoryRecallResponse> {
    return this.requestJson<SharedCodeMemoryRecallResponse>('/memory/code/recall', {
      method: 'POST',
      body: {
        ...(params.query ? { query: params.query } : {}),
        ...(params.workspaceKey ? { workspaceKey: params.workspaceKey } : {}),
        includeCoreProfile: params.includeCoreProfile !== false,
        includeGlobalChatMemory: Boolean(params.includeGlobalChatMemory),
        limit: params.limit ?? 6,
      },
      authOverride,
      abortSignal,
    })
  }

  async extractCodeMemories(
    payload: SharedCodeMemoryExtractPayload,
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<{ queued: boolean; mode: string; extractedCount?: number }> {
    return this.requestJson<{ queued: boolean; mode: string; extractedCount?: number }>(
      '/memory/code/extract',
      {
        method: 'POST',
        body: payload,
        authOverride,
        abortSignal,
      },
    )
  }

  async getCoreProfile(
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<SharedCoreProfile> {
    return this.requestJson<SharedCoreProfile>('/memory/profile', {
      authOverride,
      abortSignal,
    })
  }

  async updateCoreProfile(
    patch: { rawSummary?: string; preferences?: Record<string, unknown>; facts?: Record<string, unknown> },
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<SharedCoreProfile> {
    return this.requestJson<SharedCoreProfile>('/memory/profile', {
      method: 'PUT',
      body: patch,
      authOverride,
      abortSignal,
    })
  }

  async listDailyMemories(
    params: {
      keyword?: string
      category?: SharedMemoryCategory
      source?: SharedMemorySource
      workspaceKey?: string
      page?: number
      limit?: number
    } = {},
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<SharedDailyMemoryPage> {
    return this.requestJson<SharedDailyMemoryPage>('/memory/daily', {
      query: {
        keyword: params.keyword,
        category: params.category,
        source: params.source,
        workspaceKey: params.workspaceKey,
        page: params.page ?? 1,
        limit: params.limit ?? 20,
      },
      authOverride,
      abortSignal,
    })
  }

  async createDailyMemory(
    input: {
      category: SharedMemoryCategory
      content: string
      source?: SharedMemorySource
      workspaceKey?: string | null
    },
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<{ item: SharedMemoryItem; action: 'created' | 'merged'; similarity?: number }> {
    return this.requestJson('/memory/daily', {
      method: 'POST',
      body: {
        category: input.category,
        content: input.content,
        ...(input.source ? { source: input.source } : {}),
        ...(input.workspaceKey ? { workspaceKey: input.workspaceKey } : {}),
      },
      authOverride,
      abortSignal,
    })
  }

  async deleteDailyMemory(
    id: string,
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<{ success: boolean }> {
    return this.requestJson(`/memory/daily/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      authOverride,
      abortSignal,
    })
  }

  async distillCoreProfile(
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<SharedCoreProfile | null> {
    return this.requestJson<SharedCoreProfile | null>('/memory/distill', {
      method: 'POST',
      authOverride,
      abortSignal,
    })
  }
}
