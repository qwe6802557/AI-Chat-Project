import type PptxGenJS from 'pptxgenjs';
import type {
  PresentationSlideSpec,
  SlideBentoItem,
} from '../../../types/presentation.types';
import type { PresentationThemePalette } from '../../presentation-themes';
import { renderNativeChart } from './pptx-chart';
import {
  PPTX_FONT_MONO,
  PPTX_FONT_SANS,
  renderTakeawayBanner,
  type PptxHexTokens,
} from './pptx-chrome';
import { renderImageTextSplitLayout } from './pptx-visuals';
import {
  renderFunnelFlowLayout,
  renderLayeredArchitectureLayout,
  renderQuadrantMatrixLayout,
} from './pptx-infographics';

function renderAgendaLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  tokens: PptxHexTokens,
): void {
  const items = (spec.bullets || []).slice(0, 6);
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
      fill: { color: tokens.surface },
      line: { color: tokens.border, pt: 1 },
      rectRadius: 0.08,
    });
    slide.addShape(pptx.ShapeType.roundRect, {
      x: x + 0.22,
      y: y + 0.36,
      w: 0.62,
      h: 0.6,
      fill: { color: tokens.accentSoft },
      line: { color: tokens.accentSoft, pt: 0 },
      rectRadius: 0.08,
    });
    slide.addText(String(itemIdx + 1).padStart(2, '0'), {
      x: x + 0.22,
      y: y + 0.44,
      w: 0.62,
      h: 0.44,
      align: 'center',
      fontFace: PPTX_FONT_MONO,
      fontSize: 14,
      bold: true,
      color: tokens.accent,
    });
    slide.addText(text, {
      x: x + 1.0,
      y: y + 0.22,
      w: 4.65,
      h: 0.88,
      valign: 'middle',
      fontFace: PPTX_FONT_SANS,
      fontSize: 13.5,
      bold: true,
      color: tokens.ink,
    });
  });
}

function renderKpiGridLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  tokens: PptxHexTokens,
): void {
  const kpis = (spec.kpis || []).slice(0, 4);
  const count = Math.max(1, kpis.length);
  const gap = 0.22;
  const totalW = 12.03;
  const cardW = (totalW - gap * (count - 1)) / count;
  const cardH = spec.takeaway ? 3.85 : 4.95;

  kpis.forEach((kpi, kIdx) => {
    const x = 0.65 + kIdx * (cardW + gap);
    const y = 1.62;
    slide.addShape(pptx.ShapeType.roundRect, {
      x,
      y,
      w: cardW,
      h: cardH,
      fill: { color: tokens.surface },
      line: { color: tokens.border, pt: 1 },
      rectRadius: 0.08,
    });
    slide.addShape(pptx.ShapeType.rect, {
      x,
      y,
      w: cardW,
      h: 0.07,
      fill: { color: tokens.accent },
      line: { color: tokens.accent, pt: 0 },
    });
    slide.addText(kpi.label, {
      x: x + 0.22,
      y: y + 0.24,
      w: cardW - 0.44,
      h: 0.42,
      fontFace: PPTX_FONT_SANS,
      fontSize: 12,
      bold: true,
      color: tokens.ink2,
    });
    slide.addText(kpi.value, {
      x: x + 0.22,
      y: y + 0.82,
      w: cardW - 0.44,
      h: 0.82,
      fontFace: PPTX_FONT_MONO,
      fontSize: count === 4 ? 22 : 26,
      bold: true,
      color: tokens.ink,
    });

    let cursorY = y + 1.72;
    if (kpi.delta) {
      const deltaColor =
        kpi.trend === 'up'
          ? '059669'
          : kpi.trend === 'down'
            ? 'DC2626'
            : tokens.muted;
      const prefix =
        kpi.trend === 'up' ? '▲ ' : kpi.trend === 'down' ? '▼ ' : '';
      slide.addText(`${prefix}${kpi.delta}`, {
        x: x + 0.22,
        y: cursorY,
        w: cardW - 0.44,
        h: 0.34,
        fontFace: PPTX_FONT_MONO,
        fontSize: 11.5,
        bold: true,
        color: deltaColor,
      });
      cursorY += 0.42;
    }

    // 可选 KPI 达成进度条
    if (typeof kpi.progress === 'number') {
      const barW = cardW - 0.44;
      const fillW = Math.max(0.12, (barW * kpi.progress) / 100);
      slide.addText(`达成率 ${kpi.progress}%`, {
        x: x + 0.22,
        y: cursorY,
        w: barW,
        h: 0.24,
        fontFace: PPTX_FONT_MONO,
        fontSize: 9.5,
        color: tokens.muted,
      });
      slide.addShape(pptx.ShapeType.roundRect, {
        x: x + 0.22,
        y: cursorY + 0.28,
        w: barW,
        h: 0.14,
        fill: { color: tokens.subtle },
        line: { color: tokens.border, pt: 0.4 },
        rectRadius: 0.07,
      });
      slide.addShape(pptx.ShapeType.roundRect, {
        x: x + 0.22,
        y: cursorY + 0.28,
        w: fillW,
        h: 0.14,
        fill: { color: tokens.accent },
        line: { color: tokens.accent, pt: 0 },
        rectRadius: 0.07,
      });
      cursorY += 0.56;
    }

    if (kpi.hint) {
      slide.addText(kpi.hint, {
        x: x + 0.22,
        y: cursorY,
        w: cardW - 0.44,
        h: Math.max(0.55, y + cardH - cursorY - 0.18),
        valign: 'top',
        fontFace: PPTX_FONT_SANS,
        fontSize: 10.5,
        color: tokens.muted,
      });
    }
  });

  if (spec.takeaway) {
    renderTakeawayBanner(pptx, slide, spec.takeaway, tokens, {
      y: 5.72,
      h: 0.96,
      prefix: '核心结论：',
    });
  }
}

