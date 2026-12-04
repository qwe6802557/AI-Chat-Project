import { BadRequestException, Injectable } from '@nestjs/common';
import PptxGenJS from 'pptxgenjs';
import type {
  PresentationPatchInput,
  PresentationSlideSpec,
  PresentationSpec,
  PresentationThemeId,
  SlideChartType,
  SlideLayoutType,
} from '../types/presentation.types';
import { buildPresentationPreviewHtml } from './presentation-html.builder';
import {
  PRESENTATION_THEMES,
  resolveThemePalette,
  toPptHex,
  type PresentationThemePalette,
} from './presentation-themes';

const VALID_LAYOUTS = new Set<SlideLayoutType>([
  'cover',
  'agenda',
  'kpi_grid',
  'chart_split',
  'comparison_table',
  'two_column',
  'timeline',
  'summary',
]);

const VALID_CHART_TYPES = new Set<SlideChartType>([
  'bar',
  'bar_horizontal',
  'line',
  'pie',
]);

const VALID_KPI_TRENDS = new Set(['up', 'down', 'neutral']);

/**
 * 兼容解析带千分位或百分号的数值单元格
 */
function parseNumericMetric(raw: unknown): number {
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
          obj.text ?? obj.detail ?? obj.description ?? obj.title ?? obj.content ?? '',
        );
      }
      return '';
    })
    .filter(Boolean);
}

/**
 * 双轨演示文稿渲染服务
 * - 确定性几何栅格将结构化 Slide DSL 同源渲染为可编辑原生 .pptx 与 16:9 交互放映 HTML
 */
@Injectable()
export class PresentationRendererService {
  private readonly FONT_SANS = 'Microsoft YaHei';
  private readonly FONT_MONO = 'Consolas';

  private clipText(raw: unknown, maxLen: number): string {
    const str = String(raw ?? '')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .trim();
    if (str.length <= maxLen) return str;
    return `${str.slice(0, Math.max(1, maxLen - 1))}…`;
  }

