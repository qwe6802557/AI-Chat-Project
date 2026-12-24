import { computed, reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import type {
  ContextMentionPayload,
  McpPromptDescriptor,
  McpPromptRenderedResult,
  McpResourceContentResult,
  McpResourceDescriptor,
  McpResourceTemplateDescriptor,
} from '../../../../../../electron/ipc/protocol'
import { useEcosystemStore } from '@/stores/ecosystem'

/** McpResourcesPromptsPanel 组件 Props 契约 */
export interface McpResourcesPromptsPanelProps {
  initialServerId?: string
}

/** McpResourcesPromptsPanel 组件事件回调签名 */
export interface McpResourcesPromptsPanelEmit {
  (e: 'attach-resource', mention: ContextMentionPayload): void
  (e: 'apply-prompt', promptText: string, promptName: string): void
}

/** 将 MCP 资源读取结果格式化为可读预览文本 */
export function formatResourcePreviewText(res: McpResourceContentResult): string {
  if (res.items.length === 0) return '(该资源返回内容为空)'
  return res.items
    .map((item) => {
      if (typeof item.text === 'string') {
        return item.text
      }
      return `[二进制资源 ${item.mimeType || 'application/octet-stream'} · ${item.byteLength || 0} bytes]`
    })
    .join('\n\n')
}

/** 提取 RFC 6570 URI 模板中的占位参数名 */
export function extractTemplateParams(uriTemplate: string): string[] {
  const matches = uriTemplate.matchAll(/\{([^}]+)\}/g)
  const names = new Set<string>()
  for (const m of matches) {
    const clean = m[1]?.replace(/^[+#./;?&]/, '').replace(/\*$/, '').trim()
    if (clean) names.add(clean)
  }
  return Array.from(names)
}

/**
 * MCP Resources 与 Prompts 管理面板逻辑
 * 涵盖固定资源预览与引用、URI 模板参数填充读取与 Prompt 模板渲染载入
 */
export function useMcpResourcesPromptsPanel(
  props: McpResourcesPromptsPanelProps,
  emit: McpResourcesPromptsPanelEmit,
) {
  const ecosystemStore = useEcosystemStore()

  const subTab = ref<'resources' | 'prompts'>('resources')
  const selectedServerId = ref<string>(props.initialServerId || 'all')
  const keyword = ref('')
  const refreshing = ref(false)
  const loadingKey = ref('')

  const activeResourcePreviewKey = ref('')
  const resourcePreview = ref<McpResourceContentResult | null>(null)
  const expandedTemplateKey = ref('')
  const templateParamValues = reactive<Record<string, string>>({})

  const expandedPromptKey = ref('')
  const promptArgValues = reactive<Record<string, string>>({})
  const activePromptPreviewKey = ref('')
  const promptPreview = ref<McpPromptRenderedResult | null>(null)

  watch(
    () => props.initialServerId,
    (next) => {
      if (next) {
        selectedServerId.value = next
      }
    },
  )

  const connectedServers = computed(() =>
    ecosystemStore.mcpServers.filter((srv) => srv.status === 'connected'),
  )

  const filteredResources = computed(() => {
    const q = keyword.value.trim().toLowerCase()
    return ecosystemStore.allMcpResources.filter((item) => {
      if (selectedServerId.value !== 'all' && item.serverId !== selectedServerId.value) {
        return false
      }
      if (!q) return true
      return `${item.name} ${item.title || ''} ${item.uri} ${item.mimeType || ''} ${item.description || ''} ${item.serverName}`
        .toLowerCase()
        .includes(q)
    })
  })

  const filteredTemplates = computed(() => {
    const q = keyword.value.trim().toLowerCase()
    return ecosystemStore.allMcpResourceTemplates.filter((item) => {
      if (selectedServerId.value !== 'all' && item.serverId !== selectedServerId.value) {
        return false
      }
      if (!q) return true
      return `${item.name} ${item.title || ''} ${item.uriTemplate} ${item.mimeType || ''} ${item.description || ''} ${item.serverName}`
        .toLowerCase()
        .includes(q)
    })
  })

  const filteredPrompts = computed(() => {
    const q = keyword.value.trim().toLowerCase()
    return ecosystemStore.allMcpPrompts.filter((item) => {
      if (selectedServerId.value !== 'all' && item.serverId !== selectedServerId.value) {
        return false
      }
      if (!q) return true
      const argsText = item.arguments.map((a) => `${a.name} ${a.description || ''}`).join(' ')
      return `${item.name} ${item.title || ''} ${item.description || ''} ${item.serverName} ${argsText}`
        .toLowerCase()
        .includes(q)
    })
  })

  const clearResourcePreview = () => {
    activeResourcePreviewKey.value = ''
    resourcePreview.value = null
  }

  const handleRefreshCapabilities = async () => {
    if (refreshing.value) return
    refreshing.value = true
    try {
      const targets =
        selectedServerId.value === 'all'
          ? connectedServers.value.map((s) => s.config.id)
          : [selectedServerId.value]
      await Promise.allSettled(targets.map((id) => ecosystemStore.refreshMcpCapabilities(id)))
      message.success('已刷新 MCP 资源与提示词清单')
    } finally {
      refreshing.value = false
    }
  }

  const handlePreviewResource = async (serverId: string, uri: string, _label: string) => {
    const key = `${serverId}::${uri}`
    if (activeResourcePreviewKey.value === key && resourcePreview.value) {
      clearResourcePreview()
      return
    }
    loadingKey.value = key
    try {
      const res = await ecosystemStore.readMcpResource(serverId, uri)
      resourcePreview.value = res
      activeResourcePreviewKey.value = key
    } catch (err) {
      message.error(err instanceof Error ? err.message : '读取 MCP 资源失败')
    } finally {
      if (loadingKey.value === key) loadingKey.value = ''
    }
  }

  const handleAttachDirectResource = (res: McpResourceDescriptor) => {
    emit('attach-resource', {
      kind: 'mcp-resource',
      label: `@mcp:${res.title || res.name}`,
      value: `${res.serverId}::${res.uri}`,
    })
  }

  const handleAttachPreviewedResource = (title: string) => {
    if (!resourcePreview.value) return
    const text = formatResourcePreviewText(resourcePreview.value)
    emit('attach-resource', {
      kind: 'mcp-resource',
      label: `@mcp:${title}`,
      value: `${resourcePreview.value.serverId}::${resourcePreview.value.uri}`,
      inlineContent: text,
    })
  }

  const handleCopyResourcePreview = async () => {
    if (!resourcePreview.value) return
    try {
      await navigator.clipboard.writeText(formatResourcePreviewText(resourcePreview.value))
      message.success('已复制资源内容')
    } catch {
      message.error('复制到剪贴板失败')
    }
  }

  const resolveTemplateUri = (uriTemplate: string): string => {
    return uriTemplate.replace(/\{([^}]+)\}/g, (_full, rawName: string) => {
      const clean = rawName.replace(/^[+#./;?&]/, '').replace(/\*$/, '').trim()
      const val = templateParamValues[clean]?.trim()
      return val ? encodeURIComponent(val) : `{${clean}}`
    })
  }

  const toggleTemplateForm = (tpl: McpResourceTemplateDescriptor) => {
    const key = `${tpl.serverId}::${tpl.uriTemplate}`
    if (expandedTemplateKey.value === key) {
      expandedTemplateKey.value = ''
      return
    }
    for (const k of Object.keys(templateParamValues)) delete templateParamValues[k]
    for (const p of extractTemplateParams(tpl.uriTemplate)) {
      templateParamValues[p] = ''
    }
    expandedTemplateKey.value = key
  }

  const handleReadTemplate = async (tpl: McpResourceTemplateDescriptor) => {
    const params = extractTemplateParams(tpl.uriTemplate)
    const missing = params.filter((p) => !templateParamValues[p]?.trim())
    if (missing.length > 0) {
      message.warning(`请先填写模板参数：${missing.join(', ')}`)
      return
    }
    const resolvedUri = resolveTemplateUri(tpl.uriTemplate)
    const key = `${tpl.serverId}::${tpl.uriTemplate}`
    loadingKey.value = key
    try {
      const res = await ecosystemStore.readMcpResource(tpl.serverId, resolvedUri)
      resourcePreview.value = res
      activeResourcePreviewKey.value = key
    } catch (err) {
      message.error(err instanceof Error ? err.message : '读取模板资源失败')
    } finally {
      if (loadingKey.value === key) loadingKey.value = ''
    }
  }

  const togglePromptForm = (prompt: McpPromptDescriptor) => {
    const key = `${prompt.serverId}::${prompt.name}`
    if (expandedPromptKey.value === key) {
      expandedPromptKey.value = ''
      return
    }
    for (const k of Object.keys(promptArgValues)) delete promptArgValues[k]
    for (const arg of prompt.arguments) {
      promptArgValues[arg.name] = ''
    }
    expandedPromptKey.value = key
    activePromptPreviewKey.value = ''
    promptPreview.value = null
  }

  const applyRenderedPrompt = (rendered: McpPromptRenderedResult) => {
    emit('apply-prompt', rendered.combinedText, rendered.name)
  }

  const handleRenderPrompt = async (
    prompt: McpPromptDescriptor,
    applyImmediately: boolean,
  ) => {
    const key = `${prompt.serverId}::${prompt.name}`
    if (prompt.arguments.length > 0 && expandedPromptKey.value !== key) {
      togglePromptForm(prompt)
      const hasRequired = prompt.arguments.some((a) => a.required)
      if (hasRequired) {
        message.info(`请先填写提示词「${prompt.name}」的必填参数`)
        return
      }
    }

    const argsPayload: Record<string, string> = {}
    for (const arg of prompt.arguments) {
      const val = promptArgValues[arg.name]?.trim() || ''
      if (arg.required && !val) {
        message.warning(`请填写必填参数：${arg.name}`)
        return
      }
      if (val) argsPayload[arg.name] = val
    }

    loadingKey.value = key
    try {
      const rendered = await ecosystemStore.renderMcpPrompt(
        prompt.serverId,
        prompt.name,
        argsPayload,
      )
      if (applyImmediately) {
        applyRenderedPrompt(rendered)
      } else {
        promptPreview.value = rendered
        activePromptPreviewKey.value = key
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '渲染 MCP 提示词失败')
    } finally {
      if (loadingKey.value === key) loadingKey.value = ''
    }
  }

  return {
    ecosystemStore,
    subTab,
    selectedServerId,
    keyword,
    refreshing,
    loadingKey,
    activeResourcePreviewKey,
    resourcePreview,
    expandedTemplateKey,
    templateParamValues,
    expandedPromptKey,
    promptArgValues,
    activePromptPreviewKey,
    promptPreview,
    connectedServers,
    filteredResources,
    filteredTemplates,
    filteredPrompts,
    formatResourcePreviewText,
    clearResourcePreview,
    handleRefreshCapabilities,
    handlePreviewResource,
    handleAttachDirectResource,
    handleAttachPreviewedResource,
    handleCopyResourcePreview,
    extractTemplateParams,
    resolveTemplateUri,
    toggleTemplateForm,
    handleReadTemplate,
    togglePromptForm,
    applyRenderedPrompt,
    handleRenderPrompt,
  }
}
