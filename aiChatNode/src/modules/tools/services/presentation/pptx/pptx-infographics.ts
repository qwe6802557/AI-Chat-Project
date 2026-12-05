import type PptxGenJS from 'pptxgenjs';
import type {
  PresentationSlideSpec,
  SlideFunnelStage,
  SlideQuadrantCell,
} from '../../../types/presentation.types';
import {
  buildTonalAccentSteps,
  resolveInkOnColor,
  toPptHex,
  type PresentationThemePalette,
} from '../../presentation-themes';
import {
  PPTX_FONT_MONO,
  PPTX_FONT_SANS,
  renderTakeawayBanner,
  type PptxHexTokens,
} from './pptx-chrome';

/**
 * 确定性计算漏斗相邻阶段转化率（仅在显式提供或两级均具真实正数时输出，绝不虚构）
 */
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

/**
 * 确定性提取或计算端到端漏斗总转化摘要（无真实数值时返回 null）
 */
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
  if (stages.length >= 2 && firstVal && lastVal && firstVal > 0 && lastVal > 0) {
    const pct = (lastVal / firstVal) * 100;
    const formatted =
      pct >= 10 ? `${pct.toFixed(1)}%` : `${pct.toFixed(2)}%`;
    return {
      label: summaryLabel || '全链路转化率',
      value: formatted,
    };
  }
  return null;
}

