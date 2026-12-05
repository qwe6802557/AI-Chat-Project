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
  | 'image_text_split'
  | 'funnel_flow'
  | 'layered_architecture'
  | 'quadrant_matrix'
  | 'summary';

export type SlideChartType = 'bar' | 'bar_horizontal' | 'line' | 'pie';

export type PresentationDensity = 'executive' | 'detailed';

/** AI 定制配图档位：纯矢量 / 精装（默认 2~3 张）/ 画报（最多 4 张） */
export type PresentationVisualMode = 'none' | 'editorial' | 'showcase';

export type VisualAspectRatio = '16:9' | '3:4' | '1:1';

export type VisualProviderId = 'zhipu' | 'siliconflow' | 'upload';

/** 服务端落盘的 PPT 专属配图资产指针（与个人图片工作台完全隔离，严禁存储 Base64） */
export interface SlideVisualAsset {
  /** 相对于 UPLOAD_DIR 的隔离路径，如 presentations/visuals/ppt_xxx_s0.jpg */
  assetPath: string;
  provider: VisualProviderId;
  modelId: string;
  aspectRatio: VisualAspectRatio;
  width: number;
  height: number;
  /** 合成提示词与画幅的短摘要，支撑 retheme / patch 时零成本复用已有图片 */
  promptHash: string;
}

/** 品牌 Logo 平均感知亮度等级，用于深浅主题背景自动对比度托底 */
export type BrandLogoTone = 'dark' | 'light' | 'balanced';

/** 演示文稿专属企业品牌套件（服务端按用户隔离落盘，严禁存储 Base64） */
export interface PresentationBrandKit {
  /** 服务端生成的 Logo 短标识，如 logo_a1b2c3d4e5f6 */
  logoId?: string;
  /** 相对于 UPLOAD_DIR 的隔离路径，如 presentations/brands/<userId>/logo_xxx.png */
  logoAssetPath?: string;
  /** 上传时由 sharp 测算的非透明像素感知亮度等级 */
  logoTone?: BrandLogoTone;
  logoWidth?: number;
  logoHeight?: number;
  /** 可选企业/团队署名（如 "星澜科技战略部"） */
  brandName?: string;
}

export interface PptStylePreference {
  theme?: PresentationThemeId;
  customAccentHex?: string;
  density?: PresentationDensity;
  includeSpeakerNotes?: boolean;
  visualMode?: PresentationVisualMode;
  brandLogoId?: string;
  brandName?: string;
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

/** 转化漏斗单个阶段定义（funnel_flow 专用） */
export interface SlideFunnelStage {
  label: string;
  /** 阶段展示值（含单位），如 "120,000 次曝光" */
  value?: string;
  /** 可选真实正数值，用于精准阶梯比例与相邻转化率计算 */
  numericValue?: number;
  /** 可选显式转化率标签，如 "32.4%" */
  conversionRate?: string;
  note?: string;
}

export interface SlideFunnelSpec {
  stages: SlideFunnelStage[];
  summaryLabel?: string;
  summaryValue?: string;
}

/** 分层架构单模块定义（layered_architecture 专用） */
export interface SlideArchitectureModule {
  name: string;
  detail?: string;
  tag?: string;
}

export interface SlideArchitectureLayer {
  name: string;
  subtitle?: string;
  modules: SlideArchitectureModule[];
  highlight?: boolean;
}

export interface SlideArchitecturePillar {
  title: string;
  items?: string[];
}

export interface SlideArchitectureSpec {
  layers: SlideArchitectureLayer[];
  crossCuttingPillars?: SlideArchitecturePillar[];
}

/** 四象限战略矩阵单项与单元格定义（quadrant_matrix 专用） */
export interface SlideQuadrantItem {
  title: string;
  detail?: string;
  tag?: string;
}

export interface SlideQuadrantCell {
  title: string;
  badge?: string;
  highlight?: boolean;
  items: SlideQuadrantItem[];
}

export interface SlideQuadrantSpec {
  xAxisLabel: string;
  yAxisLabel: string;
  xLowLabel?: string;
  xHighLabel?: string;
  yLowLabel?: string;
  yHighLabel?: string;
  topLeft: SlideQuadrantCell;
  topRight: SlideQuadrantCell;
  bottomLeft: SlideQuadrantCell;
  bottomRight: SlideQuadrantCell;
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
  /** funnel_flow 版式专用转化漏斗配置 */
  funnel?: SlideFunnelSpec;
  /** layered_architecture 版式专用分层架构配置 */
  architecture?: SlideArchitectureSpec;
  /** quadrant_matrix 版式专用结构化 2x2 四象限矩阵配置 */
  quadrant?: SlideQuadrantSpec;
  /** quote_spotlight 版式专用引语出处/署名 */
  quoteAuthor?: string;
  /** 逐页演讲者备注（写入 .pptx 原生 Notes 并在 HTML 放映器提词器展示） */
  speakerNotes?: string;
  /** 可选定制配图画面描述（仅 cover / image_text_split / showcase 章节页使用，禁止用于数据与图表页） */
  visualPrompt?: string;
  /** image_text_split 版式右侧配图下方的简短图注 */
  visualCaption?: string;
  /** 服务端生图引擎落盘后的配图资产指针 */
  visualAsset?: SlideVisualAsset;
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
  /** AI 配图视觉档位（默认 editorial 精装） */
  visualMode?: PresentationVisualMode;
  /** 可选企业品牌套件（封面左上角 + 内页右下角极简印制） */
  brandKit?: PresentationBrandKit;
  slides: PresentationSlideSpec[];
}

export interface PresentationPatchInput {
  updateTitle?: string;
  updateSubtitle?: string;
  updateTheme?: PresentationThemeId;
  /** 传 null 可清除自定义品牌色回归主题默认色板 */
  updateCustomAccentHex?: string | null;
  /** 可选切换配图视觉档位 */
  updateVisualMode?: PresentationVisualMode;
  /** 可选更新企业品牌套件；传 null 可清除品牌 Logo 与署名 */
  updateBrandKit?: PresentationBrandKit | null;
  replaceSlides?: Array<{
    slideIndex: number;
    slide: PresentationSlideSpec;
  }>;
  appendSlides?: PresentationSlideSpec[];
  removeSlideIndices?: number[];
}
