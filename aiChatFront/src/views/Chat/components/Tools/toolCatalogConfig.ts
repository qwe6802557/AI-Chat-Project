/**
 * 扩展工具菜单与插件工具中心共享元数据、图标映射、分组规则与场景套件配置
 */
import type { Component } from 'vue'
import {
  AppstoreOutlined,
  BarChartOutlined,
  CalculatorOutlined,
  ClockCircleOutlined,
  CloudOutlined,
  CodeOutlined,
  FilePptOutlined,
  GlobalOutlined,
  LinkOutlined,
  TableOutlined,
} from '@ant-design/icons-vue'
import type { ToolMetadata } from '@/interface/tools'
import { DATA_PPT_SUITE_TOOLS, DEV_WEB_SUITE_TOOLS } from '@/stores/tools'

export type ToolCategoryFilter = 'all' | ToolMetadata['category']

export interface ToolDisplayProfile {
  /** 悬浮菜单内展示的精炼单行描述（杜绝截断） */
  shortDesc: string
  /** 插件工具中心卡片描述（缺省回退 tool.description，用于消除与底部计费标签的重复文案） */
  cardDesc?: string
  /** 悬浮菜单内可选简短计量标签（如 "30 积分"） */
  shortCostTag?: string
  /** 插件工具中心透明计费/免费标签 */
  centerCostLabel: string
  /** 是否为按次计量积分工具 */
  isMetered: boolean
}

export interface ToolScenarioPreset {
  id: string
  /** 悬浮菜单使用的紧凑标题 */
  compactLabel: string
  /** 插件中心弹窗使用的完整标题 */
  modalLabel: string
  description: string
  toolIds: readonly string[]
}

export const TOOL_CATEGORY_LABELS: Record<ToolMetadata['category'], string> = {
  data: '计算与数据',
  network: '网络与抓取',
  utility: '实用工具',
  system: '系统环境',
}

export const TOOL_CATEGORY_FILTER_ORDER: readonly ToolCategoryFilter[] = [
  'all',
  'data',
  'network',
  'utility',
  'system',
] as const

/**
 * 悬浮菜单内主分组（无框通栏行）与底部紧凑胶囊组（实用与系统）
 */
export const TOOL_POPOVER_ROW_GROUPS = [
  {
    key: 'data_creation',
    label: '数据与创作',
    toolIds: [
      'generate_presentation',
      'code_interpreter',
      'inspect_spreadsheets',
      'query_spreadsheets',
    ] as const,
  },
  {
    key: 'network_fetch',
    label: '联网与抓取',
    toolIds: ['web_search_v2', 'url_fetcher'] as const,
  },
] as const

export const TOOL_POPOVER_UTILITY_IDS = [
  'calculator',
  'weather',
  'clock_calendar',
] as const

/** 插件工具中心双列网格的推荐排序（高频核心能力置顶） */
export const TOOL_CENTER_DISPLAY_ORDER: readonly string[] = [
  'generate_presentation',
  'code_interpreter',
  'web_search_v2',
  'inspect_spreadsheets',
  'query_spreadsheets',
  'url_fetcher',
  'calculator',
  'weather',
  'clock_calendar',
] as const

/** 各工具精炼短述与透明积分/免费标签 */
export const TOOL_DISPLAY_PROFILES: Record<string, ToolDisplayProfile> = {
  generate_presentation: {
    shortDesc: '双轨生成原生 .pptx 与 16:9 交互放映稿',
    cardDesc: '将分析洞察双轨渲染为原生可编辑 .pptx 与 16:9 交互放映稿',
    shortCostTag: '30 积分',
    centerCostLabel: '30 积分·失败全额退还',
    isMetered: true,
  },
  code_interpreter: {
    shortDesc: '沙箱运行 Python / JS 算法与数据分析',
    centerCostLabel: '免费内置',
    isMetered: false,
  },
  inspect_spreadsheets: {
    shortDesc: '解析已上传 Excel / CSV 工作表与字段结构',
    centerCostLabel: '免费内置',
    isMetered: false,
  },
  query_spreadsheets: {
    shortDesc: '跨表关联筛选、分组统计与同比计算',
    centerCostLabel: '免费内置',
    isMetered: false,
  },
  web_search_v2: {
    shortDesc: '聚合全球实时新闻、资讯与技术文档',
    centerCostLabel: '免费内置',
    isMetered: false,
  },
  url_fetcher: {
    shortDesc: '抓取指定 URL 正文并提炼结构化内容',
    centerCostLabel: '免费内置',
    isMetered: false,
  },
  calculator: {
    shortDesc: '高精度数学表达式、代数公式与单位换算',
    centerCostLabel: '免费内置',
    isMetered: false,
  },
  weather: {
    shortDesc: '查询国内外城市实时气温与空气质量指标',
    centerCostLabel: '免费内置',
    isMetered: false,
  },
  clock_calendar: {
    shortDesc: '提供精准服务器时间、跨时区与公农历换算',
    centerCostLabel: '免费内置',
    isMetered: false,
  },
}

/** 快捷场景一键装配套件定义 */
export const TOOL_SCENARIO_PRESETS: readonly ToolScenarioPreset[] = [
  {
    id: 'data_ppt_suite',
    compactLabel: '数据研报与 PPT 套件',
    modalLabel: '数据研报与 PPT 全套',
    description: '一键挂载表格结构探查、多表聚合分析与 PPT 生成引擎',
    toolIds: DATA_PPT_SUITE_TOOLS,
  },
  {
    id: 'dev_web_suite',
    compactLabel: '联网与编程',
    modalLabel: '全栈编程与联网',
    description: '一键挂载代码解释器、深度联网与网页阅读器',
    toolIds: DEV_WEB_SUITE_TOOLS,
  },
] as const

const TOOL_ICON_MAP: Record<string, Component> = {
  CodeOutlined,
  GlobalOutlined,
  CalculatorOutlined,
  CloudOutlined,
  ClockCircleOutlined,
  LinkOutlined,
  TableOutlined,
  BarChartOutlined,
  FilePptOutlined,
}

/**
 * 解析 9 款内置插件的专属线性矢量图标组件
 */
export function getToolIconComponent(iconName: string): Component {
  return TOOL_ICON_MAP[iconName] || AppstoreOutlined
}

/**
 * 获取分类中文展示文案
 */
export function getToolCategoryLabel(category: ToolCategoryFilter): string {
  if (category === 'all') return '全部'
  return TOOL_CATEGORY_LABELS[category] || '扩展插件'
}

/**
 * 获取工具的精炼描述与计费元信息
 */
export function getToolDisplayProfile(tool: ToolMetadata): ToolDisplayProfile {
  return (
    TOOL_DISPLAY_PROFILES[tool.id] || {
      shortDesc: tool.description,
      centerCostLabel: '免费内置',
      isMetered: false,
    }
  )
}

/**
 * 按推荐视觉主次排序全部插件（未显式登记的新插件按原序追加在末尾）
 */
export function sortToolsForDisplay(tools: ToolMetadata[]): ToolMetadata[] {
  const rankMap = new Map<string, number>(
    TOOL_CENTER_DISPLAY_ORDER.map((id, index) => [id, index]),
  )
  return [...tools].sort((a, b) => {
    const rankA = rankMap.get(a.id) ?? 999
    const rankB = rankMap.get(b.id) ?? 999
    return rankA - rankB
  })
}
