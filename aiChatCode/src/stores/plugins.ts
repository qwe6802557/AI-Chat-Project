import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { PluginPrefsState, SharedPptStylePreference } from '../../electron/ipc/protocol'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAuthStore } from './auth'
import { useEcosystemStore } from './ecosystem'
import type { McpModalTab } from './workbenchLayout'

export type PluginSegment = 'marketplace' | 'installed'
export type PluginCategory = 'creative' | 'cloud' | 'mcp' | 'governance'

export interface McpPresetTemplate {
  name: string
  transport: 'stdio' | 'streamable-http'
  command?: string
  args?: string[]
  url?: string
  autoApproveReadOnly?: boolean
  envHints?: string[]
}

export interface PluginCatalogEntry {
  id: string
  name: string
  tagline: string
  description: string
  category: PluginCategory
  icon: 'presentation' | 'database' | 'brain' | 'book' | 'globe' | 'folder' | 'git' | 'server' | 'sparkles' | 'shield' | 'webhook' | 'wrench'
  builtin?: boolean
  featured?: boolean
  creditHint?: string
  manageTab?: McpModalTab | 'ppt-studio'
  mcpPreset?: McpPresetTemplate
  capabilities: string[]
}

export interface PluginShelfGroup {
  category: PluginCategory
  title: string
  subtitle: string
  items: PluginCatalogEntry[]
}

/**
 * 显式插件市场目录（仅收录真实可用能力；隐式云端基础工具按关键词静默触发，不在此展示）
 */
