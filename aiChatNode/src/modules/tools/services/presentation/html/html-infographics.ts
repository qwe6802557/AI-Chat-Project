import type {
  PresentationSlideSpec,
  SlideQuadrantCell,
} from '../../../types/presentation.types';
import {
  buildTonalAccentSteps,
  resolveInkOnColor,
  type PresentationThemePalette,
} from '../../presentation-themes';
import { stripTakeawayPrefix } from '../spec-normalizer';
import {
  resolveFunnelConversionRate,
  resolveFunnelOverallSummary,
} from '../pptx/pptx-infographics';
import { escapeHtml } from './html-chart-svg';

/**
 * 版式 14：转化漏斗图离线 HTML/SVG 渲染（与 .pptx 62:34 非对称分栏 1:1 同源）
 */
export function renderFunnelFlowHtml(
  slide: PresentationSlideSpec,
  theme: PresentationThemePalette,
): string {
  const funnel = slide.funnel;
  if (!funnel || funnel.stages.length < 2) return '';

  const stages = funnel.stages.slice(0, 6);
  const n = stages.length;
  const swatches = buildTonalAccentSteps(theme, n);
  const bullets = (slide.bullets || []).slice(0, 4);
  const overall = resolveFunnelOverallSummary(
    stages,
    funnel.summaryLabel,
    funnel.summaryValue,
  );
  const hasRightPanel = bullets.length > 0 || Boolean(overall);

  const svgW = 540;
  const svgH = 340;
  const maxTopW = 336;
  const minBottomW = 148;
  const centerX = maxTopW / 2 + 8;
  const gapY = n >= 5 ? 7 : 10;
  const rowH = (svgH - 12 - gapY * (n - 1)) / n;
  const railX = maxTopW + 34;
  const railW = svgW - railX - 4;

  const svgParts: string[] = [];
  stages.forEach((st, idx) => {
    const sw = swatches[idx]!;
    const topRatio = idx / n;
    const bottomRatio = (idx + 1) / n;
    const topW = maxTopW - (maxTopW - minBottomW) * topRatio;
    const botW = maxTopW - (maxTopW - minBottomW) * bottomRatio;
    const y0 = 6 + idx * (rowH + gapY);
    const y1 = y0 + rowH;
    const midY = (y0 + y1) / 2;

    const xTopL = (centerX - topW / 2).toFixed(1);
    const xTopR = (centerX + topW / 2).toFixed(1);
    const xBotR = (centerX + botW / 2).toFixed(1);
    const xBotL = (centerX - botW / 2).toFixed(1);
    const edgeMidX = (centerX + (topW + botW) / 4).toFixed(1);
    const convRate = resolveFunnelConversionRate(stages, idx);
    const showNote = Boolean(st.note) && rowH >= 52;

    svgParts.push(`
      <g class="funnel-stage-g">
        <polygon
          points="${xTopL},${y0.toFixed(1)} ${xTopR},${y0.toFixed(1)} ${xBotR},${y1.toFixed(1)} ${xBotL},${y1.toFixed(1)}"
          fill="${sw.bg}"
          stroke="${sw.border}"
          stroke-width="${idx === 0 ? 0 : 1.1}"
        />
        <text
          x="${centerX.toFixed(1)}"
          y="${(showNote ? midY - 6 : midY + 4).toFixed(1)}"
          text-anchor="middle"
          fill="${sw.text}"
          font-size="${n >= 5 ? 12 : 13}"
          font-weight="700"
        >
          <tspan fill="${sw.muted}" font-family="'JetBrains Mono', monospace" font-size="10.5">${String(idx + 1).padStart(2, '0')} </tspan>${escapeHtml(st.label)}
        </text>
        ${
          showNote && st.note
            ? `<text x="${centerX.toFixed(1)}" y="${(midY + 12).toFixed(1)}" text-anchor="middle" fill="${sw.muted}" font-size="9.8">${escapeHtml(st.note)}</text>`
            : ''
        }
        <line
          x1="${edgeMidX}"
          y1="${midY.toFixed(1)}"
          x2="${(railX - 4).toFixed(1)}"
          y2="${midY.toFixed(1)}"
          stroke="${theme.border}"
          stroke-width="1"
          stroke-dasharray="3 3"
        />
        <rect
          x="${railX.toFixed(1)}"
          y="${(y0 + 2).toFixed(1)}"
          width="${railW.toFixed(1)}"
          height="${(rowH - 4).toFixed(1)}"
          rx="6"
          fill="${theme.surfaceBg}"
          stroke="${idx === 0 ? theme.accent : theme.border}"
          stroke-width="${idx === 0 ? 1.2 : 1}"
        />
        ${
          st.value && convRate
            ? `
              <text x="${(railX + 10).toFixed(1)}" y="${(midY - 3).toFixed(1)}" fill="${theme.inkPrimary}" font-family="'JetBrains Mono', monospace" font-size="11.5" font-weight="700">${escapeHtml(st.value)}</text>
              <text x="${(railX + 10).toFixed(1)}" y="${(midY + 12).toFixed(1)}" fill="${theme.accentInk}" font-family="'JetBrains Mono', monospace" font-size="9.8" font-weight="600">转化 ${escapeHtml(convRate)}</text>
            `
            : `
              <text x="${(railX + 10).toFixed(1)}" y="${(midY + 4).toFixed(1)}" fill="${st.value ? theme.inkPrimary : theme.accentInk}" font-family="'JetBrains Mono', monospace" font-size="11.5" font-weight="700">${escapeHtml(st.value || (convRate ? `转化 ${convRate}` : `STAGE ${String(idx + 1).padStart(2, '0')}`))}</text>
            `
        }
      </g>`);
  });

  const rightPanelHtml = hasRightPanel
    ? `
      <aside class="funnel-insight-card anim-card" style="--stagger:1">
        ${
          overall
            ? `
          <div class="funnel-overall-box">
            <span class="funnel-overall-label">${escapeHtml(overall.label)}</span>
            <span class="funnel-overall-value mono">${escapeHtml(overall.value)}</span>
          </div>`
            : ''
        }
        <div class="insights-heading">转化瓶颈与优化洞察</div>
        <ul class="bullet-list">
          ${bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}
        </ul>
      </aside>`
    : '';

  return `
    <div class="infographic-stage">
      <div class="funnel-split ${hasRightPanel ? '' : 'is-full'}">
        <div class="funnel-svg-stage anim-card" style="--stagger:0">
          <svg class="funnel-svg" viewBox="0 0 ${svgW} ${svgH}" role="img" aria-label="${escapeHtml(slide.title)}">
            ${svgParts.join('')}
          </svg>
        </div>
        ${rightPanelHtml}
      </div>
      ${slide.takeaway ? `<div class="takeaway-bar"><strong>转化结论：</strong>${escapeHtml(stripTakeawayPrefix(slide.takeaway))}</div>` : ''}
    </div>`;
}