/**
 * 渲染焦点指标大卡 + 右侧关键要点解构版式（hero_metric）
 */
function renderHeroMetricLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  tokens: PptxHexTokens,
): void {
  const mainH = spec.takeaway ? 4.18 : 5.05;
  const primaryKpi = spec.kpis?.[0];
  const secondaryKpis = (spec.kpis || []).slice(1, 3);

  // 左侧深色高冲击核心指标卡
  slide.addShape(pptx.ShapeType.roundRect, {
    x: 0.65,
    y: 1.58,
    w: 5.15,
    h: mainH,
    fill: { color: tokens.coverBg },
    line: { color: tokens.coverDecorA, pt: 1 },
    rectRadius: 0.12,
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: 0.65,
    y: 1.58,
    w: 5.15,
    h: 0.09,
    fill: { color: tokens.coverAccent },
    line: { color: tokens.coverAccent, pt: 0 },
  });

  slide.addText((primaryKpi?.label || '核心焦点指标').toUpperCase(), {
    x: 1.0,
    y: 1.95,
    w: 4.45,
    h: 0.34,
    fontFace: PPTX_FONT_MONO,
    fontSize: 10.5,
    bold: true,
    color: tokens.coverAccent,
  });

  slide.addText(primaryKpi?.value || '100%', {
    x: 1.0,
    y: 2.42,
    w: 4.45,
    h: 1.15,
    fontFace: PPTX_FONT_MONO,
    fontSize: 40,
    bold: true,
    color: tokens.coverInk,
  });

  let heroCursorY = 3.68;
  if (primaryKpi?.delta) {
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 1.0,
      y: heroCursorY,
      w: 2.8,
      h: 0.36,
      fill: { color: tokens.coverSurface },
      line: { color: tokens.coverAccent, pt: 0.6 },
      rectRadius: 0.14,
    });
    slide.addText(primaryKpi.delta, {
      x: 1.12,
      y: heroCursorY + 0.04,
      w: 2.56,
      h: 0.28,
      fontFace: PPTX_FONT_MONO,
      fontSize: 11,
      bold: true,
      color: tokens.coverAccent,
    });
    heroCursorY += 0.52;
  }

  if (typeof primaryKpi?.progress === 'number') {
    const barW = 4.45;
    const fillW = Math.max(0.18, (barW * primaryKpi.progress) / 100);
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 1.0,
      y: heroCursorY,
      w: barW,
      h: 0.16,
      fill: { color: tokens.coverSurface },
      line: { color: tokens.coverDecorA, pt: 0.5 },
      rectRadius: 0.08,
    });
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 1.0,
      y: heroCursorY,
      w: fillW,
      h: 0.16,
      fill: { color: tokens.coverAccent },
      line: { color: tokens.coverAccent, pt: 0 },
      rectRadius: 0.08,
    });
    heroCursorY += 0.34;
  }

  if (primaryKpi?.hint) {
    slide.addText(primaryKpi.hint, {
      x: 1.0,
      y: heroCursorY,
      w: 4.45,
      h: Math.max(0.6, 1.58 + mainH - heroCursorY - 0.2),
      valign: 'top',
      fontFace: PPTX_FONT_SANS,
      fontSize: 11.5,
      color: tokens.coverInkMuted,
    });
  }

  // 右侧洞察面板（可选次要指标卡 + 结构化要点）
  const rightX = 6.06;
  const rightW = 6.62;
  let bulletsTopY = 1.58;
  let bulletsCardH = mainH;

  if (secondaryKpis.length > 0) {
    const miniGap = 0.2;
    const miniW =
      (rightW - miniGap * (secondaryKpis.length - 1)) / secondaryKpis.length;
    secondaryKpis.forEach((sk, idx) => {
      const mx = rightX + idx * (miniW + miniGap);
      slide.addShape(pptx.ShapeType.roundRect, {
        x: mx,
        y: 1.58,
        w: miniW,
        h: 1.38,
        fill: { color: tokens.surface },
        line: { color: tokens.border, pt: 1 },
        rectRadius: 0.08,
      });
      slide.addText(sk.label, {
        x: mx + 0.2,
        y: 1.72,
        w: miniW - 0.4,
        h: 0.28,
        fontFace: PPTX_FONT_SANS,
        fontSize: 10.5,
        color: tokens.muted,
      });
      slide.addText(sk.value, {
        x: mx + 0.2,
        y: 2.04,
        w: miniW - 0.4,
        h: 0.48,
        fontFace: PPTX_FONT_MONO,
        fontSize: 20,
        bold: true,
        color: tokens.ink,
      });
      if (sk.delta) {
        slide.addText(sk.delta, {
          x: mx + 0.2,
          y: 2.56,
          w: miniW - 0.4,
          h: 0.26,
          fontFace: PPTX_FONT_MONO,
          fontSize: 9.5,
          bold: true,
          color: tokens.accentInk,
        });
      }
    });
    bulletsTopY = 3.16;
    bulletsCardH = mainH - 1.58;
  }

  slide.addShape(pptx.ShapeType.roundRect, {
    x: rightX,
    y: bulletsTopY,
    w: rightW,
    h: bulletsCardH,
    fill: { color: tokens.surface },
    line: { color: tokens.border, pt: 1 },
    rectRadius: 0.08,
  });
  slide.addText('关键驱动因素与业务拆解', {
    x: rightX + 0.26,
    y: bulletsTopY + 0.2,
    w: rightW - 0.52,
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
        options: { bullet: true, breakLine: true, paraSpaceAfter: 9 },
      })),
      {
        x: rightX + 0.26,
        y: bulletsTopY + 0.62,
        w: rightW - 0.52,
        h: bulletsCardH - 0.8,
        valign: 'top',
        fontFace: PPTX_FONT_SANS,
        fontSize: 12,
        color: tokens.ink2,
      },
    );
  }

  if (spec.takeaway) {
    renderTakeawayBanner(pptx, slide, spec.takeaway, tokens, {
      y: 5.95,
      h: 0.75,
      prefix: '核心结论：',
    });
  }
}