export const PLUGIN_MARKETPLACE_CATALOG: PluginCatalogEntry[] = [
  {
    id: 'erj-ppt',
    name: 'ERJ PPT 引擎',
    tagline: '原生可编辑 .pptx 与 16:9 交互放映双轨生成',
    description:
      '基于结构化 Slide DSL 调用云端渲染引擎产出原生 .pptx 与在线放映预览，内置 16 套版式、8 套商业主题、企业品牌 Kit 与 0 积分换肤/文案微调。',
    category: 'creative',
    icon: 'presentation',
    builtin: true,
    featured: true,
    creditHint: '新建 30 积分 · 单页重绘 5 积分 · 换肤与编辑 0 积分',
    manageTab: 'ppt-studio',
    capabilities: [
      '16 套商业与架构版式（KPI / 图表 / 表格 / 漏斗 / 分层架构 / 四象限）',
      '8 套商业主题与品牌 Logo 自适应印制',
      '0 积分在线文案微调、调序删页与一键换肤',
      '单页 AI 配图重绘（5 cr 失败全额退还）或本地上传替换（0 cr）',
      'Agent 对话联动 create / patch 增量改页',
    ],
  },
  {
    id: 'cloud-kb',
    name: '云端 RAG 知识库',
    tagline: 'pgvector + pg_trgm 混合检索与 @kb 上下文挂载',
    description: '将项目关联至主站云端知识库，支持混合重排检索、邻接切片预览与原文溯源引用。',
    category: 'cloud',
    icon: 'database',
    builtin: true,
    manageTab: 'cloud-kb',
    capabilities: ['项目级知识库默认绑定', 'Hybrid 向量与全文混合检索', '分屏原文上下文只读预览'],
  },
  {
    id: 'cloud-memory',
    name: '跨会话长期记忆',
    tagline: '工作区作用域隔离的偏好与工程决策沉淀',
    description: '自动召回与沉淀开发规范、架构决策与避坑要点，支持三层档案管理与关键词即时检索。',
    category: 'cloud',
    icon: 'brain',
    builtin: true,
    manageTab: 'cloud-memory',
    capabilities: ['工作区 / 全局双作用域隔离', '脱敏记忆自动沉淀与精炼', 'Layer 3 核心档案编辑'],
  },
  {
    id: 'mcp-context7',
    name: 'Context7 文档检索',
    tagline: '实时查询主流框架与 SDK 官方最新文档',
    description: '通过 stdio MCP 接入 @upstash/context7-mcp，让 Agent 随时查阅最新版 API 签名与示例。',
    category: 'mcp',
    icon: 'book',
    manageTab: 'mcp',
    mcpPreset: {
      name: 'context7',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@upstash/context7-mcp'],
      autoApproveReadOnly: true,
    },
    capabilities: ['resolve-library-id 解析库标识', 'query-docs 实时拉取官方文档'],
  },
  {
    id: 'mcp-playwright',
    name: 'Playwright 浏览器',
    tagline: '驱动真实 Chromium 进行端到端交互与截图校验',
    description: '通过 @playwright/mcp 赋予 Agent 网页导航、元素快照、点击填表与视觉回归能力。',
    category: 'mcp',
    icon: 'globe',
    manageTab: 'mcp',
    mcpPreset: {
      name: 'playwright',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@playwright/mcp@latest'],
      autoApproveReadOnly: false,
    },
    capabilities: ['页面快照与无障碍树读取', '表单交互与截图断言'],
  },
  {
    id: 'mcp-filesystem',
    name: 'Filesystem 扩展目录',
    tagline: '按授权目录安全读写工作区之外的共享资料',
    description: '接入 @modelcontextprotocol/server-filesystem，在显式白名单目录内进行跨仓检索与读取。',
    category: 'mcp',
    icon: 'folder',
    manageTab: 'mcp',
    mcpPreset: {
      name: 'filesystem',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-filesystem', '.'],
      autoApproveReadOnly: true,
    },
    capabilities: ['跨目录文件读取与搜索', '受显式路径参数边界约束'],
  },
  {
    id: 'mcp-github',
    name: 'GitHub 仓库协作',
    tagline: '读取与管理 PR、Issue、代码搜索与提交记录',
    description: '接入 @modelcontextprotocol/server-github，需在 MCP 服务配置中填写个人访问令牌 GITHUB_PERSONAL_ACCESS_TOKEN。',
    category: 'mcp',
    icon: 'git',
    manageTab: 'mcp',
    mcpPreset: {
      name: 'github',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-github'],
      autoApproveReadOnly: true,
      envHints: ['GITHUB_PERSONAL_ACCESS_TOKEN'],
    },
    capabilities: ['Issue / PR 列表与详情读取', '远程仓文件搜索与审阅'],
  },
  {
    id: 'mcp-postgres',
    name: 'PostgreSQL 只读探查',
    tagline: '检查数据库表结构并执行安全分析查询',
    description: '接入 @modelcontextprotocol/server-postgres，安装后请在 MCP 服务配置中补充目标数据库连接串。',
    category: 'mcp',
    icon: 'server',
    manageTab: 'mcp',
    mcpPreset: {
      name: 'postgres',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-postgres', 'postgresql://user:pass@localhost:5432/db'],
      autoApproveReadOnly: true,
    },
    capabilities: ['Schema 与字段字典探查', '只读 SQL 统计分析'],
  },
  {
    id: 'workspace-skills',
    name: '工程技能 (.agents/skills)',
    tagline: '两阶段渐进式加载 SKILL.md 工作流与内置斜杠指令',
    description: '自动发现工作区 .agents/skills/*/SKILL.md 技能，并提供 /plan、/review-diff、/fix-tests 等内置快捷指令。',
    category: 'governance',
    icon: 'sparkles',
    builtin: true,
    manageTab: 'skills',
    capabilities: ['按需加载技能正文与参考附件', '内置斜杠指令一键套用'],
  },
  {
    id: 'workspace-rules',
    name: '作用域规则 (Rules)',
    tagline: '常驻 / Glob 匹配 / 手动注入三态工程约束',
    description: '统一治理 AGENTS.md、CLAUDE.md 及 .agents/rules/*.md，按编辑文件路径精确注入约束。',
    category: 'governance',
    icon: 'shield',
    builtin: true,
    manageTab: 'rules',
    capabilities: ['三类触发器作用域管理', '全局与工作区分层优先级'],
  },
  {
    id: 'lifecycle-hooks',
    name: '生命周期 Hooks',
    tagline: '工具执行前后确定性校验与安全阻断脚本',
    description: '在 SessionStart、PreToolUse 与 PostToolUse 阶段触发校验命令，内置工作区信任指纹机制。',
    category: 'governance',
    icon: 'webhook',
    builtin: true,
    manageTab: 'hooks',
    capabilities: ['写入敏感文件前阻断', '写后自动静态检查与日志留痕'],
  },
  {
    id: 'builtin-tools',
    name: '本地运行底座工具',
    tagline: '目录扫描、块级补丁、终端、Git 与子代理委派',
    description: '由独立 Electron UtilityProcess 原生提供，受 WorkspaceGuard 路径边界与三级权限策略管控。',
    category: 'governance',
    icon: 'wrench',
    builtin: true,
    manageTab: 'tools',
    capabilities: ['Checkpoint 快照保护写入', '三级权限审批引擎（Auto / Ask / Deny）'],
  },
]

const SHELF_META: Record<PluginCategory, { title: string; subtitle: string }> = {
  creative: {
    title: '创意与文档引擎',
    subtitle: '结构化演示文稿双轨渲染与多模态资产精修',
  },
  cloud: {
    title: '云端协同',
    subtitle: '与 ERJ Chat 主站实时共享的混合知识库与长期记忆',
  },
  mcp: {
    title: 'MCP 生态连接',
    subtitle: '基于标准 Model Context Protocol 一键接入外部工具与服务',
  },
  governance: {
    title: '工程治理与底座',
    subtitle: '工作区技能、作用域规则、生命周期 Hooks 与原生运行工具',
  },
}

