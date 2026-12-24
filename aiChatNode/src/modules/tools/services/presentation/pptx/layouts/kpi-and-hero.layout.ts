import type PptxGenJS from 'pptxgenjs';
import type { PresentationSlideSpec } from '../../../../types/presentation.types';
import {
  PPTX_FONT_MONO,
  PPTX_FONT_SANS,
  renderTakeawayBanner,
  type PptxHexTokens,
} from '../pptx-chrome';

/**
 * 渲染多指标卡片网格版式（kpi_grid）
 */
export function renderKpiGridLayout(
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
export function renderHeroMetricLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  tokens: PptxHexTokens,
): void {
  const mainH = spec.takeaway ? 4.18 : 5.05;
  const primaryKpi = spec.kpis?.[0];
  const secondaryKpis = (spec.kpis || []).slice(1, 3);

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
