import type {
  PresentationSlideSpec,
  PresentationSpec,
  SlideChartSpec,
} from '../types/presentation.types';
import type { PresentationThemePalette } from './presentation-themes';

function escapeHtml(raw: unknown): string {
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

function renderSvgChart(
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
      return { d, color, label: categories[idx]!, val, pct: (ratio * 100).toFixed(1) };
    });

    const paths = slices
      .map((s) => `<path d="${s.d}" fill="${s.color}" stroke="${theme.surfaceBg}" stroke-width="2" />`)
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
          <rect x="${hPadL}" y="${y}" width="${w.toFixed(1)}" height="${bh.toFixed(1)}" rx="4" fill="${color}" />
          <text x="${hPadL + w + 8}" y="${y + bh / 2 + 4}" fill="${theme.inkPrimary}" font-size="11" class="mono">${formatNumericLabel(val)}</text>`;
      })
      .join('');
    return `
      <div class="chart-wrap">
        <div class="chart-top">
          <span class="chart-title">${escapeHtml(chart.title || series[0]!.name)}</span>
          <div class="chart-legend">${legendHtml}</div>
        </div>
        <svg viewBox="0 0 ${width} ${height}" class="chart-svg">${rowsSvg}</svg>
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
        const polyline = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
        const dots = pts
          .map(
            (p) =>
              `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4" fill="${theme.surfaceBg}" stroke="${color}" stroke-width="2.5" />
               <text x="${p.x.toFixed(1)}" y="${(p.y - 9).toFixed(1)}" text-anchor="middle" fill="${theme.inkPrimary}" font-size="10" class="mono">${formatNumericLabel(p.val)}</text>`,
          )
          .join('');
        return `<polyline fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" points="${polyline}" />${dots}`;
      })
      .join('');
  } else {
    const slotW = plotW / categories.length;
    const barGap = 4;
    const groupW = Math.min(slotW * 0.68, 52);
    const barW = Math.max(8, (groupW - barGap * (series.length - 1)) / series.length);
    seriesSvg = categories
      .map((_, cIdx) => {
        const groupLeft = padL + cIdx * slotW + (slotW - (barW * series.length + barGap * (series.length - 1))) / 2;
        return series
          .map((s, sIdx) => {
            const val = Math.max(0, Number(s.values[cIdx] ?? 0));
            const h = Math.max(2, (val / maxVal) * plotH);
            const x = groupLeft + sIdx * (barW + barGap);
            const y = padT + plotH - h;
            const color = theme.chartPalette[sIdx % theme.chartPalette.length]!;
            return `
              <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="${color}" />
              ${series.length <= 2 ? `<text x="${(x + barW / 2).toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" fill="${theme.inkPrimary}" font-size="10" class="mono">${formatNumericLabel(val)}</text>` : ''}`;
          })
          .join('');
      })
      .join('');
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
      </svg>
    </div>`;
}

function renderSlideBodyHtml(
  slide: PresentationSlideSpec,
  spec: PresentationSpec,
  theme: PresentationThemePalette,
  index: number,
  total: number,
): string {
  const numStr = String(index + 1).padStart(2, '0');
  const totalStr = String(total).padStart(2, '0');

  if (slide.layout === 'cover') {
    return `
      <div class="slide-inner layout-cover">
        <div class="cover-main">
          <div class="kicker-pill">${escapeHtml(slide.kicker || 'DATA INTELLIGENCE REPORT')}</div>
          <h1 class="cover-title">${escapeHtml(slide.title)}</h1>
          ${slide.subtitle ? `<p class="cover-subtitle">${escapeHtml(slide.subtitle)}</p>` : ''}
          <div class="cover-meta mono">
            <span>${escapeHtml(spec.author || 'ERJ Chat 智能体')}</span>
            <span>·</span>
            <span>${escapeHtml(spec.dateLabel || new Date().toISOString().slice(0, 10))}</span>
            <span>·</span>
            <span>${total} 页演示文稿</span>
          </div>
        </div>
        <div class="cover-visual" aria-hidden="true">
          <div class="arch-block arch-1"></div>
          <div class="arch-block arch-2"></div>
          <div class="arch-block arch-3"></div>
        </div>
      </div>`;
  }

  const headerHtml = `
    <div class="slide-header">
      <div class="slide-header-left">
        <span class="kicker-tag mono">${escapeHtml(slide.kicker || `SECTION ${numStr}`)}</span>
        <h2 class="slide-title">${escapeHtml(slide.title)}</h2>
        ${slide.subtitle ? `<p class="slide-subtitle">${escapeHtml(slide.subtitle)}</p>` : ''}
      </div>
      <div class="slide-page-badge mono">${numStr} / ${totalStr}</div>
    </div>`;

  const footerHtml = `
    <div class="slide-footer">
      <span class="footer-note">${escapeHtml(slide.sourceNote || spec.title)}</span>
      <span class="footer-brand mono">ERJ Chat · ${escapeHtml(theme.label)}</span>
    </div>`;

  let bodyHtml = '';

  if (slide.layout === 'agenda') {
    const items = (slide.bullets || []).slice(0, 6);
    bodyHtml = `
      <div class="agenda-grid">
        ${items
          .map(
            (text, idx) => `
          <div class="agenda-card">
            <span class="agenda-num mono">${String(idx + 1).padStart(2, '0')}</span>
            <span class="agenda-text">${escapeHtml(text)}</span>
          </div>`,
          )
          .join('')}
      </div>`;
  } else if (slide.layout === 'kpi_grid') {
    const kpis = (slide.kpis || []).slice(0, 4);
    bodyHtml = `
      <div class="kpi-layout">
        <div class="kpi-grid cols-${Math.max(1, kpis.length)}">
          ${kpis
            .map(
              (k) => `
            <div class="kpi-card">
              <div class="kpi-label">${escapeHtml(k.label)}</div>
              <div class="kpi-value mono">${escapeHtml(k.value)}</div>
              ${k.delta ? `<div class="kpi-delta trend-${k.trend || 'neutral'} mono">${escapeHtml(k.delta)}</div>` : ''}
              ${k.hint ? `<div class="kpi-hint">${escapeHtml(k.hint)}</div>` : ''}
            </div>`,
            )
            .join('')}
        </div>
        ${slide.takeaway ? `<div class="takeaway-bar"><strong>核心结论：</strong>${escapeHtml(slide.takeaway)}</div>` : ''}
      </div>`;
  } else if (slide.layout === 'chart_split') {
    const bullets = (slide.bullets || []).slice(0, 5);
    bodyHtml = `
      <div class="split-grid">
        <div class="split-chart-card">
          ${slide.chart ? renderSvgChart(slide.chart, theme) : '<div class="chart-empty">暂无图表</div>'}
        </div>
        <div class="split-insights-card">
          <div class="insights-heading">关键发现与洞察</div>
          <ul class="bullet-list">
            ${bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}
          </ul>
          ${slide.takeaway ? `<div class="insight-callout">${escapeHtml(slide.takeaway)}</div>` : ''}
        </div>
      </div>`;
  } else if (slide.layout === 'comparison_table' && slide.table) {
    const headers = slide.table.headers.slice(0, 8);
    const rows = slide.table.rows.slice(0, 10);
    const hi = slide.table.highlightColumn;
    bodyHtml = `
      <div class="table-stage">
        <table class="data-table">
          <thead>
            <tr>
              ${headers.map((h, i) => `<th class="${i === hi ? 'is-hi' : ''}">${escapeHtml(h)}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${rows
              .map(
                (row) => `
              <tr>
                ${headers.map((_, i) => `<td class="${i === hi ? 'is-hi' : ''} ${i > 0 ? 'mono' : ''}">${escapeHtml(row[i] ?? '')}</td>`).join('')}
              </tr>`,
              )
              .join('')}
          </tbody>
        </table>
        ${slide.takeaway ? `<div class="takeaway-bar">${escapeHtml(slide.takeaway)}</div>` : ''}
      </div>`;
  } else if (slide.layout === 'two_column' && slide.columns) {
    bodyHtml = `
      <div class="two-col-stage">
        <div class="two-col-grid">
          ${slide.columns
            .map(
              (col) => `
            <div class="col-card">
              <div class="col-head">
                <span class="col-title">${escapeHtml(col.heading)}</span>
                ${col.accentTag ? `<span class="col-tag mono">${escapeHtml(col.accentTag)}</span>` : ''}
              </div>
              <ul class="bullet-list">
                ${(col.points || []).slice(0, 5).map((p) => `<li>${escapeHtml(p)}</li>`).join('')}
              </ul>
            </div>`,
            )
            .join('')}
        </div>
        ${slide.takeaway ? `<div class="takeaway-bar"><strong>核心结论：</strong>${escapeHtml(slide.takeaway)}</div>` : ''}
      </div>`;
  } else if (slide.layout === 'timeline') {
    const steps = (slide.steps || []).slice(0, 5);
    bodyHtml = `
      <div class="timeline-stage">
        <div class="timeline-grid cols-${Math.max(1, steps.length)}">
          ${steps
            .map(
              (st, idx) => `
            <div class="timeline-card">
              <div class="timeline-phase mono">${escapeHtml(st.phase || `STAGE 0${idx + 1}`)}</div>
              <div class="timeline-title">${escapeHtml(st.title)}</div>
              <div class="timeline-detail">${escapeHtml(st.detail)}</div>
            </div>`,
            )
            .join('')}
        </div>
        ${slide.takeaway ? `<div class="takeaway-bar"><strong>核心结论：</strong>${escapeHtml(slide.takeaway)}</div>` : ''}
      </div>`;
  } else {
    const bullets = (slide.bullets || []).slice(0, 6);
    bodyHtml = `
      <div class="summary-stage">
        <ul class="summary-list">
          ${bullets
            .map(
              (b, idx) => `
            <li>
              <span class="summary-num mono">${String(idx + 1).padStart(2, '0')}</span>
              <span>${escapeHtml(b)}</span>
            </li>`,
            )
            .join('')}
        </ul>
        ${slide.takeaway ? `<div class="takeaway-bar">${escapeHtml(slide.takeaway)}</div>` : ''}
      </div>`;
  }

  return `
    <div class="slide-inner">
      ${headerHtml}
      <div class="slide-body">${bodyHtml}</div>
      ${footerHtml}
    </div>`;
}

/**
 * 构建零外部依赖、16:9 等比自适应交互放映 HTML（与 .pptx 视觉同源）
 */
export function buildPresentationPreviewHtml(
  spec: PresentationSpec,
  theme: PresentationThemePalette,
): string {
  const slidesHtml = spec.slides
    .map(
      (slide, idx) => `
      <section class="slide-frame ${idx === 0 ? 'is-active' : ''}" data-index="${idx}">
        ${renderSlideBodyHtml(slide, spec, theme, idx, spec.slides.length)}
      </section>`,
    )
    .join('\n');

  const navDots = spec.slides
    .map(
      (slide, idx) => `
      <button type="button" class="nav-pill ${idx === 0 ? 'is-active' : ''}" data-jump="${idx}" title="${escapeHtml(slide.title)}">
        <span class="mono">${String(idx + 1).padStart(2, '0')}</span>
      </button>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(spec.title)}</title>
<style>
  :root {
    --canvas: ${theme.canvasBg};
    --surface: ${theme.surfaceBg};
    --subtle: ${theme.surfaceSubtle};
    --border: ${theme.border};
    --ink: ${theme.inkPrimary};
    --ink-2: ${theme.inkSecondary};
    --muted: ${theme.inkMuted};
    --accent: ${theme.accent};
    --accent-soft: ${theme.accentSoft};
    --accent-ink: ${theme.accentInk};
    --font-sans: 'Plus Jakarta Sans', 'Instrument Sans', 'PingFang SC', 'Microsoft YaHei', sans-serif;
    --font-mono: 'JetBrains Mono', 'Consolas', monospace;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%; height: 100%;
    background: #F1F5F9;
    color: var(--ink);
    font-family: var(--font-sans);
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
  .stage-viewport {
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 14px;
    overflow: hidden;
  }
  .slide-scale-shell {
    position: relative;
    width: 960px;
    height: 540px;
    flex-shrink: 0;
  }
  .slide-aspect-box {
    width: 960px;
    height: 540px;
    position: absolute;
    top: 0;
    left: 0;
    transform-origin: top left;
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 12px;
    box-shadow: 0 12px 32px rgba(15, 23, 42, 0.08);
    overflow: hidden;
  }
  .slide-frame {
    position: absolute;
    inset: 0;
    display: none;
    padding: 26px 34px;
    background: var(--canvas);
  }
  .slide-frame.is-active { display: block; }
  .slide-inner {
    height: 100%;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 12px;
  }
  .layout-cover {
    display: grid;
    grid-template-columns: 1.5fr 0.75fr;
    gap: 28px;
    align-items: center;
  }
  .kicker-pill {
    display: inline-block;
    padding: 4px 10px;
    border-radius: 6px;
    background: var(--accent-soft);
    color: var(--accent-ink);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.06em;
    margin-bottom: 14px;
  }
  .cover-title {
    font-size: 32px;
    font-weight: 700;
    line-height: 1.22;
    letter-spacing: -0.02em;
    color: var(--ink);
  }
  .cover-subtitle {
    margin-top: 12px;
    font-size: 15px;
    line-height: 1.55;
    color: var(--ink-2);
  }
  .cover-meta {
    margin-top: 24px;
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    font-size: 12px;
    color: var(--muted);
  }
  .cover-visual {
    height: 100%;
    display: grid;
    grid-template-rows: 1fr 1.6fr 0.8fr;
    gap: 12px;
  }
  .arch-block { border-radius: 10px; border: 1px solid var(--border); }
  .arch-1 { background: var(--accent-soft); border-color: var(--accent); opacity: 0.9; }
  .arch-2 { background: var(--accent); }
  .arch-3 { background: var(--surface); }

  .slide-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--border);
  }
  .kicker-tag {
    display: block;
    font-size: 10.5px;
    font-weight: 600;
    color: var(--accent);
    letter-spacing: 0.06em;
    margin-bottom: 4px;
  }
  .slide-title {
    font-size: 20px;
    font-weight: 700;
    letter-spacing: -0.015em;
    color: var(--ink);
  }
  .slide-subtitle {
    margin-top: 3px;
    font-size: 12.5px;
    color: var(--ink-2);
  }
  .slide-page-badge {
    font-size: 11px;
    color: var(--muted);
    background: var(--subtle);
    border: 1px solid var(--border);
    padding: 3px 8px;
    border-radius: 6px;
    white-space: nowrap;
  }
  .slide-body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
  }
  .slide-footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 11px;
    color: var(--muted);
    padding-top: 6px;
    border-top: 1px solid var(--border);
  }

  .agenda-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .agenda-card {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 14px 16px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
  }
  .agenda-num {
    font-size: 15px;
    font-weight: 700;
    color: var(--accent);
    background: var(--accent-soft);
    padding: 6px 9px;
    border-radius: 8px;
  }
  .agenda-text { font-size: 13.5px; font-weight: 600; color: var(--ink); line-height: 1.4; }

  .kpi-layout { display: flex; flex-direction: column; gap: 14px; }
  .kpi-grid { display: grid; gap: 12px; }
  .kpi-grid.cols-1 { grid-template-columns: 1fr; }
  .kpi-grid.cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .kpi-grid.cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .kpi-grid.cols-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .kpi-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-top: 3px solid var(--accent);
    border-radius: 10px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .kpi-label { font-size: 12px; font-weight: 600; color: var(--ink-2); }
  .kpi-value { font-size: 24px; font-weight: 700; color: var(--ink); }
  .kpi-delta { font-size: 12px; font-weight: 600; }
  .kpi-delta.trend-up { color: #059669; }
  .kpi-delta.trend-down { color: #DC2626; }
  .kpi-delta.trend-neutral { color: var(--muted); }
  .kpi-hint { font-size: 11px; color: var(--muted); line-height: 1.4; }

  .split-grid {
    display: grid;
    grid-template-columns: 1.35fr 1fr;
    gap: 16px;
    height: 100%;
    align-items: stretch;
  }
  .split-chart-card, .split-insights-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 14px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-width: 0;
  }
  .chart-wrap { display: flex; flex-direction: column; height: 100%; gap: 6px; }
  .chart-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  .chart-title { font-size: 13px; font-weight: 600; color: var(--ink); }
  .chart-legend { display: flex; gap: 10px; flex-wrap: wrap; font-size: 11px; color: var(--ink-2); }
  .legend-item { display: inline-flex; align-items: center; gap: 5px; }
  .legend-dot { width: 8px; height: 8px; border-radius: 2px; display: inline-block; }
  .chart-svg { width: 100%; flex: 1; min-height: 0; }

  .insights-heading {
    font-size: 12px;
    font-weight: 700;
    color: var(--accent);
    letter-spacing: 0.04em;
    margin-bottom: 8px;
  }
  .bullet-list {
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: 1;
  }
  .bullet-list li {
    position: relative;
    padding-left: 14px;
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--ink-2);
  }
  .bullet-list li::before {
    content: "";
    position: absolute;
    left: 0;
    top: 7px;
    width: 6px;
    height: 6px;
    border-radius: 2px;
    background: var(--accent);
  }
  .insight-callout, .takeaway-bar {
    padding: 10px 14px;
    border-radius: 8px;
    background: var(--accent-soft);
    border-left: 3px solid var(--accent);
    color: var(--ink);
    font-size: 12px;
    line-height: 1.45;
  }

  .table-stage { display: flex; flex-direction: column; gap: 10px; }
  .data-table {
    width: 100%;
    border-collapse: collapse;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
    overflow: hidden;
    font-size: 12px;
  }
  .data-table th {
    text-align: left;
    padding: 9px 10px;
    background: var(--subtle);
    color: var(--ink);
    font-weight: 600;
    border-bottom: 1px solid var(--border);
  }
  .data-table td {
    padding: 8px 10px;
    border-bottom: 1px solid var(--border);
    color: var(--ink-2);
  }
  .data-table th.is-hi, .data-table td.is-hi {
    color: var(--accent);
    font-weight: 700;
    background: var(--accent-soft);
  }

  .two-col-stage, .timeline-stage {
    display: flex;
    flex-direction: column;
    gap: 12px;
    height: 100%;
    justify-content: center;
  }
  .two-col-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
    flex: 1;
    min-height: 0;
  }
  .col-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 16px 18px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .col-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--border);
  }
  .col-title { font-size: 14px; font-weight: 700; color: var(--ink); }
  .col-tag {
    font-size: 10.5px;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--accent-soft);
    color: var(--accent-ink);
  }

  .timeline-grid { display: grid; gap: 12px; }
  .timeline-grid.cols-1, .timeline-grid.cols-2, .timeline-grid.cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .timeline-grid.cols-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .timeline-grid.cols-5 { grid-template-columns: repeat(5, minmax(0, 1fr)); }
  .timeline-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .timeline-phase {
    font-size: 11px;
    font-weight: 700;
    color: var(--accent);
    background: var(--accent-soft);
    width: fit-content;
    padding: 2px 8px;
    border-radius: 6px;
  }
  .timeline-title { font-size: 13.5px; font-weight: 700; color: var(--ink); }
  .timeline-detail { font-size: 12px; color: var(--ink-2); line-height: 1.5; }

  .summary-stage { display: flex; flex-direction: column; gap: 12px; }
  .summary-list { list-style: none; display: flex; flex-direction: column; gap: 8px; }
  .summary-list li {
    display: flex;
    align-items: center;
    gap: 12px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 11px 14px;
    font-size: 13px;
    color: var(--ink);
  }
  .summary-num {
    font-size: 12px;
    font-weight: 700;
    color: var(--accent-ink);
    background: var(--accent-soft);
    padding: 4px 8px;
    border-radius: 6px;
  }

  .deck-toolbar {
    height: 46px;
    background: #FFFFFF;
    border-top: 1px solid #E2E8F0;
    padding: 0 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-shrink: 0;
  }
  .toolbar-nav { display: flex; align-items: center; gap: 6px; overflow-x: auto; }
  .nav-btn, .nav-pill {
    height: 28px;
    padding: 0 10px;
    border-radius: 6px;
    border: 1px solid #E2E8F0;
    background: #FFFFFF;
    color: #0F172A;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.15s ease;
  }
  .nav-btn:hover, .nav-pill:hover { background: #F8FAFC; border-color: #CBD5E1; }
  .nav-btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .nav-pill.is-active {
    background: #EFF6FF;
    border-color: #2563EB;
    color: #1D4ED8;
    font-weight: 600;
  }
  .counter-text { font-size: 12px; color: #64748B; white-space: nowrap; }
</style>
</head>
<body>
  <div class="stage-viewport" id="stageViewport">
    <div class="slide-scale-shell" id="slideScaleShell">
      <div class="slide-aspect-box" id="slideAspectBox">
        ${slidesHtml}
      </div>
    </div>
  </div>
  <div class="deck-toolbar">
    <div style="display:flex;align-items:center;gap:8px;">
      <button type="button" class="nav-btn" id="prevBtn">上一页</button>
      <button type="button" class="nav-btn" id="nextBtn">下一页</button>
      <span class="counter-text mono" id="counterLabel">01 / ${String(spec.slides.length).padStart(2, '0')}</span>
    </div>
    <div class="toolbar-nav">${navDots}</div>
  </div>
<script>
(function() {
  var BASE_W = 960;
  var BASE_H = 540;
  var viewport = document.getElementById('stageViewport');
  var shell = document.getElementById('slideScaleShell');
  var box = document.getElementById('slideAspectBox');
  var slides = Array.prototype.slice.call(document.querySelectorAll('.slide-frame'));
  var pills = Array.prototype.slice.call(document.querySelectorAll('.nav-pill'));
  var prevBtn = document.getElementById('prevBtn');
  var nextBtn = document.getElementById('nextBtn');
  var counter = document.getElementById('counterLabel');
  var active = 0;

  function fitStage() {
    if (!viewport || !shell || !box) return;
    var availW = Math.max(240, viewport.clientWidth - 28);
    var availH = Math.max(135, viewport.clientHeight - 28);
    var scale = Math.min(availW / BASE_W, availH / BASE_H);
    shell.style.width = Math.round(BASE_W * scale) + 'px';
    shell.style.height = Math.round(BASE_H * scale) + 'px';
    box.style.transform = 'scale(' + scale.toFixed(4) + ')';
  }

  function pad(n) { return n < 9 ? '0' + (n + 1) : String(n + 1); }

  function go(index) {
    if (!slides.length) return;
    active = Math.max(0, Math.min(index, slides.length - 1));
    slides.forEach(function(el, i) { el.classList.toggle('is-active', i === active); });
    pills.forEach(function(el, i) { el.classList.toggle('is-active', i === active); });
    prevBtn.disabled = active === 0;
    nextBtn.disabled = active === slides.length - 1;
    counter.textContent = pad(active) + ' / ' + (slides.length < 10 ? '0' + slides.length : slides.length);
  }

  prevBtn.addEventListener('click', function() { go(active - 1); });
  nextBtn.addEventListener('click', function() { go(active + 1); });
  pills.forEach(function(p) {
    p.addEventListener('click', function() { go(Number(p.getAttribute('data-jump') || 0)); });
  });
  window.addEventListener('keydown', function(e) {
    if (e.key === 'ArrowRight' || e.key === 'PageDown') go(active + 1);
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(active - 1);
  });
  if (typeof ResizeObserver !== 'undefined' && viewport) {
    new ResizeObserver(fitStage).observe(viewport);
  }
  window.addEventListener('resize', fitStage);
  fitStage();
  go(0);
})();
</script>
</body>
</html>`;
}
