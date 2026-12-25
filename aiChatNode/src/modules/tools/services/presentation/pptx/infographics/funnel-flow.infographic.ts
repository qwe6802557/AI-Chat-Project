import type PptxGenJS from 'pptxgenjs';
import type {
  PresentationSlideSpec,
  SlideFunnelStage,
} from '../../../../types/presentation.types';
import {
  buildTonalAccentSteps,
  toPptHex,
  type PresentationThemePalette,
} from '../../../presentation-themes';
import {
  PPTX_FONT_MONO,
  PPTX_FONT_SANS,
  renderTakeawayBanner,
  type PptxHexTokens,
} from '../pptx-chrome';

/** 确定性计算漏斗相邻阶段转化率（仅在显式提供或两级均具真实正数时输出） */
export function resolveFunnelConversionRate(
  stages: SlideFunnelStage[],
  idx: number,
): string | undefined {
  const current = stages[idx];
  if (!current) return undefined;
  if (current.conversionRate) return current.conversionRate;
  if (idx === 0) return undefined;
  const prevVal = stages[idx - 1]?.numericValue;
  const currVal = current.numericValue;
  if (prevVal && currVal && prevVal > 0 && currVal > 0) {
    const pct = (currVal / prevVal) * 100;
    return pct >= 100 ? `${pct.toFixed(0)}%` : `${pct.toFixed(1)}%`;
  }
  return undefined;
}

/** 确定性提取或计算端到端漏斗总转化摘要（无真实数值时返回 null） */
export function resolveFunnelOverallSummary(
  stages: SlideFunnelStage[],
  summaryLabel?: string,
  summaryValue?: string,
): { label: string; value: string } | null {
  if (summaryValue) {
    return {
      label: summaryLabel || '端到端转化率',
      value: summaryValue,
    };
  }
  const firstVal = stages[0]?.numericValue;
  const lastVal = stages[stages.length - 1]?.numericValue;
  if (
    stages.length >= 2 &&
    firstVal &&
    lastVal &&
    firstVal > 0 &&
    lastVal > 0
  ) {
    const pct = (lastVal / firstVal) * 100;
    const formatted = pct >= 10 ? `${pct.toFixed(1)}%` : `${pct.toFixed(2)}%`;
    return {
      label: summaryLabel || '全链路转化率',
      value: formatted,
    };
  }
  return null;
}