/**
 * 渲染非对称 Bento 视觉网格版式（bento_grid：1 大主卡 + 2~4 辅卡）
 */
function renderBentoGridLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  tokens: PptxHexTokens,
): void {
  const rawItems = (spec.bentoItems || []).slice(0, 5);
  if (rawItems.length === 0) return;

  const highlightIdx = Math.max(
    0,
    rawItems.findIndex((it) => it.highlight),
  );
  const spotlight: SlideBentoItem = rawItems[highlightIdx]!;
  const rest = rawItems.filter((_, idx) => idx !== highlightIdx);

  const mainH = spec.takeaway ? 4.18 : 5.05;
  const spotW = rest.length > 0 ? 4.8 : 12.03;

  // 左侧大主卡（深色焦点容器）
  slide.addShape(pptx.ShapeType.roundRect, {
    x: 0.65,
    y: 1.58,
    w: spotW,
    h: mainH,
    fill: { color: tokens.coverBg },
    line: { color: tokens.coverDecorA, pt: 1 },
    rectRadius: 0.1,
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: 0.65,
    y: 1.58,
    w: spotW,
    h: 0.08,
    fill: { color: tokens.coverAccent },
    line: { color: tokens.coverAccent, pt: 0 },
  });

  let spotY = 1.9;
  if (spotlight.tag) {
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 0.95,
      y: spotY,
      w: Math.min(2.4, spotW - 0.6),
      h: 0.32,
      fill: { color: tokens.coverSurface },
      line: { color: tokens.coverAccent, pt: 0.5 },
      rectRadius: 0.12,
    });
    slide.addText(spotlight.tag, {
      x: 1.05,
      y: spotY + 0.03,
      w: Math.min(2.2, spotW - 0.8),
      h: 0.26,
      fontFace: PPTX_FONT_MONO,
      fontSize: 9.5,
      bold: true,
      color: tokens.coverAccent,
    });
    spotY += 0.48;
  }
  if (spotlight.metric) {
    slide.addText(spotlight.metric, {
      x: 0.95,
      y: spotY,
      w: spotW - 0.6,
      h: 0.86,
      fontFace: PPTX_FONT_MONO,
      fontSize: 32,
      bold: true,
      color: tokens.coverAccent,
    });
    spotY += 0.94;
  }
  slide.addText(spotlight.title, {
    x: 0.95,
    y: spotY,
    w: spotW - 0.6,
    h: 0.54,
    fontFace: PPTX_FONT_SANS,
    fontSize: 16,
    bold: true,
    color: tokens.coverInk,
  });
  slide.addText(spotlight.detail, {
    x: 0.95,
    y: spotY + 0.58,
    w: spotW - 0.6,
    h: Math.max(0.7, 1.58 + mainH - spotY - 0.78),
    valign: 'top',
    fontFace: PPTX_FONT_SANS,
    fontSize: 11.5,
    color: tokens.coverInkMuted,
  });

  // 右侧非对称辅卡排列
  if (rest.length > 0) {
    const rightX = 5.68;
    const rightW = 7.0;
    const gap = 0.2;

    const drawSecondaryCard = (
      item: SlideBentoItem,
      x: number,
      y: number,
      w: number,
      h: number,
    ) => {
      slide.addShape(pptx.ShapeType.roundRect, {
        x,
        y,
        w,
        h,
        fill: { color: tokens.surface },
        line: { color: tokens.border, pt: 1 },
        rectRadius: 0.08,
      });
      let cy = y + 0.2;
      if (item.tag) {
        slide.addText(item.tag.toUpperCase(), {
          x: x + 0.22,
          y: cy,
          w: w - 0.44,
          h: 0.22,
          fontFace: PPTX_FONT_MONO,
          fontSize: 8.5,
          bold: true,
          color: tokens.accent,
        });
        cy += 0.24;
      }
      if (item.metric) {
        slide.addText(item.metric, {
          x: x + 0.22,
          y: cy,
          w: w - 0.44,
          h: 0.48,
          fontFace: PPTX_FONT_MONO,
          fontSize: 20,
          bold: true,
          color: tokens.ink,
        });
        cy += 0.5;
      }
      slide.addText(item.title, {
        x: x + 0.22,
        y: cy,
        w: w - 0.44,
        h: 0.34,
        fontFace: PPTX_FONT_SANS,
        fontSize: 13,
        bold: true,
        color: tokens.ink,
      });
      slide.addText(item.detail, {
        x: x + 0.22,
        y: cy + 0.38,
        w: w - 0.44,
        h: Math.max(0.45, y + h - cy - 0.52),
        valign: 'top',
        fontFace: PPTX_FONT_SANS,
        fontSize: 10.5,
        color: tokens.ink2,
      });
    };

    if (rest.length <= 2) {
      const cardH = (mainH - gap * (rest.length - 1)) / rest.length;
      rest.forEach((item, idx) => {
        drawSecondaryCard(
          item,
          rightX,
          1.58 + idx * (cardH + gap),
          rightW,
          cardH,
        );
      });
    } else if (rest.length === 3) {
      const rowH = (mainH - gap) / 2;
      drawSecondaryCard(rest[0]!, rightX, 1.58, rightW, rowH);
      const halfW = (rightW - gap) / 2;
      drawSecondaryCard(rest[1]!, rightX, 1.58 + rowH + gap, halfW, rowH);
      drawSecondaryCard(
        rest[2]!,
        rightX + halfW + gap,
        1.58 + rowH + gap,
        halfW,
        rowH,
      );
    } else {
      const rowH = (mainH - gap) / 2;
      const halfW = (rightW - gap) / 2;
      rest.slice(0, 4).forEach((item, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        drawSecondaryCard(
          item,
          rightX + col * (halfW + gap),
          1.58 + row * (rowH + gap),
          halfW,
          rowH,
        );
      });
    }
  }

  if (spec.takeaway) {
    renderTakeawayBanner(pptx, slide, spec.takeaway, tokens, {
      y: 5.95,
      h: 0.75,
      prefix: '核心结论：',
    });
  }
}

