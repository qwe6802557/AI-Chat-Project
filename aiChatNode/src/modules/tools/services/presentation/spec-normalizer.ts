import { BadRequestException } from '@nestjs/common';
import type {
  BrandLogoTone,
  PresentationBrandKit,
  PresentationDensity,
  PresentationPatchInput,
  PresentationSlideSpec,
  PresentationSpec,
  PresentationThemeId,
  PresentationVisualMode,
  SlideArchitectureLayer,
  SlideArchitectureModule,
  SlideArchitecturePillar,
  SlideArchitectureSpec,
  SlideBentoItem,
  SlideChartType,
  SlideFunnelSpec,
  SlideFunnelStage,
  SlideLayoutType,
  SlideQuadrantCell,
  SlideQuadrantItem,
  SlideQuadrantSpec,
  SlideVisualAsset,
} from '../../types/presentation.types';
import {
  normalizeHexColor,
  PRESENTATION_THEMES,
} from '../presentation-themes';
import { DATA_VISUAL_BANNED_LAYOUTS } from './visual-prompt.builder';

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

/**
 * 统计整套演示文稿中包含的高阶矢量信息图页数
 */
export function countInfographicSlides(
  slides?: ReadonlyArray<Pick<PresentationSlideSpec, 'layout'>> | null,
): number {
  if (!Array.isArray(slides)) return 0;
  return slides.filter((s) => INFOGRAPHIC_LAYOUTS.has(s.layout)).length;
}

const VALID_CHART_TYPES = new Set<SlideChartType>([
  'bar',
  'bar_horizontal',
  'line',
  'pie',
]);

const VALID_KPI_TRENDS = new Set(['up', 'down', 'neutral']);
const VALID_DENSITIES = new Set<PresentationDensity>(['executive', 'detailed']);
const VALID_VISUAL_MODES = new Set<PresentationVisualMode>([
  'none',
  'editorial',
  'showcase',
]);
const VALID_VISUAL_PROVIDERS = new Set(['zhipu', 'siliconflow', 'upload']);
const VALID_VISUAL_ASPECTS = new Set(['16:9', '3:4', '1:1']);
const VALID_LOGO_TONES = new Set<BrandLogoTone>(['dark', 'light', 'balanced']);

