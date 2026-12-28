import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import type {
  ExecutionPermissionMode,
  OsSandboxCapabilitiesView,
  PersistedPermissionRulesSnapshot,
} from '../../../../../../electron/ipc/protocol'
import { quickCreatePersonalApiKey } from '@/api/apiKeys'
import { DEFAULT_CLOUD_API_BASE, DEFAULT_LOCAL_API_BASE } from '@/api/request'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAgentTaskStore } from '@/stores/agentTask'
import {
  type CodeFontSize,
  DARK_ACCENT_PRESETS,
  LIGHT_ACCENT_PRESETS,
  type UiFontPreset,
  useAppearanceStore,
} from '@/stores/appearance'
import { formatByteSize, useAppUpdateStore } from '@/stores/appUpdate'
import { useAuthStore } from '@/stores/auth'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'

/** 设置弹窗内下拉浮层唯一标识 */
export type SettingsPopoverKey =
  | 'font'
  | 'fontSize'
  | 'lightAccent'
  | 'darkAccent'
  | 'plannerModel'
  | 'executorModel'
  | 'permissionMode'

export const UI_FONT_OPTIONS: UiFontPreset[] = [
  'Instrument Sans',
  'Plus Jakarta Sans',
  'System UI',
]

export const CODE_FONT_SIZES: CodeFontSize[] = [12, 14, 16]

export const NAV_ITEMS = [
  { key: 'general', label: '通用' },
  { key: 'appearance', label: '外观' },
  { key: 'shortcuts', label: '快捷键' },
  { key: 'models', label: '模型' },
  { key: 'terminal', label: '终端与安全' },
] as const

/** 快捷键分组展示清单 */
export const SHORTCUT_ITEMS: ReadonlyArray<{ title: string; keys: string }> = [
  { title: '新建会话', keys: 'Ctrl + N' },
  { title: '打开本地项目目录', keys: 'Ctrl + O' },
  { title: '打开命令面板', keys: 'Ctrl + Shift + P' },
  { title: '工作区文件与代码全文检索', keys: 'Ctrl + K' },
  { title: '打开 / 关闭系统设置', keys: 'Ctrl + ,' },
  { title: '切换全景视图 / 分屏审查', keys: 'Alt + 1 / Alt + 2' },
  { title: '展开 / 折叠底部集成终端', keys: 'Ctrl + J' },
  { title: '放大 / 缩小 / 重置界面缩放', keys: 'Ctrl + = / - / 0' },
  { title: '保存当前文件微调', keys: 'Ctrl + S' },
  { title: '在输入框中引用文件或符号', keys: '@filename' },
]

export const PERMISSION_MODE_OPTIONS: Array<{
  value: ExecutionPermissionMode
  label: string
  shortDesc: string
  detailDesc: string
}> = [
  {
    value: 'strict',
    label: '严格确认',
    shortDesc: '写文件、终端命令与 MCP 工具均逐次人工审批',
    detailDesc:
      '严格确认：除工作区只读检索外，文件改写、所有终端命令与 MCP 工具调用均须人工确认。',
  },
  {
    value: 'balanced',
    label: '受控审批',
    shortDesc: '文件改写与只读检查自动放行，其余命令审批',
    detailDesc:
      '受控审批：工作区内文件写入与只读检查自动放行，其余命令与外部 MCP 工具需审批。',
  },
  {
    value: 'turbo',
    label: '完全访问',
    shortDesc: '自动执行不再询问',
    detailDesc:
      '完全访问：自动执行不再询问，自动允许文件写入、常规终端命令与 MCP 工具（仅拦截磁盘格式化/关机等极端毁灭命令）。',
  },
]

/**
 * 外观与系统设置中心弹窗逻辑
 * 涵盖外观与主题配色、桌面自动更新、双模型编排、BYOK 个人密钥快捷签发与执行权限策略
 */