function renderChartSplitLayout(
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

function renderComparisonTableLayout(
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

function renderTwoColumnLayout(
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

/**
 * 渲染带水平连接轨道与圆形里程碑节点的路线图（timeline）
 */
function renderTimelineLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  tokens: PptxHexTokens,
): void {
  const steps = (spec.steps || []).slice(0, 5);
  const count = Math.max(1, steps.length);
  const gap = 0.2;
  const cardW = (12.03 - gap * (count - 1)) / count;
  const railY = 1.98;
  const cardY = 2.48;
  const cardH = spec.takeaway ? 3.28 : 4.12;
  const detailH = spec.takeaway ? 1.55 : 2.38;

  // 水平连接轨道
  if (count > 1) {
    const startX = 0.65 + cardW / 2;
    const endX = 0.65 + (count - 1) * (cardW + gap) + cardW / 2;
    slide.addShape(pptx.ShapeType.line, {
      x: startX,
      y: railY,
      w: endX - startX,
      h: 0,
      line: { color: tokens.accent, pt: 2 },
    });
  }

  steps.forEach((step, sIdx) => {
    const x = 0.65 + sIdx * (cardW + gap);
    const centerX = x + cardW / 2;

    // 圆形序号里程碑节点
    slide.addShape(pptx.ShapeType.ellipse, {
      x: centerX - 0.24,
      y: railY - 0.24,
      w: 0.48,
      h: 0.48,
      fill: { color: tokens.accent },
      line: { color: tokens.surface, pt: 2 },
    });
    slide.addText(String(sIdx + 1).padStart(2, '0'), {
      x: centerX - 0.24,
      y: railY - 0.16,
      w: 0.48,
      h: 0.32,
      align: 'center',
      fontFace: PPTX_FONT_MONO,
      fontSize: 10.5,
      bold: true,
      color: 'FFFFFF',
    });

    // 阶段卡片
    slide.addShape(pptx.ShapeType.roundRect, {
      x,
      y: cardY,
      w: cardW,
      h: cardH,
      fill: { color: tokens.surface },
      line: { color: tokens.border, pt: 1 },
      rectRadius: 0.08,
    });
    slide.addShape(pptx.ShapeType.roundRect, {
      x: x + 0.18,
      y: cardY + 0.2,
      w: Math.min(cardW - 0.36, 1.55),
      h: 0.32,
      fill: { color: tokens.accentSoft },
      line: { color: tokens.accentSoft, pt: 0 },
      rectRadius: 0.06,
    });
    slide.addText(step.phase, {
      x: x + 0.18,
      y: cardY + 0.23,
      w: Math.min(cardW - 0.36, 1.55),
      h: 0.26,
      align: 'center',
      fontFace: PPTX_FONT_MONO,
      fontSize: 9.5,
      bold: true,
      color: tokens.accentInk,
    });
    slide.addText(step.title, {
      x: x + 0.18,
      y: cardY + 0.68,
      w: cardW - 0.36,
      h: 0.68,
      valign: 'top',
      fontFace: PPTX_FONT_SANS,
      fontSize: 13,
      bold: true,
      color: tokens.ink,
    });
    slide.addText(step.detail, {
      x: x + 0.18,
      y: cardY + 1.42,
      w: cardW - 0.36,
      h: detailH,
      valign: 'top',
      fontFace: PPTX_FONT_SANS,
      fontSize: 11,
      color: tokens.ink2,
    });
  });

  if (spec.takeaway) {
    renderTakeawayBanner(pptx, slide, spec.takeaway, tokens, {
      y: 5.95,
      h: 0.75,
      prefix: '核心结论：',
    });
  }
}

/**
 * 渲染战略金句 / 客户原声聚焦版式（quote_spotlight）
 */
function renderQuoteSpotlightLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  tokens: PptxHexTokens,
): void {
  const boxH = spec.takeaway ? 4.12 : 4.98;
  slide.addShape(pptx.ShapeType.roundRect, {
    x: 0.65,
    y: 1.6,
    w: 12.03,
    h: boxH,
    fill: { color: tokens.coverBg },
    line: { color: tokens.coverDecorA, pt: 1 },
    rectRadius: 0.12,
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: 0.65,
    y: 1.6,
    w: 0.14,
    h: boxH,
    fill: { color: tokens.coverAccent },
    line: { color: tokens.coverAccent, pt: 0 },
  });

  slide.addText('“', {
    x: 1.12,
    y: 1.72,
    w: 1.2,
    h: 1.0,
    fontFace: PPTX_FONT_SANS,
    fontSize: 64,
    bold: true,
    color: tokens.coverAccent,
  });

  const quoteBody = spec.subtitle || spec.title;
  slide.addText(quoteBody, {
    x: 1.35,
    y: 2.55,
    w: 10.65,
    h: 1.75,
    valign: 'top',
    fontFace: PPTX_FONT_SANS,
    fontSize: 22,
    bold: true,
    color: tokens.coverInk,
  });

  slide.addShape(pptx.ShapeType.rect, {
    x: 1.35,
    y: 1.6 + boxH - 1.05,
    w: 1.1,
    h: 0.06,
    fill: { color: tokens.coverAccent },
    line: { color: tokens.coverAccent, pt: 0 },
  });

  const attribution = spec.quoteAuthor
    ? `—  ${spec.quoteAuthor}`
    : spec.kicker
      ? `—  ${spec.kicker}`
      : '—  核心战略洞察';
  slide.addText(attribution, {
    x: 1.35,
    y: 1.6 + boxH - 0.84,
    w: 10.4,
    h: 0.42,
    fontFace: PPTX_FONT_MONO,
    fontSize: 12,
    bold: true,
    color: tokens.coverAccent,
  });

  if (spec.takeaway) {
    renderTakeawayBanner(pptx, slide, spec.takeaway, tokens, {
      y: 5.95,
      h: 0.75,
      prefix: '核心结论：',
    });
  }
}

function renderSummaryLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  tokens: PptxHexTokens,
): void {
  const bullets = (spec.bullets || []).slice(0, 6);
  const rowH = Math.min(0.72, 4.1 / Math.max(1, bullets.length));
  bullets.forEach((b, bIdx) => {
    const y = 1.62 + bIdx * (rowH + 0.1);
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 0.65,
      y,
      w: 12.03,
      h: rowH,
      fill: { color: tokens.surface },
      line: { color: tokens.border, pt: 1 },
      rectRadius: 0.08,
    });
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 0.85,
      y: y + (rowH - 0.36) / 2,
      w: 0.48,
      h: 0.36,
      fill: { color: tokens.accentSoft },
      line: { color: tokens.accentSoft, pt: 0 },
      rectRadius: 0.06,
    });
    slide.addText(String(bIdx + 1).padStart(2, '0'), {
      x: 0.85,
      y: y + (rowH - 0.28) / 2,
      w: 0.48,
      h: 0.28,
      align: 'center',
      fontFace: PPTX_FONT_MONO,
      fontSize: 10.5,
      bold: true,
      color: tokens.accentInk,
    });
    slide.addText(b, {
      x: 1.5,
      y: y + 0.06,
      w: 10.95,
      h: rowH - 0.12,
      valign: 'middle',
      fontFace: PPTX_FONT_SANS,
      fontSize: 12.5,
      color: tokens.ink,
    });
  });

  if (spec.takeaway) {
    renderTakeawayBanner(pptx, slide, spec.takeaway, tokens, {
      y: 5.95,
      h: 0.78,
      prefix: '核心行动建议：',
    });
  }
}