const DEFAULT_ENABLED_PLUGIN_IDS = ['erj-ppt']
const PREVIEW_PREFS_STORAGE_KEY = 'erj_code_plugin_prefs_preview_v1'

/**
 * 插件中心状态管理（市场目录、启停偏好、搜索筛选与 MCP 预设安装）
 */
export const usePluginsStore = defineStore('plugins', () => {
  const enabledPluginIds = ref<string[]>([...DEFAULT_ENABLED_PLUGIN_IDS])
  const pptStylePref = ref<SharedPptStylePreference>({
    theme: 'editorial_cobalt',
    visualMode: 'editorial',
    density: 'executive',
    includeSpeakerNotes: true,
  })
  const searchQuery = ref('')
  const categoryFilter = ref<'all' | PluginCategory>('all')
  const loadingPrefs = ref(false)
  const prefsLoaded = ref(false)
  const installingPresetIds = ref<string[]>([])

  const featuredPlugin = computed<PluginCatalogEntry>(
    () => PLUGIN_MARKETPLACE_CATALOG.find((item) => item.featured) ?? PLUGIN_MARKETPLACE_CATALOG[0]!,
  )

  const isPluginEnabled = (pluginId: string): boolean => {
    const entry = PLUGIN_MARKETPLACE_CATALOG.find((item) => item.id === pluginId)
    if (!entry) return false
    if (entry.builtin && entry.id !== 'erj-ppt') return true
    return enabledPluginIds.value.includes(pluginId)
  }

  const isMcpPresetInstalled = (entry: PluginCatalogEntry): boolean => {
    if (!entry.mcpPreset) return false
    const eco = useEcosystemStore()
    return eco.mcpServers.some(
      (srv) => srv.config.name.toLowerCase() === entry.mcpPreset!.name.toLowerCase(),
    )
  }

  const isPluginInstalled = (entry: PluginCatalogEntry): boolean => {
    if (entry.mcpPreset) return isMcpPresetInstalled(entry)
    if (entry.id === 'erj-ppt') return enabledPluginIds.value.includes('erj-ppt')
    return Boolean(entry.builtin)
  }

  const matchesSearch = (entry: PluginCatalogEntry, needle: string): boolean => {
    if (!needle) return true
    const haystack = `${entry.name} ${entry.tagline} ${entry.description} ${entry.id}`.toLowerCase()
    return haystack.includes(needle)
  }

  const filteredShelves = computed<PluginShelfGroup[]>(() => {
    const needle = searchQuery.value.trim().toLowerCase()
    const order: PluginCategory[] = ['creative', 'cloud', 'mcp', 'governance']
    return order
      .filter((cat) => categoryFilter.value === 'all' || categoryFilter.value === cat)
      .map((category) => ({
        category,
        title: SHELF_META[category].title,
        subtitle: SHELF_META[category].subtitle,
        items: PLUGIN_MARKETPLACE_CATALOG.filter(
          (entry) => entry.category === category && matchesSearch(entry, needle),
        ),
      }))
      .filter((group) => group.items.length > 0)
  })

  const installedBuiltinPlugins = computed<PluginCatalogEntry[]>(() => {
    const needle = searchQuery.value.trim().toLowerCase()
    return PLUGIN_MARKETPLACE_CATALOG.filter(
      (entry) =>
        entry.builtin &&
        (entry.category === 'creative' || entry.category === 'cloud') &&
        matchesSearch(entry, needle),
    )
  })

  /** 已启用的核心内置插件数（不受搜索筛选影响，作为全局徽章单一真相源） */
  const enabledBuiltinPluginCount = computed(
    () =>
      PLUGIN_MARKETPLACE_CATALOG.filter(
        (entry) =>
          entry.builtin &&
          (entry.category === 'creative' || entry.category === 'cloud') &&
          isPluginEnabled(entry.id),
      ).length,
  )

  /** 左侧「插件」导航徽章计数：仅统计已启用核心插件与已连接 MCP 服务，避免全局技能造成噪音 */
  const activePluginBadgeCount = computed(() => {
    const eco = useEcosystemStore()
    return enabledBuiltinPluginCount.value + eco.connectedServerCount
  })

  /** 悬停分项提示，确保侧栏、检查器与已安装页各维度计数即时对账 */
  const pluginSummaryTooltip = computed(() => {
    const eco = useEcosystemStore()
    const parts = [
      `${enabledBuiltinPluginCount.value} 个核心插件已启用`,
      `${eco.connectedServerCount} 个 MCP 服务已连接`,
    ]
    const skillRuleCount = eco.workspaceSkills.length + eco.enabledRuleCount
    if (skillRuleCount > 0) parts.push(`${skillRuleCount} 项技能与规则`)
    if (eco.enabledHookCount > 0) parts.push(`${eco.enabledHookCount} 条 Hooks`)
    return parts.join(' · ')
  })

  const getPluginById = (id: string): PluginCatalogEntry | undefined =>
    PLUGIN_MARKETPLACE_CATALOG.find((item) => item.id === id)

  const syncPrefs = async (): Promise<void> => {
    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      try {
        const raw = localStorage.getItem(PREVIEW_PREFS_STORAGE_KEY)
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<PluginPrefsState>
          if (Array.isArray(parsed.enabledPluginIds)) {
            enabledPluginIds.value = parsed.enabledPluginIds
          }
          if (parsed.pptStyle && typeof parsed.pptStyle === 'object') {
            pptStylePref.value = { ...pptStylePref.value, ...parsed.pptStyle }
          }
        }
      } catch {
        // 忽略本地预览存储异常
      }
      prefsLoaded.value = true
      return
    }

    loadingPrefs.value = true
    try {
      const state = await runtimeBridge.invoke<PluginPrefsState>({
        type: 'plugins:get-prefs',
      })
      enabledPluginIds.value = Array.isArray(state.enabledPluginIds)
        ? state.enabledPluginIds
        : [...DEFAULT_ENABLED_PLUGIN_IDS]
      pptStylePref.value = { ...pptStylePref.value, ...(state.pptStyle || {}) }
      prefsLoaded.value = true
    } finally {
      loadingPrefs.value = false
    }
  }

  const persistPreviewPrefs = () => {
    try {
      localStorage.setItem(
        PREVIEW_PREFS_STORAGE_KEY,
        JSON.stringify({
          enabledPluginIds: enabledPluginIds.value,
          pptStyle: pptStylePref.value,
          updatedAt: Date.now(),
        }),
      )
    } catch {
      // 忽略本地预览存储异常
    }
  }

  const setPluginEnabled = async (pluginId: string, enabled: boolean): Promise<void> => {
    const next = enabled
      ? Array.from(new Set([...enabledPluginIds.value, pluginId]))
      : enabledPluginIds.value.filter((id) => id !== pluginId)
    enabledPluginIds.value = next

    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      persistPreviewPrefs()
      return
    }

    const saved = await runtimeBridge.invoke<PluginPrefsState>({
      type: 'plugins:update-prefs',
      patch: { enabledPluginIds: next },
    })
    enabledPluginIds.value = saved.enabledPluginIds
  }

  const updatePptStylePref = async (patch: Partial<SharedPptStylePreference>): Promise<void> => {
    const next: SharedPptStylePreference = { ...pptStylePref.value, ...patch }
    if (patch.customAccentHex === '') delete next.customAccentHex
    if (patch.brandLogoId === '') delete next.brandLogoId
    if (patch.brandName === '') delete next.brandName
    pptStylePref.value = next

    const authStore = useAuthStore()
    if (authStore.isUiPreviewMode || !runtimeBridge.isElectronRuntimeAvailable()) {
      persistPreviewPrefs()
      return
    }

    const saved = await runtimeBridge.invoke<PluginPrefsState>({
      type: 'plugins:update-prefs',
      patch: { pptStyle: next },
    })
    pptStylePref.value = { ...saved.pptStyle }
  }

  const installMcpPreset = async (entry: PluginCatalogEntry): Promise<void> => {
    if (!entry.mcpPreset) return
    if (installingPresetIds.value.includes(entry.id)) return
    installingPresetIds.value = [...installingPresetIds.value, entry.id]
    try {
      const eco = useEcosystemStore()
      await eco.saveMcpServer({
        name: entry.mcpPreset.name,
        transport: entry.mcpPreset.transport,
        command: entry.mcpPreset.command,
        args: entry.mcpPreset.args,
        url: entry.mcpPreset.url,
        enabled: true,
        autoApproveReadOnly: entry.mcpPreset.autoApproveReadOnly ?? true,
      })
    } finally {
      installingPresetIds.value = installingPresetIds.value.filter((id) => id !== entry.id)
    }
  }

  const isPresetInstalling = (id: string): boolean => installingPresetIds.value.includes(id)

  return {
    enabledPluginIds,
    pptStylePref,
    searchQuery,
    categoryFilter,
    loadingPrefs,
    prefsLoaded,
    featuredPlugin,
    filteredShelves,
    installedBuiltinPlugins,
    enabledBuiltinPluginCount,
    activePluginBadgeCount,
    pluginSummaryTooltip,
    isPluginEnabled,
    isMcpPresetInstalled,
    isPluginInstalled,
    isPresetInstalling,
    getPluginById,
    syncPrefs,
    setPluginEnabled,
    updatePptStylePref,
    installMcpPreset,
  }
})
