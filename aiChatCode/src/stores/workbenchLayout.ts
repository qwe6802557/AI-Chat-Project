import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { CodeReasoningEffort } from '@erj/shared'
import type { AgentExecutionMode, ByokProviderConfig } from '../../electron/ipc/protocol'

export type WorkbenchViewMode = 'overview' | 'split' | 'plugins'
export type OverviewDrawerTab = 'none' | 'files' | 'terminal'
export type SplitRightTab = 'changes' | 'history' | 'files'
export type SplitCenterMode = 'editor' | 'terminal'
export type PluginManageTab =
  | 'ppt-studio'
  | 'mcp'
  | 'resources'
  | 'logs'
  | 'skills'
  | 'rules'
  | 'hooks'
  | 'tools'
  | 'cloud-kb'
  | 'cloud-memory'
export type McpModalTab =
  | 'mcp'
  | 'resources'
  | 'logs'
  | 'skills'
  | 'rules'
  | 'hooks'
  | 'tools'
  | 'cloud-kb'
  | 'cloud-memory'

export interface ByokSettingsState extends ByokProviderConfig {
  providerName: string
}

/**
 * Plan / Agent 双模型编排配置（高推理规划 + 高吞吐执行）
 */
export interface DualModelConfig {
  enabled: boolean
  plannerModelId: string
  executorModelId: string
}

export interface BuiltinToolDescriptor {
  name: string
  title: string
  category: 'readonly' | 'write' | 'terminal' | 'browser'
  description: string
}

export interface SlashSkillItem {
  command: string
  title: string
  description: string
  template: string
  recommendedMode?: AgentExecutionMode
}

const LAYOUT_STORAGE_KEY = 'erj_code_layout_v2'
const BYOK_STORAGE_KEY = 'erj_code_byok_v1'
const DUAL_MODEL_STORAGE_KEY = 'erj_code_dual_model_v1'

export const BUILTIN_RUNTIME_TOOLS: BuiltinToolDescriptor[] = [
  {
    name: 'list_dir',
    title: '目录树扫描',
    category: 'readonly',
    description: '安全枚举工作区内目录结构，自动忽略依赖与构建产物。',
  },
  {
    name: 'read_file',
    title: '源码片段读取',
    category: 'readonly',
    description: '按行范围精准读取源码内容，避免无关上下文污染。',
  },
  {
    name: 'file_outline',
    title: '文件符号大纲',
    category: 'readonly',
    description: '提取类、接口、函数、方法及精确行号骨架，阅读大文件前先定位目标区间。',
  },
  {
    name: 'find_references',
    title: '符号定义与引用',
    category: 'readonly',
    description: '按词边界跨文件追踪符号的定义处与引用调用点，快速评估重构影响面。',
  },
  {
    name: 'grep_search',
    title: '正则与符号检索',
    category: 'readonly',
    description: '跨文件检索标识符、调用链与报错关键字。',
  },
  {
    name: 'git_inspect',
    title: 'Git 状态与差异检查',
    category: 'readonly',
    description: '读取分支、未提交状态与统一 Diff 摘要。',
  },
  {
    name: 'edit_file',
    title: '精准块级补丁',
    category: 'write',
    description: '自动建立 Checkpoint 基线后执行单处或同文件多处原子块替换。',
  },
  {
    name: 'write_file',
    title: '受控文件写入',
    category: 'write',
    description: '经 WorkspaceGuard 越界校验并留存快照后创建或覆写文件。',
  },
  {
    name: 'run_command',
    title: '终端受控执行',
    category: 'terminal',
    description: '经 HITL 三级权限引擎审批后运行测试、构建或后台守护服务，支持实时流式日志。',
  },
  {
    name: 'manage_task',
    title: '后台进程任务管理',
    category: 'terminal',
    description: '查询后台异步任务增量输出、向交互式进程发送标准输入或安全终止进程树。',
  },
  {
    name: 'browser_open',
    title: '内置浏览器导航',
    category: 'browser',
    description: '在隔离受控 Chromium 中打开或刷新页面，自动捕获初始 Console 与 Network 报错。',
  },
  {
    name: 'browser_snapshot',
    title: '页面语义快照',
    category: 'browser',
    description: '提取紧凑语义 DOM + ARIA 树与 @eN 交互短句柄，大幅降低前端验收 Token 消耗。',
  },
  {
    name: 'browser_act',
    title: '页面交互操作',
    category: 'browser',
    description: '通过原生 CDP 派发真实点击、表单输入、按键、滚动与等待，并即时回报新增报错。',
  },
  {
    name: 'browser_console_network',
    title: '控制台与网络日志',
    category: 'browser',
    description: '查看控制台日志、页面异常与网络请求状态，支持按 requestId 钻取脱敏响应体。',
  },
  {
    name: 'browser_screenshot',
    title: '页面视觉截屏',
    category: 'browser',
    description: '截取视口、整页或局部元素渲染画面，自动直喂视觉模型自检并在卡片展示缩略图。',
  },
  {
    name: 'load_skill',
    title: '按需加载工程技能',
    category: 'readonly',
    description: '两阶段渐进式读取工作区 .agents/skills SKILL.md 正文与附属参考文档。',
  },
  {
    name: 'search_knowledge_base',
    title: '云端知识库检索',
    category: 'readonly',
    description: '检索当前工作区默认挂载或指定的云端知识库规范与架构文档切片。',
  },
  {
    name: 'read_knowledge_chunk_context',
    title: '知识库原文上下文阅读',
    category: 'readonly',
    description: '按 chunkId 拉取命中切片前后邻接段落，补全完整上下文细节。',
  },
  {
    name: 'recall_cloud_memory',
    title: '跨会话云端记忆召回',
    category: 'readonly',
    description: '按当前项目作用域从云端长期记忆检索历史偏好、架构约束与避坑经验。',
  },
  {
    name: 'save_coding_memory',
    title: '沉淀工程编码记忆',
    category: 'write',
    description: '将脱敏后的高价值开发规范、决策或避坑要点写入云端作用域记忆库。',
  },
  {
    name: 'delegate_subagent',
    title: '委派隔离并发子代理',
    category: 'write',
    description: '创建只读探索或独立 Git Worktree 编码子代理，并行推进复杂子任务。',
  },
]