/**
 * 版式 15：分层架构图离线 HTML 渲染（与 .pptx 积木分层栈 + 横切治理柱 1:1 同源）
 */
export function renderLayeredArchitectureHtml(
  slide: PresentationSlideSpec,
  theme: PresentationThemePalette,
): string {
  const arch = slide.architecture;
  if (!arch || arch.layers.length < 2) return '';

  const layers = arch.layers.slice(0, 5);
  const pillars = (arch.crossCuttingPillars || []).slice(0, 2);
  const swatches = buildTonalAccentSteps(theme, layers.length);

  const layersHtml = layers
    .map((layer, idx) => {
      const sw = swatches[idx]!;
      const isHi = Boolean(layer.highlight);
      const accentOn = resolveInkOnColor(theme.accent);
      const anchorStyle = isHi
        ? `background:${theme.accent};color:${accentOn.text};border-color:${theme.accent};`
        : `background:${sw.bg};color:${sw.text};border-color:${sw.border};`;
      const tagStyle = isHi
        ? `color:${accentOn.muted};`
        : `color:${sw.muted};`;

      return `
        <div class="arch-layer-row ${isHi ? 'is-hi' : ''} anim-card" style="--stagger:${idx}">
          <div class="arch-layer-anchor" style="${anchorStyle}">
            <span class="arch-layer-code mono" style="${tagStyle}">L${idx + 1}</span>
            <div class="arch-layer-name">${escapeHtml(layer.name)}</div>
            ${layer.subtitle ? `<div class="arch-layer-sub" style="${tagStyle}">${escapeHtml(layer.subtitle)}</div>` : ''}
          </div>
          <div class="arch-layer-modules" style="grid-template-columns: repeat(${Math.max(1, layer.modules.length)}, minmax(0, 1fr));">
            ${layer.modules
              .slice(0, 5)
              .map(
                (mod) => `
              <div class="arch-module-card">
                <div class="arch-module-head">
                  <span class="arch-module-name">${escapeHtml(mod.name)}</span>
                  ${mod.tag ? `<span class="arch-module-tag mono">${escapeHtml(mod.tag)}</span>` : ''}
                </div>
                ${mod.detail ? `<div class="arch-module-detail">${escapeHtml(mod.detail)}</div>` : ''}
              </div>`,
              )
              .join('')}
          </div>
        </div>`;
    })
    .join('');

  const pillarsHtml =
    pillars.length > 0
      ? `
        <div class="arch-pillars-col cols-${pillars.length}">
          ${pillars
            .map(
              (pillar, pIdx) => `
            <div class="arch-pillar-card anim-card" style="--stagger:${layers.length + pIdx}">
              <div class="arch-pillar-kicker mono">CROSS-CUT</div>
              <div class="arch-pillar-title">${escapeHtml(pillar.title)}</div>
              ${
                pillar.items?.length
                  ? `<ul class="arch-pillar-list">${pillar.items
                      .slice(0, 4)
                      .map((it) => `<li>${escapeHtml(it)}</li>`)
                      .join('')}</ul>`
                  : ''
              }
            </div>`,
            )
            .join('')}
        </div>`
      : '';

  return `
    <div class="infographic-stage">
      <div class="arch-blueprint ${pillars.length > 0 ? 'has-pillars' : ''}">
        <div class="arch-layers-stack">${layersHtml}</div>
        ${pillarsHtml}
      </div>
      ${slide.takeaway ? `<div class="takeaway-bar"><strong>架构要点：</strong>${escapeHtml(stripTakeawayPrefix(slide.takeaway))}</div>` : ''}
    </div>`;
}

