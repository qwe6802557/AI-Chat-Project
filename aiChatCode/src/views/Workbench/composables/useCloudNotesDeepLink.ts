import { nextTick, ref, watch, type Ref } from 'vue'
import { message } from 'ant-design-vue'
import type { ErjCodeDeepLinkPayload } from '../../../../electron/deep-link.parser'
import type { McpServerRuntimeState } from '../../../../electron/ipc/protocol'
import { useEcosystemStore } from '@/stores/ecosystem'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import type { AgentPanelExposed } from '../WorkbenchView'

const MAX_INLINED_NOTE_CHARS = 12_000

/**
 * 从已配置 MCP 列表中定位囧人云笔记第一方 MCP Server（优先已连接且匹配 endpoint/名称）
 */
export function findCloudNotesMcpServer(
  servers: readonly McpServerRuntimeState[],
  endpointHint?: string,
): McpServerRuntimeState | null {
  const normalizedHint = endpointHint?.trim().replace(/\/+$/, '').toLowerCase()
  const isCandidate = (srv: McpServerRuntimeState): boolean => {
    const name = srv.config.name.trim().toLowerCase()
    const url = (srv.config.url || '').trim().replace(/\/+$/, '').toLowerCase()
    const serverInfoName = (srv.serverInfo?.name || '').trim().toLowerCase()
    const hasGraphTool = srv.tools.some((t) => t.originalName === 'get_note_with_graph')
    const hasNoteTemplate = (srv.resourceTemplates || []).some((rt) =>
      rt.uriTemplate.startsWith('cloudnotes://note/'),
    )
    return (
      Boolean(normalizedHint && url && url === normalizedHint) ||
      name === 'cloud-notes' ||
      serverInfoName === 'cloud-notes-mcp' ||
      hasGraphTool ||
      hasNoteTemplate
    )
  }

  const candidates = servers.filter(isCandidate)
  if (candidates.length === 0) return null
  return candidates.find((s) => s.status === 'connected') || candidates[0]
}

/**
 * 组装派发任务的初始 Agent Prompt（已加载正文时内联笔记与 1-hop 图谱，未连接时给出 MCP 工具调用指令）
 */
export function buildCloudNotesDeepLinkPrompt(
  payload: ErjCodeDeepLinkPayload,
  loadedGraphMarkdown?: string,
): string {
  const titleLabel = payload.title || '云笔记需求文档'
  const notebookSuffix = payload.notebook ? `（笔记本：${payload.notebook}）` : ''
  const noteId = payload.noteId || ''

  if (loadedGraphMarkdown && loadedGraphMarkdown.trim()) {
    const trimmed = loadedGraphMarkdown.trim()
    const truncated = trimmed.length > MAX_INLINED_NOTE_CHARS
    const body = truncated
      ? `${trimmed.slice(0, MAX_INLINED_NOTE_CHARS)}\n\n> [注：正文已按 12,000 字符截断，如需查阅完整关联细节可调用 cloud-notes MCP 的 get_note_with_graph(noteId="${noteId}")]`
      : trimmed
    return [
      `请基于我从囧人云笔记派发的需求/方案文档《${titleLabel}》${notebookSuffix}（noteId: \`${noteId}\`）开始分析并推进代码实现：`,
      '',
      '---',
      body,
      '---',
      '',
      '请先结合当前项目工作区源码梳理改动范围与实施步骤，如有需要可进一步调用 `cloud-notes` MCP 检索关联设计笔记。',
    ].join('\n')
  }

  return `请通过已接入的 cloud-notes MCP 工具调用 get_note_with_graph(noteId="${noteId}") 读取我的需求/方案笔记《${titleLabel}》${notebookSuffix}及其 1-hop 关联双链，结合当前工作区代码梳理实现方案并开始编码。`
}

/**
 * 工作台云笔记 Deep Link（erjcode://task）监听与 MCP 笔记上下文自动拉取器
 */