export const BUILTIN_SLASH_SKILLS: SlashSkillItem[] = [
  {
    command: '/plan',
    title: '架构与实施规划',
    description: '切入只读 Plan 模式，梳理影响范围并输出分步实施清单',
    template: '请先检索相关源码，不要修改文件，输出一份包含影响文件、核心改动点与验证步骤的详细实施方案：',
    recommendedMode: 'plan',
  },
  {
    command: '/review-diff',
    title: '未提交 Diff 审查',
    description: '扫描当前工作区改动，定位类型隐患、边界异常与安全风险',
    template: '请审查当前工作区全部未提交改动，重点检查边界条件、类型安全、错误处理与可维护性，并给出具体修复建议。',
    recommendedMode: 'ask',
  },
  {
    command: '/fix-tests',
    title: '定位并修复失败单测',
    description: '运行测试套件、分析失败根因并生成最小化块级修复补丁',
    template: '请运行当前模块单元测试，定位失败用例的根本原因并生成最小改动的修复 Diff，修复后复跑测试验证通过。',
    recommendedMode: 'agent',
  },
  {
    command: '/security-audit',
    title: '路径与权限安全审计',
    description: '检查接口鉴权、输入校验、路径穿越与敏感信息泄漏风险',
    template: '请对核心路由、服务与本地工具执行链路进行安全审计，核查越权、注入、路径穿越与异常资源释放问题。',
    recommendedMode: 'ask',
  },
  {
    command: '/compact',
    title: '压缩会话上下文',
    description: '提炼较早轮次为结构化工程交接摘要，支持 /compact <焦点> 指定重点保留内容',
    template: '/compact',
  },
]

const DEFAULT_DUAL_MODEL: DualModelConfig = {
  enabled: false,
  plannerModelId: '',
  executorModelId: '',
}

const DEFAULT_BYOK: ByokSettingsState = {
  enabled: false,
  providerName: 'OpenAI / DeepSeek 兼容接口',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  modelId: 'deepseek-chat',
}

function parseReasoningEffort(raw: unknown): CodeReasoningEffort {
  if (raw === 'low' || raw === 'medium' || raw === 'high' || raw === 'max') {
    return raw
  }
  return 'auto'
}

