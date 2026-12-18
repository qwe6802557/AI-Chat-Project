import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type {
  RuntimeEvent,
  SshAuthPromptPayload,
  SshConnectErrorCode,
  SshConnectFailureDetails,
  SshConnectResult,
  SshHostListResult,
  SshHostSaveInput,
  SshHostView,
  SshLogEntry,
  SshRemoteDirListResult,
} from '../../electron/ipc/protocol'
import { runtimeBridge } from '@/services/runtime-bridge'

export interface SshPendingFailure {
  code: SshConnectErrorCode
  message: string
  details?: SshConnectFailureDetails
}

const MAX_CLIENT_LOGS = 400

/**
 * SSH 远程主机清单、连接状态、主机指纹/诊断失败上下文与远端目录浏览状态
 */
export const useSshStore = defineStore('ssh', () => {
  const hosts = ref<SshHostView[]>([])
  const sshBinary = ref<string | null>(null)
  const sshConfigPath = ref('')
  const loading = ref(false)
  const logs = ref<SshLogEntry[]>([])
  const connectingHostId = ref<string | null>(null)
  const dirList = ref<SshRemoteDirListResult | null>(null)
  const dirLoading = ref(false)
  const dirError = ref('')
  const pendingFailure = ref<Record<string, SshPendingFailure>>({})
  const activeAuthPrompt = ref<SshAuthPromptPayload | null>(null)

  const connectedHosts = computed(() =>
    hosts.value.filter((item) => item.status === 'connected'),
  )
  const appHosts = computed(() =>
    hosts.value.filter((item) => item.config.source === 'app'),
  )
  const configHosts = computed(() =>
    hosts.value.filter((item) => item.config.source === 'ssh-config'),
  )

  const getHostById = (hostId: string | null | undefined): SshHostView | undefined => {
    if (!hostId) return undefined
    const needle = hostId.trim().toLowerCase()
    return hosts.value.find((item) => item.config.id.toLowerCase() === needle)
  }

  const getHostLabel = (hostId: string | null | undefined): string => {
    if (!hostId) return ''
    return getHostById(hostId)?.config.label || hostId
  }

  const isHostConnected = (hostId: string | null | undefined): boolean =>
    getHostById(hostId)?.status === 'connected'

  const clearFailure = (hostId: string) => {
    if (!(hostId in pendingFailure.value)) return
    const next = { ...pendingFailure.value }
    delete next[hostId]
    pendingFailure.value = next
  }

  const recordFailure = (
    hostId: string,
    code: SshConnectErrorCode,
    message: string,
    details?: SshConnectFailureDetails,
  ) => {
    pendingFailure.value = {
      ...pendingFailure.value,
      [hostId]: { code, message, details },
    }
  }

  const upsertHostView = (view: SshHostView) => {
    const idx = hosts.value.findIndex((item) => item.config.id === view.config.id)
    if (idx === -1) {
      hosts.value = [...hosts.value, view]
    } else {
      const next = [...hosts.value]
      next[idx] = view
      hosts.value = next
    }
    if (view.status === 'connected') {
      clearFailure(view.config.id)
    }
  }

  const loadHosts = async (): Promise<SshHostListResult | null> => {
    if (!runtimeBridge.isElectronRuntimeAvailable()) {
      return null
    }
    loading.value = true
    try {
      const res = await runtimeBridge.invoke<SshHostListResult>({
        type: 'ssh:list-hosts',
      })
      hosts.value = res.hosts
      sshBinary.value = res.sshBinary
      sshConfigPath.value = res.sshConfigPath
      for (const item of res.hosts) {
        if (item.status === 'error' && item.errorCode && item.error) {
          recordFailure(item.config.id, item.errorCode, item.error, item.failureDetails)
        } else if (item.status === 'connected') {
          clearFailure(item.config.id)
        }
      }
      return res
    } finally {
      loading.value = false
    }
  }

  const saveHost = async (input: SshHostSaveInput): Promise<SshHostView> => {
    const res = await runtimeBridge.invoke<{
      hosts: SshHostView[]
      savedHost: SshHostView
    }>({
      type: 'ssh:save-host',
      input,
    })
    hosts.value = res.hosts
    clearFailure(res.savedHost.config.id)
    return res.savedHost
  }

  const deleteHost = async (hostId: string): Promise<void> => {
    const res = await runtimeBridge.invoke<{ hosts: SshHostView[] }>({
      type: 'ssh:delete-host',
      hostId,
    })
    hosts.value = res.hosts
    clearFailure(hostId)
    if (activeAuthPrompt.value?.hostId === hostId) {
      activeAuthPrompt.value = null
    }
    if (dirList.value?.hostId === hostId) {
      dirList.value = null
      dirError.value = ''
    }
  }

  const applyConnectResult = (hostId: string, res: SshConnectResult): SshConnectResult => {
    upsertHostView(res.host)
    if (res.ok || res.code === 'auth_cancelled') {
      clearFailure(hostId)
    } else {
      recordFailure(hostId, res.code, res.message, res.details)
    }
    return res
  }

  const connectHost = async (
    hostId: string,
    options?: { interactive?: boolean },
  ): Promise<SshConnectResult> => {
    connectingHostId.value = hostId
    clearFailure(hostId)
    try {
      const res = await runtimeBridge.invoke<SshConnectResult>({
        type: 'ssh:connect',
        hostId,
        interactive: options?.interactive,
      })
      return applyConnectResult(hostId, res)
    } finally {
      if (connectingHostId.value === hostId) {
        connectingHostId.value = null
      }
      if (activeAuthPrompt.value?.hostId === hostId) {
        activeAuthPrompt.value = null
      }
    }
  }

  const respondAuthPrompt = async (requestId: string, value: string | null): Promise<void> => {
    if (activeAuthPrompt.value?.requestId === requestId) {
      activeAuthPrompt.value = null
    }
    await runtimeBridge.invoke<{ accepted: boolean }>({
      type: 'ssh:auth-respond',
      requestId,
      value,
    })
  }

  const trustHostKey = async (
    hostId: string,
    token: string,
  ): Promise<SshConnectResult> => {
    connectingHostId.value = hostId
    try {
      const res = await runtimeBridge.invoke<SshConnectResult>({
        type: 'ssh:trust-host-key',
        hostId,
        token,
      })
      return applyConnectResult(hostId, res)
    } finally {
      if (connectingHostId.value === hostId) {
        connectingHostId.value = null
      }
    }
  }

  const disconnectHost = async (hostId: string): Promise<void> => {
    await runtimeBridge.invoke<{ disconnected: boolean }>({
      type: 'ssh:disconnect',
      hostId,
    })
    clearFailure(hostId)
    if (activeAuthPrompt.value?.hostId === hostId) {
      activeAuthPrompt.value = null
    }
    if (dirList.value?.hostId === hostId) {
      dirList.value = null
      dirError.value = ''
    }
  }

  const pingHost = async (hostId: string): Promise<number> => {
    const res = await runtimeBridge.invoke<{ rttMs: number }>({
      type: 'ssh:ping',
      hostId,
    })
    const existing = getHostById(hostId)
    if (existing) {
      upsertHostView({ ...existing, rttMs: res.rttMs })
    }
    return res.rttMs
  }

  const listRemoteDirs = async (
    hostId: string,
    targetPath?: string,
    includeHidden = false,
  ): Promise<SshRemoteDirListResult> => {
    dirLoading.value = true
    dirError.value = ''
    try {
      const res = await runtimeBridge.invoke<SshRemoteDirListResult>({
        type: 'ssh:list-remote-dirs',
        hostId,
        targetPath,
        includeHidden,
      })
      dirList.value = res
      return res
    } catch (err) {
      dirError.value = err instanceof Error ? err.message : '读取远端目录失败'
      throw err
    } finally {
      dirLoading.value = false
    }
  }

  const loadLogs = async (hostId?: string, limit = 200): Promise<SshLogEntry[]> => {
    if (!runtimeBridge.isElectronRuntimeAvailable()) {
      return logs.value
    }
    const res = await runtimeBridge.invoke<SshLogEntry[]>({
      type: 'ssh:list-logs',
      hostId,
      limit,
    })
    logs.value = res
    return res
  }

  const clearLogs = async (hostId?: string): Promise<void> => {
    if (runtimeBridge.isElectronRuntimeAvailable()) {
      await runtimeBridge.invoke<{ cleared: boolean }>({
        type: 'ssh:clear-logs',
        hostId,
      })
    }
    logs.value = hostId ? logs.value.filter((entry) => entry.hostId !== hostId) : []
  }

  const handleRuntimeEvent = (event: RuntimeEvent) => {
    if (event.type === 'ssh:hosts-changed') {
      hosts.value = event.hosts
      return
    }
    if (event.type === 'ssh:host-state-changed') {
      upsertHostView(event.host)
      if (event.host.status === 'error' && event.host.errorCode && event.host.error) {
        recordFailure(
          event.host.config.id,
          event.host.errorCode,
          event.host.error,
          event.host.failureDetails,
        )
      }
      if (event.host.status !== 'connecting' && connectingHostId.value === event.host.config.id) {
        connectingHostId.value = null
      }
      return
    }
    if (event.type === 'ssh:logs-appended' && event.entries.length > 0) {
      logs.value = [...logs.value, ...event.entries].slice(-MAX_CLIENT_LOGS)
      return
    }
    if (event.type === 'ssh:auth-prompt') {
      activeAuthPrompt.value = event.prompt
      return
    }
    if (event.type === 'ssh:auth-prompt-closed') {
      if (activeAuthPrompt.value?.requestId === event.requestId) {
        activeAuthPrompt.value = null
      }
    }
  }

  const resetDirState = () => {
    dirList.value = null
    dirError.value = ''
    dirLoading.value = false
  }

  return {
    hosts,
    sshBinary,
    sshConfigPath,
    loading,
    logs,
    connectingHostId,
    dirList,
    dirLoading,
    dirError,
    pendingFailure,
    activeAuthPrompt,
    connectedHosts,
    appHosts,
    configHosts,
    getHostById,
    getHostLabel,
    isHostConnected,
    clearFailure,
    loadHosts,
    saveHost,
    deleteHost,
    connectHost,
    respondAuthPrompt,
    trustHostKey,
    disconnectHost,
    pingHost,
    listRemoteDirs,
    loadLogs,
    clearLogs,
    handleRuntimeEvent,
    resetDirState,
  }
})
