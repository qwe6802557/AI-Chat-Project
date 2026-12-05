import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { ToolMetadata } from '@/interface/tools'

export const DEFAULT_TOOLS: ToolMetadata[] = [
  {
    id: 'code_interpreter',
    name: 'code_interpreter',
    title: '代码解释器',
    description: '安全沙箱运行 Python / JS 代码，快速执行算法、数据处理与逻辑演算',
    icon: 'CodeOutlined',
    category: 'data',
    supportsPresetMode: true,
    supportsFunctionCall: true,
  },
  {
    id: 'web_search_v2',
    name: 'web_search_v2',
    title: '深度联网',
    description: '通过博查与实时搜索引擎聚合全球实时新闻、资讯与技术文档',
    icon: 'GlobalOutlined',
    category: 'network',
    supportsPresetMode: true,
    supportsFunctionCall: true,
  },
  {
    id: 'calculator',
    name: 'calculator',
    title: '数学计算器',
    description: '精准高精度计算数学表达式、代数、函数公式与单位换算，消灭模型幻觉',
    icon: 'CalculatorOutlined',
    category: 'utility',
    supportsPresetMode: true,
    supportsFunctionCall: true,
  },
  {
    id: 'weather',
    name: 'weather',
    title: '实时天气',
    description: '查询国内外各城市的实时气温、天气现象、风向与空气质量指标',
    icon: 'CloudOutlined',
    category: 'utility',
    supportsPresetMode: true,
    supportsFunctionCall: true,
  },
  {
    id: 'clock_calendar',
    name: 'clock_calendar',
    title: '时钟日历',
    description: '提供精准服务器时间戳、当前星期、跨时区与公历农历换算',
    icon: 'ClockCircleOutlined',
    category: 'system',
    supportsPresetMode: true,
    supportsFunctionCall: true,
  },
  {
    id: 'url_fetcher',
    name: 'url_fetcher',
    title: '网页阅读器',
    description: '深度抓取指定 URL 网页正文，去除广告导航，提炼结构化纯文本',
    icon: 'LinkOutlined',
    category: 'network',
    supportsPresetMode: true,
    supportsFunctionCall: true,
  },
  {
    id: 'inspect_spreadsheets',
    name: 'inspect_spreadsheets',
    title: '表格结构探查',
    description: '探查会话已上传的 Excel / CSV 多表格工作表结构、列类型与样例数据',
    icon: 'TableOutlined',
    category: 'data',
    supportsPresetMode: false,
    supportsFunctionCall: true,
  },
  {
    id: 'query_spreadsheets',
    name: 'query_spreadsheets',
    title: '多表聚合分析',
    description: '对多份表格执行确定性跨表关联、条件筛选、分组统计与同比/占比计算',
    icon: 'BarChartOutlined',
    category: 'data',
    supportsPresetMode: false,
    supportsFunctionCall: true,
  },
  {
    id: 'generate_presentation',
    name: 'generate_presentation',
    title: 'PPT 生成引擎',
    description: '将分析洞察双轨渲染为原生可编辑 .pptx 与 16:9 交互放映稿（30 积分/次，失败退还）',
    icon: 'FilePptOutlined',
    category: 'data',
    supportsPresetMode: false,
    supportsFunctionCall: true,
  },
]

export const DATA_PPT_SUITE_TOOLS = [
  'inspect_spreadsheets',
  'query_spreadsheets',
  'generate_presentation',
] as const

export const DEV_WEB_SUITE_TOOLS = [
  'code_interpreter',
  'web_search_v2',
  'url_fetcher',
] as const

export const DEFAULT_RECOMMENDED_TOOLS = [
  'web_search_v2',
  'code_interpreter',
  'calculator',
] as const

const STORAGE_KEY = 'aichat_enabled_tools'