function normalizeBrandKit(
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

const TAKEAWAY_PREFIX_PATTERN = /^(?:(?:核心结论|核心行动建议|关键结论)\s*[:：]\s*)+/;

/**
 * 去除模型在 takeaway 字段中自带的重复前缀，避免与模板固定标签叠加
 */
export function stripTakeawayPrefix(text: string): string {
  return text.replace(TAKEAWAY_PREFIX_PATTERN, '').trim();
}

/**
 * 裁剪并清洗控制字符，防止异常超长文本撑爆版面
 */
export function clipText(raw: unknown, maxLen: number): string {
  const str = String(raw ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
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
 * 仅在存在清晰正数量级时解析漏斗数值（支持 万 / 亿 / K / M），严禁凭空捏造
 */
function parseFunnelMagnitude(raw: unknown): number | undefined {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? raw : undefined;
  }
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.replace(/[,，\s]/g, '').trim();
  const match = trimmed.match(/^([0-9]+(?:\.[0-9]+)?)(万|亿|[kKmMbB])?(?:[^0-9.-].*)?$/);
  if (!match) return undefined;
  const base = Number(match[1]);
  if (!Number.isFinite(base) || base <= 0) return undefined;
  const unit = (match[2] || '').toLowerCase();
  const multiplier =
    unit === '亿'
      ? 1e8
      : unit === '万'
        ? 1e4
        : unit === 'b'
          ? 1e9
          : unit === 'm'
            ? 1e6
            : unit === 'k'
              ? 1e3
              : 1;
  return base * multiplier;
}

/**
 * 规范化转化漏斗结构（funnel_flow 专用，兼容 stages / funnelStages 等常见别名）
 */
function normalizeFunnelSpec(
  raw: Partial<PresentationSlideSpec>,
  rawRec: Record<string, unknown>,
  layout: SlideLayoutType,
): SlideFunnelSpec | undefined {
  const funnelObj =
    raw.funnel && typeof raw.funnel === 'object'
      ? (raw.funnel as unknown as Record<string, unknown>)
      : null;
  const rawStages = Array.isArray(funnelObj?.stages)
    ? funnelObj.stages
    : Array.isArray(rawRec.funnelStages)
      ? rawRec.funnelStages
      : layout === 'funnel_flow' && Array.isArray(rawRec.stages)
        ? rawRec.stages
        : null;

  if (!rawStages || rawStages.length < 2) return undefined;

  const stages: SlideFunnelStage[] = rawStages
    .slice(0, 6)
    .map((item, idx) => {
      if (typeof item === 'string') {
        return { label: clipText(item, 32) };
      }
      const s = (item ?? {}) as Record<string, unknown>;
      const label = clipText(
        s.label ?? s.stage ?? s.name ?? s.title ?? `阶段 ${idx + 1}`,
        32,
      );
      const value =
        s.value !== undefined && s.value !== null && String(s.value).trim() !== ''
          ? clipText(s.value, 24)
          : s.count !== undefined && s.count !== null && String(s.count).trim() !== ''
            ? clipText(s.count, 24)
            : undefined;
      const numericValue =
        parseFunnelMagnitude(s.numericValue) ??
        (typeof s.count === 'number' ? parseFunnelMagnitude(s.count) : undefined) ??
        parseFunnelMagnitude(value);
      const rawRate = s.conversionRate ?? s.rate ?? s.conversion;
      const conversionRate =
        rawRate !== undefined && rawRate !== null && String(rawRate).trim() !== ''
          ? clipText(rawRate, 18)
          : undefined;
      const rawNote = s.note ?? s.detail ?? s.description;
      const note = rawNote ? clipText(rawNote, 68) : undefined;
      return {
        label,
        ...(value ? { value } : {}),
        ...(numericValue !== undefined ? { numericValue } : {}),
        ...(conversionRate ? { conversionRate } : {}),
        ...(note ? { note } : {}),
      };
    })
    .filter((s) => Boolean(s.label));

  if (stages.length < 2) return undefined;

  const summaryLabel = funnelObj?.summaryLabel
    ? clipText(funnelObj.summaryLabel, 24)
    : undefined;
  const summaryValue = funnelObj?.summaryValue
    ? clipText(funnelObj.summaryValue, 24)
    : undefined;

  return {
    stages,
    ...(summaryLabel ? { summaryLabel } : {}),
    ...(summaryValue ? { summaryValue } : {}),
  };
}

/**
 * 规范化分层架构结构（layered_architecture 专用，支持 3~5 层 + 0~2 条横切治理柱）
 */
function normalizeArchitectureSpec(
  raw: Partial<PresentationSlideSpec>,
  rawRec: Record<string, unknown>,
  layout: SlideLayoutType,
): SlideArchitectureSpec | undefined {
  const archObj =
    raw.architecture && typeof raw.architecture === 'object'
      ? (raw.architecture as unknown as Record<string, unknown>)
      : null;
  const rawLayers = Array.isArray(archObj?.layers)
    ? archObj.layers
    : Array.isArray(archObj?.tiers)
      ? archObj.tiers
      : layout === 'layered_architecture' && Array.isArray(rawRec.layers)
        ? rawRec.layers
        : layout === 'layered_architecture' && Array.isArray(rawRec.tiers)
          ? rawRec.tiers
          : null;

  if (!rawLayers || rawLayers.length < 2) return undefined;

  let highlightedUsed = false;
  const layers: SlideArchitectureLayer[] = rawLayers
    .slice(0, 5)
    .map((item, idx) => {
      const l = (item ?? {}) as Record<string, unknown>;
      const name = clipText(
        l.name ?? l.title ?? l.layer ?? `架构层 L${idx + 1}`,
        28,
      );
      const subtitle = l.subtitle ?? l.description ?? l.desc;
      const rawMods = Array.isArray(l.modules)
        ? l.modules
        : Array.isArray(l.components)
          ? l.components
          : Array.isArray(l.items)
            ? l.items
            : [];
      const modules: SlideArchitectureModule[] = rawMods
        .slice(0, 5)
        .map((mod, mIdx) => {
          if (typeof mod === 'string' || typeof mod === 'number') {
            return { name: clipText(mod, 24) };
          }
          const m = (mod ?? {}) as Record<string, unknown>;
          const mDetail = m.detail ?? m.description ?? m.desc;
          const mTag = m.tag ?? m.badge;
          return {
            name: clipText(m.name ?? m.title ?? m.label ?? `模块 ${mIdx + 1}`, 24),
            ...(mDetail ? { detail: clipText(mDetail, 48) } : {}),
            ...(mTag ? { tag: clipText(mTag, 14) } : {}),
          };
        })
        .filter((m) => Boolean(m.name));

      const isHighlight = Boolean(l.highlight) && !highlightedUsed;
      if (isHighlight) highlightedUsed = true;

      return {
        name,
        ...(subtitle ? { subtitle: clipText(subtitle, 44) } : {}),
        modules: modules.length > 0 ? modules : [{ name }],
        ...(isHighlight ? { highlight: true } : {}),
      };
    })
    .filter((l) => Boolean(l.name));

  if (layers.length < 2) return undefined;

  const rawPillars = archObj?.crossCuttingPillars ?? archObj?.pillars ?? rawRec.crossCuttingPillars;
  let crossCuttingPillars: SlideArchitecturePillar[] | undefined;
  if (Array.isArray(rawPillars)) {
    const parsedPillars: SlideArchitecturePillar[] = rawPillars
      .slice(0, 2)
      .map((p, idx) => {
        if (typeof p === 'string') {
          return { title: clipText(p, 24) };
        }
        const pObj = (p ?? {}) as Record<string, unknown>;
        const rawItems = pObj.items ?? pObj.points ?? pObj.capabilities;
        const items = Array.isArray(rawItems)
          ? extractTextList(rawItems)
              .map((t) => clipText(t, 24))
              .filter(Boolean)
              .slice(0, 4)
          : [];
        return {
          title: clipText(pObj.title ?? pObj.name ?? `横切能力 ${idx + 1}`, 24),
          ...(items.length > 0 ? { items } : {}),
        };
      })
      .filter((p) => Boolean(p.title));
    if (parsedPillars.length > 0) {
      crossCuttingPillars = parsedPillars;
    }
  }

  return {
    layers,
    ...(crossCuttingPillars ? { crossCuttingPillars } : {}),
  };
}

/**
 * 规范化四象限战略矩阵（quadrant_matrix 专用，兼容四键对象与四元素数组别名）
 */
function normalizeQuadrantSpec(
  raw: Partial<PresentationSlideSpec>,
  rawRec: Record<string, unknown>,
): SlideQuadrantSpec | undefined {
  const qObj =
    raw.quadrant && typeof raw.quadrant === 'object'
      ? (raw.quadrant as unknown as Record<string, unknown>)
      : rawRec.matrix && typeof rawRec.matrix === 'object'
        ? (rawRec.matrix as Record<string, unknown>)
        : null;
  if (!qObj) return undefined;

  const arrFallback = Array.isArray(qObj.quadrants) ? qObj.quadrants : null;
  const rawTL = qObj.topLeft ?? qObj.q1 ?? arrFallback?.[0];
  const rawTR = qObj.topRight ?? qObj.q2 ?? arrFallback?.[1];
  const rawBL = qObj.bottomLeft ?? qObj.q3 ?? arrFallback?.[2];
  const rawBR = qObj.bottomRight ?? qObj.q4 ?? arrFallback?.[3];
  if (!rawTL && !rawTR && !rawBL && !rawBR) return undefined;

  let highlightedUsed = false;
  const normalizeCell = (
    cellRaw: unknown,
    fallbackTitle: string,
  ): SlideQuadrantCell => {
    const c = (cellRaw ?? {}) as Record<string, unknown>;
    const rawItems = Array.isArray(c.items)
      ? c.items
      : Array.isArray(c.points)
        ? c.points
        : Array.isArray(c.entries)
          ? c.entries
          : [];
    const items: SlideQuadrantItem[] = rawItems
      .slice(0, 4)
      .map((entry, idx) => {
        if (typeof entry === 'string' || typeof entry === 'number') {
          return { title: clipText(entry, 36) };
        }
        const e = (entry ?? {}) as Record<string, unknown>;
        const detail = e.detail ?? e.description ?? e.desc ?? e.note;
        const tag = e.tag ?? e.badge ?? e.metric;
        return {
          title: clipText(e.title ?? e.name ?? e.label ?? `事项 ${idx + 1}`, 32),
          ...(detail ? { detail: clipText(detail, 56) } : {}),
          ...(tag ? { tag: clipText(tag, 14) } : {}),
        };
      })
      .filter((e) => Boolean(e.title));

    const badge = c.badge ?? c.tag ?? c.subtitle;
    const isHighlight = Boolean(c.highlight) && !highlightedUsed;
    if (isHighlight) highlightedUsed = true;

    return {
      title: clipText(c.title ?? c.heading ?? c.name ?? fallbackTitle, 24),
      ...(badge ? { badge: clipText(badge, 18) } : {}),
      ...(isHighlight ? { highlight: true } : {}),
      items,
    };
  };

  return {
    xAxisLabel: clipText(qObj.xAxisLabel ?? qObj.xAxis ?? '战略维度 X', 24),
    yAxisLabel: clipText(qObj.yAxisLabel ?? qObj.yAxis ?? '价值维度 Y', 24),
    ...(qObj.xLowLabel ? { xLowLabel: clipText(qObj.xLowLabel, 14) } : {}),
    ...(qObj.xHighLabel ? { xHighLabel: clipText(qObj.xHighLabel, 14) } : {}),
    ...(qObj.yLowLabel ? { yLowLabel: clipText(qObj.yLowLabel, 14) } : {}),
    ...(qObj.yHighLabel ? { yHighLabel: clipText(qObj.yHighLabel, 14) } : {}),
    topLeft: normalizeCell(rawTL, '重点培育区'),
    topRight: normalizeCell(rawTR, '核心领跑区'),
    bottomLeft: normalizeCell(rawBL, '审慎观察区'),
    bottomRight: normalizeCell(rawBR, '稳健基石区'),
  };
}

/**
 * 从增减描述文本推断 KPI 趋势方向
 */
function inferKpiTrend(text: string): 'up' | 'down' | 'neutral' {
  if (/^[+＋]|超额|增长|提升|上升|高于/.test(text)) return 'up';
  if (/^[-－−]|缺口|下降|下滑|低于|减少/.test(text)) return 'down';
  return 'neutral';
}

/**
 * 将字符串数组字段（兼容对象数组取文本）安全转为裁剪后的要点列表
 */
function extractTextList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (typeof item === 'string' || typeof item === 'number') {
        return String(item);
      }
      if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        return String(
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

/**
 * 规范化单页 Slide DSL，兼容大模型常见字段别名与新增版式字段
 */
export function normalizeSlide(
  raw: Partial<PresentationSlideSpec>,
): PresentationSlideSpec {
  const rawRec = raw as Record<string, unknown>;
  const layout: SlideLayoutType = VALID_LAYOUTS.has(
    raw.layout as SlideLayoutType,
  )
    ? (raw.layout as SlideLayoutType)
    : 'summary';
  const titleMaxLen = layout === 'quote_spotlight' ? 120 : 64;
  const title = clipText(raw.title || '数据洞察', titleMaxLen);

  const cleanedTakeaway = raw.takeaway
    ? stripTakeawayPrefix(clipText(raw.takeaway, 160))
    : '';
  const rawAuthor = raw.quoteAuthor ?? rawRec.author ?? rawRec.attribution;
  const rawNotes = raw.speakerNotes ?? rawRec.notes;
  const allowVisual = !DATA_VISUAL_BANNED_LAYOUTS.has(layout);
  const rawVisualPrompt = allowVisual
    ? (raw.visualPrompt ?? rawRec.imagePrompt)
    : undefined;
  const rawVisualCaption = allowVisual
    ? (raw.visualCaption ?? rawRec.caption)
    : undefined;

  let visualAsset: SlideVisualAsset | undefined;
  if (allowVisual && raw.visualAsset && typeof raw.visualAsset === 'object') {
    const asset = raw.visualAsset as unknown as Record<string, unknown>;
    const assetPath =
      typeof asset.assetPath === 'string' ? asset.assetPath.trim() : '';
    const provider =
      typeof asset.provider === 'string' &&
      VALID_VISUAL_PROVIDERS.has(asset.provider)
        ? (asset.provider as SlideVisualAsset['provider'])
        : null;
    const aspectRatio =
      typeof asset.aspectRatio === 'string' &&
      VALID_VISUAL_ASPECTS.has(asset.aspectRatio)
        ? (asset.aspectRatio as SlideVisualAsset['aspectRatio'])
        : null;
    const promptHash =
      typeof asset.promptHash === 'string' ? asset.promptHash.trim() : '';
    if (assetPath && provider && aspectRatio && promptHash) {
      visualAsset = {
        assetPath,
        provider,
        modelId: clipText(asset.modelId || '', 64),
        aspectRatio,
        width: Math.max(1, Math.round(parseNumericMetric(asset.width) || 960)),
        height: Math.max(
          1,
          Math.round(parseNumericMetric(asset.height) || 1280),
        ),
        promptHash: clipText(promptHash, 32),
      };
    }
  }

  const normalized: PresentationSlideSpec = {
    layout,
    title,
    ...(raw.kicker ? { kicker: clipText(raw.kicker, 32) } : {}),
    ...(raw.subtitle ? { subtitle: clipText(raw.subtitle, 120) } : {}),
    ...(cleanedTakeaway ? { takeaway: cleanedTakeaway } : {}),
    ...(raw.sourceNote ? { sourceNote: clipText(raw.sourceNote, 80) } : {}),
    ...(rawAuthor ? { quoteAuthor: clipText(rawAuthor, 64) } : {}),
    ...(rawNotes ? { speakerNotes: clipText(rawNotes, 420) } : {}),
    ...(rawVisualPrompt ? { visualPrompt: clipText(rawVisualPrompt, 280) } : {}),
    ...(rawVisualCaption
      ? { visualCaption: clipText(rawVisualCaption, 80) }
      : {}),
    ...(visualAsset ? { visualAsset } : {}),
  };

  const rawBullets = raw.bullets ?? rawRec.points ?? rawRec.items;
  if (Array.isArray(rawBullets)) {
    normalized.bullets = extractTextList(rawBullets)
      .map((b) => clipText(b, 140))
      .filter(Boolean)
      .slice(0, 6);
  }

  if (Array.isArray(raw.kpis)) {
    normalized.kpis = raw.kpis.slice(0, 4).map((item) => {
      const k = item as unknown as Record<string, unknown>;
      const rawValue = clipText(k.value ?? '-', 24);
      const unit = typeof k.unit === 'string' ? k.unit.trim() : '';
      const formattedValue =
        unit && !rawValue.includes(unit)
          ? clipText(
              unit === '%' ? `${rawValue}%` : `${rawValue} ${unit}`,
              24,
            )
          : rawValue;

      const rawTrend = typeof k.trend === 'string' ? k.trend.trim() : '';
      const explicitDelta =
        typeof k.delta === 'string' && k.delta.trim() ? k.delta.trim() : '';
      let delta = explicitDelta;
      let trend: 'up' | 'down' | 'neutral' | undefined;
      if (VALID_KPI_TRENDS.has(rawTrend)) {
        trend = rawTrend as 'up' | 'down' | 'neutral';
      } else if (rawTrend) {
        if (!delta) delta = rawTrend;
        trend = inferKpiTrend(rawTrend);
      }

      const rawHint = k.hint ?? k.note ?? k.subtext;
      const hint = rawHint ? clipText(rawHint, 56) : '';

      let progress: number | undefined;
      if (
        k.progress !== undefined &&
        k.progress !== null &&
        String(k.progress).trim() !== ''
      ) {
        const parsed = parseNumericMetric(k.progress);
        progress = Math.max(0, Math.min(100, Math.round(parsed)));
      }

      return {
        label: clipText(k.label || '指标', 28),
        value: formattedValue,
        ...(delta ? { delta: clipText(delta, 24) } : {}),
        ...(trend ? { trend } : {}),
        ...(hint ? { hint } : {}),
        ...(progress !== undefined ? { progress } : {}),
      };
    });
  }

  if (raw.chart && typeof raw.chart === 'object') {
    const chartRec = raw.chart as unknown as Record<string, unknown>;
    const rawCategories =
      chartRec.categories ?? chartRec.xLabels ?? chartRec.labels;
    const rawSeries = chartRec.series;
    if (Array.isArray(rawCategories) && Array.isArray(rawSeries)) {
      const categories = rawCategories
        .slice(0, 10)
        .map((c) => clipText(c, 22));
      const series = rawSeries.slice(0, 3).map((item) => {
        const s = (item ?? {}) as Record<string, unknown>;
        const rawValues = Array.isArray(s.values)
          ? s.values
          : Array.isArray(s.data)
            ? s.data
            : [];
        return {
          name: clipText(s.name || s.label || '系列', 24),
          values: categories.map((_, idx) => parseNumericMetric(rawValues[idx])),
        };
      });
      const candidateChartType = String(
        chartRec.chartType ?? chartRec.type ?? 'bar',
      ) as SlideChartType;

      let targetLine: { value: number; label?: string } | undefined;
      const rawTarget = chartRec.targetLine;
      if (typeof rawTarget === 'number' && Number.isFinite(rawTarget)) {
        targetLine = { value: rawTarget };
      } else if (rawTarget && typeof rawTarget === 'object') {
        const tObj = rawTarget as Record<string, unknown>;
        const rawVal = tObj.value ?? tObj.target ?? tObj.threshold;
        if (rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== '') {
          const parsedVal = parseNumericMetric(rawVal);
          const tLabel = tObj.label ? clipText(tObj.label, 24) : undefined;
          targetLine = {
            value: parsedVal,
            ...(tLabel ? { label: tLabel } : {}),
          };
        }
      }

      if (categories.length > 0 && series.length > 0) {
        normalized.chart = {
          chartType: VALID_CHART_TYPES.has(candidateChartType)
            ? candidateChartType
            : 'bar',
          title: chartRec.title ? clipText(chartRec.title, 40) : undefined,
          unit: chartRec.unit ? clipText(chartRec.unit, 16) : undefined,
          categories,
          series,
          ...(targetLine ? { targetLine } : {}),
        };
      }
    }
  }

  if (raw.table && typeof raw.table === 'object') {
    const tableRec = raw.table as unknown as Record<string, unknown>;
    const rawHeaders = Array.isArray(tableRec.headers)
      ? tableRec.headers
      : Array.isArray(tableRec.columns)
        ? tableRec.columns
        : null;
    const rawRows = Array.isArray(tableRec.rows) ? tableRec.rows : null;
    if (rawHeaders && rawRows) {
      const headers = rawHeaders.slice(0, 8).map((h) => clipText(h, 24));
      const rows = rawRows.slice(0, 10).map((row) => {
        if (Array.isArray(row)) {
          return headers.map((_, idx) => clipText(row[idx] ?? '', 36));
        }
        if (row && typeof row === 'object') {
          const rowObj = row as Record<string, unknown>;
          return headers.map((h) => clipText(rowObj[h] ?? '', 36));
        }
        return headers.map(() => '');
      });
      if (headers.length > 0) {
        normalized.table = {
          headers,
          rows,
          ...(typeof tableRec.highlightColumn === 'number'
            ? { highlightColumn: tableRec.highlightColumn }
            : {}),
        };
      }
    }
  }

  if (Array.isArray(raw.columns) && raw.columns.length >= 2) {
    const normalizeCol = (item: unknown, fallbackHeading: string) => {
      const col = (item ?? {}) as Record<string, unknown>;
      const rawPoints = col.points ?? col.bullets ?? col.items ?? [];
      const accentTag = col.accentTag ?? col.tag;
      return {
        heading: clipText(col.heading || col.title || fallbackHeading, 32),
        points: extractTextList(rawPoints)
          .map((p) => clipText(p, 110))
          .filter(Boolean)
          .slice(0, 5),
        ...(accentTag ? { accentTag: clipText(accentTag, 20) } : {}),
      };
    };
    normalized.columns = [
      normalizeCol(raw.columns[0], '维度 A'),
      normalizeCol(raw.columns[1], '维度 B'),
    ];
  }

  if (Array.isArray(raw.steps)) {
    normalized.steps = raw.steps.slice(0, 5).map((item, idx) => {
      const st = (item ?? {}) as unknown as Record<string, unknown>;
      const phase =
        st.phase ?? st.period ?? st.stage ?? st.time ?? `STAGE 0${idx + 1}`;
      const stepTitle = st.title ?? st.heading ?? `阶段 ${idx + 1}`;
      const detail =
        st.detail ?? st.description ?? st.desc ?? st.content ?? '';
      return {
        phase: clipText(phase, 20),
        title: clipText(stepTitle, 30),
        detail: clipText(detail, 120),
      };
    });
  }

  const rawBento = raw.bentoItems ?? rawRec.cards ?? rawRec.gridItems;
  if (Array.isArray(rawBento)) {
    const bentoItems: SlideBentoItem[] = rawBento
      .slice(0, 5)
      .map((item, idx) => {
        const b = (item ?? {}) as Record<string, unknown>;
        const metricVal = b.metric ?? b.value;
        const tagVal = b.tag ?? b.accentTag ?? b.label;
        const detailVal = b.detail ?? b.description ?? b.desc ?? b.text ?? '';
        return {
          title: clipText(b.title ?? b.heading ?? `洞察模块 ${idx + 1}`, 32),
          ...(metricVal ? { metric: clipText(metricVal, 24) } : {}),
          detail: clipText(detailVal, 110),
          ...(tagVal ? { tag: clipText(tagVal, 18) } : {}),
          ...(Boolean(b.highlight) ? { highlight: true } : {}),
        };
      })
      .filter((b) => b.title || b.detail);
    if (bentoItems.length > 0) {
      normalized.bentoItems = bentoItems;
    }
  }

  // 兼容模型在 bento_grid 版式未传 bentoItems 但传了 kpis/bullets 时的兜底合成
  if (
    layout === 'bento_grid' &&
    (!normalized.bentoItems || normalized.bentoItems.length === 0)
  ) {
    if (normalized.kpis?.length) {
      normalized.bentoItems = normalized.kpis.slice(0, 4).map((k, idx) => ({
        title: k.label,
        metric: k.value,
        detail: k.hint || k.delta || '核心经营指标',
        ...(k.delta ? { tag: k.delta } : {}),
        ...(idx === 0 ? { highlight: true } : {}),
      }));
    } else if (normalized.bullets?.length) {
      normalized.bentoItems = normalized.bullets.slice(0, 5).map((b, idx) => ({
        title: `核心视角 0${idx + 1}`,
        detail: b,
        ...(idx === 0 ? { highlight: true } : {}),
      }));
    }
  }

  const normalizedFunnel = normalizeFunnelSpec(raw, rawRec, layout);
  if (normalizedFunnel) {
    normalized.funnel = normalizedFunnel;
  }

  const normalizedArch = normalizeArchitectureSpec(raw, rawRec, layout);
  if (normalizedArch) {
    normalized.architecture = normalizedArch;
  }

  const normalizedQuadrant = normalizeQuadrantSpec(raw, rawRec);
  if (normalizedQuadrant) {
    normalized.quadrant = normalizedQuadrant;
  }

  // 兼容模型在 summary 版式误将要点写入 steps 的情况，避免正文列表留空
  if (
    layout === 'summary' &&
    (!normalized.bullets || normalized.bullets.length === 0) &&
    normalized.steps?.length
  ) {
    normalized.bullets = normalized.steps
      .map((st) =>
        clipText(st.detail ? `${st.title}：${st.detail}` : st.title, 140),
      )
      .filter(Boolean)
      .slice(0, 6);
  }

  return normalized;
}

/**
 * 校验并规范化大模型输出的完整 PresentationSpec
 */
export function normalizeAndValidateSpec(
  raw: Partial<PresentationSpec>,
): PresentationSpec {
  const title = clipText(raw?.title || '', 80);
  if (!title) {
    throw new BadRequestException('PPT 标题 (title) 不能为空');
  }

  if (!Array.isArray(raw?.slides) || raw.slides.length === 0) {
    throw new BadRequestException('PPT 页面数组 (slides) 至少需要包含 1 页');
  }

  const themeId: PresentationThemeId =
    raw.theme && raw.theme in PRESENTATION_THEMES
      ? raw.theme
      : 'editorial_cobalt';

  const customAccentHex = normalizeHexColor(raw.customAccentHex);
  const density: PresentationDensity | undefined =
    raw.density && VALID_DENSITIES.has(raw.density) ? raw.density : undefined;
  const visualMode: PresentationVisualMode | undefined =
    raw.visualMode && VALID_VISUAL_MODES.has(raw.visualMode)
      ? raw.visualMode
      : undefined;
  const brandKit = normalizeBrandKit(raw.brandKit);

  return {
    title,
    ...(raw.subtitle ? { subtitle: clipText(raw.subtitle, 120) } : {}),
    author: clipText(raw.author || 'ERJ Chat 智能体', 40),
    dateLabel: clipText(
      raw.dateLabel || new Date().toISOString().slice(0, 10),
      24,
    ),
    theme: themeId,
    ...(customAccentHex ? { customAccentHex } : {}),
    ...(density ? { density } : {}),
    ...(visualMode ? { visualMode } : {}),
    ...(brandKit ? { brandKit } : {}),
    slides: raw.slides.slice(0, 20).map((s) => normalizeSlide(s)),
  };
}

/**
 * 判断单页是否包含图表、表格、KPI、时间轴或信息图等只读结构化视觉数据
 */
export function hasStructuredSlideContent(slide: PresentationSlideSpec): boolean {
  return Boolean(
    slide.kpis?.length ||
      slide.chart ||
      slide.table ||
      slide.columns ||
      slide.steps?.length ||
      slide.bentoItems?.length ||
      slide.funnel ||
      slide.architecture ||
      slide.quadrant,
  );
}

/** 单页无损文案微调输入结构 */
export interface SlideTextEditItem {
  sourceIndex: number;
  kicker?: string;
  title: string;
  subtitle?: string;
  bullets?: string[];
  takeaway?: string;
  sourceNote?: string;
  quoteAuthor?: string;
  visualCaption?: string;
  speakerNotes?: string;
}

/**
 * 0 积分多页在线微调无损合并：按 sourceIndex 克隆原页结构（完整保留图表/表格/信息图/配图资产），仅覆写白名单文字层与页面顺序
 */
export function mergeEditedPresentationSpec(
  baseSpec: PresentationSpec,
  input: {
    title?: string;
    subtitle?: string;
    slides: SlideTextEditItem[];
  },
): PresentationSpec {
  if (!Array.isArray(input.slides) || input.slides.length === 0) {
    throw new BadRequestException('演示文稿至少需要保留 1 页');
  }
  if (input.slides.length > 20) {
    throw new BadRequestException('演示文稿最多支持 20 页');
  }

  const nextSlides: PresentationSlideSpec[] = input.slides.map((item) => {
    const idx = item.sourceIndex;
    if (!Number.isInteger(idx) || idx < 0 || idx >= baseSpec.slides.length) {
      throw new BadRequestException(
        `无效的源页码 sourceIndex=${String(idx)}（当前共 ${baseSpec.slides.length} 页）`,
      );
    }

    const baseSlide = baseSpec.slides[idx]!;
    const merged: PresentationSlideSpec = {
      ...baseSlide,
      title: item.title.trim() || baseSlide.title,
    };

    const applyOptionalText = (
      field:
        | 'kicker'
        | 'subtitle'
        | 'takeaway'
        | 'sourceNote'
        | 'quoteAuthor'
        | 'visualCaption'
        | 'speakerNotes',
      value: string | undefined,
    ) => {
      if (value === undefined) return;
      const trimmed = value.trim();
      if (trimmed) {
        merged[field] = trimmed;
      } else {
        delete merged[field];
      }
    };

    applyOptionalText('kicker', item.kicker);
    applyOptionalText('subtitle', item.subtitle);
    applyOptionalText('takeaway', item.takeaway);
    applyOptionalText('sourceNote', item.sourceNote);
    applyOptionalText('quoteAuthor', item.quoteAuthor);
    applyOptionalText('visualCaption', item.visualCaption);
    applyOptionalText('speakerNotes', item.speakerNotes);

    if (item.bullets !== undefined) {
      const cleanedBullets = item.bullets
        .map((b) => String(b ?? '').trim())
        .filter(Boolean)
        .slice(0, 6);
      if (cleanedBullets.length > 0) {
        merged.bullets = cleanedBullets;
      } else {
        delete merged.bullets;
      }
    }

    return merged;
  });

  const nextTitle =
    input.title !== undefined && input.title.trim()
      ? input.title.trim()
      : baseSpec.title;
  const nextSubtitle =
    input.subtitle !== undefined
      ? input.subtitle.trim() || undefined
      : baseSpec.subtitle;

  return normalizeAndValidateSpec({
    ...baseSpec,
    title: nextTitle,
    subtitle: nextSubtitle,
    slides: nextSlides,
  });
}

/**
 * 对已有 PresentationSpec 应用局部修改（改主题、改品牌主色、替换/删除/追加单页）
 */
export function applyPresentationPatch(
  baseSpec: PresentationSpec,
  patch: PresentationPatchInput,
): PresentationSpec {
  let nextSlides = baseSpec.slides.map((s) => ({ ...s }));

  if (patch.removeSlideIndices?.length) {
    const removeSet = new Set(patch.removeSlideIndices);
    nextSlides = nextSlides.filter((_, idx) => !removeSet.has(idx));
  }

  if (patch.replaceSlides?.length) {
    for (const item of patch.replaceSlides) {
      if (item.slideIndex >= 0 && item.slideIndex < nextSlides.length) {
        const prev = nextSlides[item.slideIndex];
        const nextSlide = normalizeSlide(item.slide);
        // 若替换页的版式与视觉提示词未变，保留原有落盘配图引用以供零成本复用
        if (
          !nextSlide.visualAsset &&
          prev?.visualAsset &&
          prev.layout === nextSlide.layout &&
          (prev.visualPrompt || '') === (nextSlide.visualPrompt || '')
        ) {
          nextSlide.visualAsset = prev.visualAsset;
        }
        nextSlides[item.slideIndex] = nextSlide;
      }
    }
  }

  if (patch.appendSlides?.length) {
    for (const extra of patch.appendSlides) {
      nextSlides.push(normalizeSlide(extra));
    }
  }

  let nextCustomAccent = baseSpec.customAccentHex;
  if (patch.updateCustomAccentHex === null || patch.updateCustomAccentHex === '') {
    nextCustomAccent = undefined;
  } else if (typeof patch.updateCustomAccentHex === 'string') {
    nextCustomAccent =
      normalizeHexColor(patch.updateCustomAccentHex) ?? baseSpec.customAccentHex;
  }

  let nextBrandKit = baseSpec.brandKit;
  if (patch.updateBrandKit === null) {
    nextBrandKit = undefined;
  } else if (patch.updateBrandKit !== undefined) {
    nextBrandKit = normalizeBrandKit(patch.updateBrandKit);
  }

  return normalizeAndValidateSpec({
    ...baseSpec,
    title: patch.updateTitle ?? baseSpec.title,
    subtitle: patch.updateSubtitle ?? baseSpec.subtitle,
    theme: patch.updateTheme ?? baseSpec.theme,
    customAccentHex: nextCustomAccent,
    visualMode: patch.updateVisualMode ?? baseSpec.visualMode,
    brandKit: nextBrandKit,
    slides: nextSlides,
  });
}
