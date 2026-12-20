import type {
  ResponseData,
  SharedBrandLogoInfo,
  SharedBrandPresetSummary,
  SharedBrandPresetsResponse,
  SharedCloudToolMetadata,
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
  SharedPptStylePreference,
  SharedPresentationEditorData,
  SharedPresentationSlidesSummary,
  SharedPresentationSummary,
  SharedPresentationThemeId,
  SharedPresentationThemeSummary,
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
      method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
      body?: unknown
      formData?: FormData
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
      const headers: Record<string, string> = {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      }
      if (!options.formData && options.body !== undefined) {
        headers['Content-Type'] = 'application/json'
      }
      const response = await fetch(url.toString(), {
        method: options.method ?? 'GET',
        headers,
        body: options.formData
          ? options.formData
          : options.body !== undefined
            ? JSON.stringify(options.body)
            : undefined,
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

  async listCloudTools(
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<SharedCloudToolMetadata[]> {
    const list = await this.requestJson<SharedCloudToolMetadata[]>('/tools/list', {
      authOverride,
      abortSignal,
    })
    return Array.isArray(list) ? list : []
  }

  async executeCloudTool(
    params: {
      name: string
      args: Record<string, unknown>
      sessionId?: string
      toolCallId?: string
      pptStyle?: SharedPptStylePreference
    },
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
    timeoutMs = 90_000,
  ): Promise<{
    id: string
    name: string
    title: string
    result: {
      status: 'success' | 'error'
      output: unknown
      durationMs: number
      error?: string
    }
  }> {
    return this.requestJson('/tools/execute', {
      method: 'POST',
      body: {
        name: params.name,
        args: params.args,
        ...(params.sessionId ? { sessionId: params.sessionId } : {}),
        ...(params.toolCallId ? { toolCallId: params.toolCallId } : {}),
        ...(params.pptStyle ? { pptStyle: params.pptStyle } : {}),
      },
      authOverride,
      abortSignal,
      timeoutMs,
    })
  }

  async listPresentationThemes(
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<SharedPresentationThemeSummary[]> {
    const list = await this.requestJson<SharedPresentationThemeSummary[]>(
      '/tools/presentations/themes',
      { authOverride, abortSignal },
    )
    return Array.isArray(list) ? list : []
  }

  async listPresentations(
    limit = 50,
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<{ items: SharedPresentationSummary[]; total: number }> {
    return this.requestJson('/tools/presentations', {
      query: { limit },
      authOverride,
      abortSignal,
    })
  }

  async deletePresentation(
    presentationId: string,
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<{ deleted: boolean; presentationId: string }> {
    return this.requestJson(`/tools/presentations/${encodeURIComponent(presentationId)}`, {
      method: 'DELETE',
      authOverride,
      abortSignal,
    })
  }

  async rethemePresentation(
    presentationId: string,
    payload: {
      theme: SharedPresentationThemeId
      customAccentHex?: string | null
      brandLogoId?: string | null
      brandName?: string | null
    },
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<{ presentation: SharedPresentationSummary; message: string }> {
    return this.requestJson(`/tools/presentations/${encodeURIComponent(presentationId)}/retheme`, {
      method: 'POST',
      body: payload,
      authOverride,
      abortSignal,
      timeoutMs: 45_000,
    })
  }

  async getPresentationEditorData(
    presentationId: string,
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<SharedPresentationEditorData> {
    return this.requestJson(
      `/tools/presentations/${encodeURIComponent(presentationId)}/editor-data`,
      { authOverride, abortSignal },
    )
  }

  async editPresentationSlides(
    presentationId: string,
    payload: {
      title?: string
      subtitle?: string
      slides: Array<{
        sourceIndex: number
        title: string
        subtitle?: string
        kicker?: string
        bullets?: string[]
        takeaway?: string
        sourceNote?: string
        quoteAuthor?: string
        visualCaption?: string
        speakerNotes?: string
      }>
    },
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<{ presentation: SharedPresentationSummary; message: string }> {
    return this.requestJson(
      `/tools/presentations/${encodeURIComponent(presentationId)}/edit-slides`,
      { method: 'POST', body: payload, authOverride, abortSignal, timeoutMs: 45_000 },
    )
  }

  async getPresentationSlidesSummary(
    presentationId: string,
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<SharedPresentationSlidesSummary> {
    return this.requestJson(
      `/tools/presentations/${encodeURIComponent(presentationId)}/slides-summary`,
      { authOverride, abortSignal },
    )
  }

  async revisualPresentationSlide(
    presentationId: string,
    payload: {
      slideIndex: number
      action: 'regenerate' | 'upload' | 'remove'
      visualPrompt?: string
      visualCaption?: string
      providerPreference?: 'auto' | 'zhipu' | 'siliconflow'
      fileBase64?: string
      fileName?: string
      mimeType?: string
    },
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<{
    presentation: SharedPresentationSummary
    updatedSlide: {
      slideIndex: number
      layout: string
      title: string
      visualPrompt: string
      visualCaption: string
      hasVisual: boolean
      previewDataUri: string | null
      provider: string | null
      modelId: string | null
    }
    message: string
  }> {
    const path = `/tools/presentations/${encodeURIComponent(presentationId)}/revisual`
    if (payload.action === 'upload' && payload.fileBase64) {
      const formData = new FormData()
      formData.append('slideIndex', String(payload.slideIndex))
      formData.append('action', 'upload')
      if (payload.visualCaption !== undefined) {
        formData.append('visualCaption', payload.visualCaption)
      }
      const bytes = Buffer.from(payload.fileBase64, 'base64')
      const blob = new Blob([bytes], { type: payload.mimeType || 'image/png' })
      formData.append('file', blob, payload.fileName || 'slide-image.png')
      return this.requestJson(path, {
        method: 'POST',
        formData,
        authOverride,
        abortSignal,
        timeoutMs: 60_000,
      })
    }
    return this.requestJson(path, {
      method: 'POST',
      body: {
        slideIndex: payload.slideIndex,
        action: payload.action,
        ...(payload.visualPrompt !== undefined ? { visualPrompt: payload.visualPrompt } : {}),
        ...(payload.visualCaption !== undefined ? { visualCaption: payload.visualCaption } : {}),
        ...(payload.providerPreference ? { providerPreference: payload.providerPreference } : {}),
      },
      authOverride,
      abortSignal,
      timeoutMs: 60_000,
    })
  }

  async listBrandPresets(
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<SharedBrandPresetsResponse> {
    return this.requestJson('/tools/presentations/brand-presets', {
      authOverride,
      abortSignal,
    })
  }

  async createBrandPreset(
    payload: {
      name: string
      theme?: SharedPresentationThemeId | null
      customAccentHex?: string | null
      brandName?: string | null
      logoId?: string | null
      isDefault?: boolean
    },
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<{ preset: SharedBrandPresetSummary; presets: SharedBrandPresetSummary[]; message: string }> {
    return this.requestJson('/tools/presentations/brand-presets', {
      method: 'POST',
      body: payload,
      authOverride,
      abortSignal,
    })
  }

  async updateBrandPreset(
    presetId: string,
    payload: {
      name?: string
      theme?: SharedPresentationThemeId | null
      customAccentHex?: string | null
      brandName?: string | null
      logoId?: string | null
      isDefault?: boolean
    },
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<{ preset: SharedBrandPresetSummary; presets: SharedBrandPresetSummary[]; message: string }> {
    return this.requestJson(
      `/tools/presentations/brand-presets/${encodeURIComponent(presetId)}`,
      { method: 'PATCH', body: payload, authOverride, abortSignal },
    )
  }

  async deleteBrandPreset(
    presetId: string,
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<{ deleted: boolean; presets: SharedBrandPresetSummary[]; message: string }> {
    return this.requestJson(
      `/tools/presentations/brand-presets/${encodeURIComponent(presetId)}`,
      { method: 'DELETE', authOverride, abortSignal },
    )
  }

  async uploadBrandLogo(
    params: {
      fileBase64: string
      fileName: string
      mimeType: string
      scope?: 'current' | 'preset'
    },
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<{ brandLogo: SharedBrandLogoInfo; message: string }> {
    const formData = new FormData()
    const bytes = Buffer.from(params.fileBase64, 'base64')
    const blob = new Blob([bytes], { type: params.mimeType || 'image/png' })
    formData.append('file', blob, params.fileName || 'brand-logo.png')
    const query = params.scope === 'preset' ? '?scope=preset' : ''
    return this.requestJson(`/tools/presentations/brand-logo${query}`, {
      method: 'POST',
      formData,
      authOverride,
      abortSignal,
      timeoutMs: 30_000,
    })
  }

  async deleteBrandLogo(
    authOverride?: Partial<CloudAuthContext>,
    abortSignal?: AbortSignal,
  ): Promise<{ deleted: boolean }> {
    return this.requestJson('/tools/presentations/brand-logo', {
      method: 'DELETE',
      authOverride,
      abortSignal,
    })
  }
}
