import type {
  PresentationSlideSpec,
  SlideBentoItem,
  SlideChartType,
  SlideLayoutType,
  SlideVisualAsset,
} from '../../../types/presentation.types';
import { DATA_VISUAL_BANNED_LAYOUTS } from '../visual-prompt.builder';
import {
  clipText,
  extractTextList,
  inferKpiTrend,
  parseNumericMetric,
  stripTakeawayPrefix,
  toPrimitiveText,
  VALID_CHART_TYPES,
  VALID_KPI_TRENDS,
  VALID_LAYOUTS,
  VALID_VISUAL_ASPECTS,
  VALID_VISUAL_PROVIDERS,
} from './constants-and-primitives';
import {
  normalizeArchitectureSpec,
  normalizeFunnelSpec,
  normalizeQuadrantSpec,
} from './infographic-normalizers';

function normalizeVisualAsset(
  allowVisual: boolean,
  rawAsset: unknown,
): SlideVisualAsset | undefined {
  if (!allowVisual || !rawAsset || typeof rawAsset !== 'object') {
    return undefined;
  }
  const asset = rawAsset as Record<string, unknown>;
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

  if (!assetPath || !provider || !aspectRatio || !promptHash) {
    return undefined;
  }
  return {
    assetPath,
    provider,
    modelId: clipText(asset.modelId || '', 64),
    aspectRatio,
    width: Math.max(1, Math.round(parseNumericMetric(asset.width) || 960)),
    height: Math.max(1, Math.round(parseNumericMetric(asset.height) || 1280)),
    promptHash: clipText(promptHash, 32),
  };
}

