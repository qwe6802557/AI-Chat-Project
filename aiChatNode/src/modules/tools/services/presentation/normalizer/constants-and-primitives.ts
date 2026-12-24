import type {
  BrandLogoTone,
  PresentationBrandKit,
  PresentationDensity,
  PresentationSlideSpec,
  PresentationVisualMode,
  SlideChartType,
  SlideLayoutType,
} from '../../../types/presentation.types';

export const VALID_LAYOUTS = new Set<SlideLayoutType>([
  'cover',
  'section_divider',
  'agenda',
  'kpi_grid',
  'hero_metric',
  'bento_grid',
  'chart_split',
  'comparison_table',
  'two_column',
  'timeline',
  'quote_spotlight',
  'image_text_split',
  'funnel_flow',
  'layered_architecture',
  'quadrant_matrix',
  'summary',
]);

/** 全 16 套版式中文标签映射（放映器总览与在线微调大纲共用单一真源） */
export const SLIDE_LAYOUT_LABELS: Record<SlideLayoutType, string> = {
  cover: '封面',
  section_divider: '章节页',
  agenda: '目录',
  kpi_grid: '指标看板',
  hero_metric: '焦点指标',
  bento_grid: 'Bento 网格',
  chart_split: '图表拆解',
  comparison_table: '对比明细表',
  two_column: '双栏对比',
  timeline: '行动路线图',
  quote_spotlight: '观点聚焦',
  image_text_split: '图文聚焦',
  funnel_flow: '转化漏斗',
  layered_architecture: '分层架构',
  quadrant_matrix: '战略矩阵',
  summary: '总结建议',
};

/** 高阶矢量信息图版式集合（用于交付元信息统计与纯矢量渲染路由） */
export const INFOGRAPHIC_LAYOUTS = new Set<SlideLayoutType>([
  'funnel_flow',
  'layered_architecture',
  'quadrant_matrix',
]);

export const VALID_CHART_TYPES = new Set<SlideChartType>([
  'bar',
  'bar_horizontal',
  'line',
  'pie',
]);

export const VALID_KPI_TRENDS = new Set(['up', 'down', 'neutral']);
export const VALID_DENSITIES = new Set<PresentationDensity>([
  'executive',
  'detailed',
]);
export const VALID_VISUAL_MODES = new Set<PresentationVisualMode>([
  'none',
  'editorial',
  'showcase',
]);
export const VALID_VISUAL_PROVIDERS = new Set([
  'zhipu',
  'siliconflow',
  'upload',
]);
export const VALID_VISUAL_ASPECTS = new Set(['16:9', '3:4', '1:1']);
const VALID_LOGO_TONES = new Set<BrandLogoTone>(['dark', 'light', 'balanced']);

const TAKEAWAY_PREFIX_PATTERN =
  /^(?:(?:核心结论|核心行动建议|关键结论)\s*[:：]\s*)+/;

/**
 * 统计整套演示文稿中包含的高阶矢量信息图页数
 */
export function countInfographicSlides(
  slides?: ReadonlyArray<Pick<PresentationSlideSpec, 'layout'>> | null,
): number {
  if (!slides || slides.length === 0) return 0;
  let count = 0;
  for (const slide of slides) {
    if (INFOGRAPHIC_LAYOUTS.has(slide.layout)) {
      count += 1;
    }
  }
  return count;
}

/**
 * 规范化演示文稿品牌资产配置（BrandKit）
 */
export function normalizeBrandKit(
  raw?: Partial<PresentationBrandKit> | null,
): PresentationBrandKit | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const brandName =
    typeof raw.brandName === 'string' ? clipText(raw.brandName, 32) : '';
  const logoAssetPath =
    typeof raw.logoAssetPath === 'string' ? raw.logoAssetPath.trim() : '';
  const logoId = typeof raw.logoId === 'string' ? clipText(raw.logoId, 32) : '';
  const logoTone: BrandLogoTone | undefined =
    raw.logoTone && VALID_LOGO_TONES.has(raw.logoTone)
      ? raw.logoTone
      : undefined;

  if (!brandName && !logoAssetPath) return undefined;
  return {
    ...(logoId ? { logoId } : {}),
    ...(logoAssetPath ? { logoAssetPath } : {}),
    ...(logoTone ? { logoTone } : {}),
    ...(typeof raw.logoWidth === 'number' && raw.logoWidth > 0
      ? { logoWidth: Math.round(raw.logoWidth) }
      : {}),
    ...(typeof raw.logoHeight === 'number' && raw.logoHeight > 0
      ? { logoHeight: Math.round(raw.logoHeight) }
      : {}),
    ...(brandName ? { brandName } : {}),
  };
}

/**
 * 去除模型在 takeaway 字段中自带的重复前缀，避免与模板固定标签叠加
 */
export function stripTakeawayPrefix(text: string): string {
  return text.replace(TAKEAWAY_PREFIX_PATTERN, '').trim();
}

/**
 * 将原始标量值安全转换为字符串，避免对象默认序列化为 `[object Object]`
 */
export function toPrimitiveText(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'number' || typeof raw === 'boolean') {
    return String(raw);
  }
  return '';
}

/**
 * 裁剪并清洗控制字符，防止异常超长文本撑爆版面
 */
export function clipText(raw: unknown, maxLen: number): string {
  const str = Array.from(toPrimitiveText(raw))
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 || code === 9 || code === 10 || code === 13;
    })
    .join('')
    .trim();
  if (str.length <= maxLen) return str;
  return `${str.slice(0, Math.max(1, maxLen - 1))}…`;
}

/**
 * 兼容解析带千分位或百分号的数值单元格
 */
export function parseNumericMetric(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : 0;
  }
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/[,，%\s]/g, '').trim();
    if (!cleaned) return 0;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

/**
 * 从增减描述文本推断 KPI 趋势方向
 */
export function inferKpiTrend(text: string): 'up' | 'down' | 'neutral' {
  if (/^[+＋]|超额|增长|提升|上升|高于/.test(text)) return 'up';
  if (/^[-－−]|缺口|下降|下滑|低于|减少/.test(text)) return 'down';
  return 'neutral';
}

/**
 * 将字符串数组字段（兼容对象数组取文本）安全转为裁剪后的要点列表
 */
export function extractTextList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (typeof item === 'string' || typeof item === 'number') {
        return String(item);
      }
      if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        return toPrimitiveText(
          obj.text ??
            obj.detail ??
            obj.description ??
            obj.title ??
            obj.content ??
            '',
        );
      }
      return '';
    })
    .filter(Boolean);
}