  private normalizeSlide(raw: Partial<PresentationSlideSpec>): PresentationSlideSpec {
    const rawRec = raw as Record<string, unknown>;
    const layout: SlideLayoutType = VALID_LAYOUTS.has(raw.layout as SlideLayoutType)
      ? (raw.layout as SlideLayoutType)
      : 'summary';
    const title = this.clipText(raw.title || '数据洞察', 64);

    const normalized: PresentationSlideSpec = {
      layout,
      title,
      ...(raw.kicker ? { kicker: this.clipText(raw.kicker, 32) } : {}),
      ...(raw.subtitle ? { subtitle: this.clipText(raw.subtitle, 100) } : {}),
      ...(raw.takeaway ? { takeaway: this.clipText(raw.takeaway, 160) } : {}),
      ...(raw.sourceNote ? { sourceNote: this.clipText(raw.sourceNote, 80) } : {}),
    };

    const rawBullets = raw.bullets ?? rawRec.points ?? rawRec.items;
    if (Array.isArray(rawBullets)) {
      normalized.bullets = extractTextList(rawBullets)
        .map((b) => this.clipText(b, 140))
        .filter(Boolean)
        .slice(0, 6);
    }

    if (Array.isArray(raw.kpis)) {
      normalized.kpis = raw.kpis.slice(0, 4).map((item) => {
        const k = item as unknown as Record<string, unknown>;
        const rawValue = this.clipText(k.value ?? '-', 24);
        const unit = typeof k.unit === 'string' ? k.unit.trim() : '';
        const formattedValue =
          unit && !rawValue.includes(unit)
            ? this.clipText(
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
        const hint = rawHint ? this.clipText(rawHint, 48) : '';

        return {
          label: this.clipText(k.label || '指标', 28),
          value: formattedValue,
          ...(delta ? { delta: this.clipText(delta, 24) } : {}),
          ...(trend ? { trend } : {}),
          ...(hint ? { hint } : {}),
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
          .map((c) => this.clipText(c, 22));
        const series = rawSeries.slice(0, 3).map((item) => {
          const s = (item ?? {}) as Record<string, unknown>;
          const rawValues = Array.isArray(s.values)
            ? s.values
            : Array.isArray(s.data)
              ? s.data
              : [];
          return {
            name: this.clipText(s.name || s.label || '系列', 24),
            values: categories.map((_, idx) =>
              parseNumericMetric(rawValues[idx]),
            ),
          };
        });
        const candidateChartType = String(
          chartRec.chartType ?? chartRec.type ?? 'bar',
        ) as SlideChartType;
        if (categories.length > 0 && series.length > 0) {
          normalized.chart = {
            chartType: VALID_CHART_TYPES.has(candidateChartType)
              ? candidateChartType
              : 'bar',
            title: chartRec.title
              ? this.clipText(chartRec.title, 40)
              : undefined,
            unit: chartRec.unit ? this.clipText(chartRec.unit, 16) : undefined,
            categories,
            series,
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
        const headers = rawHeaders
          .slice(0, 8)
          .map((h) => this.clipText(h, 24));
        const rows = rawRows.slice(0, 10).map((row) => {
          if (Array.isArray(row)) {
            return headers.map((_, idx) => this.clipText(row[idx] ?? '', 36));
          }
          if (row && typeof row === 'object') {
            const rowObj = row as Record<string, unknown>;
            return headers.map((h) => this.clipText(rowObj[h] ?? '', 36));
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
          heading: this.clipText(col.heading || col.title || fallbackHeading, 32),
          points: extractTextList(rawPoints)
            .map((p) => this.clipText(p, 110))
            .filter(Boolean)
            .slice(0, 5),
          ...(accentTag ? { accentTag: this.clipText(accentTag, 20) } : {}),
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
          phase: this.clipText(phase, 20),
          title: this.clipText(stepTitle, 30),
          detail: this.clipText(detail, 120),
        };
      });
    }

    // 兼容模型在 summary 版式误将要点写入 steps 的情况，避免正文列表留空
    if (
      layout === 'summary' &&
      (!normalized.bullets || normalized.bullets.length === 0) &&
      normalized.steps?.length
    ) {
      normalized.bullets = normalized.steps
        .map((st) =>
          this.clipText(
            st.detail ? `${st.title}：${st.detail}` : st.title,
            140,
          ),
        )
        .filter(Boolean)
        .slice(0, 6);
    }

    return normalized;
  }

  /**
   * 校验并规范化大模型输出的 Slide DSL，防止异常结构或超限文本破坏版面
   */
  normalizeAndValidateSpec(raw: Partial<PresentationSpec>): PresentationSpec {
    const title = this.clipText(raw?.title || '', 80);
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

    return {
      title,
      ...(raw.subtitle ? { subtitle: this.clipText(raw.subtitle, 120) } : {}),
      author: this.clipText(raw.author || 'ERJ Chat 智能体', 40),
      dateLabel: this.clipText(
        raw.dateLabel || new Date().toISOString().slice(0, 10),
        24,
      ),
      theme: themeId,
      slides: raw.slides.slice(0, 20).map((s) => this.normalizeSlide(s)),
    };
  }

  /**
   * 对已有 PresentationSpec 应用局部修改（改主题、替换/删除/追加单页）
   */
  applyPatch(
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
          nextSlides[item.slideIndex] = this.normalizeSlide(item.slide);
        }
      }
    }

    if (patch.appendSlides?.length) {
      for (const extra of patch.appendSlides) {
        nextSlides.push(this.normalizeSlide(extra));
      }
    }

    return this.normalizeAndValidateSpec({
      ...baseSpec,
      title: patch.updateTitle ?? baseSpec.title,
      subtitle: patch.updateSubtitle ?? baseSpec.subtitle,
      theme: patch.updateTheme ?? baseSpec.theme,
      slides: nextSlides,
    });
  }

  private addSlideChrome(
    pptx: PptxGenJS,
    slide: PptxGenJS.Slide,
    spec: PresentationSlideSpec,
    deckSpec: PresentationSpec,
    theme: PresentationThemePalette,
    index: number,
    total: number,
  ): void {
    const numStr = String(index + 1).padStart(2, '0');
    const totalStr = String(total).padStart(2, '0');
    const accent = toPptHex(theme.accent);
    const ink = toPptHex(theme.inkPrimary);
    const ink2 = toPptHex(theme.inkSecondary);
    const muted = toPptHex(theme.inkMuted);
    const border = toPptHex(theme.border);
    const subtle = toPptHex(theme.surfaceSubtle);

    slide.addText((spec.kicker || `SECTION ${numStr}`).toUpperCase(), {
      x: 0.65,
      y: 0.34,
      w: 9.0,
      h: 0.22,
      fontFace: this.FONT_MONO,
      fontSize: 9.5,
      bold: true,
      color: accent,
    });

    slide.addText(spec.title, {
      x: 0.65,
      y: 0.56,
      w: 10.6,
      h: 0.44,
      fontFace: this.FONT_SANS,
      fontSize: 21,
      bold: true,
      color: ink,
    });

    if (spec.subtitle) {
      slide.addText(spec.subtitle, {
        x: 0.65,
        y: 0.98,
        w: 10.6,
        h: 0.28,
        fontFace: this.FONT_SANS,
        fontSize: 11.5,
        color: ink2,
      });
    }

    slide.addShape(pptx.ShapeType.roundRect, {
      x: 11.75,
      y: 0.45,
      w: 0.93,
      h: 0.34,
      fill: { color: subtle },
      line: { color: border, pt: 0.75 },
      rectRadius: 0.06,
    });
    slide.addText(`${numStr} / ${totalStr}`, {
      x: 11.75,
      y: 0.48,
      w: 0.93,
      h: 0.28,
      align: 'center',
      fontFace: this.FONT_MONO,
      fontSize: 10,
      color: muted,
    });

    slide.addShape(pptx.ShapeType.line, {
      x: 0.65,
      y: 1.32,
      w: 12.03,
      h: 0,
      line: { color: border, pt: 1 },
    });

    slide.addShape(pptx.ShapeType.line, {
      x: 0.65,
      y: 6.95,
      w: 12.03,
      h: 0,
      line: { color: border, pt: 0.75 },
    });

    slide.addText(spec.sourceNote || deckSpec.title, {
      x: 0.65,
      y: 7.02,
      w: 8.2,
      h: 0.26,
      fontFace: this.FONT_SANS,
      fontSize: 9.5,
      color: muted,
    });

    slide.addText(`ERJ Chat · ${theme.label}`, {
      x: 9.2,
      y: 7.02,
      w: 3.48,
      h: 0.26,
      align: 'right',
      fontFace: this.FONT_MONO,
      fontSize: 9.5,
      color: muted,
    });
  }

  private renderCoverSlide(
    pptx: PptxGenJS,
    slide: PptxGenJS.Slide,
    spec: PresentationSlideSpec,
    deckSpec: PresentationSpec,
    theme: PresentationThemePalette,
  ): void {
    const accent = toPptHex(theme.accent);
    const accentSoft = toPptHex(theme.accentSoft);
    const accentInk = toPptHex(theme.accentInk);
    const surface = toPptHex(theme.surfaceBg);
    const border = toPptHex(theme.border);
    const ink = toPptHex(theme.inkPrimary);
    const ink2 = toPptHex(theme.inkSecondary);
    const muted = toPptHex(theme.inkMuted);

    slide.addShape(pptx.ShapeType.roundRect, {
      x: 0.75,
      y: 1.75,
      w: 2.8,
      h: 0.34,
      fill: { color: accentSoft },
      line: { color: accent, pt: 0.5 },
      rectRadius: 0.06,
    });
    slide.addText((spec.kicker || 'DATA INTELLIGENCE REPORT').toUpperCase(), {
      x: 0.85,
      y: 1.79,
      w: 2.6,
      h: 0.26,
      fontFace: this.FONT_MONO,
      fontSize: 9.5,
      bold: true,
      color: accentInk,
    });

    slide.addText(spec.title, {
      x: 0.75,
      y: 2.28,
      w: 7.4,
      h: 1.65,
      valign: 'top',
      fontFace: this.FONT_SANS,
      fontSize: 32,
      bold: true,
      color: ink,
    });

    if (spec.subtitle) {
      slide.addText(spec.subtitle, {
        x: 0.75,
        y: 4.05,
        w: 7.3,
        h: 0.9,
        valign: 'top',
        fontFace: this.FONT_SANS,
        fontSize: 15,
        color: ink2,
      });
    }

    slide.addText(
      `${deckSpec.author || 'ERJ Chat 智能体'}   ·   ${deckSpec.dateLabel}   ·   ${deckSpec.slides.length} 页演示文稿`,
      {
        x: 0.75,
        y: 5.35,
        w: 7.3,
        h: 0.35,
        fontFace: this.FONT_MONO,
        fontSize: 11,
        color: muted,
      },
    );

    // 右侧建筑几何装饰色块
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 8.85,
      y: 0.85,
      w: 3.7,
      h: 1.45,
      fill: { color: accentSoft },
      line: { color: accent, pt: 1 },
      rectRadius: 0.12,
    });
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 8.85,
      y: 2.52,
      w: 3.7,
      h: 2.65,
      fill: { color: accent },
      line: { color: accent, pt: 0 },
      rectRadius: 0.12,
    });
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 8.85,
      y: 5.38,
      w: 3.7,
      h: 1.25,
      fill: { color: surface },
      line: { color: border, pt: 1 },
      rectRadius: 0.12,
    });
  }

  private renderNativeChart(
    pptx: PptxGenJS,
    slide: PptxGenJS.Slide,
    spec: PresentationSlideSpec,
    theme: PresentationThemePalette,
  ): void {
    const chart = spec.chart;
    if (!chart) return;

    const chartColors = theme.chartPalette.map(toPptHex);
    const data = chart.series.map((s) => ({
      name: s.name,
      labels: chart.categories,
      values: s.values,
    }));

    const commonOpts: PptxGenJS.IChartOpts = {
      x: 0.8,
      y: 1.65,
      w: 6.7,
      h: 4.9,
      showTitle: Boolean(chart.title),
      title: chart.title || '',
      titleFontFace: this.FONT_SANS,
      titleFontSize: 12,
      titleColor: toPptHex(theme.inkPrimary),
      showLegend: chart.series.length > 1 || chart.chartType === 'pie',
      legendPos: 'b',
      legendFontFace: this.FONT_SANS,
      legendFontSize: 9.5,
      legendColor: toPptHex(theme.inkSecondary),
      chartColors,
      catAxisLabelColor: toPptHex(theme.inkSecondary),
      catAxisLabelFontFace: this.FONT_SANS,
      catAxisLabelFontSize: 9.5,
      valAxisLabelColor: toPptHex(theme.inkMuted),
      valAxisLabelFontFace: this.FONT_MONO,
      valAxisLabelFontSize: 9,
      valGridLine: { color: toPptHex(theme.border), style: 'dash', size: 0.75 },
      catGridLine: { style: 'none' },
      showValue: chart.series.length <= 2,
      dataLabelFontFace: this.FONT_MONO,
      dataLabelFontSize: 8.5,
      dataLabelColor: toPptHex(theme.inkPrimary),
    };

    if (chart.chartType === 'line') {
      slide.addChart(pptx.ChartType.line, data, {
        ...commonOpts,
        lineSize: 2.5,
        lineDataSymbol: 'circle',
        lineDataSymbolSize: 6,
      });
    } else if (chart.chartType === 'pie') {
      slide.addChart(pptx.ChartType.doughnut, data.slice(0, 1), {
        ...commonOpts,
        holeSize: 48,
        showPercent: true,
        showValue: false,
      });
    } else if (chart.chartType === 'bar_horizontal') {
      slide.addChart(pptx.ChartType.bar, data, {
        ...commonOpts,
        barDir: 'bar',
        barGrouping: 'clustered',
      });
    } else {
      slide.addChart(pptx.ChartType.bar, data, {
        ...commonOpts,
        barDir: 'col',
        barGrouping: 'clustered',
      });
    }
  }

  /**
   * 生成 100% 原生可编辑的 .pptx 二进制 Buffer
   */
  async renderPptxBuffer(spec: PresentationSpec): Promise<Buffer> {
    const pptx = new PptxGenJS();
    pptx.layout = 'LAYOUT_WIDE';
    pptx.title = spec.title;
    pptx.subject = spec.subtitle || spec.title;
    pptx.author = spec.author || 'ERJ Chat 智能体';

    const theme = resolveThemePalette(spec.theme);
    const canvas = toPptHex(theme.canvasBg);
    const surface = toPptHex(theme.surfaceBg);
    const subtle = toPptHex(theme.surfaceSubtle);
    const border = toPptHex(theme.border);
    const ink = toPptHex(theme.inkPrimary);
    const ink2 = toPptHex(theme.inkSecondary);
    const muted = toPptHex(theme.inkMuted);
    const accent = toPptHex(theme.accent);
    const accentSoft = toPptHex(theme.accentSoft);
    const accentInk = toPptHex(theme.accentInk);

    const total = spec.slides.length;

    spec.slides.forEach((slideSpec, idx) => {
      const slide = pptx.addSlide();
      slide.background = { color: canvas };

      if (slideSpec.layout === 'cover') {
        this.renderCoverSlide(pptx, slide, slideSpec, spec, theme);
        return;
      }

      this.addSlideChrome(pptx, slide, slideSpec, spec, theme, idx, total);

      if (slideSpec.layout === 'agenda') {
        const items = (slideSpec.bullets || []).slice(0, 6);
        items.forEach((text, itemIdx) => {
          const col = itemIdx % 2;
          const row = Math.floor(itemIdx / 2);
          const x = 0.65 + col * 6.12;
          const y = 1.65 + row * 1.55;
          slide.addShape(pptx.ShapeType.roundRect, {
            x,
            y,
            w: 5.9,
            h: 1.32,
            fill: { color: surface },
            line: { color: border, pt: 1 },
            rectRadius: 0.08,
          });
          slide.addShape(pptx.ShapeType.roundRect, {
            x: x + 0.22,
            y: y + 0.36,
            w: 0.62,
            h: 0.6,
            fill: { color: accentSoft },
            line: { color: accentSoft, pt: 0 },
            rectRadius: 0.08,
          });
          slide.addText(String(itemIdx + 1).padStart(2, '0'), {
            x: x + 0.22,
            y: y + 0.44,
            w: 0.62,
            h: 0.44,
            align: 'center',
            fontFace: this.FONT_MONO,
            fontSize: 14,
            bold: true,
            color: accent,
          });
          slide.addText(text, {
            x: x + 1.0,
            y: y + 0.22,
            w: 4.65,
            h: 0.88,
            valign: 'middle',
            fontFace: this.FONT_SANS,
            fontSize: 13.5,
            bold: true,
            color: ink,
          });
        });
        return;
      }

      if (slideSpec.layout === 'kpi_grid') {
        const kpis = (slideSpec.kpis || []).slice(0, 4);
        const count = Math.max(1, kpis.length);
        const gap = 0.22;
        const totalW = 12.03;
        const cardW = (totalW - gap * (count - 1)) / count;
        const cardH = slideSpec.takeaway ? 3.7 : 4.9;

        kpis.forEach((kpi, kIdx) => {
          const x = 0.65 + kIdx * (cardW + gap);
          const y = 1.65;
          slide.addShape(pptx.ShapeType.roundRect, {
            x,
            y,
            w: cardW,
            h: cardH,
            fill: { color: surface },
            line: { color: border, pt: 1 },
            rectRadius: 0.08,
          });
          slide.addShape(pptx.ShapeType.rect, {
            x,
            y,
            w: cardW,
            h: 0.07,
            fill: { color: accent },
            line: { color: accent, pt: 0 },
          });
          slide.addText(kpi.label, {
            x: x + 0.22,
            y: y + 0.26,
            w: cardW - 0.44,
            h: 0.42,
            fontFace: this.FONT_SANS,
            fontSize: 12,
            bold: true,
            color: ink2,
          });
          slide.addText(kpi.value, {
            x: x + 0.22,
            y: y + 0.9,
            w: cardW - 0.44,
            h: 0.85,
            fontFace: this.FONT_MONO,
            fontSize: count === 4 ? 22 : 26,
            bold: true,
            color: ink,
          });
          if (kpi.delta) {
            const deltaColor =
              kpi.trend === 'up'
                ? '059669'
                : kpi.trend === 'down'
                  ? 'DC2626'
                  : muted;
            slide.addText(kpi.delta, {
              x: x + 0.22,
              y: y + 1.85,
              w: cardW - 0.44,
              h: 0.36,
              fontFace: this.FONT_MONO,
              fontSize: 12,
              bold: true,
              color: deltaColor,
            });
          }
          if (kpi.hint) {
            slide.addText(kpi.hint, {
              x: x + 0.22,
              y: y + 2.35,
              w: cardW - 0.44,
              h: 0.9,
              valign: 'top',
              fontFace: this.FONT_SANS,
              fontSize: 10.5,
              color: muted,
            });
          }
        });

        if (slideSpec.takeaway) {
          slide.addShape(pptx.ShapeType.roundRect, {
            x: 0.65,
            y: 5.6,
            w: 12.03,
            h: 1.05,
            fill: { color: accentSoft },
            line: { color: accent, pt: 0.75 },
            rectRadius: 0.08,
          });
          slide.addText(`核心结论：${slideSpec.takeaway}`, {
            x: 0.9,
            y: 5.72,
            w: 11.53,
            h: 0.8,
            valign: 'middle',
            fontFace: this.FONT_SANS,
            fontSize: 12.5,
            bold: true,
            color: ink,
          });
        }
        return;
      }

      if (slideSpec.layout === 'chart_split') {
        slide.addShape(pptx.ShapeType.roundRect, {
          x: 0.65,
          y: 1.55,
          w: 7.0,
          h: 5.1,
          fill: { color: surface },
          line: { color: border, pt: 1 },
          rectRadius: 0.08,
        });
        this.renderNativeChart(pptx, slide, slideSpec, theme);

        slide.addShape(pptx.ShapeType.roundRect, {
          x: 7.88,
          y: 1.55,
          w: 4.8,
          h: 5.1,
          fill: { color: surface },
          line: { color: border, pt: 1 },
          rectRadius: 0.08,
        });
        slide.addText('关键发现与洞察', {
          x: 8.12,
          y: 1.78,
          w: 4.3,
          h: 0.34,
          fontFace: this.FONT_SANS,
          fontSize: 12.5,
          bold: true,
          color: accent,
        });
        const bullets = (slideSpec.bullets || []).slice(0, 5);
        if (bullets.length > 0) {
          slide.addText(
            bullets.map((b) => ({
              text: b,
              options: { bullet: true, breakLine: true, paraSpaceAfter: 8 },
            })),
            {
              x: 8.12,
              y: 2.22,
              w: 4.3,
              h: slideSpec.takeaway ? 3.2 : 4.2,
              valign: 'top',
              fontFace: this.FONT_SANS,
              fontSize: 11.5,
              color: ink2,
            },
          );
        }
        if (slideSpec.takeaway) {
          slide.addShape(pptx.ShapeType.roundRect, {
            x: 8.12,
            y: 5.58,
            w: 4.32,
            h: 0.85,
            fill: { color: accentSoft },
            line: { color: accent, pt: 0.5 },
            rectRadius: 0.06,
          });
          slide.addText(slideSpec.takeaway, {
            x: 8.26,
            y: 5.66,
            w: 4.04,
            h: 0.7,
            valign: 'middle',
            fontFace: this.FONT_SANS,
            fontSize: 11,
            bold: true,
            color: ink,
          });
        }
        return;
      }

      if (slideSpec.layout === 'comparison_table' && slideSpec.table) {
        const headers = slideSpec.table.headers.slice(0, 8);
        const rows = slideSpec.table.rows.slice(0, 10);
        const hi = slideSpec.table.highlightColumn;

        const tableRows: PptxGenJS.TableRow[] = [
          headers.map((h, i) => ({
            text: h,
            options: {
              bold: true,
              fill: { color: i === hi ? accentSoft : subtle },
              color: i === hi ? accentInk : ink,
              fontFace: this.FONT_SANS,
              fontSize: 11,
            },
          })),
          ...rows.map((row, rIdx) =>
            headers.map((_, cIdx) => ({
              text: row[cIdx] ?? '',
              options: {
                fill: {
                  color:
                    cIdx === hi
                      ? accentSoft
                      : rIdx % 2 === 1
                        ? subtle
                        : surface,
                },
                color: cIdx === hi ? accent : ink2,
                bold: cIdx === hi,
                fontFace: cIdx > 0 ? this.FONT_MONO : this.FONT_SANS,
                fontSize: 10.5,
              },
            })),
          ),
        ];

        slide.addTable(tableRows, {
          x: 0.65,
          y: 1.58,
          w: 12.03,
          rowH: 0.38,
          border: { type: 'solid', pt: 0.75, color: border },
          valign: 'middle',
        });

        if (slideSpec.takeaway) {
          slide.addShape(pptx.ShapeType.roundRect, {
            x: 0.65,
            y: 5.95,
            w: 12.03,
            h: 0.75,
            fill: { color: accentSoft },
            line: { color: accent, pt: 0.5 },
            rectRadius: 0.06,
          });
          slide.addText(slideSpec.takeaway, {
            x: 0.9,
            y: 6.04,
            w: 11.53,
            h: 0.56,
            valign: 'middle',
            fontFace: this.FONT_SANS,
            fontSize: 11.5,
            color: ink,
          });
        }
        return;
      }

      if (slideSpec.layout === 'two_column' && slideSpec.columns) {
        const colH = slideSpec.takeaway ? 4.18 : 5.05;
        const textH = slideSpec.takeaway ? 3.08 : 3.9;
        slideSpec.columns.forEach((col, cIdx) => {
          const x = 0.65 + cIdx * 6.14;
          slide.addShape(pptx.ShapeType.roundRect, {
            x,
            y: 1.6,
            w: 5.88,
            h: colH,
            fill: { color: surface },
            line: { color: border, pt: 1 },
            rectRadius: 0.08,
          });
          slide.addText(col.heading, {
            x: x + 0.28,
            y: 1.82,
            w: 3.8,
            h: 0.4,
            fontFace: this.FONT_SANS,
            fontSize: 15,
            bold: true,
            color: ink,
          });
          if (col.accentTag) {
            slide.addShape(pptx.ShapeType.roundRect, {
              x: x + 4.35,
              y: 1.84,
              w: 1.28,
              h: 0.32,
              fill: { color: accentSoft },
              line: { color: accentSoft, pt: 0 },
              rectRadius: 0.14,
            });
            slide.addText(col.accentTag, {
              x: x + 4.35,
              y: 1.86,
              w: 1.28,
              h: 0.28,
              align: 'center',
              fontFace: this.FONT_MONO,
              fontSize: 9.5,
              bold: true,
              color: accentInk,
            });
          }
          slide.addShape(pptx.ShapeType.line, {
            x: x + 0.28,
            y: 2.34,
            w: 5.32,
            h: 0,
            line: { color: border, pt: 0.75 },
          });
          slide.addText(
            (col.points || []).slice(0, 5).map((p) => ({
              text: p,
              options: { bullet: true, breakLine: true, paraSpaceAfter: 10 },
            })),
            {
              x: x + 0.28,
              y: 2.52,
              w: 5.32,
              h: textH,
              valign: 'top',
              fontFace: this.FONT_SANS,
              fontSize: 12.5,
              color: ink2,
            },
          );
        });
        if (slideSpec.takeaway) {
          slide.addShape(pptx.ShapeType.roundRect, {
            x: 0.65,
            y: 5.95,
            w: 12.03,
            h: 0.75,
            fill: { color: accentSoft },
            line: { color: accent, pt: 0.5 },
            rectRadius: 0.06,
          });
          slide.addText(`核心结论：${slideSpec.takeaway}`, {
            x: 0.9,
            y: 6.04,
            w: 11.53,
            h: 0.56,
            valign: 'middle',
            fontFace: this.FONT_SANS,
            fontSize: 11.5,
            color: ink,
          });
        }
        return;
      }

      if (slideSpec.layout === 'timeline') {
        const steps = (slideSpec.steps || []).slice(0, 5);
        const count = Math.max(1, steps.length);
        const gap = 0.2;
        const cardW = (12.03 - gap * (count - 1)) / count;
        const cardH = slideSpec.takeaway ? 4.02 : 4.8;
        const detailH = slideSpec.takeaway ? 2.15 : 2.9;

        steps.forEach((step, sIdx) => {
          const x = 0.65 + sIdx * (cardW + gap);
          slide.addShape(pptx.ShapeType.roundRect, {
            x,
            y: 1.75,
            w: cardW,
            h: cardH,
            fill: { color: surface },
            line: { color: border, pt: 1 },
            rectRadius: 0.08,
          });
          slide.addShape(pptx.ShapeType.roundRect, {
            x: x + 0.2,
            y: 2.0,
            w: Math.min(cardW - 0.4, 1.5),
            h: 0.34,
            fill: { color: accentSoft },
            line: { color: accentSoft, pt: 0 },
            rectRadius: 0.06,
          });
          slide.addText(step.phase, {
            x: x + 0.2,
            y: 2.03,
            w: Math.min(cardW - 0.4, 1.5),
            h: 0.28,
            align: 'center',
            fontFace: this.FONT_MONO,
            fontSize: 9.5,
            bold: true,
            color: accent,
          });
          slide.addText(step.title, {
            x: x + 0.2,
            y: 2.55,
            w: cardW - 0.4,
            h: 0.72,
            valign: 'top',
            fontFace: this.FONT_SANS,
            fontSize: 13.5,
            bold: true,
            color: ink,
          });
          slide.addText(step.detail, {
            x: x + 0.2,
            y: 3.35,
            w: cardW - 0.4,
            h: detailH,
            valign: 'top',
            fontFace: this.FONT_SANS,
            fontSize: 11.5,
            color: ink2,
          });
        });
        if (slideSpec.takeaway) {
          slide.addShape(pptx.ShapeType.roundRect, {
            x: 0.65,
            y: 5.95,
            w: 12.03,
            h: 0.75,
            fill: { color: accentSoft },
            line: { color: accent, pt: 0.5 },
            rectRadius: 0.06,
          });
          slide.addText(`核心结论：${slideSpec.takeaway}`, {
            x: 0.9,
            y: 6.04,
            w: 11.53,
            h: 0.56,
            valign: 'middle',
            fontFace: this.FONT_SANS,
            fontSize: 11.5,
            color: ink,
          });
        }
        return;
      }

      // 默认 summary 版式
      const bullets = (slideSpec.bullets || []).slice(0, 6);
      const rowH = Math.min(0.72, 4.1 / Math.max(1, bullets.length));
      bullets.forEach((b, bIdx) => {
        const y = 1.62 + bIdx * (rowH + 0.1);
        slide.addShape(pptx.ShapeType.roundRect, {
          x: 0.65,
          y,
          w: 12.03,
          h: rowH,
          fill: { color: surface },
          line: { color: border, pt: 1 },
          rectRadius: 0.08,
        });
        slide.addShape(pptx.ShapeType.roundRect, {
          x: 0.85,
          y: y + (rowH - 0.36) / 2,
          w: 0.48,
          h: 0.36,
          fill: { color: accentSoft },
          line: { color: accentSoft, pt: 0 },
          rectRadius: 0.06,
        });
        slide.addText(String(bIdx + 1).padStart(2, '0'), {
          x: 0.85,
          y: y + (rowH - 0.28) / 2,
          w: 0.48,
          h: 0.28,
          align: 'center',
          fontFace: this.FONT_MONO,
          fontSize: 10.5,
          bold: true,
          color: accentInk,
        });
        slide.addText(b, {
          x: 1.5,
          y: y + 0.06,
          w: 10.95,
          h: rowH - 0.12,
          valign: 'middle',
          fontFace: this.FONT_SANS,
          fontSize: 12.5,
          color: ink,
        });
      });

      if (slideSpec.takeaway) {
        slide.addShape(pptx.ShapeType.roundRect, {
          x: 0.65,
          y: 5.95,
          w: 12.03,
          h: 0.78,
          fill: { color: accentSoft },
          line: { color: accent, pt: 0.75 },
          rectRadius: 0.08,
        });
        slide.addText(`核心行动建议：${slideSpec.takeaway}`, {
          x: 0.9,
          y: 6.05,
          w: 11.53,
          h: 0.58,
          valign: 'middle',
          fontFace: this.FONT_SANS,
          fontSize: 12,
          bold: true,
          color: ink,
        });
      }
    });

    const out = await pptx.write({ outputType: 'nodebuffer' });
    return Buffer.isBuffer(out) ? out : Buffer.from(out as Uint8Array);
  }

  /**
   * 生成同源 16:9 离线可放映交互 HTML
   */
  renderPreviewHtml(spec: PresentationSpec): string {
    const theme = resolveThemePalette(spec.theme);
    return buildPresentationPreviewHtml(spec, theme);
  }
}
