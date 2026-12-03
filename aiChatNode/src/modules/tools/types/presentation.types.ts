/**
 * 智能体 PPT 演示文稿结构化 DSL 与渲染主题定义
 */

export type PresentationThemeId =
  | 'editorial_cobalt'
  | 'obsidian_slate'
  | 'emerald_finance'
  | 'warm_sand';

export type SlideLayoutType =
  | 'cover'
  | 'agenda'
  | 'kpi_grid'
  | 'chart_split'
  | 'comparison_table'
  | 'two_column'
  | 'timeline'
  | 'summary';

export type SlideChartType = 'bar' | 'bar_horizontal' | 'line' | 'pie';

export interface SlideKpiItem {
  label: string;
  value: string;
  delta?: string;
  trend?: 'up' | 'down' | 'neutral';
  hint?: string;
}

export interface SlideChartSeries {
  name: string;
  values: number[];
}

export interface SlideChartSpec {
  chartType: SlideChartType;
  title?: string;
  unit?: string;
  categories: string[];
  series: SlideChartSeries[];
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
  takeaway?: string;
  sourceNote?: string;
}

export interface PresentationSpec {
  title: string;
  subtitle?: string;
  author?: string;
  dateLabel?: string;
  theme: PresentationThemeId;
  slides: PresentationSlideSpec[];
}

export interface PresentationPatchInput {
  updateTitle?: string;
  updateSubtitle?: string;
  updateTheme?: PresentationThemeId;
  replaceSlides?: Array<{
    slideIndex: number;
    slide: PresentationSlideSpec;
  }>;
  appendSlides?: PresentationSlideSpec[];
  removeSlideIndices?: number[];
}