/** 渲染转化漏斗图版式（非对称 62:34 分栏，倒梯形形状与正向文本分层防 Office 倒字） */
export function renderFunnelFlowLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  theme: PresentationThemePalette,
  tokens: PptxHexTokens,
): void {
  const funnel = spec.funnel;
  if (!funnel || funnel.stages.length < 2) return;

  const stages = funnel.stages.slice(0, 6);
  const n = stages.length;
  const swatches = buildTonalAccentSteps(theme, n);
  const bullets = (spec.bullets || []).slice(0, 4);
  const overall = resolveFunnelOverallSummary(
    stages,
    funnel.summaryLabel,
    funnel.summaryValue,
  );
  const hasRightPanel = bullets.length > 0 || Boolean(overall);

  const stageTop = 1.54;
  const stageH = spec.takeaway ? 4.24 : 5.12;
  const gapY = n >= 5 ? 0.09 : 0.13;
  const rowH = (stageH - gapY * (n - 1)) / n;

  const funnelAreaX = 0.65;
  const funnelAreaW = hasRightPanel ? 7.62 : 12.03;
  const metricRailW = hasRightPanel ? 2.15 : 2.85;
  const maxTrapW = funnelAreaW - metricRailW - 0.28;
  const minTrapW = maxTrapW * 0.46;
  const centerX = funnelAreaX + maxTrapW / 2;
  const railX = funnelAreaX + maxTrapW + 0.28;

  stages.forEach((st, idx) => {
    const sw = swatches[idx];
    const ratio = n === 1 ? 0 : idx / (n - 1);
    const trapW = maxTrapW - (maxTrapW - minTrapW) * ratio;
    const trapX = centerX - trapW / 2;
    const y = stageTop + idx * (rowH + gapY);

    slide.addShape(pptx.ShapeType.trapezoid, {
      x: trapX,
      y,
      w: trapW,
      h: rowH,
      flipV: true,
      fill: { color: toPptHex(sw.bg) },
      line: { color: toPptHex(sw.border), pt: idx === 0 ? 0 : 1 },
    });

    const innerPad = Math.min(0.45, trapW * 0.14);
    const textW = Math.max(1.2, trapW - innerPad * 2);
    const showNote = Boolean(st.note) && rowH >= 0.68;
    slide.addText(
      [
        {
          text: `${String(idx + 1).padStart(2, '0')}  `,
          options: {
            fontFace: PPTX_FONT_MONO,
            fontSize: n >= 5 ? 9.5 : 10.5,
            bold: true,
            color: toPptHex(sw.muted),
          },
        },
        {
          text: st.label,
          options: {
            fontFace: PPTX_FONT_SANS,
            fontSize: n >= 5 ? 11.5 : 13,
            bold: true,
            color: toPptHex(sw.text),
          },
        },
      ],
      {
        x: centerX - textW / 2,
        y: showNote ? y + 0.08 : y + 0.05,
        w: textW,
        h: showNote ? rowH * 0.48 : rowH - 0.1,
        align: 'center',
        valign: 'middle',
      },
    );

    if (showNote && st.note) {
      slide.addText(st.note, {
        x: centerX - textW / 2,
        y: y + rowH * 0.52,
        w: textW,
        h: rowH * 0.38,
        align: 'center',
        valign: 'top',
        fontFace: PPTX_FONT_SANS,
        fontSize: 9.2,
        color: toPptHex(sw.muted),
      });
    }

    const rightEdge = trapX + trapW - 0.08;
    const midY = y + rowH / 2;
    const leaderW = Math.max(0.18, railX - rightEdge - 0.06);
    slide.addShape(pptx.ShapeType.line, {
      x: rightEdge,
      y: midY,
      w: leaderW,
      h: 0,
      line: { color: tokens.border, pt: 0.9, dashType: 'dash' },
    });

    const convRate = resolveFunnelConversionRate(stages, idx);
    slide.addShape(pptx.ShapeType.roundRect, {
      x: railX,
      y: y + 0.04,
      w: metricRailW,
      h: rowH - 0.08,
      fill: { color: tokens.surface },
      line: {
        color: idx === 0 ? tokens.accent : tokens.border,
        pt: idx === 0 ? 1.2 : 0.9,
      },
      rectRadius: 0.06,
    });

    if (st.value && convRate) {
      slide.addText(st.value, {
        x: railX + 0.1,
        y: y + 0.08,
        w: metricRailW - 0.2,
        h: (rowH - 0.16) * 0.54,
        valign: 'middle',
        fontFace: PPTX_FONT_MONO,
        fontSize: n >= 5 ? 10.5 : 11.5,
        bold: true,
        color: tokens.ink,
      });
      slide.addText(`转化 ${convRate}`, {
        x: railX + 0.1,
        y: y + 0.08 + (rowH - 0.16) * 0.52,
        w: metricRailW - 0.2,
        h: (rowH - 0.16) * 0.44,
        valign: 'middle',
        fontFace: PPTX_FONT_MONO,
        fontSize: 9.2,
        bold: true,
        color: tokens.accentInk,
      });
    } else if (st.value || convRate) {
      slide.addText(st.value || `转化 ${convRate}`, {
        x: railX + 0.1,
        y: y + 0.08,
        w: metricRailW - 0.2,
        h: rowH - 0.16,
        valign: 'middle',
        fontFace: PPTX_FONT_MONO,
        fontSize: n >= 5 ? 10.5 : 11.5,
        bold: true,
        color: st.value ? tokens.ink : tokens.accentInk,
      });
    } else {
      slide.addText(`STAGE ${String(idx + 1).padStart(2, '0')}`, {
        x: railX + 0.1,
        y: y + 0.08,
        w: metricRailW - 0.2,
        h: rowH - 0.16,
        valign: 'middle',
        fontFace: PPTX_FONT_MONO,
        fontSize: 9.5,
        color: tokens.muted,
      });
    }
  });

  if (hasRightPanel) {
    const panelX = 8.54;
    const panelW = 4.14;
    slide.addShape(pptx.ShapeType.roundRect, {
      x: panelX,
      y: stageTop,
      w: panelW,
      h: stageH,
      fill: { color: tokens.surface },
      line: { color: tokens.border, pt: 1 },
      rectRadius: 0.1,
    });
    slide.addShape(pptx.ShapeType.rect, {
      x: panelX,
      y: stageTop,
      w: panelW,
      h: 0.07,
      fill: { color: tokens.accent },
      line: { color: tokens.accent, pt: 0 },
    });

    let cursorY = stageTop + 0.22;
    if (overall) {
      slide.addShape(pptx.ShapeType.roundRect, {
        x: panelX + 0.22,
        y: cursorY,
        w: panelW - 0.44,
        h: 0.96,
        fill: { color: tokens.accentSoft },
        line: { color: tokens.accent, pt: 0.9 },
        rectRadius: 0.08,
      });
      slide.addText(overall.label, {
        x: panelX + 0.36,
        y: cursorY + 0.1,
        w: panelW - 0.72,
        h: 0.24,
        fontFace: PPTX_FONT_SANS,
        fontSize: 9.5,
        bold: true,
        color: tokens.accentInk,
      });
      slide.addText(overall.value, {
        x: panelX + 0.36,
        y: cursorY + 0.36,
        w: panelW - 0.72,
        h: 0.5,
        fontFace: PPTX_FONT_MONO,
        fontSize: 22,
        bold: true,
        color: tokens.accent,
      });
      cursorY += 1.16;
    }

    slide.addText('转化瓶颈与优化洞察', {
      x: panelX + 0.24,
      y: cursorY,
      w: panelW - 0.48,
      h: 0.28,
      fontFace: PPTX_FONT_SANS,
      fontSize: 12,
      bold: true,
      color: tokens.ink,
    });
    cursorY += 0.38;

    const remainH = Math.max(1.2, stageTop + stageH - cursorY - 0.18);
    const itemH = Math.min(0.84, remainH / Math.max(1, bullets.length));
    bullets.forEach((b, bIdx) => {
      const by = cursorY + bIdx * itemH;
      slide.addShape(pptx.ShapeType.rect, {
        x: panelX + 0.26,
        y: by + 0.12,
        w: 0.08,
        h: 0.08,
        fill: { color: tokens.accent },
        line: { color: tokens.accent, pt: 0 },
      });
      slide.addText(b, {
        x: panelX + 0.44,
        y: by + 0.02,
        w: panelW - 0.66,
        h: itemH - 0.06,
        valign: 'top',
        fontFace: PPTX_FONT_SANS,
        fontSize: 10.8,
        color: tokens.ink2,
      });
    });
  }

  if (spec.takeaway) {
    renderTakeawayBanner(pptx, slide, spec.takeaway, tokens, {
      y: 5.95,
      h: 0.78,
      prefix: '转化结论：',
    });
  }
}
