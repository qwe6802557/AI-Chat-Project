/**
 * 智能体 PPT 演示文稿结构化 DSL 与主题风格定义
 */

export type PresentationThemeId =
  | 'editorial_cobalt'
  | 'obsidian_slate'
  | 'emerald_finance'
  | 'warm_sand'
  | 'obsidian_gold'
  | 'midnight_ocean'
  | 'crimson_research'
  | 'terracotta_atelier';

export type SlideLayoutType =
  | 'cover'
  | 'section_divider'
  | 'agenda'
  | 'kpi_grid'
  | 'hero_metric'
  | 'bento_grid'
  | 'chart_split'
  | 'comparison_table'
  | 'two_column'
  | 'timeline'
  | 'quote_spotlight'
  | 'summary';

export type SlideChartType = 'bar' | 'bar_horizontal' | 'line' | 'pie';

export type PresentationDensity = 'executive' | 'detailed';

export interface PptStylePreference {
  theme?: PresentationThemeId;
  customAccentHex?: string;
  density?: PresentationDensity;
  includeSpeakerNotes?: boolean;
}

export interface SlideKpiItem {
  label: string;
  value: string;
  delta?: string;
  trend?: 'up' | 'down' | 'neutral';
  hint?: string;
  /** 可选 0~100 达成进度条百分比 */
  progress?: number;
}

export interface SlideChartSeries {
  name: string;
  values: number[];
}

export interface SlideChartTargetLine {
  value: number;
  label?: string;
}

export interface SlideChartSpec {
  chartType: SlideChartType;
  title?: string;
  unit?: string;
  categories: string[];
  series: SlideChartSeries[];
  /** 可选目标基准参考虚线（如预算达成 100% 基准线） */
  targetLine?: SlideChartTargetLine;
}

export interface SlideTableSpec {
  headers: string[];
  rows: string[][];
  highlightColumn?: number;
}

export interface SlideColumnSpec {
  heading: string;
  points: string[];
  accentTag?: string;
}

export interface SlideTimelineStep {
  phase: string;
  title: string;
  detail: string;
}

export interface SlideBentoItem {
  title: string;
  metric?: string;
  detail: string;
  tag?: string;
  highlight?: boolean;
}

export interface PresentationSlideSpec {
  layout: SlideLayoutType;
  kicker?: string;
  title: string;
  subtitle?: string;
  bullets?: string[];
  kpis?: SlideKpiItem[];
  chart?: SlideChartSpec;
  table?: SlideTableSpec;
  columns?: [SlideColumnSpec, SlideColumnSpec];
  steps?: SlideTimelineStep[];
  /** bento_grid 版式专用非对称卡片项（3~5 张） */
  bentoItems?: SlideBentoItem[];
  /** quote_spotlight 版式专用引语出处/署名 */
  quoteAuthor?: string;
  /** 逐页演讲者备注（写入 .pptx 原生 Notes 并在 HTML 放映器提词器展示） */
  speakerNotes?: string;
  takeaway?: string;
  sourceNote?: string;
}

export interface PresentationSpec {
  title: string;
  subtitle?: string;
  author?: string;
  dateLabel?: string;
  theme: PresentationThemeId;
  /** 可选自定义品牌主色（#RRGGBB），动态派生和谐辅助色与图表色带 */
  customAccentHex?: string;
  /** 信息排版密度 */
  density?: PresentationDensity;
  slides: PresentationSlideSpec[];
}

export interface PresentationPatchInput {
  updateTitle?: string;
  updateSubtitle?: string;
  updateTheme?: PresentationThemeId;
  /** 传 null 可清除自定义品牌色回归主题默认色板 */
  updateCustomAccentHex?: string | null;
  replaceSlides?: Array<{
    slideIndex: number;
    slide: PresentationSlideSpec;
  }>;
  appendSlides?: PresentationSlideSpec[];
  removeSlideIndices?: number[];
}