export function useAppearanceSettingsModal() {
  const appearanceStore = useAppearanceStore()
  const updateStore = useAppUpdateStore()
  const authStore = useAuthStore()
  const agentStore = useAgentTaskStore()
  const workspaceStore = useWorkspaceStore()
  const layoutStore = useWorkbenchLayoutStore()

  const searchKeyword = ref('')
  const showLightPreview = ref(false)
  const showDarkPreview = ref(false)
  const openMenu = ref<SettingsPopoverKey | null>(null)
  const issuingByokKey = ref(false)
  const issuedByokNotice = ref<{ keyPrefix: string; plainKey: string } | null>(null)
  const issuedBannerRef = ref<HTMLElement | null>(null)

  const versionStatusText = computed(() => {
    if (updateStore.status === 'error' && updateStore.error) {
      return `ERJ Code v${updateStore.currentVersion} · ${updateStore.error}`
    }
    if (updateStore.status === 'downloaded' && updateStore.latestInfo) {
      return `新版本 v${updateStore.latestInfo.latestVersion} 已下载并校验通过，随时可安装重启`
    }
    if (updateStore.status === 'verifying' && updateStore.latestInfo) {
      return `正在校验 v${updateStore.latestInfo.latestVersion} 安装包 SHA-256 指纹...`
    }
    if (updateStore.status === 'downloading' && updateStore.latestInfo) {
      return `正在下载 ERJ Code v${updateStore.latestInfo.latestVersion}（${updateStore.latestInfo.packageSize}）`
    }
    if (!updateStore.latestInfo) {
      return `ERJ Code v${updateStore.currentVersion} · Windows x64 桌面编码智能体`
    }
    const info = updateStore.latestInfo
    if (info.hasUpdate) {
      return `发现新版本 v${info.latestVersion}（当前 v${info.currentVersion} · ${info.packageSize}）`
    }
    return `当前已是最新版本 v${info.latestVersion}（${info.packageSize}）`
  })

  const downloadProgressSummary = computed(() => {
    if (updateStore.status === 'verifying') {
      return '正在校验 SHA-256 完整性...'
    }
    const prog = updateStore.progress
    if (!prog) return '准备下载安装包...'
    const received = formatByteSize(prog.receivedBytes)
    const total = prog.totalBytes > 0 ? formatByteSize(prog.totalBytes) : '--'
    const speed = prog.bytesPerSecond > 0 ? ` · ${formatByteSize(prog.bytesPerSecond)}/s` : ''
    return `${received} / ${total}${speed}`
  })

  const handleCheckVersion = async () => {
    try {
      await updateStore.checkForUpdates()
    } catch {
      // 错误已写入 updateStore.error 展示在版本行
    }
  }

  const handleStartUpdateDownload = async () => {
    try {
      await updateStore.startDownload()
      message.success('安装包校验通过，点击「立即安装并重启」完成升级')
    } catch (err) {
      message.error(err instanceof Error ? err.message : '更新包下载失败')
    }
  }

  const handleCancelUpdateDownload = async () => {
    await updateStore.cancelDownload()
    message.info('已取消更新包下载')
  }

  const handleInstallUpdate = async () => {
    try {
      await updateStore.installNow()
    } catch (err) {
      message.error(err instanceof Error ? err.message : '启动安装程序失败')
    }
  }

  const handleOpenInstallerDownload = () => {
    void updateStore.openExternalDownload()
  }

  const activePermissionOption = computed(
    () =>
      PERMISSION_MODE_OPTIONS.find((item) => item.value === agentStore.permissionMode) ||
      PERMISSION_MODE_OPTIONS[1],
  )
  const activePermissionLabel = computed(() => activePermissionOption.value.label)
  const activePermissionDesc = computed(() => activePermissionOption.value.detailDesc)

  const pickPermissionMode = (mode: ExecutionPermissionMode) => {
    agentStore.setPermissionMode(mode)
    openMenu.value = null
  }

  const persistedRules = ref<PersistedPermissionRulesSnapshot>({
    scope: 'workspace',
    displayPath: '.erj/permissions.local.json',
    allow: [],
    deny: [],
  })
  const sandboxCapabilities = ref<OsSandboxCapabilitiesView | null>(null)
  const securityLoading = ref(false)
  const newRuleList = ref<'allow' | 'deny'>('allow')
  const newRuleInput = ref('')

  const refreshTerminalSecurityState = async () => {
    if (!runtimeBridge.isElectronRuntimeAvailable()) return
    securityLoading.value = true
    try {
      const targetRoot = workspaceStore.primaryProjectRoot || workspaceStore.workspaceRoot || ''
      const [rulesRes, sandboxRes] = await Promise.all([
        runtimeBridge.invoke<PersistedPermissionRulesSnapshot>({
          type: 'permissions:list-rules',
          workspaceRoot: targetRoot,
        }),
        runtimeBridge.invoke<OsSandboxCapabilitiesView>({
          type: 'security:probe-sandbox',
        }),
      ])
      if (rulesRes) persistedRules.value = rulesRes
      if (sandboxRes) sandboxCapabilities.value = sandboxRes
    } catch {
      // 忽略预览模式或未就绪异常
    } finally {
      securityLoading.value = false
    }
  }

  const handleAddPermissionRule = async () => {
    const raw = newRuleInput.value.trim()
    if (!raw || !runtimeBridge.isElectronRuntimeAvailable()) return
    try {
      const targetRoot = workspaceStore.primaryProjectRoot || workspaceStore.workspaceRoot || ''
      const updated = await runtimeBridge.invoke<PersistedPermissionRulesSnapshot>({
        type: 'permissions:add-rule',
        workspaceRoot: targetRoot,
        list: newRuleList.value,
        rule: raw,
      })
      persistedRules.value = updated
      newRuleInput.value = ''
      message.success(`已保存${newRuleList.value === 'allow' ? '允许' : '拒绝'}规则`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '添加权限规则失败')
    }
  }

  const handleRemovePermissionRule = async (list: 'allow' | 'deny', rule: string) => {
    if (!runtimeBridge.isElectronRuntimeAvailable()) return
    try {
      const targetRoot = workspaceStore.primaryProjectRoot || workspaceStore.workspaceRoot || ''
      const updated = await runtimeBridge.invoke<PersistedPermissionRulesSnapshot>({
        type: 'permissions:remove-rule',
        workspaceRoot: targetRoot,
        list,
        rule,
      })
      persistedRules.value = updated
    } catch (err) {
      message.error(err instanceof Error ? err.message : '移除权限规则失败')
    }
  }

  const projectItems = computed(() => workspaceStore.knownWorkspaces.slice(0, 4))

  const handleSelectProjectFromRail = async (rootPath: string) => {
    try {
      await workspaceStore.switchWorkspaceProject(rootPath)
      await agentStore.refreshSessions()
      appearanceStore.closeSettings()
      message.success(`已切换项目：${workspaceStore.workspaceName}`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '切换项目失败')
    }
  }

  const handleSwitchGatewayNode = async (url: string, label: string) => {
    if (authStore.apiBaseUrl === url) return
    authStore.switchApiBaseUrl(url)
    message.info(`已切换网关节点至${label}，正在刷新模型与额度...`)
    await Promise.all([
      agentStore.loadModels().catch(() => undefined),
      authStore.refreshAccount().catch(() => undefined),
    ])
  }

  /** 使用当前登录 ERJ 账号一键签发个人 sk-erj-* 密钥并回填至 BYOK 配置 */
  const handleQuickIssueByokKey = async () => {
    if (!authStore.isAuthenticated) {
      message.warning('请先登录 ERJ 云端账号后再快捷签发个人 API Key')
      return
    }
    issuingByokKey.value = true
    try {
      const res = await quickCreatePersonalApiKey({ name: 'ERJ Code BYOK' })
      const apiBase = (authStore.apiBaseUrl || DEFAULT_CLOUD_API_BASE).replace(/\/+$/, '')
      const fallbackModelId =
        layoutStore.byokConfig.modelId.trim() ||
        agentStore.selectedModelId ||
        'deepseek/deepseek-v4.1-flash-1214'
      layoutStore.updateByokConfig({
        enabled: true,
        baseUrl: `${apiBase}/v1`,
        apiKey: res.data.plainKey,
        modelId: fallbackModelId,
      })
      issuedByokNotice.value = {
        keyPrefix: res.data.key.keyPrefix,
        plainKey: res.data.plainKey,
      }
      message.success({
        content: '已签发个人 API Key 并回填至 BYOK 配置',
        key: 'byok-quick-issue',
      })
      await nextTick()
      issuedBannerRef.value?.scrollIntoView({ block: 'center', behavior: 'instant' })
    } catch (err) {
      message.error(err instanceof Error ? err.message : '签发个人 API Key 失败')
    } finally {
      issuingByokKey.value = false
    }
  }

  const handleCopyIssuedByokKey = async () => {
    if (!issuedByokNotice.value) return
    try {
      await navigator.clipboard.writeText(issuedByokNotice.value.plainKey)
      message.success('已复制明文 API Key')
    } catch {
      message.info(`明文密钥：${issuedByokNotice.value.plainKey}`)
    }
  }

  const handleWindowPointerDown = (e: PointerEvent) => {
    if (!openMenu.value) return
    const target = e.target as HTMLElement | null
    if (target?.closest('.popover-host')) return
    openMenu.value = null
  }

  watch(
    () => [appearanceStore.settingsOpen, appearanceStore.activeSettingsSection],
    async ([isOpen, section]) => {
      openMenu.value = null
      if (isOpen && section === 'terminal') {
        void refreshTerminalSecurityState()
      }
      if (section === 'models' && issuedByokNotice.value) {
        await nextTick()
        issuedBannerRef.value?.scrollIntoView({ block: 'center', behavior: 'instant' })
      }
    },
  )

  const matchesFilter = (keywords: string) => {
    const q = searchKeyword.value.trim().toLowerCase()
    if (!q) return true
    return keywords.toLowerCase().includes(q)
  }

  const toggleMenu = (key: SettingsPopoverKey) => {
    openMenu.value = openMenu.value === key ? null : key
  }

  const pickAccent = (mode: 'light' | 'dark', hex: string) => {
    appearanceStore.setAccentColor(mode, hex)
    openMenu.value = null
  }

  const pickFont = (preset: UiFontPreset) => {
    appearanceStore.setUiFontPreset(preset)
    openMenu.value = null
  }

  const pickFontSize = (size: CodeFontSize) => {
    appearanceStore.setCodeFontSize(size)
    openMenu.value = null
  }

  const cloudModelOptions = computed(() =>
    agentStore.models.map((m) => ({
      label: m.plazaMeta?.shortName || m.modelName || m.modelId,
      value: m.modelId,
    })),
  )

  const plannerModelLabel = computed(() => {
    const id = layoutStore.dualModelConfig.plannerModelId
    const hit = cloudModelOptions.value.find((m) => m.value === id)
    return hit?.label || id || '自动选择'
  })

  const executorModelLabel = computed(() => {
    const id = layoutStore.dualModelConfig.executorModelId
    const hit = cloudModelOptions.value.find((m) => m.value === id)
    return hit?.label || id || '自动选择'
  })

  const pickDualModel = (role: 'planner' | 'executor', modelId: string) => {
    if (role === 'planner') {
      layoutStore.updateDualModelConfig({ plannerModelId: modelId })
    } else {
      layoutStore.updateDualModelConfig({ executorModelId: modelId })
    }
    openMenu.value = null
  }

  const handleKeydown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && appearanceStore.settingsOpen) {
      if (openMenu.value) {
        openMenu.value = null
      } else {
        appearanceStore.closeSettings()
      }
    }
  }

  onMounted(() => {
    window.addEventListener('keydown', handleKeydown)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('keydown', handleKeydown)
  })

  return {
    NAV_ITEMS,
    SHORTCUT_ITEMS,
    UI_FONT_OPTIONS,
    CODE_FONT_SIZES,
    LIGHT_ACCENT_PRESETS,
    DARK_ACCENT_PRESETS,
    PERMISSION_MODE_OPTIONS,
    DEFAULT_CLOUD_API_BASE,
    DEFAULT_LOCAL_API_BASE,
    appearanceStore,
    updateStore,
    authStore,
    agentStore,
    layoutStore,
    searchKeyword,
    showLightPreview,
    showDarkPreview,
    openMenu,
    issuingByokKey,
    issuedByokNotice,
    issuedBannerRef,
    versionStatusText,
    downloadProgressSummary,
    activePermissionLabel,
    activePermissionDesc,
    persistedRules,
    sandboxCapabilities,
    securityLoading,
    newRuleList,
    newRuleInput,
    projectItems,
    cloudModelOptions,
    plannerModelLabel,
    executorModelLabel,
    handleCheckVersion,
    handleStartUpdateDownload,
    handleCancelUpdateDownload,
    handleInstallUpdate,
    handleOpenInstallerDownload,
    pickPermissionMode,
    refreshTerminalSecurityState,
    handleAddPermissionRule,
    handleRemovePermissionRule,
    handleSelectProjectFromRail,
    handleSwitchGatewayNode,
    handleQuickIssueByokKey,
    handleCopyIssuedByokKey,
    handleWindowPointerDown,
    matchesFilter,
    toggleMenu,
    pickAccent,
    pickFont,
    pickFontSize,
    pickDualModel,
  }
}