function loadLayoutPrefs(): {
  defaultViewMode: WorkbenchViewMode
  postEditDiagnosticsEnabled: boolean
  reasoningEffort: CodeReasoningEffort
} {
  try {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY)
    if (!raw) {
      return {
        defaultViewMode: 'overview',
        postEditDiagnosticsEnabled: true,
        reasoningEffort: 'auto',
      }
    }
    const parsed = JSON.parse(raw) as {
      defaultViewMode?: string
      postEditDiagnosticsEnabled?: boolean
      reasoningEffort?: unknown
    }
    return {
      defaultViewMode: parsed.defaultViewMode === 'split' ? 'split' : 'overview',
      postEditDiagnosticsEnabled: parsed.postEditDiagnosticsEnabled !== false,
      reasoningEffort: parseReasoningEffort(parsed.reasoningEffort),
    }
  } catch {
    return {
      defaultViewMode: 'overview',
      postEditDiagnosticsEnabled: true,
      reasoningEffort: 'auto',
    }
  }
}

function loadDualModelConfig(): DualModelConfig {
  try {
    const raw = localStorage.getItem(DUAL_MODEL_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_DUAL_MODEL }
    const parsed = JSON.parse(raw) as Partial<DualModelConfig>
    return {
      enabled: Boolean(parsed.enabled),
      plannerModelId:
        typeof parsed.plannerModelId === 'string' ? parsed.plannerModelId : '',
      executorModelId:
        typeof parsed.executorModelId === 'string' ? parsed.executorModelId : '',
    }
  } catch {
    return { ...DEFAULT_DUAL_MODEL }
  }
}

function hasElectronByokVault(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.erjCodeAPI?.saveByokApiKey === 'function' &&
    typeof window.erjCodeAPI?.loadByokApiKey === 'function'
  )
}

function readLegacyPlaintextByokKey(): string {
  try {
    const raw = localStorage.getItem(BYOK_STORAGE_KEY)
    if (!raw) return ''
    const parsed = JSON.parse(raw) as { apiKey?: unknown }
    return typeof parsed?.apiKey === 'string' ? parsed.apiKey : ''
  } catch {
    return ''
  }
}

function loadByokSettings(): ByokSettingsState {
  try {
    const raw = localStorage.getItem(BYOK_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_BYOK }
    const parsed = JSON.parse(raw) as Partial<ByokSettingsState>
    return {
      enabled: Boolean(parsed.enabled),
      providerName:
        typeof parsed.providerName === 'string' && parsed.providerName.trim()
          ? parsed.providerName
          : DEFAULT_BYOK.providerName,
      baseUrl:
        typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim()
          ? parsed.baseUrl
          : DEFAULT_BYOK.baseUrl,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      modelId:
        typeof parsed.modelId === 'string' && parsed.modelId.trim()
          ? parsed.modelId
          : DEFAULT_BYOK.modelId,
    }
  } catch {
    return { ...DEFAULT_BYOK }
  }
}

const ZOOM_STORAGE_KEY = 'erj_code_zoom_logical_v1'
const MIN_LOGICAL_ZOOM = 0.75
const MAX_LOGICAL_ZOOM = 1.5

function clampLogicalZoomValue(value: number): number {
  return Math.min(MAX_LOGICAL_ZOOM, Math.max(MIN_LOGICAL_ZOOM, Math.round(value * 100) / 100))
}

function loadPersistedLogicalZoom(): number {
  try {
    const raw = localStorage.getItem(ZOOM_STORAGE_KEY)
    if (!raw) return 1
    const parsed = Number(raw)
    if (!Number.isFinite(parsed)) return 1
    return clampLogicalZoomValue(parsed)
  } catch {
    return 1
  }
}

export type SessionSplitDirection = 'horizontal' | 'vertical'

export interface SecondarySessionPaneState {
  direction: SessionSplitDirection
  sessionId: string
  workspaceRoot: string
  title: string
}

/**
 * ERJ Code V2 双形态工作台布局与 BYOK / 双模型路由状态
 */