export const useToolsStore = defineStore('tools', () => {
  const availableTools = ref<ToolMetadata[]>(DEFAULT_TOOLS)
  const isPluginCenterOpen = ref(false)

  // 从本地存储中恢复已启用工具
  const loadSavedEnabledTools = (): string[] => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved) {
        return JSON.parse(saved)
      }
    } catch {
      // 容错使用默认
    }
    return [...DEFAULT_RECOMMENDED_TOOLS]
  }

  const enabledTools = ref<string[]>(loadSavedEnabledTools())

  const saveEnabledTools = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(enabledTools.value))
    } catch {
      // 本地存储异常忽略
    }
  }

  const isToolEnabled = (id: string): boolean => {
    return enabledTools.value.includes(id)
  }

  const toggleTool = (id: string) => {
    const index = enabledTools.value.indexOf(id)
    if (index >= 0) {
      enabledTools.value.splice(index, 1)
    } else {
      enabledTools.value.push(id)
    }
    saveEnabledTools()
  }

  const enableTool = (id: string) => {
    if (!enabledTools.value.includes(id)) {
      enabledTools.value.push(id)
      saveEnabledTools()
    }
  }

  const disableTool = (id: string) => {
    const index = enabledTools.value.indexOf(id)
    if (index >= 0) {
      enabledTools.value.splice(index, 1)
      saveEnabledTools()
    }
  }

  const openPluginCenter = () => {
    isPluginCenterOpen.value = true
  }

  const closePluginCenter = () => {
    isPluginCenterOpen.value = false
  }

  const isDataPresentationSuiteEnabled = () => {
    return DATA_PPT_SUITE_TOOLS.every((id) => enabledTools.value.includes(id))
  }

  const enableDataPresentationSuite = () => {
    for (const id of DATA_PPT_SUITE_TOOLS) {
      if (!enabledTools.value.includes(id)) {
        enabledTools.value.push(id)
      }
    }
    saveEnabledTools()
  }

  /** 退出数据分析与 PPT 专属套件（保留其余手动勾选的扩展工具） */
  const disableDataPresentationSuite = () => {
    const removeSet = new Set<string>(DATA_PPT_SUITE_TOOLS)
    enabledTools.value = enabledTools.value.filter((id) => !removeSet.has(id))
    saveEnabledTools()
  }

  /** 判断指定工具套件是否已全部挂载 */
  const isToolSuiteEnabled = (toolIds: readonly string[]): boolean => {
    return toolIds.length > 0 && toolIds.every((id) => enabledTools.value.includes(id))
  }

  /**
   * 快捷切换场景套件：未全启时一键合并挂载全部工具，已全启时一键卸载该套件
   */
  const toggleToolSuite = (toolIds: readonly string[]): boolean => {
    if (isToolSuiteEnabled(toolIds)) {
      const removeSet = new Set(toolIds)
      enabledTools.value = enabledTools.value.filter((id) => !removeSet.has(id))
      saveEnabledTools()
      return false
    }
    for (const id of toolIds) {
      if (!enabledTools.value.includes(id)) {
        enabledTools.value.push(id)
      }
    }
    saveEnabledTools()
    return true
  }

  /** 一键恢复默认推荐工具组合 */
  const resetToDefaultTools = () => {
    enabledTools.value = [...DEFAULT_RECOMMENDED_TOOLS]
    saveEnabledTools()
  }

  /** 批量启用全部内置工具 */
  const enableAllTools = () => {
    enabledTools.value = availableTools.value.map((t) => t.id)
    saveEnabledTools()
  }

  /** 批量清空禁用全部工具 */
  const disableAllTools = () => {
    enabledTools.value = []
    saveEnabledTools()
  }

  return {
    availableTools,
    enabledTools,
    isPluginCenterOpen,
    isToolEnabled,
    toggleTool,
    enableTool,
    disableTool,
    isDataPresentationSuiteEnabled,
    enableDataPresentationSuite,
    disableDataPresentationSuite,
    isToolSuiteEnabled,
    toggleToolSuite,
    resetToDefaultTools,
    enableAllTools,
    disableAllTools,
    openPluginCenter,
    closePluginCenter,
  }
})
