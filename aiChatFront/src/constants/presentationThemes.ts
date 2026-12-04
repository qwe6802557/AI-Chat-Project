import type { PresentationThemeId } from '@/interface/presentation'

export interface PresentationThemeOption {
  id: PresentationThemeId
  label: string
  shortLabel: string
  description: string
  coverBg: string
  canvasBg: string
  accent: string
  coverAccent: string
  isDark: boolean
}

/**
 * 8 套与后端 PRESENTATION_THEMES 严格一致的商业演示主题配置
 */
export const PRESENTATION_THEME_OPTIONS: readonly PresentationThemeOption[] = [
  {
    id: 'editorial_cobalt',
    label: '建筑画廊蓝',
    shortLabel: '画廊蓝',
    description: '深海钴蓝撞色封面配白底数据页',
    coverBg: '#0F1D3A',
    canvasBg: '#F8FAFC',
    accent: '#2563EB',
    coverAccent: '#60A5FA',
    isDark: false,
  },
  {
    id: 'obsidian_gold',
    label: '鎏金黑炭年报',
    shortLabel: '鎏金黑炭',
    description: '黑金深炭配香槟鎏金，董事会年报首选',
    coverBg: '#0E1015',
    canvasBg: '#121318',
    accent: '#E2B45C',
    coverAccent: '#E2B45C',
    isDark: true,
  },
  {
    id: 'emerald_finance',
    label: '翡翠财务研报',
    shortLabel: '翡翠财务',
    description: '祖母绿封面配浅玉财务分析页',
    coverBg: '#062C22',
    canvasBg: '#F8FAF9',
    accent: '#059669',
    coverAccent: '#34D399',
    isDark: false,
  },
  {
    id: 'midnight_ocean',
    label: '午夜深海科技',
    shortLabel: '深海科技',
    description: '极夜藏青配青碧光带，产品发布感',
    coverBg: '#071020',
    canvasBg: '#0B1628',
    accent: '#2DD4BF',
    coverAccent: '#2DD4BF',
    isDark: true,
  },
  {
    id: 'crimson_research',
    label: '绯红投研研报',
    shortLabel: '绯红投研',
    description: '深酒红权威封面配高对比投行白底',
    coverBg: '#2B0A14',
    canvasBg: '#FAFAFA',
    accent: '#BE123C',
    coverAccent: '#FB7185',
    isDark: false,
  },
  {
    id: 'terracotta_atelier',
    label: '暖陶艺术建筑',
    shortLabel: '暖陶建筑',
    description: '深黛岩灰封面搭配陶土赤陶点缀',
    coverBg: '#1F1A17',
    canvasBg: '#FBF9F6',
    accent: '#C2410C',
    coverAccent: '#FB923C',
    isDark: false,
  },
  {
    id: 'obsidian_slate',
    label: '深炭精密商务',
    shortLabel: '深炭商务',
    description: '全片深炭岩灰配天青亮蓝',
    coverBg: '#0B1220',
    canvasBg: '#0F172A',
    accent: '#38BDF8',
    coverAccent: '#38BDF8',
    isDark: true,
  },
  {
    id: 'warm_sand',
    label: '暖砂编辑极简',
    shortLabel: '暖砂极简',
    description: '胡桃棕封面配米白纸感杂志内页',
    coverBg: '#231C18',
    canvasBg: '#FAF8F5',
    accent: '#B45309',
    coverAccent: '#F59E0B',
    isDark: false,
  },
] as const

/**
 * 常用品牌主色快捷预设（禁用纯黑与廉价 AI 紫）
 */
export const BRAND_ACCENT_PRESETS = [
  { hex: '#2563EB', label: '钴蓝' },
  { hex: '#0EA5E9', label: '天青' },
  { hex: '#059669', label: '翡翠' },
  { hex: '#E2B45C', label: '鎏金' },
  { hex: '#BE123C', label: '绯红' },
  { hex: '#C2410C', label: '暖陶' },
] as const

const HEX_COLOR_RE = /^#?([0-9a-fA-F]{6})$/

export function getPresentationThemeOption(
  themeId?: string | null,
): PresentationThemeOption {
  const found = PRESENTATION_THEME_OPTIONS.find((item) => item.id === themeId)
  return found || PRESENTATION_THEME_OPTIONS[0]!
}

export function normalizeAccentHex(raw?: string | null): string {
  if (typeof raw !== 'string') return ''
  const match = raw.trim().match(HEX_COLOR_RE)
  if (!match) return ''
  const normalized = `#${match[1]!.toUpperCase()}`
  return normalized === '#000000' ? '#0F172A' : normalized
}