export const useWorkbenchLayoutStore = defineStore('workbenchLayout', () => {
  const initialPrefs = loadLayoutPrefs()
  const defaultViewMode = ref<WorkbenchViewMode>(initialPrefs.defaultViewMode)
  const postEditDiagnosticsEnabled = ref<boolean>(
    initialPrefs.postEditDiagnosticsEnabled,
  )
  const reasoningEffort = ref<CodeReasoningEffort>(initialPrefs.reasoningEffort)
  const viewMode = ref<WorkbenchViewMode>(defaultViewMode.value)
  const overviewDrawer = ref<OverviewDrawerTab>('none')
  const splitRightTab = ref<SplitRightTab>('changes')
  const splitCenterMode = ref<SplitCenterMode>('editor')
  const leftHubCollapsed = ref(false)
  const rightOverviewVisible = ref(false)
  const secondarySessionPane = ref<SecondarySessionPaneState | null>(null)

  const searchModalOpen = ref(false)
  const searchModalInitialQuery = ref('')
  const mcpModalOpen = ref(false)
  const mcpModalInitialTab = ref<McpModalTab>('mcp')
  const pluginViewSegment = ref<'marketplace' | 'installed'>('marketplace')
  const pluginManageTab = ref<PluginManageTab | null>(null)
  const lastNonPluginViewMode = ref<'overview' | 'split'>('overview')
  const sshModalOpen = ref(false)
  const sshModalInitialHostId = ref<string | null>(null)
  const sshModalInitialTab = ref<'browse' | 'config' | 'logs'>('browse')
  const sshModalCreateMode = ref(false)
  const zoomFactor = ref(loadPersistedLogicalZoom())

  const byokConfig = ref<ByokSettingsState>(loadByokSettings())
  const dualModelConfig = ref<DualModelConfig>(loadDualModelConfig())

  const isByokActive = computed(
    () =>
      byokConfig.value.enabled &&
      Boolean(byokConfig.value.baseUrl.trim()) &&
      Boolean(byokConfig.value.apiKey.trim()) &&
      Boolean(byokConfig.value.modelId.trim()),
  )

  const persistLayout = () => {
    try {
      localStorage.setItem(
        LAYOUT_STORAGE_KEY,
        JSON.stringify({
          defaultViewMode: defaultViewMode.value,
          postEditDiagnosticsEnabled: postEditDiagnosticsEnabled.value,
          reasoningEffort: reasoningEffort.value,
        }),
      )
    } catch {
      // 忽略本地存储异常
    }
  }

  const persistDualModel = () => {
    try {
      localStorage.setItem(
        DUAL_MODEL_STORAGE_KEY,
        JSON.stringify(dualModelConfig.value),
      )
    } catch {
      // 忽略本地存储异常
    }
  }

  let byokKeyEditedInSession = false
  let pendingByokVaultKey: string | null = null
  let activeByokVaultWrite: Promise<void> | null = null

  const persistByok = () => {
    try {
      if (hasElectronByokVault()) {
        // 桌面端仅在 localStorage 保留非敏感路由元数据，API Key 独立交由主进程 safeStorage 落盘
        const { enabled, providerName, baseUrl, modelId } = byokConfig.value
        localStorage.setItem(
          BYOK_STORAGE_KEY,
          JSON.stringify({ enabled, providerName, baseUrl, modelId }),
        )
        return
      }
      localStorage.setItem(BYOK_STORAGE_KEY, JSON.stringify(byokConfig.value))
    } catch {
      // 忽略本地存储异常
    }
  }

  const scheduleByokVaultWrite = (nextKey: string): Promise<void> => {
    if (!hasElectronByokVault()) return Promise.resolve()
    pendingByokVaultKey = nextKey
    if (activeByokVaultWrite) return activeByokVaultWrite
    activeByokVaultWrite = (async () => {
      while (pendingByokVaultKey !== null) {
        const target = pendingByokVaultKey
        pendingByokVaultKey = null
        if (target.trim()) {
          await window.erjCodeAPI?.saveByokApiKey(target).catch(() => undefined)
        } else {
          await window.erjCodeAPI?.clearByokApiKey().catch(() => undefined)
        }
      }
    })().finally(() => {
      activeByokVaultWrite = null
    })
    return activeByokVaultWrite
  }

  /**
   * 启动阶段恢复桌面端加密存储的 BYOK API Key，或将历史 localStorage 明文密钥平滑迁移并擦除
   */
  const initByokCredentials = async (): Promise<void> => {
    if (!hasElectronByokVault()) return
    const legacyKey = readLegacyPlaintextByokKey()
    if (legacyKey.trim()) {
      if (!byokKeyEditedInSession) {
        byokConfig.value = { ...byokConfig.value, apiKey: legacyKey }
      }
      const saved = await window.erjCodeAPI
        ?.saveByokApiKey(legacyKey)
        .catch(() => null)
      if (saved?.persisted) {
        persistByok()
      }
      return
    }

    const vaultKey = await window.erjCodeAPI?.loadByokApiKey().catch(() => null)
    if (!byokKeyEditedInSession && typeof vaultKey === 'string' && vaultKey.length > 0) {
      byokConfig.value = {
        ...byokConfig.value,
        apiKey: vaultKey,
      }
    }
  }

  const switchToOverview = () => {
    viewMode.value = 'overview'
    lastNonPluginViewMode.value = 'overview'
    mcpModalOpen.value = false
  }

  const switchToSplit = (centerMode: SplitCenterMode = 'editor') => {
    viewMode.value = 'split'
    lastNonPluginViewMode.value = 'split'
    splitCenterMode.value = centerMode
    mcpModalOpen.value = false
  }

  const openPluginsView = (options?: {
    segment?: 'marketplace' | 'installed'
    manageTab?: PluginManageTab | null
  }) => {
    if (viewMode.value !== 'plugins') {
      lastNonPluginViewMode.value = viewMode.value === 'split' ? 'split' : 'overview'
    }
    if (options?.segment) {
      pluginViewSegment.value = options.segment
    }
    pluginManageTab.value = options?.manageTab ?? null
    viewMode.value = 'plugins'
    mcpModalOpen.value = false
  }

  const closePluginsView = () => {
    pluginManageTab.value = null
    viewMode.value = lastNonPluginViewMode.value
  }

  const setDefaultViewMode = (mode: WorkbenchViewMode) => {
    defaultViewMode.value = mode
    viewMode.value = mode
    persistLayout()
  }

  const setPostEditDiagnosticsEnabled = (enabled: boolean) => {
    postEditDiagnosticsEnabled.value = enabled
    persistLayout()
  }

  const setReasoningEffort = (next: CodeReasoningEffort) => {
    reasoningEffort.value = parseReasoningEffort(next)
    persistLayout()
  }

  const updateDualModelConfig = (patch: Partial<DualModelConfig>) => {
    dualModelConfig.value = {
      ...dualModelConfig.value,
      ...patch,
    }
    persistDualModel()
  }

  const toggleOverviewDrawer = (drawer: Exclude<OverviewDrawerTab, 'none'>) => {
    overviewDrawer.value = overviewDrawer.value === drawer ? 'none' : drawer
  }

  const toggleLeftHubCollapsed = () => {
    leftHubCollapsed.value = !leftHubCollapsed.value
  }

  const toggleRightOverview = () => {
    rightOverviewVisible.value = !rightOverviewVisible.value
  }

  const openSearchModal = (initialQuery = '') => {
    searchModalInitialQuery.value = initialQuery
    searchModalOpen.value = true
  }

  const openCommandPalette = () => {
    openSearchModal('>')
  }

  const closeSearchModal = () => {
    searchModalOpen.value = false
    searchModalInitialQuery.value = ''
  }

  const persistZoom = (value: number) => {
    try {
      localStorage.setItem(ZOOM_STORAGE_KEY, String(value))
    } catch {
      // 忽略本地存储异常
    }
  }

  const applyZoomFactor = async (next: number): Promise<number> => {
    const clamped = clampLogicalZoomValue(next)
    persistZoom(clamped)
    if (typeof window !== 'undefined' && window.erjCodeAPI?.setZoomFactor) {
      const actual = await window.erjCodeAPI.setZoomFactor(clamped)
      zoomFactor.value = actual
      return actual
    }
    zoomFactor.value = clamped
    if (typeof document !== 'undefined') {
      document.documentElement.style.zoom = clamped === 1 ? '' : String(clamped)
    }
    return clamped
  }

  const syncZoomFactor = async (): Promise<void> => {
    const preferred = loadPersistedLogicalZoom()
    if (typeof window !== 'undefined' && window.erjCodeAPI?.setZoomFactor) {
      zoomFactor.value = await window.erjCodeAPI
        .setZoomFactor(preferred)
        .catch(() => preferred)
      return
    }
    zoomFactor.value = preferred
    if (typeof document !== 'undefined') {
      document.documentElement.style.zoom = preferred === 1 ? '' : String(preferred)
    }
  }

  const zoomIn = (): Promise<number> => applyZoomFactor(zoomFactor.value + 0.1)
  const zoomOut = (): Promise<number> => applyZoomFactor(zoomFactor.value - 0.1)
  const resetZoom = (): Promise<number> => applyZoomFactor(1)

  const openMcpModal = (tab: McpModalTab = 'mcp') => {
    mcpModalInitialTab.value = tab
    openPluginsView({ segment: 'installed', manageTab: tab })
  }

  const closeMcpModal = () => {
    mcpModalOpen.value = false
    if (viewMode.value === 'plugins') {
      pluginManageTab.value = null
    }
  }

  const openSshModal = (options?: {
    hostId?: string | null
    tab?: 'browse' | 'config' | 'logs'
    create?: boolean
  }) => {
    sshModalInitialHostId.value = options?.hostId ?? null
    sshModalInitialTab.value = options?.tab ?? (options?.create ? 'config' : 'browse')
    sshModalCreateMode.value = Boolean(options?.create)
    sshModalOpen.value = true
  }

  const closeSshModal = () => {
    sshModalOpen.value = false
    sshModalCreateMode.value = false
  }

  const updateByokConfig = (patch: Partial<ByokSettingsState>) => {
    const hasKeyChange = Object.prototype.hasOwnProperty.call(patch, 'apiKey')
    if (hasKeyChange) {
      byokKeyEditedInSession = true
    }
    byokConfig.value = {
      ...byokConfig.value,
      ...patch,
    }
    persistByok()
    if (hasKeyChange) {
      void scheduleByokVaultWrite(byokConfig.value.apiKey)
    }
  }

  const openSecondarySessionPane = (payload: SecondarySessionPaneState) => {
    secondarySessionPane.value = { ...payload }
    if (viewMode.value !== 'overview') {
      viewMode.value = 'overview'
    }
  }

  const toggleSecondarySessionDirection = () => {
    if (!secondarySessionPane.value) return
    secondarySessionPane.value = {
      ...secondarySessionPane.value,
      direction:
        secondarySessionPane.value.direction === 'horizontal'
          ? 'vertical'
          : 'horizontal',
    }
  }

  const closeSecondarySessionPane = () => {
    secondarySessionPane.value = null
  }

  const syncSecondarySessionTitle = (sessionId: string, title: string) => {
    if (secondarySessionPane.value?.sessionId === sessionId) {
      secondarySessionPane.value = {
        ...secondarySessionPane.value,
        title,
      }
    }
  }

  return {
    defaultViewMode,
    postEditDiagnosticsEnabled,
    reasoningEffort,
    viewMode,
    overviewDrawer,
    splitRightTab,
    splitCenterMode,
    leftHubCollapsed,
    rightOverviewVisible,
    secondarySessionPane,
    searchModalOpen,
    searchModalInitialQuery,
    mcpModalOpen,
    mcpModalInitialTab,
    pluginViewSegment,
    pluginManageTab,
    sshModalOpen,
    sshModalInitialHostId,
    sshModalInitialTab,
    sshModalCreateMode,
    zoomFactor,
    byokConfig,
    dualModelConfig,
    isByokActive,
    switchToOverview,
    switchToSplit,
    openPluginsView,
    closePluginsView,
    setDefaultViewMode,
    setPostEditDiagnosticsEnabled,
    setReasoningEffort,
    toggleOverviewDrawer,
    toggleLeftHubCollapsed,
    toggleRightOverview,
    openSearchModal,
    openCommandPalette,
    closeSearchModal,
    openMcpModal,
    closeMcpModal,
    openSshModal,
    closeSshModal,
    syncZoomFactor,
    zoomIn,
    zoomOut,
    resetZoom,
    initByokCredentials,
    updateByokConfig,
    updateDualModelConfig,
    openSecondarySessionPane,
    toggleSecondarySessionDirection,
    closeSecondarySessionPane,
    syncSecondarySessionTitle,
  }
})
