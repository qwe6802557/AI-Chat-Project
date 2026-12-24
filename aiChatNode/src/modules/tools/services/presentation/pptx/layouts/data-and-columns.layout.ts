import type PptxGenJS from 'pptxgenjs';
import type { PresentationSlideSpec } from '../../../../types/presentation.types';
import type { PresentationThemePalette } from '../../../presentation-themes';
import { renderNativeChart } from '../pptx-chart';
import {
  PPTX_FONT_MONO,
  PPTX_FONT_SANS,
  renderTakeawayBanner,
  type PptxHexTokens,
} from '../pptx-chrome';

/**
 * 渲染左图表 + 右关键发现洞察拆解版式（chart_split）
 */
export function renderChartSplitLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  theme: PresentationThemePalette,
  tokens: PptxHexTokens,
): void {
  slide.addShape(pptx.ShapeType.roundRect, {
    x: 0.65,
    y: 1.55,
    w: 7.0,
    h: 5.1,
    fill: { color: tokens.surface },
    line: { color: tokens.border, pt: 1 },
    rectRadius: 0.08,
  });
  renderNativeChart(pptx, slide, spec, theme, tokens);

  slide.addShape(pptx.ShapeType.roundRect, {
    x: 7.88,
    y: 1.55,
    w: 4.8,
    h: 5.1,
    fill: { color: tokens.surface },
    line: { color: tokens.border, pt: 1 },
    rectRadius: 0.08,
  });
  slide.addText('关键发现与洞察', {
    x: 8.12,
    y: 1.78,
    w: 4.3,
    h: 0.34,
    fontFace: PPTX_FONT_SANS,
    fontSize: 12.5,
    bold: true,
    color: tokens.accent,
  });
  const bullets = (spec.bullets || []).slice(0, 5);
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
        h: spec.takeaway ? 3.2 : 4.2,
        valign: 'top',
        fontFace: PPTX_FONT_SANS,
        fontSize: 11.5,
        color: tokens.ink2,
      },
    );
  }
  if (spec.takeaway) {
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 8.12,
      y: 5.58,
      w: 4.32,
      h: 0.85,
      fill: { color: tokens.accentSoft },
      line: { color: tokens.accent, pt: 0.5 },
      rectRadius: 0.06,
    });
    slide.addText(spec.takeaway, {
      x: 8.26,
      y: 5.66,
      w: 4.04,
      h: 0.7,
      valign: 'middle',
      fontFace: PPTX_FONT_SANS,
      fontSize: 11,
      bold: true,
      color: tokens.ink,
    });
  }
}

/**
 * 渲染数据对比明细表格版式（comparison_table）
 */
export function renderComparisonTableLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  tokens: PptxHexTokens,
): void {
  if (!spec.table) return;
  const headers = spec.table.headers.slice(0, 8);
  const rows = spec.table.rows.slice(0, 10);
  const hi = spec.table.highlightColumn;

  const tableRows: PptxGenJS.TableRow[] = [
    headers.map((h, i) => ({
      text: h,
      options: {
        bold: true,
        fill: { color: i === hi ? tokens.accentSoft : tokens.subtle },
        color: i === hi ? tokens.accentInk : tokens.ink,
        fontFace: PPTX_FONT_SANS,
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
                ? tokens.accentSoft
                : rIdx % 2 === 1
                  ? tokens.subtle
                  : tokens.surface,
          },
          color: cIdx === hi ? tokens.accent : tokens.ink2,
          bold: cIdx === hi,
          fontFace: cIdx > 0 ? PPTX_FONT_MONO : PPTX_FONT_SANS,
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
    border: { type: 'solid', pt: 0.75, color: tokens.border },
    valign: 'middle',
  });

  if (spec.takeaway) {
    renderTakeawayBanner(pptx, slide, spec.takeaway, tokens, {
      y: 5.95,
      h: 0.75,
    });
  }
}

/**
 * 渲染双栏并排对比版式（two_column）
 */
export function renderTwoColumnLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  tokens: PptxHexTokens,
): void {
  if (!spec.columns) return;
  const colH = spec.takeaway ? 4.18 : 5.05;
  const textH = spec.takeaway ? 3.08 : 3.9;

  spec.columns.forEach((col, cIdx) => {
    const x = 0.65 + cIdx * 6.14;
    slide.addShape(pptx.ShapeType.roundRect, {
      x,
      y: 1.6,
      w: 5.88,
      h: colH,
      fill: { color: tokens.surface },
      line: { color: tokens.border, pt: 1 },
      rectRadius: 0.08,
    });
    slide.addShape(pptx.ShapeType.rect, {
      x,
      y: 1.6,
      w: 5.88,
      h: 0.06,
      fill: { color: cIdx === 0 ? tokens.accent : tokens.coverDecorB },
      line: { color: cIdx === 0 ? tokens.accent : tokens.coverDecorB, pt: 0 },
    });
    slide.addText(col.heading, {
      x: x + 0.28,
      y: 1.82,
      w: 3.8,
      h: 0.4,
      fontFace: PPTX_FONT_SANS,
      fontSize: 15,
      bold: true,
      color: tokens.ink,
    });
    if (col.accentTag) {
      slide.addShape(pptx.ShapeType.roundRect, {
        x: x + 4.35,
        y: 1.84,
        w: 1.28,
        h: 0.32,
        fill: { color: tokens.accentSoft },
        line: { color: tokens.accentSoft, pt: 0 },
        rectRadius: 0.14,
      });
      slide.addText(col.accentTag, {
        x: x + 4.35,
        y: 1.86,
        w: 1.28,
        h: 0.28,
        align: 'center',
        fontFace: PPTX_FONT_MONO,
        fontSize: 9.5,
        bold: true,
        color: tokens.accentInk,
      });
    }
    slide.addShape(pptx.ShapeType.line, {
      x: x + 0.28,
      y: 2.34,
      w: 5.32,
      h: 0,
      line: { color: tokens.border, pt: 0.75 },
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
        fontFace: PPTX_FONT_SANS,
        fontSize: 12.5,
        color: tokens.ink2,
      },
    );
  });

  if (spec.takeaway) {
    renderTakeawayBanner(pptx, slide, spec.takeaway, tokens, {
      y: 5.95,
      h: 0.75,
      prefix: '核心结论：',
    });
  }
}
