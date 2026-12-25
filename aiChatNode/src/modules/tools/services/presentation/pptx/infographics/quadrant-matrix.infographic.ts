import type PptxGenJS from 'pptxgenjs';
import type {
  PresentationSlideSpec,
  SlideQuadrantCell,
} from '../../../../types/presentation.types';
import {
  resolveInkOnColor,
  toPptHex,
  type PresentationThemePalette,
} from '../../../presentation-themes';
import {
  PPTX_FONT_MONO,
  PPTX_FONT_SANS,
  renderTakeawayBanner,
  type PptxHexTokens,
} from '../pptx-chrome';

/** 渲染四象限战略矩阵版式（结构化 2x2 槽位矩阵 + 双向坐标轴，避免标签重叠） */
export function renderQuadrantMatrixLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  theme: PresentationThemePalette,
  tokens: PptxHexTokens,
): void {
  const q = spec.quadrant;
  if (!q) return;

  const accentOn = resolveInkOnColor(theme.accent);

  const areaTop = 1.48;
  const areaH = spec.takeaway ? 4.32 : 5.18;
  const xAxisH = 0.42;
  const gridX = 1.44;
  const gridW = 11.24;
  const gridY = areaTop;
  const gridH = areaH - xAxisH;
  const gap = 0.14;
  const cellW = (gridW - gap) / 2;
  const cellH = (gridH - gap) / 2;

  const yAxisLineX = 1.24;
  slide.addShape(pptx.ShapeType.line, {
    x: yAxisLineX,
    y: gridY + 0.08,
    w: 0,
    h: gridH - 0.12,
    line: { color: tokens.accent, pt: 1.4, beginArrowType: 'triangle' },
  });
  slide.addText(q.yHighLabel || '高', {
    x: 0.62,
    y: gridY + 0.04,
    w: 0.56,
    h: 0.24,
    align: 'right',
    fontFace: PPTX_FONT_MONO,
    fontSize: 9,
    bold: true,
    color: tokens.accentInk,
  });
  slide.addText(q.yAxisLabel, {
    x: 0.58,
    y: gridY + gridH / 2 - 0.46,
    w: 0.6,
    h: 0.92,
    align: 'center',
    valign: 'middle',
    fontFace: PPTX_FONT_SANS,
    fontSize: 10,
    bold: true,
    color: tokens.ink,
  });
  slide.addText(q.yLowLabel || '低', {
    x: 0.62,
    y: gridY + gridH - 0.28,
    w: 0.56,
    h: 0.24,
    align: 'right',
    fontFace: PPTX_FONT_MONO,
    fontSize: 9,
    color: tokens.muted,
  });

  const xAxisLineY = gridY + gridH + 0.1;
  slide.addShape(pptx.ShapeType.line, {
    x: gridX + 0.04,
    y: xAxisLineY,
    w: gridW - 0.08,
    h: 0,
    line: { color: tokens.accent, pt: 1.4, endArrowType: 'triangle' },
  });
  slide.addText(q.xLowLabel || '低', {
    x: gridX,
    y: xAxisLineY + 0.06,
    w: 1.6,
    h: 0.24,
    align: 'left',
    fontFace: PPTX_FONT_MONO,
    fontSize: 9,
    color: tokens.muted,
  });
  slide.addText(q.xAxisLabel, {
    x: gridX + gridW / 2 - 1.8,
    y: xAxisLineY + 0.06,
    w: 3.6,
    h: 0.26,
    align: 'center',
    fontFace: PPTX_FONT_SANS,
    fontSize: 10.5,
    bold: true,
    color: tokens.ink,
  });
  slide.addText(q.xHighLabel || '高', {
    x: gridX + gridW - 1.6,
    y: xAxisLineY + 0.06,
    w: 1.6,
    h: 0.24,
    align: 'right',
    fontFace: PPTX_FONT_MONO,
    fontSize: 9,
    bold: true,
    color: tokens.accentInk,
  });

  const cells: Array<{
    code: string;
    col: number;
    row: number;
    cell: SlideQuadrantCell;
  }> = [
    { code: 'Q1', col: 0, row: 0, cell: q.topLeft },
    { code: 'Q2', col: 1, row: 0, cell: q.topRight },
    { code: 'Q3', col: 0, row: 1, cell: q.bottomLeft },
    { code: 'Q4', col: 1, row: 1, cell: q.bottomRight },
  ];

  cells.forEach(({ code, col, row, cell }) => {
    const cx = gridX + col * (cellW + gap);
    const cy = gridY + row * (cellH + gap);
    const isHi = Boolean(cell.highlight);

    slide.addShape(pptx.ShapeType.roundRect, {
      x: cx,
      y: cy,
      w: cellW,
      h: cellH,
      fill: { color: isHi ? tokens.accentSoft : tokens.surface },
      line: { color: isHi ? tokens.accent : tokens.border, pt: isHi ? 1.5 : 1 },
      rectRadius: 0.08,
    });

    if (isHi) {
      slide.addShape(pptx.ShapeType.rect, {
        x: cx,
        y: cy,
        w: cellW,
        h: 0.06,
        fill: { color: tokens.accent },
        line: { color: tokens.accent, pt: 0 },
      });
    }

    slide.addShape(pptx.ShapeType.roundRect, {
      x: cx + 0.16,
      y: cy + 0.14,
      w: 0.42,
      h: 0.26,
      fill: { color: isHi ? tokens.accent : tokens.subtle },
      line: { color: isHi ? tokens.accent : tokens.border, pt: 0.6 },
      rectRadius: 0.04,
    });
    slide.addText(code, {
      x: cx + 0.16,
      y: cy + 0.15,
      w: 0.42,
      h: 0.24,
      align: 'center',
      valign: 'middle',
      fontFace: PPTX_FONT_MONO,
      fontSize: 8.8,
      bold: true,
      color: isHi ? toPptHex(accentOn.text) : tokens.accentInk,
    });

    const badgeW = cell.badge ? 1.32 : 0;
    slide.addText(cell.title, {
      x: cx + 0.66,
      y: cy + 0.13,
      w: cellW - 0.84 - badgeW,
      h: 0.28,
      valign: 'middle',
      fontFace: PPTX_FONT_SANS,
      fontSize: 12,
      bold: true,
      color: isHi ? tokens.accentInk : tokens.ink,
    });

    if (cell.badge) {
      slide.addShape(pptx.ShapeType.roundRect, {
        x: cx + cellW - badgeW - 0.14,
        y: cy + 0.14,
        w: badgeW,
        h: 0.24,
        fill: { color: isHi ? tokens.surface : tokens.subtle },
        line: { color: isHi ? tokens.accent : tokens.border, pt: 0.6 },
        rectRadius: 0.04,
      });
      slide.addText(cell.badge, {
        x: cx + cellW - badgeW - 0.14,
        y: cy + 0.15,
        w: badgeW,
        h: 0.22,
        align: 'center',
        valign: 'middle',
        fontFace: PPTX_FONT_MONO,
        fontSize: 8.2,
        bold: true,
        color: tokens.accentInk,
      });
    }

    slide.addShape(pptx.ShapeType.line, {
      x: cx + 0.16,
      y: cy + 0.48,
      w: cellW - 0.32,
      h: 0,
      line: { color: isHi ? tokens.accent : tokens.border, pt: 0.6 },
    });

    const items = (cell.items || []).slice(0, 4);
    const bodyTop = cy + 0.56;
    const bodyH = cellH - 0.66;
    const itemH = bodyH / Math.max(1, items.length);

    items.forEach((entry, eIdx) => {
      const ey = bodyTop + eIdx * itemH;
      const showDetail = Boolean(entry.detail) && itemH >= 0.42;

      slide.addShape(pptx.ShapeType.rect, {
        x: cx + 0.2,
        y: ey + (showDetail ? 0.09 : itemH * 0.38),
        w: 0.07,
        h: 0.07,
        fill: { color: isHi ? tokens.accent : tokens.muted },
        line: { color: isHi ? tokens.accent : tokens.muted, pt: 0 },
      });

      const titleText = entry.tag
        ? `${entry.title}  [${entry.tag}]`
        : entry.title;
      slide.addText(titleText, {
        x: cx + 0.35,
        y: ey + 0.02,
        w: cellW - 0.52,
        h: showDetail ? itemH * 0.48 : itemH - 0.04,
        valign: showDetail ? 'bottom' : 'middle',
        fontFace: PPTX_FONT_SANS,
        fontSize: items.length >= 4 ? 9.8 : 10.6,
        bold: true,
        color: tokens.ink,
      });

      if (showDetail && entry.detail) {
        slide.addText(entry.detail, {
          x: cx + 0.35,
          y: ey + itemH * 0.48,
          w: cellW - 0.52,
          h: itemH * 0.48,
          valign: 'top',
          fontFace: PPTX_FONT_SANS,
          fontSize: 8.6,
          color: tokens.muted,
        });
      }
    });
  });

  if (spec.takeaway) {
    renderTakeawayBanner(pptx, slide, spec.takeaway, tokens, {
      y: 5.95,
      h: 0.78,
      prefix: '战略判断：',
    });
  }
}