/**
 * 版式 14：转化漏斗图（非对称 62:34 画廊分栏，倒梯形形状与正向文本严格分层防倒字）
 */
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

  // 左侧主漏斗区域（含右侧对齐指标遥测轨）
  const funnelAreaX = 0.65;
  const funnelAreaW = hasRightPanel ? 7.62 : 12.03;
  const metricRailW = hasRightPanel ? 2.15 : 2.85;
  const maxTrapW = funnelAreaW - metricRailW - 0.28;
  const minTrapW = maxTrapW * 0.46;
  const centerX = funnelAreaX + maxTrapW / 2;
  const railX = funnelAreaX + maxTrapW + 0.28;

  stages.forEach((st, idx) => {
    const sw = swatches[idx]!;
    const ratio = n === 1 ? 0 : idx / (n - 1);
    const trapW = maxTrapW - (maxTrapW - minTrapW) * ratio;
    const trapX = centerX - trapW / 2;
    const y = stageTop + idx * (rowH + gapY);

    // 独立倒梯形形状（flipV: true），不直接挂载文字避免 Office 倒字
    slide.addShape(pptx.ShapeType.trapezoid, {
      x: trapX,
      y,
      w: trapW,
      h: rowH,
      flipV: true,
      fill: { color: toPptHex(sw.bg) },
      line: { color: toPptHex(sw.border), pt: idx === 0 ? 0 : 1 },
    });

    // 梯形内部独立正向文字层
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

    // 右侧水平细引导线 -> 等宽数值与阶段转化率遥测轨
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
      line: { color: idx === 0 ? tokens.accent : tokens.border, pt: idx === 0 ? 1.2 : 0.9 },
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

  // 右侧 34% 转化诊断卡片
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

/**
 * 版式 15：分层架构图（3~5 层横向模块化积木栈 + 0~2 条纵向横切治理柱）
 */
export function renderLayeredArchitectureLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  theme: PresentationThemePalette,
  tokens: PptxHexTokens,
): void {
  const arch = spec.architecture;
  if (!arch || arch.layers.length < 2) return;

  const layers = arch.layers.slice(0, 5);
  const pillars = (arch.crossCuttingPillars || []).slice(0, 2);
  const n = layers.length;
  const swatches = buildTonalAccentSteps(theme, n);

  const areaTop = 1.52;
  const areaH = spec.takeaway ? 4.28 : 5.16;
  const startX = 0.65;
  const totalW = 12.03;

  const pillarGap = 0.14;
  const pillarW = pillars.length === 1 ? 1.72 : pillars.length === 2 ? 1.38 : 0;
  const pillarsTotalW =
    pillars.length > 0
      ? pillars.length * pillarW + (pillars.length - 1) * pillarGap + 0.22
      : 0;
  const stackW = totalW - pillarsTotalW;

  const rowGap = n >= 5 ? 0.11 : 0.14;
  const rowH = (areaH - rowGap * (n - 1)) / n;
  const anchorW = Math.min(2.38, stackW * 0.24);

  layers.forEach((layer, idx) => {
    const sw = swatches[idx]!;
    const y = areaTop + idx * (rowH + rowGap);
    const isHi = Boolean(layer.highlight);

    // 外层行容器
    slide.addShape(pptx.ShapeType.roundRect, {
      x: startX,
      y,
      w: stackW,
      h: rowH,
      fill: { color: isHi ? tokens.accentSoft : tokens.surface },
      line: { color: isHi ? tokens.accent : tokens.border, pt: isHi ? 1.4 : 1 },
      rectRadius: 0.08,
    });

    // 左侧架构层锚点标签区
    const accentOn = resolveInkOnColor(theme.accent);
    const anchorBg = isHi ? tokens.accent : toPptHex(sw.bg);
    const anchorText = isHi ? toPptHex(accentOn.text) : toPptHex(sw.text);
    const anchorMuted = isHi ? toPptHex(accentOn.muted) : toPptHex(sw.muted);
    slide.addShape(pptx.ShapeType.roundRect, {
      x: startX + 0.08,
      y: y + 0.08,
      w: anchorW,
      h: rowH - 0.16,
      fill: { color: anchorBg },
      line: { color: isHi ? tokens.accent : toPptHex(sw.border), pt: 0.8 },
      rectRadius: 0.06,
    });

    slide.addText(`L${idx + 1}`, {
      x: startX + 0.18,
      y: y + 0.13,
      w: 0.45,
      h: 0.2,
      fontFace: PPTX_FONT_MONO,
      fontSize: 9,
      bold: true,
      color: anchorMuted,
    });

    const showLayerSub = Boolean(layer.subtitle) && rowH >= 0.92;
    slide.addText(layer.name, {
      x: startX + 0.18,
      y: showLayerSub ? y + 0.32 : y + 0.28,
      w: anchorW - 0.2,
      h: showLayerSub ? 0.34 : rowH - 0.4,
      valign: showLayerSub ? 'top' : 'middle',
      fontFace: PPTX_FONT_SANS,
      fontSize: n >= 5 ? 11 : 12.2,
      bold: true,
      color: anchorText,
    });

    if (showLayerSub && layer.subtitle) {
      slide.addText(layer.subtitle, {
        x: startX + 0.18,
        y: y + rowH - 0.34,
        w: anchorW - 0.2,
        h: 0.24,
        fontFace: PPTX_FONT_SANS,
        fontSize: 8.8,
        color: anchorMuted,
      });
    }

    // 右侧均分能力模块卡片
    const mods = layer.modules.slice(0, 5);
    const modsStartX = startX + anchorW + 0.2;
    const modsAvailW = stackW - anchorW - 0.32;
    const modGap = 0.1;
    const modW = (modsAvailW - modGap * Math.max(0, mods.length - 1)) / Math.max(1, mods.length);

    mods.forEach((mod, mIdx) => {
      const mx = modsStartX + mIdx * (modW + modGap);
      const my = y + 0.1;
      const mh = rowH - 0.2;

      slide.addShape(pptx.ShapeType.roundRect, {
        x: mx,
        y: my,
        w: modW,
        h: mh,
        fill: { color: isHi ? tokens.surface : tokens.subtle },
        line: { color: isHi ? tokens.accent : tokens.border, pt: 0.8 },
        rectRadius: 0.06,
      });

      const showDetail = Boolean(mod.detail) && mh >= 0.68;
      slide.addText(mod.name, {
        x: mx + 0.1,
        y: showDetail ? my + 0.08 : my + 0.05,
        w: modW - 0.2,
        h: showDetail ? mh * 0.45 : mh - 0.1,
        align: 'center',
        valign: 'middle',
        fontFace: PPTX_FONT_SANS,
        fontSize: mods.length >= 4 || n >= 5 ? 10 : 11,
        bold: true,
        color: tokens.ink,
      });

      if (showDetail && mod.detail) {
        slide.addText(mod.detail, {
          x: mx + 0.08,
          y: my + mh * 0.5,
          w: modW - 0.16,
          h: mh * 0.44,
          align: 'center',
          valign: 'top',
          fontFace: PPTX_FONT_SANS,
          fontSize: 8.6,
          color: tokens.muted,
        });
      }
    });

    // 层间纵向极简衔接线
    if (idx < n - 1) {
      const tickX = startX + 0.08 + anchorW / 2;
      slide.addShape(pptx.ShapeType.line, {
        x: tickX,
        y: y + rowH + 0.01,
        w: 0,
        h: Math.max(0.06, rowGap - 0.02),
        line: { color: tokens.accent, pt: 1.1 },
      });
    }
  });

  // 右侧纵贯全层的横切治理柱
  if (pillars.length > 0) {
    const pillarsOriginX = startX + stackW + 0.22;
    pillars.forEach((pillar, pIdx) => {
      const px = pillarsOriginX + pIdx * (pillarW + pillarGap);
      slide.addShape(pptx.ShapeType.roundRect, {
        x: px,
        y: areaTop,
        w: pillarW,
        h: areaH,
        fill: { color: tokens.subtle },
        line: { color: tokens.border, pt: 1 },
        rectRadius: 0.08,
      });
      slide.addShape(pptx.ShapeType.rect, {
        x: px,
        y: areaTop,
        w: pillarW,
        h: 0.07,
        fill: { color: tokens.accent },
        line: { color: tokens.accent, pt: 0 },
      });
      slide.addText('CROSS-CUT', {
        x: px + 0.1,
        y: areaTop + 0.16,
        w: pillarW - 0.2,
        h: 0.2,
        align: 'center',
        fontFace: PPTX_FONT_MONO,
        fontSize: 8.2,
        bold: true,
        color: tokens.accentInk,
      });
      slide.addText(pillar.title, {
        x: px + 0.1,
        y: areaTop + 0.38,
        w: pillarW - 0.2,
        h: 0.56,
        align: 'center',
        valign: 'middle',
        fontFace: PPTX_FONT_SANS,
        fontSize: 11,
        bold: true,
        color: tokens.ink,
      });

      const items = (pillar.items || []).slice(0, 4);
      if (items.length > 0) {
        const listTop = areaTop + 1.06;
        const availH = areaH - 1.2;
        const itemH = Math.min(0.76, availH / items.length);
        items.forEach((text, iIdx) => {
          const iy = listTop + iIdx * itemH;
          slide.addShape(pptx.ShapeType.roundRect, {
            x: px + 0.12,
            y: iy + 0.04,
            w: pillarW - 0.24,
            h: itemH - 0.1,
            fill: { color: tokens.surface },
            line: { color: tokens.border, pt: 0.75 },
            rectRadius: 0.05,
          });
          slide.addText(text, {
            x: px + 0.16,
            y: iy + 0.06,
            w: pillarW - 0.32,
            h: itemH - 0.14,
            align: 'center',
            valign: 'middle',
            fontFace: PPTX_FONT_SANS,
            fontSize: 9.2,
            color: tokens.ink2,
          });
        });
      }
    });
  }

  if (spec.takeaway) {
    renderTakeawayBanner(pptx, slide, spec.takeaway, tokens, {
      y: 5.95,
      h: 0.78,
      prefix: '架构要点：',
    });
  }
}

/**
 * 版式 16：四象限战略矩阵（结构化 2x2 槽位矩阵 + 双向坐标轴，100% 零重叠）
 */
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

  // 左侧纵向 Y 轴线与端点标签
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

  // 底部横向 X 轴线与端点标签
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

  // 渲染 4 个固定方位象限槽位
  const cells: Array<{ code: string; col: number; row: number; cell: SlideQuadrantCell }> = [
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

    // 象限头部：等宽编码 + 标题 + 策略标签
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

    // 头部细分隔线
    slide.addShape(pptx.ShapeType.line, {
      x: cx + 0.16,
      y: cy + 0.48,
      w: cellW - 0.32,
      h: 0,
      line: { color: isHi ? tokens.accent : tokens.border, pt: 0.6 },
    });

    // 象限条目（最多 4 项，零溢出排布）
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

      const titleText = entry.tag ? `${entry.title}  [${entry.tag}]` : entry.title;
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
