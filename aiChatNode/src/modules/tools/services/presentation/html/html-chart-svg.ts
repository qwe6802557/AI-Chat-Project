import type { SlideChartSpec } from '../../../types/presentation.types';
import type { PresentationThemePalette } from '../../presentation-themes';

export function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatNumericLabel(val: number): string {
  if (!Number.isFinite(val)) return '0';
  if (Math.abs(val) >= 1000000) return `${(val / 10000).toFixed(1)}万`;
  if (Math.abs(val) >= 1000) return val.toLocaleString('en-US');
  return Number.isInteger(val) ? String(val) : val.toFixed(1);
}

/**
 * 渲染零外部依赖内联矢量 SVG 图表（支持柱状图、条形图、折线图、环形图与可选目标基准参考虚线）
 */
export function renderSvgChart(
  chart: SlideChartSpec,
  theme: PresentationThemePalette,
): string {
  const categories = chart.categories.slice(0, 10);
  const series = chart.series.slice(0, 3);
  if (categories.length === 0 || series.length === 0) {
    return `<div class="chart-empty">暂无有效图表数据</div>`;
  }

  const width = 560;
  const height = 310;
  const padL = 56;
  const padR = 24;
  const padT = 34;
  const padB = 48;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const legendHtml = series
    .map((s, idx) => {
      const color = theme.chartPalette[idx % theme.chartPalette.length]!;
      return `<span class="legend-item"><i class="legend-dot" style="background:${color}"></i>${escapeHtml(s.name)}</span>`;
    })
    .join('');

  if (chart.chartType === 'pie') {
    const firstSeries = series[0]!;
    const values = categories.map((_, idx) =>
      Math.max(0, Number(firstSeries.values[idx] ?? 0)),
    );
    const total = values.reduce((a, b) => a + b, 0) || 1;
    const cx = 175;
    const cy = 160;
    const r = 100;
    const innerR = 54;
    let startAngle = -Math.PI / 2;

    const slices = values.map((val, idx) => {
      const ratio = val / total;
      const angle = ratio * Math.PI * 2;
      const endAngle = startAngle + angle;
      const x1 = cx + r * Math.cos(startAngle);
      const y1 = cy + r * Math.sin(startAngle);
      const x2 = cx + r * Math.cos(endAngle);
      const y2 = cy + r * Math.sin(endAngle);
      const ix1 = cx + innerR * Math.cos(endAngle);
      const iy1 = cy + innerR * Math.sin(endAngle);
      const ix2 = cx + innerR * Math.cos(startAngle);
      const iy2 = cy + innerR * Math.sin(startAngle);
      const largeArc = angle > Math.PI ? 1 : 0;
      const color = theme.chartPalette[idx % theme.chartPalette.length]!;
      const d =
        ratio >= 0.999
          ? `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} Z`
          : `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} L ${ix1.toFixed(1)} ${iy1.toFixed(1)} A ${innerR} ${innerR} 0 ${largeArc} 0 ${ix2.toFixed(1)} ${iy2.toFixed(1)} Z`;
      startAngle = endAngle;
      return {
        d,
        color,
        label: categories[idx]!,
        val,
        pct: (ratio * 100).toFixed(1),
      };
    });

    const paths = slices
      .map(
        (s) =>
          `<path class="svg-pie-anim" d="${s.d}" fill="${s.color}" stroke="${theme.surfaceBg}" stroke-width="2" />`,
      )
      .join('');
    const pieLegend = slices
      .map(
        (s, idx) =>
          `<g transform="translate(310, ${52 + idx * 30})">
            <rect width="10" height="10" rx="2" fill="${s.color}" y="2"/>
            <text x="18" y="11" fill="${theme.inkPrimary}" font-size="12" font-weight="600">${escapeHtml(s.label)}</text>
            <text x="235" y="11" text-anchor="end" fill="${theme.inkSecondary}" font-size="12" class="mono">${s.pct}%</text>
          </g>`,
      )
      .join('');

    return `
      <div class="chart-wrap">
        <div class="chart-top">
          <span class="chart-title">${escapeHtml(chart.title || firstSeries.name)}</span>
          ${chart.unit ? `<span class="chart-unit mono">${escapeHtml(chart.unit)}</span>` : ''}
        </div>
        <svg viewBox="0 0 ${width} ${height}" class="chart-svg">
          ${paths}
          ${pieLegend}
        </svg>
      </div>`;
  }

  const allValues = series.flatMap((s) =>
    categories.map((_, idx) => Number(s.values[idx] ?? 0)),
  );
  if (chart.targetLine) {
    allValues.push(chart.targetLine.value);
  }
  const maxVal = Math.max(...allValues, 1);

  if (chart.chartType === 'bar_horizontal') {
    const barRowH = plotH / categories.length;
    const hPadL = 104;
    const hPlotW = width - hPadL - 54;
    const rowsSvg = categories
      .map((cat, idx) => {
        const val = Math.max(0, Number(series[0]!.values[idx] ?? 0));
        const w = Math.max(4, (val / maxVal) * hPlotW);
        const y = padT + idx * barRowH + barRowH * 0.22;
        const bh = Math.min(22, barRowH * 0.56);
        const color = theme.chartPalette[0]!;
        return `
          <text x="${hPadL - 10}" y="${y + bh / 2 + 4}" text-anchor="end" fill="${theme.inkSecondary}" font-size="11.5">${escapeHtml(cat.slice(0, 10))}</text>
          <rect class="svg-bar-h-anim" x="${hPadL}" y="${y}" width="${w.toFixed(1)}" height="${bh.toFixed(1)}" rx="4" fill="${color}" />
          <text x="${hPadL + w + 8}" y="${y + bh / 2 + 4}" fill="${theme.inkPrimary}" font-size="11" class="mono">${formatNumericLabel(val)}</text>`;
      })
      .join('');

    let targetSvg = '';
    if (chart.targetLine) {
      const tx = hPadL + Math.max(0, Math.min(1, chart.targetLine.value / maxVal)) * hPlotW;
      const tText = chart.targetLine.label
        ? `${chart.targetLine.label} ${formatNumericLabel(chart.targetLine.value)}`
        : `目标 ${formatNumericLabel(chart.targetLine.value)}`;
      targetSvg = `
        <line class="chart-target-line" x1="${tx.toFixed(1)}" y1="${padT - 8}" x2="${tx.toFixed(1)}" y2="${padT + plotH}" stroke="${theme.accent}" stroke-width="1.8" stroke-dasharray="5 4" />
        <text x="${Math.min(width - 12, tx + 4).toFixed(1)}" y="${padT - 12}" fill="${theme.accentInk}" font-size="10" font-weight="700" class="mono">${escapeHtml(tText)}</text>`;
    }

    return `
      <div class="chart-wrap">
        <div class="chart-top">
          <span class="chart-title">${escapeHtml(chart.title || series[0]!.name)}</span>
          <div class="chart-legend">${legendHtml}</div>
        </div>
        <svg viewBox="0 0 ${width} ${height}" class="chart-svg">${rowsSvg}${targetSvg}</svg>
      </div>`;
  }

  const gridLines = [0, 0.25, 0.5, 0.75, 1]
    .map((ratio) => {
      const y = padT + plotH - ratio * plotH;
      const tickVal = formatNumericLabel(maxVal * ratio);
      return `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="${theme.border}" stroke-dasharray="3 3" />
        <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="${theme.inkMuted}" font-size="10.5" class="mono">${tickVal}</text>`;
    })
    .join('');

  const xLabels = categories
    .map((cat, idx) => {
      const slotW = plotW / categories.length;
      const x = padL + idx * slotW + slotW / 2;
      return `<text x="${x.toFixed(1)}" y="${height - 18}" text-anchor="middle" fill="${theme.inkSecondary}" font-size="11">${escapeHtml(cat.slice(0, 8))}</text>`;
    })
    .join('');

  let seriesSvg = '';
  if (chart.chartType === 'line') {
    seriesSvg = series
      .map((s, sIdx) => {
        const color = theme.chartPalette[sIdx % theme.chartPalette.length]!;
        const slotW = plotW / categories.length;
        const pts = categories.map((_, idx) => {
          const val = Math.max(0, Number(s.values[idx] ?? 0));
          const x = padL + idx * slotW + slotW / 2;
          const y = padT + plotH - (val / maxVal) * plotH;
          return { x, y, val };
        });
        const polyline = pts
          .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
          .join(' ');
        const dots = pts
          .map(
            (p) =>
              `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4" fill="${theme.surfaceBg}" stroke="${color}" stroke-width="2.5" />
               <text x="${p.x.toFixed(1)}" y="${(p.y - 9).toFixed(1)}" text-anchor="middle" fill="${theme.inkPrimary}" font-size="10" class="mono">${formatNumericLabel(p.val)}</text>`,
          )
          .join('');
        return `<polyline class="svg-line-anim" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" points="${polyline}" />${dots}`;
      })
      .join('');
  } else {
    const slotW = plotW / categories.length;
    const barGap = 4;
    const groupW = Math.min(slotW * 0.68, 52);
    const barW = Math.max(
      8,
      (groupW - barGap * (series.length - 1)) / series.length,
    );
    seriesSvg = categories
      .map((_, cIdx) => {
        const groupLeft =
          padL +
          cIdx * slotW +
          (slotW - (barW * series.length + barGap * (series.length - 1))) / 2;
        return series
          .map((s, sIdx) => {
            const val = Math.max(0, Number(s.values[cIdx] ?? 0));
            const h = Math.max(2, (val / maxVal) * plotH);
            const x = groupLeft + sIdx * (barW + barGap);
            const y = padT + plotH - h;
            const color = theme.chartPalette[sIdx % theme.chartPalette.length]!;
            return `
              <rect class="svg-bar-anim" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="${color}" style="transform-origin:${(x + barW / 2).toFixed(1)}px ${(padT + plotH).toFixed(1)}px" />
              ${series.length <= 2 ? `<text x="${(x + barW / 2).toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" fill="${theme.inkPrimary}" font-size="10" class="mono">${formatNumericLabel(val)}</text>` : ''}`;
          })
          .join('');
      })
      .join('');
  }

  let targetLineSvg = '';
  if (chart.targetLine) {
    const ty =
      padT +
      plotH -
      Math.max(0, Math.min(1, chart.targetLine.value / maxVal)) * plotH;
    const labelText = chart.targetLine.label
      ? `${chart.targetLine.label} · ${formatNumericLabel(chart.targetLine.value)}`
      : `目标基准 · ${formatNumericLabel(chart.targetLine.value)}`;
    const badgeW = Math.min(180, Math.max(88, labelText.length * 8 + 18));
    const badgeX = width - padR - badgeW;
    const badgeY = Math.max(6, ty - 22);
    targetLineSvg = `
      <line class="chart-target-line" x1="${padL}" y1="${ty.toFixed(1)}" x2="${width - padR}" y2="${ty.toFixed(1)}" stroke="${theme.accent}" stroke-width="1.8" stroke-dasharray="6 4" />
      <rect x="${badgeX.toFixed(1)}" y="${badgeY.toFixed(1)}" width="${badgeW.toFixed(1)}" height="18" rx="9" fill="${theme.accentSoft}" stroke="${theme.accent}" stroke-width="1" />
      <text x="${(badgeX + badgeW / 2).toFixed(1)}" y="${(badgeY + 12.5).toFixed(1)}" text-anchor="middle" fill="${theme.accentInk}" font-size="9.5" font-weight="700" class="mono">${escapeHtml(labelText)}</text>`;
  }

  return `
    <div class="chart-wrap">
      <div class="chart-top">
        <span class="chart-title">${escapeHtml(chart.title || '数据趋势对比')}${chart.unit ? ` (${escapeHtml(chart.unit)})` : ''}</span>
        <div class="chart-legend">${legendHtml}</div>
      </div>
      <svg viewBox="0 0 ${width} ${height}" class="chart-svg">
        ${gridLines}
        ${xLabels}
        ${seriesSvg}
        ${targetLineSvg}
      </svg>
    </div>`;
}