/**
 * 分发渲染 14 种内页正文版式（cover 与 section_divider 由 pptx-chrome 处理）
 */
export function renderPptxContentLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  theme: PresentationThemePalette,
  tokens: PptxHexTokens,
  visualPath?: string,
): void {
  switch (spec.layout) {
    case 'agenda':
      renderAgendaLayout(pptx, slide, spec, tokens);
      return;
    case 'kpi_grid':
      renderKpiGridLayout(pptx, slide, spec, tokens);
      return;
    case 'hero_metric':
      renderHeroMetricLayout(pptx, slide, spec, tokens);
      return;
    case 'bento_grid':
      renderBentoGridLayout(pptx, slide, spec, tokens);
      return;
    case 'chart_split':
      renderChartSplitLayout(pptx, slide, spec, theme, tokens);
      return;
    case 'comparison_table':
      if (spec.table) {
        renderComparisonTableLayout(pptx, slide, spec, tokens);
        return;
      }
      break;
    case 'two_column':
      if (spec.columns) {
        renderTwoColumnLayout(pptx, slide, spec, tokens);
        return;
      }
      break;
    case 'timeline':
      renderTimelineLayout(pptx, slide, spec, tokens);
      return;
    case 'quote_spotlight':
      renderQuoteSpotlightLayout(pptx, slide, spec, tokens);
      return;
    case 'image_text_split':
      renderImageTextSplitLayout(pptx, slide, spec, tokens, visualPath);
      return;
    case 'funnel_flow':
      if (spec.funnel && spec.funnel.stages.length >= 2) {
        renderFunnelFlowLayout(pptx, slide, spec, theme, tokens);
        return;
      }
      break;
    case 'layered_architecture':
      if (spec.architecture && spec.architecture.layers.length >= 2) {
        renderLayeredArchitectureLayout(pptx, slide, spec, theme, tokens);
        return;
      }
      break;
    case 'quadrant_matrix':
      if (spec.quadrant) {
        renderQuadrantMatrixLayout(pptx, slide, spec, theme, tokens);
        return;
      }
      break;
    default:
      break;
  }
  renderSummaryLayout(pptx, slide, spec, tokens);
}