export function useCloudNotesDeepLink(agentPanelRef: Ref<AgentPanelExposed | null>) {
  const ecosystemStore = useEcosystemStore()
  const layoutStore = useWorkbenchLayoutStore()
  const pendingUnboundPayload = ref<ErjCodeDeepLinkPayload | null>(null)
  let isResumingPending = false

  const applyPromptOnWorkbench = async (prompt: string): Promise<void> => {
    if (layoutStore.viewMode === 'plugins') {
      layoutStore.switchToOverview()
      await nextTick()
    }
    agentPanelRef.value?.applyStarterPrompt(prompt)
  }

  const loadNoteAndFillPrompt = async (
    server: McpServerRuntimeState,
    payload: ErjCodeDeepLinkPayload,
  ): Promise<void> => {
    if (!payload.noteId) return
    const resourceUri = `cloudnotes://note/${payload.noteId}`
    try {
      const res = await ecosystemStore.readMcpResource(server.config.id, resourceUri)
      const markdown = res.items
        .map((item) => item.text || '')
        .filter(Boolean)
        .join('\n\n')
        .trim()

      if (markdown) {
        await applyPromptOnWorkbench(buildCloudNotesDeepLinkPrompt(payload, markdown))
        message.success(
          `已通过云笔记 MCP 自动加载《${payload.title || '需求文档'}》及 1-hop 双链上下文`,
        )
        return
      }
      await applyPromptOnWorkbench(buildCloudNotesDeepLinkPrompt(payload))
      message.warning('云笔记 MCP 返回空正文，已回填工具指令以便继续读取')
    } catch (err) {
      const reason = err instanceof Error ? err.message : '读取 MCP 笔记资源失败'
      message.warning(`云笔记 MCP 读取失败（${reason}），已回填工具指令以便重试`)
      await applyPromptOnWorkbench(buildCloudNotesDeepLinkPrompt(payload))
    }
  }

  // 用户在 MCP 面板完成云笔记绑定并连上后，自动续接先前挂起的 Deep Link 任务
  watch(
    () => ecosystemStore.mcpServers,
    (servers) => {
      const pending = pendingUnboundPayload.value
      if (!pending || isResumingPending) return
      const connected = findCloudNotesMcpServer(servers, pending.endpoint)
      if (!connected || connected.status !== 'connected') return
      isResumingPending = true
      pendingUnboundPayload.value = null
      void loadNoteAndFillPrompt(connected, pending).finally(() => {
        isResumingPending = false
      })
    },
    { deep: true },
  )

  // 未完成绑定却手动离开插件页时，在 AgentTaskPanel 重新挂载后回填降级指令防止任务丢失
  watch(
    () => layoutStore.viewMode,
    (mode, prevMode) => {
      const pending = pendingUnboundPayload.value
      if (!pending || isResumingPending) return
      if (prevMode === 'plugins' && mode !== 'plugins') {
        pendingUnboundPayload.value = null
        void nextTick().then(() => {
          agentPanelRef.value?.applyStarterPrompt(buildCloudNotesDeepLinkPrompt(pending))
        })
      }
    },
  )

  const handleDeepLinkPayload = async (payload: ErjCodeDeepLinkPayload): Promise<void> => {
    if (!payload) return
    if (payload.action === 'open') {
      if (layoutStore.viewMode === 'plugins') {
        layoutStore.switchToOverview()
      }
      return
    }
    if (payload.action !== 'task' || !payload.noteId) return

    pendingUnboundPayload.value = null

    if (ecosystemStore.mcpServers.length === 0) {
      await ecosystemStore.syncAll().catch(() => undefined)
    }

    let server = findCloudNotesMcpServer(ecosystemStore.mcpServers, payload.endpoint)
    if (server && server.status !== 'connected' && server.config.enabled) {
      server = await ecosystemStore
        .reconnectMcpServer(server.config.id)
        .catch(() => server)
    }

    if (server && server.status === 'connected') {
      await loadNoteAndFillPrompt(server, payload)
      return
    }

    pendingUnboundPayload.value = payload
    layoutStore.openMcpModal('mcp')
    message.warning(
      '已接收云笔记派发任务，但尚未连接 cloud-notes MCP 服务；请先在 MCP 面板使用预设完成绑定',
    )
  }

  const bindDeepLinkListener = async (): Promise<() => void> => {
    const api = typeof window !== 'undefined' ? window.erjCodeAPI : undefined
    if (!api?.consumePendingDeepLink || !api?.onDeepLinkTask) {
      return () => undefined
    }
    const unsubscribe = api.onDeepLinkTask((payload) => {
      void handleDeepLinkPayload(payload)
    })
    const pending = await api.consumePendingDeepLink().catch(() => null)
    if (pending) {
      void handleDeepLinkPayload(pending)
    }
    return unsubscribe
  }

  return {
    handleDeepLinkPayload,
    bindDeepLinkListener,
  }
}