function renderQuadrantCellHtml(
  code: string,
  cell: SlideQuadrantCell,
  staggerIdx: number,
): string {
  const isHi = Boolean(cell.highlight);
  const items = (cell.items || []).slice(0, 4);

  return `
    <div class="quadrant-cell ${isHi ? 'is-hi' : ''} anim-card" style="--stagger:${staggerIdx}">
      <div class="quadrant-cell-head">
        <span class="quadrant-code mono">${code}</span>
        <span class="quadrant-cell-title">${escapeHtml(cell.title)}</span>
        ${cell.badge ? `<span class="quadrant-cell-badge mono">${escapeHtml(cell.badge)}</span>` : ''}
      </div>
      <ul class="quadrant-item-list">
        ${items
          .map(
            (entry) => `
          <li class="quadrant-item">
            <span class="quadrant-dot" aria-hidden="true"></span>
            <div class="quadrant-item-body">
              <div class="quadrant-item-top">
                <span class="quadrant-item-title">${escapeHtml(entry.title)}</span>
                ${entry.tag ? `<span class="quadrant-item-tag mono">${escapeHtml(entry.tag)}</span>` : ''}
              </div>
              ${entry.detail ? `<div class="quadrant-item-detail">${escapeHtml(entry.detail)}</div>` : ''}
            </div>
          </li>`,
          )
          .join('')}
      </ul>
    </div>`;
}

/**
 * 版式 16：四象限战略矩阵离线 HTML 渲染（与 .pptx 2x2 槽位矩阵 1:1 同源）
 */
export function renderQuadrantMatrixHtml(
  slide: PresentationSlideSpec,
): string {
  const q = slide.quadrant;
  if (!q) return '';

  return `
    <div class="infographic-stage">
      <div class="quadrant-shell">
        <div class="quadrant-y-axis" aria-hidden="true">
          <span class="axis-end is-hi mono">${escapeHtml(q.yHighLabel || '高')}</span>
          <span class="axis-title-y">${escapeHtml(q.yAxisLabel)}</span>
          <span class="axis-end mono">${escapeHtml(q.yLowLabel || '低')}</span>
        </div>
        <div class="quadrant-main">
          <div class="quadrant-grid">
            ${renderQuadrantCellHtml('Q1', q.topLeft, 0)}
            ${renderQuadrantCellHtml('Q2', q.topRight, 1)}
            ${renderQuadrantCellHtml('Q3', q.bottomLeft, 2)}
            ${renderQuadrantCellHtml('Q4', q.bottomRight, 3)}
          </div>
          <div class="quadrant-x-axis" aria-hidden="true">
            <span class="axis-end mono">${escapeHtml(q.xLowLabel || '低')}</span>
            <span class="axis-title-x">${escapeHtml(q.xAxisLabel)}</span>
            <span class="axis-end is-hi mono">${escapeHtml(q.xHighLabel || '高')}</span>
          </div>
        </div>
      </div>
      ${slide.takeaway ? `<div class="takeaway-bar"><strong>战略判断：</strong>${escapeHtml(stripTakeawayPrefix(slide.takeaway))}</div>` : ''}
    </div>`;
}
