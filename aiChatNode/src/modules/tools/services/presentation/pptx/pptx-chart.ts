import type PptxGenJS from 'pptxgenjs';
import type { PresentationSlideSpec } from '../../../types/presentation.types';
import {
  toPptHex,
  type PresentationThemePalette,
} from '../../presentation-themes';
import {
  PPTX_FONT_MONO,
  PPTX_FONT_SANS,
  type PptxHexTokens,
} from './pptx-chrome';

/**
 * 在 .pptx 幻灯片中渲染 100% 原生可编辑 Office 图表，并可选叠加目标参考虚线
 */
export function renderNativeChart(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  theme: PresentationThemePalette,
  tokens: PptxHexTokens,
): void {
  const chart = spec.chart;
  if (!chart) return;

  const chartColors = theme.chartPalette.map(toPptHex);
  const data = chart.series.map((s) => ({
    name: s.name,
    labels: chart.categories,
    values: s.values,
  }));

  const chartBox = { x: 0.8, y: 1.65, w: 6.7, h: 4.9 };

  const commonOpts: PptxGenJS.IChartOpts = {
    ...chartBox,
    showTitle: Boolean(chart.title),
    title: chart.title || '',
    titleFontFace: PPTX_FONT_SANS,
    titleFontSize: 12,
    titleColor: tokens.ink,
    showLegend: chart.series.length > 1 || chart.chartType === 'pie',
    legendPos: 'b',
    legendFontFace: PPTX_FONT_SANS,
    legendFontSize: 9.5,
    legendColor: tokens.ink2,
    chartColors,
    catAxisLabelColor: tokens.ink2,
    catAxisLabelFontFace: PPTX_FONT_SANS,
    catAxisLabelFontSize: 9.5,
    valAxisLabelColor: tokens.muted,
    valAxisLabelFontFace: PPTX_FONT_MONO,
    valAxisLabelFontSize: 9,
    valGridLine: { color: tokens.border, style: 'dash', size: 0.75 },
    catGridLine: { style: 'none' },
    showValue: chart.series.length <= 2,
    dataLabelFontFace: PPTX_FONT_MONO,
    dataLabelFontSize: 8.5,
    dataLabelColor: tokens.ink,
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

  // 可选目标基准参考虚线与胶囊标注（柱状图/折线图适用）
  if (chart.targetLine && chart.chartType !== 'pie') {
    const allVals = [
      ...chart.series.flatMap((s) => s.values),
      chart.targetLine.value,
    ];
    const maxVal = Math.max(1, ...allVals);
    const ratio = Math.max(0.08, Math.min(0.92, chart.targetLine.value / maxVal));
    const unitSuffix = chart.unit ? ` ${chart.unit}` : '';
    const badgeText = chart.targetLine.label
      ? `${chart.targetLine.label} (${chart.targetLine.value}${unitSuffix})`
      : `目标基准 ${chart.targetLine.value}${unitSuffix}`;

    if (chart.chartType === 'bar_horizontal') {
      const plotLeft = chartBox.x + 1.2;
      const plotW = chartBox.w - 1.5;
      const lineX = plotLeft + plotW * ratio;
      slide.addShape(pptx.ShapeType.line, {
        x: lineX,
        y: chartBox.y + 0.55,
        w: 0,
        h: chartBox.h - 1.25,
        line: { color: tokens.accent, pt: 1.5, dashType: 'dash' },
      });
    } else {
      const plotTop = chartBox.y + 0.6;
      const plotBottom = chartBox.y + chartBox.h - 0.85;
      const lineY = plotBottom - (plotBottom - plotTop) * ratio;
      slide.addShape(pptx.ShapeType.line, {
        x: chartBox.x + 0.65,
        y: lineY,
        w: chartBox.w - 0.9,
        h: 0,
        line: { color: tokens.accent, pt: 1.5, dashType: 'dash' },
      });
    }

    slide.addShape(pptx.ShapeType.roundRect, {
      x: chartBox.x + chartBox.w - 2.35,
      y: chartBox.y + 0.08,
      w: 2.25,
      h: 0.3,
      fill: { color: tokens.accentSoft },
      line: { color: tokens.accent, pt: 0.6 },
      rectRadius: 0.12,
    });
    slide.addText(badgeText, {
      x: chartBox.x + chartBox.w - 2.32,
      y: chartBox.y + 0.1,
      w: 2.18,
      h: 0.26,
      align: 'center',
      fontFace: PPTX_FONT_MONO,
      fontSize: 8.5,
      bold: true,
      color: tokens.accentInk,
    });
  }
}