function normalizeSlideKpis(rawKpis: unknown[]): PresentationSlideSpec['kpis'] {
  return rawKpis.slice(0, 4).map((item) => {
    const k = item as Record<string, unknown>;
    const rawValue = clipText(k.value ?? '-', 24);
    const unit = typeof k.unit === 'string' ? k.unit.trim() : '';
    const formattedValue =
      unit && !rawValue.includes(unit)
        ? clipText(unit === '%' ? `${rawValue}%` : `${rawValue} ${unit}`, 24)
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
    if (toPrimitiveText(k.progress).trim() !== '') {
      progress = Math.max(
        0,
        Math.min(100, Math.round(parseNumericMetric(k.progress))),
      );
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

function normalizeSlideChart(
  rawChart: unknown,
): PresentationSlideSpec['chart'] | undefined {
  if (!rawChart || typeof rawChart !== 'object') return undefined;
  const chartRec = rawChart as Record<string, unknown>;
  const rawCategories =
    chartRec.categories ?? chartRec.xLabels ?? chartRec.labels;
  const rawSeries = chartRec.series;
  if (!Array.isArray(rawCategories) || !Array.isArray(rawSeries)) {
    return undefined;
  }

  const categories = rawCategories.slice(0, 10).map((c) => clipText(c, 22));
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
  if (categories.length === 0 || series.length === 0) return undefined;

  const candidateChartType = (toPrimitiveText(
    chartRec.chartType ?? chartRec.type,
  ) || 'bar') as SlideChartType;

  let targetLine: { value: number; label?: string } | undefined;
  const rawTarget = chartRec.targetLine;
  if (typeof rawTarget === 'number' && Number.isFinite(rawTarget)) {
    targetLine = { value: rawTarget };
  } else if (rawTarget && typeof rawTarget === 'object') {
    const tObj = rawTarget as Record<string, unknown>;
    const rawVal = tObj.value ?? tObj.target ?? tObj.threshold;
    if (toPrimitiveText(rawVal).trim() !== '') {
      const tLabel = tObj.label ? clipText(tObj.label, 24) : undefined;
      targetLine = {
        value: parseNumericMetric(rawVal),
        ...(tLabel ? { label: tLabel } : {}),
      };
    }
  }

  return {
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

function normalizeSlideTable(
  rawTable: unknown,
): PresentationSlideSpec['table'] | undefined {
  if (!rawTable || typeof rawTable !== 'object') return undefined;
  const tableRec = rawTable as Record<string, unknown>;
  const rawHeaders = Array.isArray(tableRec.headers)
    ? tableRec.headers
    : Array.isArray(tableRec.columns)
      ? tableRec.columns
      : null;
  const rawRows = Array.isArray(tableRec.rows) ? tableRec.rows : null;
  if (!rawHeaders || !rawRows) return undefined;

  const headers = rawHeaders.slice(0, 8).map((h) => clipText(h, 24));
  if (headers.length === 0) return undefined;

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

  return {
    headers,
    rows,
    ...(typeof tableRec.highlightColumn === 'number'
      ? { highlightColumn: tableRec.highlightColumn }
      : {}),
  };
}

function normalizeSlideBentoItems(
  rawBento: unknown,
  layout: SlideLayoutType,
  normalized: PresentationSlideSpec,
): SlideBentoItem[] | undefined {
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
          ...(b.highlight ? { highlight: true } : {}),
        };
      })
      .filter((b) => b.title || b.detail);
    if (bentoItems.length > 0) return bentoItems;
  }

  // 兼容模型在 bento_grid 版式未传 bentoItems 但传了 kpis/bullets 时的兜底合成
  if (layout !== 'bento_grid') return undefined;
  if (normalized.kpis?.length) {
    return normalized.kpis.slice(0, 4).map((k, idx) => ({
      title: k.label,
      metric: k.value,
      detail: k.hint || k.delta || '核心经营指标',
      ...(k.delta ? { tag: k.delta } : {}),
      ...(idx === 0 ? { highlight: true } : {}),
    }));
  }
  if (normalized.bullets?.length) {
    return normalized.bullets.slice(0, 5).map((b, idx) => ({
      title: `核心视角 0${idx + 1}`,
      detail: b,
      ...(idx === 0 ? { highlight: true } : {}),
    }));
  }
  return undefined;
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
  const visualAsset = normalizeVisualAsset(allowVisual, raw.visualAsset);

  const normalized: PresentationSlideSpec = {
    layout,
    title,
    ...(raw.kicker ? { kicker: clipText(raw.kicker, 32) } : {}),
    ...(raw.subtitle ? { subtitle: clipText(raw.subtitle, 120) } : {}),
    ...(cleanedTakeaway ? { takeaway: cleanedTakeaway } : {}),
    ...(raw.sourceNote ? { sourceNote: clipText(raw.sourceNote, 80) } : {}),
    ...(rawAuthor ? { quoteAuthor: clipText(rawAuthor, 64) } : {}),
    ...(rawNotes ? { speakerNotes: clipText(rawNotes, 420) } : {}),
    ...(rawVisualPrompt
      ? { visualPrompt: clipText(rawVisualPrompt, 280) }
      : {}),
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
    normalized.kpis = normalizeSlideKpis(raw.kpis);
  }
  const normalizedChart = normalizeSlideChart(raw.chart);
  if (normalizedChart) normalized.chart = normalizedChart;

  const normalizedTable = normalizeSlideTable(raw.table);
  if (normalizedTable) normalized.table = normalizedTable;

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
      return {
        phase: clipText(
          st.phase ?? st.period ?? st.stage ?? st.time ?? `STAGE 0${idx + 1}`,
          20,
        ),
        title: clipText(st.title ?? st.heading ?? `阶段 ${idx + 1}`, 30),
        detail: clipText(
          st.detail ?? st.description ?? st.desc ?? st.content ?? '',
          120,
        ),
      };
    });
  }

  const bentoItems = normalizeSlideBentoItems(
    raw.bentoItems ?? rawRec.cards ?? rawRec.gridItems,
    layout,
    normalized,
  );
  if (bentoItems) normalized.bentoItems = bentoItems;

  const funnel = normalizeFunnelSpec(raw, rawRec, layout);
  if (funnel) normalized.funnel = funnel;

  const architecture = normalizeArchitectureSpec(raw, rawRec, layout);
  if (architecture) normalized.architecture = architecture;

  const quadrant = normalizeQuadrantSpec(raw, rawRec);
  if (quadrant) normalized.quadrant = quadrant;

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
