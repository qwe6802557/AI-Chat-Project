import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import type {
  SshAuthMode,
  SshConnectStage,
  SshHostConfig,
  SshHostSaveInput,
} from '../../../../../../electron/ipc/protocol'
import { formatSshWorkspaceUri } from '../../../../../../electron/ipc/workspace-uri'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useSshStore } from '@/stores/ssh'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'

/** 格式化 SSH 端点摘要（user@host:port） */
export function formatEndpoint(cfg: SshHostConfig): string {
  const prefix = cfg.user ? `${cfg.user}@` : ''
  const suffix = cfg.port && cfg.port !== 22 ? `:${cfg.port}` : ''
  return `${prefix}${cfg.hostName}${suffix}`
}

/** 映射 SSH 连接与远端代理自举阶段提示文案 */
export function stageLabel(stage?: SshConnectStage): string {
  if (stage === 'probing_node') return '正在探测远端 Node.js 运行环境...'
  if (stage === 'uploading_agent') return '正在通过 SSH 通道上传远端代理...'
  if (stage === 'starting_agent') return '正在校验 SHA-256 并启动远端代理...'
  if (stage === 'ready') return '远端代理已就绪'
  return '正在建立 OpenSSH 安全通道...'
}

export function formatLogTime(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/**
 * SSH 远程主机管理弹窗核心逻辑
 * 负责主机列表检索、新增/编辑配置、纯内存交互口令认证、TOFU 主机指纹信任、远端目录浏览打开与脱敏连接日志
 */
export function useSshHostModal() {
  const layoutStore = useWorkbenchLayoutStore()
  const sshStore = useSshStore()
  const workspaceStore = useWorkspaceStore()
  const agentStore = useAgentTaskStore()

  const searchQuery = ref('')
  const selectedHostId = ref<string | null>(null)
  const isCreateMode = ref(false)
  const activeTab = ref<'browse' | 'config' | 'logs'>('browse')
  const onlySelectedHostLogs = ref(true)
  const savingHost = ref(false)
  const actionBusy = ref(false)
  const authResponding = ref(false)
  const openingWorkspace = ref(false)
  const formError = ref('')
  const nodePathInputRef = ref<HTMLInputElement | null>(null)

  const form = reactive({
    id: '',
    label: '',
    hostName: '',
    port: 22,
    user: 'ubuntu',
    identityFile: '',
    proxyJump: '',
    nodePath: '',
    defaultPath: '',
    authMode: 'key-only' as SshAuthMode,
  })

  const matchesQuery = (cfg: SshHostConfig): boolean => {
    const q = searchQuery.value.trim().toLowerCase()
    if (!q) return true
    return (
      cfg.label.toLowerCase().includes(q) ||
      cfg.hostName.toLowerCase().includes(q) ||
      cfg.user.toLowerCase().includes(q) ||
      (cfg.sshConfigAlias || '').toLowerCase().includes(q)
    )
  }

  const filteredAppHosts = computed(() =>
    sshStore.appHosts.filter((item) => matchesQuery(item.config)),
  )
  const filteredConfigHosts = computed(() =>
    sshStore.configHosts.filter((item) => matchesQuery(item.config)),
  )

  const selectedHost = computed(() => sshStore.getHostById(selectedHostId.value) ?? null)

  const isSelectedConnecting = computed(
    () =>
      Boolean(selectedHost.value) &&
      (selectedHost.value?.status === 'connecting' ||
        sshStore.connectingHostId === selectedHost.value?.config.id),
  )

  const activeFailure = computed(() => {
    const id = selectedHost.value?.config.id
    return id ? sshStore.pendingFailure[id] : undefined
  })

  const activeHostAuthPrompt = computed(() => {
    const id = selectedHost.value?.config.id
    const prompt = sshStore.activeAuthPrompt
    if (!id || !prompt || prompt.hostId !== id) return null
    return prompt
  })

  const currentHostDirList = computed(() => {
    const id = selectedHost.value?.config.id
    if (!id || sshStore.dirList?.hostId !== id) return null
    return sshStore.dirList
  })

  const showSshMissingNotice = computed(
    () =>
      runtimeBridge.isElectronRuntimeAvailable() &&
      !sshStore.loading &&
      sshStore.sshBinary === null &&
      sshStore.sshConfigPath.length > 0,
  )

  const visibleLogs = computed(() => {
    if (!onlySelectedHostLogs.value || !selectedHost.value) {
      return sshStore.logs
    }
    const id = selectedHost.value.config.id
    return sshStore.logs.filter((entry) => entry.hostId === id)
  })

  const populateFormFromHost = (cfg: SshHostConfig) => {
    form.id = cfg.id
    form.label = cfg.label
    form.hostName = cfg.hostName
    form.port = cfg.port || 22
    form.user = cfg.user || ''
    form.identityFile = cfg.identityFile || ''
    form.proxyJump = cfg.proxyJump || ''
    form.nodePath = cfg.nodePath || ''
    form.defaultPath = cfg.defaultPath || ''
    form.authMode = cfg.authMode === 'interactive' ? 'interactive' : 'key-only'
    formError.value = ''
  }

  const resetCreateForm = () => {
    form.id = ''
    form.label = ''
    form.hostName = ''
    form.port = 22
    form.user = 'ubuntu'
    form.identityFile = ''
    form.proxyJump = ''
    form.nodePath = ''
    form.defaultPath = ''
    form.authMode = 'key-only'
    formError.value = ''
  }

  const loadInitialDirsForHost = async (hostId: string) => {
    const host = sshStore.getHostById(hostId)
    if (!host || host.status !== 'connected') return
    const initialPath =
      (workspaceStore.activeSshHostId === hostId ? workspaceStore.activeRemotePath : null) ||
      host.config.defaultPath ||
      host.config.recentPaths[0] ||
      '~'
    await sshStore.listRemoteDirs(hostId, initialPath).catch(() => undefined)
  }

  const refreshLogs = async () => {
    const hostId = onlySelectedHostLogs.value ? selectedHost.value?.config.id : undefined
    await sshStore.loadLogs(hostId, 200).catch(() => undefined)
  }

  const selectHost = (hostId: string) => {
    isCreateMode.value = false
    selectedHostId.value = hostId
    const host = sshStore.getHostById(hostId)
    if (host) {
      populateFormFromHost(host.config)
      if (activeTab.value === 'browse' && host.status === 'connected') {
        void loadInitialDirsForHost(hostId)
      } else if (activeTab.value === 'logs') {
        void refreshLogs()
      }
    }
  }

  const enterCreateMode = () => {
    isCreateMode.value = true
    resetCreateForm()
  }

  const cancelCreateMode = () => {
    isCreateMode.value = false
    if (selectedHost.value) {
      populateFormFromHost(selectedHost.value.config)
    } else if (sshStore.hosts.length > 0) {
      selectHost(sshStore.hosts[0].config.id)
    }
  }

  const switchTab = (tab: 'browse' | 'config' | 'logs') => {
    activeTab.value = tab
    if (!selectedHost.value) return
    if (tab === 'config') {
      populateFormFromHost(selectedHost.value.config)
    } else if (tab === 'browse' && selectedHost.value.status === 'connected') {
      if (sshStore.dirList?.hostId !== selectedHost.value.config.id) {
        void loadInitialDirsForHost(selectedHost.value.config.id)
      }
    } else if (tab === 'logs') {
      void refreshLogs()
    }
  }

  const jumpToNodePathConfig = async () => {
    switchTab('config')
    await nextTick()
    nodePathInputRef.value?.focus()
  }

  const refreshHosts = async () => {
    try {
      await sshStore.loadHosts()
    } catch (err) {
      message.error(err instanceof Error ? err.message : '加载 SSH 主机列表失败')
    }
  }

  const handleClearLogs = async () => {
    const hostId = onlySelectedHostLogs.value ? selectedHost.value?.config.id : undefined
    await sshStore.clearLogs(hostId)
  }

  const handleConnect = async (targetHostId?: string, interactive = false) => {
    const id = targetHostId || selectedHost.value?.config.id
    if (!id) return
    actionBusy.value = true
    activeTab.value = 'browse'
    try {
      const res = await sshStore.connectHost(id, { interactive })
      if (res.ok) {
        message.success(`已连接至 ${res.host.config.label}`)
        await loadInitialDirsForHost(id)
      } else if (res.code === 'auth_cancelled') {
        message.info(res.message)
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'SSH 连接失败')
    } finally {
      actionBusy.value = false
    }
  }

  const handleSubmitAuthPrompt = async (requestId: string, value: string) => {
    authResponding.value = true
    try {
      await sshStore.respondAuthPrompt(requestId, value)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '提交身份验证失败')
    } finally {
      authResponding.value = false
    }
  }

  const handleCancelAuthPrompt = async (requestId: string) => {
    authResponding.value = true
    try {
      await sshStore.respondAuthPrompt(requestId, null)
    } catch {
      // 忽略连接已关闭
    } finally {
      authResponding.value = false
    }
  }

  const handleTrustHostKey = async (token: string) => {
    const id = selectedHost.value?.config.id
    if (!id) return
    actionBusy.value = true
    try {
      const res = await sshStore.trustHostKey(id, token)
      if (res.ok) {
        message.success(`已信任指纹并连接至 ${res.host.config.label}`)
        await loadInitialDirsForHost(id)
      } else {
        message.error(res.message)
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '写入主机指纹失败')
    } finally {
      actionBusy.value = false
    }
  }

  const handleDisconnect = async () => {
    const host = selectedHost.value
    if (!host) return
    actionBusy.value = true
    try {
      await sshStore.disconnectHost(host.config.id)
      message.info(`已断开与 ${host.config.label} 的连接`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '断开连接失败')
    } finally {
      actionBusy.value = false
    }
  }

  const handleSaveHost = async (connectAfterSave: boolean) => {
    formError.value = ''
    const isConfigOverride =
      !isCreateMode.value && selectedHost.value?.config.source === 'ssh-config'
    const label = form.label.trim()
    if (!label) {
      formError.value = '请填写显示名称'
      return
    }

    const input: SshHostSaveInput = isConfigOverride
      ? {
          id: selectedHost.value?.config.id,
          label,
          source: 'ssh-config',
          nodePath: form.nodePath.trim() || undefined,
          defaultPath: form.defaultPath.trim() || undefined,
          authMode: form.authMode,
        }
      : {
          id: isCreateMode.value ? undefined : selectedHost.value?.config.id,
          label,
          hostName: form.hostName.trim(),
          port: Number(form.port) || 22,
          user: form.user.trim(),
          identityFile: form.identityFile.trim() || undefined,
          proxyJump: form.proxyJump.trim() || undefined,
          nodePath: form.nodePath.trim() || undefined,
          defaultPath: form.defaultPath.trim() || undefined,
          authMode: form.authMode,
          source: 'app',
        }

    if (!isConfigOverride && (!input.hostName || !input.user)) {
      formError.value = '请填写主机地址与用户名'
      return
    }

    savingHost.value = true
    try {
      const saved = await sshStore.saveHost(input)
      isCreateMode.value = false
      selectedHostId.value = saved.config.id
      populateFormFromHost(saved.config)
      message.success(`已保存主机配置：${saved.config.label}`)
      if (connectAfterSave) {
        await handleConnect(saved.config.id)
      } else {
        activeTab.value = 'browse'
      }
    } catch (err) {
      formError.value = err instanceof Error ? err.message : '保存主机配置失败'
    } finally {
      savingHost.value = false
    }
  }

  const handleDeleteHost = async () => {
    const host = selectedHost.value
    if (!host || host.config.source !== 'app') return
    actionBusy.value = true
    try {
      await sshStore.deleteHost(host.config.id)
      message.success(`已删除主机：${host.config.label}`)
      if (sshStore.hosts.length > 0) {
        selectHost(sshStore.hosts[0].config.id)
      } else {
        selectedHostId.value = null
        enterCreateMode()
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '删除主机失败')
    } finally {
      actionBusy.value = false
    }
  }

  const handleNavigateDir = async (targetPath: string, includeHidden: boolean) => {
    const id = selectedHost.value?.config.id
    if (!id) return
    await sshStore.listRemoteDirs(id, targetPath, includeHidden).catch(() => undefined)
  }

  const handleOpenRemoteDir = async (remotePath: string) => {
    const host = selectedHost.value
    if (!host) return
    openingWorkspace.value = true
    try {
      let resolved = remotePath.trim()
      if (resolved === '~' || resolved.startsWith('~/')) {
        const home = sshStore.dirList?.homedir || host.remoteHomedir
        if (!home) {
          const listed = await sshStore.listRemoteDirs(host.config.id, resolved)
          resolved = listed.currentPath
        } else {
          resolved =
            resolved === '~' ? home : `${home.replace(/\/+$/, '')}${resolved.slice(1)}`
        }
      }
      const uri = formatSshWorkspaceUri(host.config.id, resolved)
      agentStore.setActiveSessionStandalone(false)
      await workspaceStore.openWorkspace(uri, { recordRecent: true })
      await Promise.allSettled([agentStore.refreshSessions(), sshStore.loadHosts()])
      layoutStore.closeSshModal()
      message.success(`已打开远程工作区：${host.config.label} · ${workspaceStore.workspaceName}`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '打开远程工作区失败')
    } finally {
      openingWorkspace.value = false
    }
  }

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      message.success('已复制到剪贴板')
    } catch {
      message.warning('复制失败，请手动选中复制')
    }
  }

  watch(
    () => layoutStore.sshModalOpen,
    async (open) => {
      if (!open) return
      searchQuery.value = ''
      formError.value = ''
      await sshStore.loadHosts().catch(() => undefined)
      if (layoutStore.sshModalCreateMode) {
        enterCreateMode()
        return
      }
      isCreateMode.value = false
      const requested = layoutStore.sshModalInitialHostId
      const targetId =
        (requested && sshStore.getHostById(requested)?.config.id) ||
        (workspaceStore.activeSshHostId &&
          sshStore.getHostById(workspaceStore.activeSshHostId)?.config.id) ||
        sshStore.connectedHosts[0]?.config.id ||
        sshStore.hosts[0]?.config.id ||
        null

      activeTab.value = layoutStore.sshModalInitialTab || 'browse'
      if (targetId) {
        selectHost(targetId)
      } else {
        selectedHostId.value = null
        enterCreateMode()
      }
    },
  )

  const handleKeydown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && layoutStore.sshModalOpen) {
      layoutStore.closeSshModal()
    }
  }

  onMounted(() => {
    window.addEventListener('keydown', handleKeydown)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('keydown', handleKeydown)
  })

  return {
    layoutStore,
    sshStore,
    searchQuery,
    selectedHostId,
    isCreateMode,
    activeTab,
    onlySelectedHostLogs,
    savingHost,
    actionBusy,
    authResponding,
    openingWorkspace,
    formError,
    nodePathInputRef,
    form,
    filteredAppHosts,
    filteredConfigHosts,
    selectedHost,
    isSelectedConnecting,
    activeFailure,
    activeHostAuthPrompt,
    currentHostDirList,
    showSshMissingNotice,
    visibleLogs,
    formatEndpoint,
    stageLabel,
    formatLogTime,
    selectHost,
    enterCreateMode,
    cancelCreateMode,
    switchTab,
    jumpToNodePathConfig,
    refreshHosts,
    refreshLogs,
    handleClearLogs,
    handleConnect,
    handleSubmitAuthPrompt,
    handleCancelAuthPrompt,
    handleTrustHostKey,
    handleDisconnect,
    handleSaveHost,
    handleDeleteHost,
    handleNavigateDir,
    handleOpenRemoteDir,
    copyText,
  }
}
