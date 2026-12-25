import { reactive, ref } from 'vue'
import { message } from 'ant-design-vue'
import type {
  McpServerRuntimeState,
  McpServerSaveInput,
  McpTransportType,
} from '../../../../../../electron/ipc/protocol'
import { useEcosystemStore } from '@/stores/ecosystem'
import { CLOUD_NOTES_MCP_PRESET } from './cloudNotesPreset'

/** 带自动敏感掩码的键值对表单行 */
export interface SecretKeyValueRow {
  id: string
  key: string
  value: string
  masked: boolean
  touchedMask: boolean
}

const SENSITIVE_ENTRY_KEY_RE = /(api[-_]?key|token|secret|password|authorization|auth|^key$)/i
const SENSITIVE_ARG_FLAG_RE = /^--(api[-_]?key|token|secret|password|auth)$/i
const SENSITIVE_ARG_ASSIGN_RE = /^(--(?:api[-_]?key|token|secret|password|auth)=)(.+)$/i
const SENSITIVE_QUERY_KEY_RE = /(api[-_]?key|token|secret|password|^key$)/i

let kvSeq = 0

function createKvRow(key = '', value = ''): SecretKeyValueRow {
  kvSeq += 1
  return {
    id: `kv-${kvSeq}`,
    key,
    value,
    masked: SENSITIVE_ENTRY_KEY_RE.test(key.trim()),
    touchedMask: false,
  }
}

export const TRANSPORT_OPTIONS: Array<{ value: McpTransportType; label: string }> = [
  { value: 'stdio', label: 'stdio' },
  { value: 'streamable-http', label: 'Streamable HTTP' },
  { value: 'sse', label: 'SSE' },
]

/** 将带引号的命令参数字符串拆分为参数数组 */
function parseArgsInput(raw: string): string[] | undefined {
  const tokens: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]
    if (quote) {
      if (ch === quote) quote = null
      else current += ch
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current)
        current = ''
      }
    } else {
      current += ch
    }
  }
  if (current) tokens.push(current)
  return tokens.length > 0 ? tokens : undefined
}

function collectKvRows(
  rows: SecretKeyValueRow[],
  fieldLabel: string,
): Record<string, string> | undefined {
  const out: Record<string, string> = {}
  for (const row of rows) {
    const key = row.key.trim()
    const val = row.value.trim()
    if (!key && !val) continue
    if (!key) {
      throw new Error(`${fieldLabel} 存在未填写键名的项`)
    }
    out[key] = val
  }
  return Object.keys(out).length > 0 ? out : undefined
}

export function countServerResPrompts(srv: McpServerRuntimeState): number {
  return (
    (srv.resources?.length || 0) +
    (srv.resourceTemplates?.length || 0) +
    (srv.prompts?.length || 0)
  )
}

export function formatCapabilityCounts(srv: McpServerRuntimeState): string {
  const parts = [`${srv.tools.length} 工具`]
  const resCount = (srv.resources?.length || 0) + (srv.resourceTemplates?.length || 0)
  const promptCount = srv.prompts?.length || 0
  if (resCount > 0) parts.push(`${resCount} 资源`)
  if (promptCount > 0) parts.push(`${promptCount} 提示词`)
  return parts.join(' · ')
}

export function statusLabel(status: McpServerRuntimeState['status']): string {
  switch (status) {
    case 'connected':
      return '已连接'
    case 'connecting':
      return '连接中'
    case 'error':
      return '连接异常'
    default:
      return '未连接'
  }
}

/** 脱敏展示 MCP 启动参数与远端 URL，防止界面截屏/录屏泄露 API Key 或 Token */
export function formatEndpointSummary(srv: McpServerRuntimeState): string {
  if (srv.config.transport === 'stdio') {
    const rawArgs = srv.config.args || []
    const maskedArgs: string[] = []
    for (let i = 0; i < rawArgs.length; i += 1) {
      const arg = rawArgs[i]
      const assignMatch = arg.match(SENSITIVE_ARG_ASSIGN_RE)
      if (assignMatch) {
        maskedArgs.push(`${assignMatch[1]}••••••••`)
        continue
      }
      maskedArgs.push(arg)
      if ((SENSITIVE_ARG_FLAG_RE.test(arg) || arg === '-k') && i + 1 < rawArgs.length) {
        maskedArgs.push('••••••••')
        i += 1
      }
    }
    const argsStr = maskedArgs.length ? ` ${maskedArgs.join(' ')}` : ''
    return `${srv.config.command || ''}${argsStr}`
  }
  const rawUrl = srv.config.url || ''
  try {
    const parsed = new URL(rawUrl)
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (SENSITIVE_QUERY_KEY_RE.test(key)) {
        parsed.searchParams.set(key, '••••••••')
      }
    }
    return parsed.toString()
  } catch {
    return rawUrl
  }
}

