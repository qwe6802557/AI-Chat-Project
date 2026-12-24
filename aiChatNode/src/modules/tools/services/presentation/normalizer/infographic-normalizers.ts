import type {
  PresentationSlideSpec,
  SlideArchitectureLayer,
  SlideArchitectureModule,
  SlideArchitecturePillar,
  SlideArchitectureSpec,
  SlideFunnelSpec,
  SlideFunnelStage,
  SlideLayoutType,
  SlideQuadrantCell,
  SlideQuadrantItem,
  SlideQuadrantSpec,
} from '../../../types/presentation.types';
import {
  clipText,
  extractTextList,
  toPrimitiveText,
} from './constants-and-primitives';

/**
 * 仅在存在清晰正数量级时解析漏斗数值（支持 万 / 亿 / K / M），严禁凭空捏造
 */
function parseFunnelMagnitude(raw: unknown): number | undefined {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? raw : undefined;
  }
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.replace(/[,，\s]/g, '').trim();
  const match = trimmed.match(
    /^([0-9]+(?:\.[0-9]+)?)(万|亿|[kKmMbB])?(?:[^0-9.-].*)?$/,
  );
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
export function normalizeFunnelSpec(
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
      const valueText = toPrimitiveText(s.value).trim();
      const countText = toPrimitiveText(s.count).trim();
      const value = valueText
        ? clipText(valueText, 24)
        : countText
          ? clipText(countText, 24)
          : undefined;
      const numericValue =
        parseFunnelMagnitude(s.numericValue) ??
        (typeof s.count === 'number'
          ? parseFunnelMagnitude(s.count)
          : undefined) ??
        parseFunnelMagnitude(value);
      const rawRate = s.conversionRate ?? s.rate ?? s.conversion;
      const rateText = toPrimitiveText(rawRate).trim();
      const conversionRate = rateText ? clipText(rateText, 18) : undefined;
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
export function normalizeArchitectureSpec(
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
            name: clipText(
              m.name ?? m.title ?? m.label ?? `模块 ${mIdx + 1}`,
              24,
            ),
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

  const rawPillars =
    archObj?.crossCuttingPillars ??
    archObj?.pillars ??
    rawRec.crossCuttingPillars;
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
export function normalizeQuadrantSpec(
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

  const arrFallback: unknown[] | null = Array.isArray(qObj.quadrants)
    ? (qObj.quadrants as unknown[])
    : null;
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
          title: clipText(
            e.title ?? e.name ?? e.label ?? `事项 ${idx + 1}`,
            32,
          ),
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