/**
 * MCP 服务配置与生命周期管理面板逻辑
 * 涵盖 stdio / Streamable HTTP / SSE 表单配置、标准 mcpServers JSON 导入及运行态操作
 */
export function useMcpServerPanel() {
  const ecosystemStore = useEcosystemStore()

  const panelMode = ref<'none' | 'form' | 'import'>('none')
  const editingId = ref<string | undefined>(undefined)
  const submitting = ref(false)
  const formError = ref('')
  const importText = ref('')
  const expandedIds = ref<Set<string>>(new Set())

  const form = reactive({
    name: '',
    transport: 'stdio' as McpTransportType,
    command: '',
    argsText: '',
    cwd: '',
    envRows: [] as SecretKeyValueRow[],
    url: '',
    headerRows: [] as SecretKeyValueRow[],
    autoApproveReadOnly: false,
    timeoutMs: 30_000,
  })

  const addKvRow = (rows: SecretKeyValueRow[]) => {
    rows.push(createKvRow())
  }

  const removeKvRow = (rows: SecretKeyValueRow[], id: string) => {
    const idx = rows.findIndex((item) => item.id === id)
    if (idx !== -1) rows.splice(idx, 1)
  }

  const autoDetectRowMask = (row: SecretKeyValueRow) => {
    if (!row.touchedMask) {
      row.masked = SENSITIVE_ENTRY_KEY_RE.test(row.key.trim())
    }
  }

  const toggleRowMask = (row: SecretKeyValueRow) => {
    row.touchedMask = true
    row.masked = !row.masked
  }

  const resetForm = () => {
    editingId.value = undefined
    form.name = ''
    form.transport = 'stdio'
    form.command = ''
    form.argsText = ''
    form.cwd = ''
    form.envRows = []
    form.url = ''
    form.headerRows = []
    form.autoApproveReadOnly = false
    form.timeoutMs = 30_000
    formError.value = ''
  }

  const openCreateForm = () => {
    resetForm()
    panelMode.value = 'form'
  }

  /** 一键预填囧人云笔记官方第一方 MCP 服务（若已配置则直接进入编辑） */
  const openCloudNotesPreset = () => {
    const existing = ecosystemStore.mcpServers.find(
      (srv) => srv.config.name.toLowerCase() === CLOUD_NOTES_MCP_PRESET.name.toLowerCase(),
    )
    if (existing) {
      openEditForm(existing)
      return
    }
    resetForm()
    form.name = CLOUD_NOTES_MCP_PRESET.name
    form.transport = CLOUD_NOTES_MCP_PRESET.transport
    form.url = CLOUD_NOTES_MCP_PRESET.url
    form.headerRows = [
      createKvRow(
        CLOUD_NOTES_MCP_PRESET.authHeaderKey,
        CLOUD_NOTES_MCP_PRESET.authHeaderTemplate,
      ),
    ]
    form.autoApproveReadOnly = CLOUD_NOTES_MCP_PRESET.autoApproveReadOnly
    form.timeoutMs = CLOUD_NOTES_MCP_PRESET.timeoutMs
    panelMode.value = 'form'
  }

  const openEditForm = (srv: McpServerRuntimeState) => {
    resetForm()
    editingId.value = srv.config.id
    form.name = srv.config.name
    form.transport = srv.config.transport
    form.command = srv.config.command || ''
    form.argsText = (srv.config.args || [])
      .map((arg) => (/\s/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg))
      .join(' ')
    form.cwd = srv.config.cwd || ''
    form.envRows = srv.config.env
      ? Object.entries(srv.config.env).map(([k, v]) => createKvRow(k, v))
      : []
    form.url = srv.config.url || ''
    form.headerRows = srv.config.headers
      ? Object.entries(srv.config.headers).map(([k, v]) => createKvRow(k, v))
      : []
    form.autoApproveReadOnly = Boolean(srv.config.autoApproveReadOnly)
    form.timeoutMs = srv.config.timeoutMs || 30_000
    panelMode.value = 'form'
  }

  const toggleMode = (mode: 'import') => {
    formError.value = ''
    panelMode.value = panelMode.value === mode ? 'none' : mode
  }

  const closeEditor = () => {
    panelMode.value = 'none'
    formError.value = ''
  }

  const handleSubmitForm = async () => {
    formError.value = ''
    submitting.value = true
    try {
      const payload: McpServerSaveInput =
        form.transport === 'stdio'
          ? {
              id: editingId.value,
              name: form.name.trim(),
              transport: 'stdio',
              command: form.command.trim(),
              args: parseArgsInput(form.argsText),
              cwd: form.cwd.trim() || undefined,
              env: collectKvRows(form.envRows, '环境变量'),
              enabled: true,
              autoApproveReadOnly: form.autoApproveReadOnly,
              timeoutMs: Number(form.timeoutMs) || 30_000,
            }
          : {
              id: editingId.value,
              name: form.name.trim(),
              transport: form.transport,
              url: form.url.trim(),
              headers: collectKvRows(form.headerRows, '请求头'),
              enabled: true,
              autoApproveReadOnly: form.autoApproveReadOnly,
              timeoutMs: Number(form.timeoutMs) || 30_000,
            }

      const state = await ecosystemStore.saveMcpServer(payload)
      panelMode.value = 'none'
      const nextExpanded = new Set(expandedIds.value)
      nextExpanded.add(state.config.id)
      expandedIds.value = nextExpanded

      if (state.status === 'connected') {
        message.success(`MCP 服务 ${state.config.name} 已连接（${state.tools.length} 项工具）`)
      } else if (state.error) {
        message.warning(`配置已保存，但连接失败：${state.error}`)
      }
    } catch (err) {
      formError.value = err instanceof Error ? err.message : String(err)
    } finally {
      submitting.value = false
    }
  }

  const handleImportJson = async () => {
    formError.value = ''
    submitting.value = true
    try {
      const states = await ecosystemStore.importMcpJson(importText.value)
      importText.value = ''
      panelMode.value = 'none'
      message.success(`已同步 ${states.length} 项本地 MCP 服务配置`)
    } catch (err) {
      formError.value = err instanceof Error ? err.message : String(err)
    } finally {
      submitting.value = false
    }
  }

  const handleReconnect = async (serverId: string) => {
    try {
      const state = await ecosystemStore.reconnectMcpServer(serverId)
      if (state.status === 'connected') {
        message.success(`已重连 ${state.config.name}（${state.tools.length} 项工具）`)
      } else if (state.error) {
        message.error(state.error)
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '重连失败')
    }
  }

  const handleToggle = async (srv: McpServerRuntimeState) => {
    try {
      const nextEnabled = !srv.config.enabled
      const state = await ecosystemStore.toggleMcpServer(srv.config.id, nextEnabled)
      if (nextEnabled && state.status === 'error' && state.error) {
        message.error(state.error)
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '切换服务状态失败')
    }
  }

  const handleRemove = async (serverId: string, name: string) => {
    try {
      await ecosystemStore.removeMcpServer(serverId)
      message.success(`已移除 MCP 服务 ${name}`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '移除服务失败')
    }
  }

  const handleRefreshCapabilities = async (serverId: string) => {
    try {
      const state = await ecosystemStore.refreshMcpCapabilities(serverId)
      message.success(`已刷新 ${state.config.name}（${formatCapabilityCounts(state)}）`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '刷新能力失败')
    }
  }

  const toggleExpand = (serverId: string) => {
    const next = new Set(expandedIds.value)
    if (next.has(serverId)) next.delete(serverId)
    else next.add(serverId)
    expandedIds.value = next
  }

  return {
    TRANSPORT_OPTIONS,
    ecosystemStore,
    panelMode,
    editingId,
    submitting,
    formError,
    importText,
    expandedIds,
    form,
    addKvRow,
    removeKvRow,
    autoDetectRowMask,
    toggleRowMask,
    openCreateForm,
    openCloudNotesPreset,
    openEditForm,
    toggleMode,
    closeEditor,
    handleSubmitForm,
    handleImportJson,
    handleReconnect,
    handleToggle,
    handleRemove,
    handleRefreshCapabilities,
    countServerResPrompts,
    formatCapabilityCounts,
    toggleExpand,
    statusLabel,
    formatEndpointSummary,
  }
}
