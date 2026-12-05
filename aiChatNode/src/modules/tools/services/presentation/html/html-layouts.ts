import type {
  PresentationSlideSpec,
  PresentationSpec,
  SlideBentoItem,
} from '../../../types/presentation.types';
import type { PresentationThemePalette } from '../../presentation-themes';
import { stripTakeawayPrefix } from '../spec-normalizer';
import { escapeHtml, renderSvgChart } from './html-chart-svg';
import {
  renderFunnelFlowHtml,
  renderLayeredArchitectureHtml,
  renderQuadrantMatrixHtml,
} from './html-infographics';

export function isDarkFrameLayout(layout: PresentationSlideSpec['layout']): boolean {
  return layout === 'cover' || layout === 'section_divider';
}

function renderBentoCardHtml(item: SlideBentoItem, extraClass = ''): string {
  return `
    <div class="bento-card ${extraClass}">
      ${item.tag ? `<span class="bento-tag mono">${escapeHtml(item.tag)}</span>` : ''}
      ${item.metric ? `<div class="bento-metric mono">${escapeHtml(item.metric)}</div>` : ''}
      <div class="bento-title">${escapeHtml(item.title)}</div>
      <div class="bento-detail">${escapeHtml(item.detail)}</div>
    </div>`;
}

function renderHtmlBrandLogoBadge(
  spec: PresentationSpec,
  brandLogoDataUri: string | null | undefined,
  surfaceIsDark: boolean,
  sizeClass: 'is-cover' | 'is-section' | 'is-footer',
): string {
  if (!brandLogoDataUri) return '';
  const tone = spec.brandKit?.logoTone || 'balanced';
  const pillClass =
    surfaceIsDark && tone === 'dark'
      ? 'is-light-pill'
      : !surfaceIsDark && tone === 'light'
        ? 'is-dark-pill'
        : '';
  const alt = escapeHtml(spec.brandKit?.brandName || 'Brand Logo');
  return `<span class="brand-logo-wrap ${sizeClass} ${pillClass}"><img class="brand-logo-img" src="${brandLogoDataUri}" alt="${alt}" /></span>`;
}

/**
 * 渲染单页 16:9 幻灯片内部 HTML（与 .pptx 16 种版式、定制配图及企业品牌 Logo 1:1 同源）
 */
export function renderSlideBodyHtml(
  slide: PresentationSlideSpec,
  spec: PresentationSpec,
  theme: PresentationThemePalette,
  index: number,
  total: number,
  visualDataUri?: string,
  brandLogoDataUri?: string | null,
): string {
  const numStr = String(index + 1).padStart(2, '0');
  const totalStr = String(total).padStart(2, '0');

  if (slide.layout === 'cover') {
    const coverBrandHtml =
      brandLogoDataUri || spec.brandKit?.brandName
        ? `
          <div class="cover-brand-lockup">
            ${renderHtmlBrandLogoBadge(spec, brandLogoDataUri, true, 'is-cover')}
            ${spec.brandKit?.brandName ? `<span class="cover-brand-name mono">${escapeHtml(spec.brandKit.brandName)}</span>` : ''}
          </div>`
        : '';
    const rightVisualHtml = visualDataUri
      ? `
        <figure class="cover-editorial-frame anim-card" style="--stagger:1">
          <div class="cover-frame-accent" aria-hidden="true"></div>
          <div class="cover-photo-wrap">
            <img class="cover-photo" src="${visualDataUri}" alt="${escapeHtml(slide.title)}" />
          </div>
          <figcaption class="cover-frame-meta">
            <span class="cover-frame-theme">${escapeHtml(theme.label)}</span>
            <span class="cover-frame-count mono">${totalStr} SLIDES</span>
          </figcaption>
        </figure>`
      : `
        <div class="cover-visual" aria-hidden="true">
          <div class="arch-block arch-1">
            <span class="arch-label">${escapeHtml(theme.label)}</span>
            <span class="arch-sub mono">${totalStr} SLIDES DECK</span>
          </div>
          <div class="arch-block arch-2">
            <div class="arch-inset">
              <span class="arch-num mono">01</span>
              <span class="arch-caption mono">EXECUTIVE DECK</span>
            </div>
          </div>
          <div class="arch-block arch-3 mono">${escapeHtml(spec.dateLabel || '')}</div>
        </div>`;

    return `
      <div class="slide-inner layout-cover ${visualDataUri ? 'has-visual' : ''}">
        <div class="cover-main">
          ${coverBrandHtml}
          <div class="cover-accent-rule"></div>
          <div class="cover-kicker-pill mono">${escapeHtml(slide.kicker || 'DATA INTELLIGENCE REPORT')}</div>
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
        ${rightVisualHtml}
      </div>`;
  }

  if (slide.layout === 'section_divider') {
    const backdropHtml = visualDataUri
      ? `
        <div class="section-backdrop-layer" aria-hidden="true">
          <img class="section-backdrop-img" src="${visualDataUri}" alt="" />
          <div class="section-backdrop-scrim"></div>
        </div>`
      : '';
    return `
      ${backdropHtml}
      <div class="slide-inner layout-section ${visualDataUri ? 'has-backdrop' : ''}">
        <div class="section-main">
          <div class="section-watermark mono">${numStr}</div>
          <div class="section-accent-rule"></div>
          <div class="section-kicker mono">${escapeHtml(slide.kicker || `PART ${numStr}`)}</div>
          <h2 class="section-title">${escapeHtml(slide.title)}</h2>
          ${slide.subtitle ? `<p class="section-subtitle">${escapeHtml(slide.subtitle)}</p>` : ''}
          <div class="section-footer mono">
            ${renderHtmlBrandLogoBadge(spec, brandLogoDataUri, true, 'is-section')}
            <span>${escapeHtml(spec.brandKit?.brandName ? `${spec.brandKit.brandName} · ${spec.title}` : `${spec.title} · ${theme.label}`)}</span>
          </div>
        </div>
        <div class="section-rail" aria-hidden="true">
          <span class="section-rail-bar"></span>
          <span class="section-rail-num mono">${numStr} / ${totalStr}</span>
        </div>
      </div>`;
  }

  const headerHtml = `
    <div class="slide-header">
      <div class="slide-header-left">
        <span class="header-accent-bar"></span>
        <div>
          <span class="kicker-tag mono">${escapeHtml(slide.kicker || `SECTION ${numStr}`)}</span>
          <h2 class="slide-title">${escapeHtml(slide.title)}</h2>
          ${slide.subtitle ? `<p class="slide-subtitle">${escapeHtml(slide.subtitle)}</p>` : ''}
        </div>
      </div>
      <div class="slide-page-badge mono">${numStr} / ${totalStr}</div>
    </div>`;

  const footerHtml = `
    <div class="slide-footer">
      <span class="footer-note">${escapeHtml(slide.sourceNote || spec.title)}</span>
      <span class="footer-brand-lockup mono">
        ${renderHtmlBrandLogoBadge(spec, brandLogoDataUri, theme.isDark, 'is-footer')}
        <span>${escapeHtml(spec.brandKit?.brandName || 'ERJ Chat')} · ${escapeHtml(theme.label)}</span>
      </span>
    </div>`;

  let bodyHtml = '';

  if (slide.layout === 'agenda') {
    const items = (slide.bullets || []).slice(0, 6);
    bodyHtml = `
      <div class="agenda-grid">
        ${items
          .map(
            (text, idx) => `
          <div class="agenda-card anim-card" style="--stagger:${idx}">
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
              (k, idx) => `
            <div class="kpi-card anim-card" style="--stagger:${idx}">
              <div class="kpi-label">${escapeHtml(k.label)}</div>
              <div class="kpi-value mono">${escapeHtml(k.value)}</div>
              ${k.delta ? `<div class="kpi-delta trend-${k.trend || 'neutral'} mono">${k.trend === 'up' ? '▲ ' : k.trend === 'down' ? '▼ ' : ''}${escapeHtml(k.delta)}</div>` : ''}
              ${
                typeof k.progress === 'number'
                  ? `<div class="kpi-progress-wrap">
                      <div class="kpi-progress-meta mono"><span>达成率</span><span>${k.progress}%</span></div>
                      <div class="kpi-progress-track"><div class="kpi-progress-fill" style="--bar-pct:${k.progress}%"></div></div>
                    </div>`
                  : ''
              }
              ${k.hint ? `<div class="kpi-hint">${escapeHtml(k.hint)}</div>` : ''}
            </div>`,
            )
            .join('')}
        </div>
        ${slide.takeaway ? `<div class="takeaway-bar"><strong>核心结论：</strong>${escapeHtml(stripTakeawayPrefix(slide.takeaway))}</div>` : ''}
      </div>`;
  } else if (slide.layout === 'hero_metric') {
    const primary = slide.kpis?.[0];
    const secondary = (slide.kpis || []).slice(1, 3);
    const bullets = (slide.bullets || []).slice(0, 5);
    bodyHtml = `
      <div class="hero-stage">
        <div class="hero-grid">
          <div class="hero-focal-card anim-card" style="--stagger:0">
            <div class="hero-focal-label mono">${escapeHtml(primary?.label || '核心焦点指标')}</div>
            <div class="hero-focal-value mono">${escapeHtml(primary?.value || '100%')}</div>
            ${primary?.delta ? `<div class="hero-focal-delta mono">${escapeHtml(primary.delta)}</div>` : ''}
            ${
              typeof primary?.progress === 'number'
                ? `<div class="hero-progress-track"><div class="hero-progress-fill" style="--bar-pct:${primary.progress}%"></div></div>`
                : ''
            }
            ${primary?.hint ? `<div class="hero-focal-hint">${escapeHtml(primary.hint)}</div>` : ''}
          </div>
          <div class="hero-right-col">
            ${
              secondary.length > 0
                ? `<div class="hero-mini-grid cols-${secondary.length}">
                    ${secondary
                      .map(
                        (sk, idx) => `
                      <div class="hero-mini-card anim-card" style="--stagger:${idx + 1}">
                        <div class="hero-mini-label">${escapeHtml(sk.label)}</div>
                        <div class="hero-mini-val mono">${escapeHtml(sk.value)}</div>
                        ${sk.delta ? `<div class="hero-mini-delta mono">${escapeHtml(sk.delta)}</div>` : ''}
                      </div>`,
                      )
                      .join('')}
                  </div>`
                : ''
            }
            <div class="hero-bullets-card anim-card" style="--stagger:2">
              <div class="insights-heading">关键驱动因素与业务拆解</div>
              <ul class="bullet-list">
                ${bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}
              </ul>
            </div>
          </div>
        </div>
        ${slide.takeaway ? `<div class="takeaway-bar"><strong>核心结论：</strong>${escapeHtml(stripTakeawayPrefix(slide.takeaway))}</div>` : ''}
      </div>`;
  } else if (slide.layout === 'bento_grid') {
    const items = (slide.bentoItems || []).slice(0, 5);
    const hiIdx = Math.max(
      0,
      items.findIndex((it) => it.highlight),
    );
    const spotlight = items[hiIdx];
    const rest = items.filter((_, i) => i !== hiIdx);
    const rightLayoutClass =
      rest.length <= 2
        ? 'bento-right-stack'
        : rest.length === 3
          ? 'bento-right-asym3'
          : 'bento-right-quad';
    bodyHtml = `
      <div class="bento-stage">
        <div class="bento-shell ${rest.length === 0 ? 'is-single' : ''}">
          ${spotlight ? renderBentoCardHtml(spotlight, 'bento-spotlight anim-card') : ''}
          ${
            rest.length > 0
              ? `<div class="bento-right ${rightLayoutClass}">
                  ${rest.map((item, idx) => renderBentoCardHtml(item, `bento-sub anim-card bento-sub-${idx}`)).join('')}
                </div>`
              : ''
          }
        </div>
        ${slide.takeaway ? `<div class="takeaway-bar"><strong>核心结论：</strong>${escapeHtml(stripTakeawayPrefix(slide.takeaway))}</div>` : ''}
      </div>`;
  } else if (slide.layout === 'chart_split') {
    const bullets = (slide.bullets || []).slice(0, 5);
    bodyHtml = `
      <div class="split-grid">
        <div class="split-chart-card anim-card" style="--stagger:0">
          ${slide.chart ? renderSvgChart(slide.chart, theme) : '<div class="chart-empty">暂无图表</div>'}
        </div>
        <div class="split-insights-card anim-card" style="--stagger:1">
          <div class="insights-heading">关键发现与洞察</div>
          <ul class="bullet-list">
            ${bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}
          </ul>
          ${slide.takeaway ? `<div class="insight-callout">${escapeHtml(stripTakeawayPrefix(slide.takeaway))}</div>` : ''}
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
        ${slide.takeaway ? `<div class="takeaway-bar">${escapeHtml(stripTakeawayPrefix(slide.takeaway))}</div>` : ''}
      </div>`;
  } else if (slide.layout === 'two_column' && slide.columns) {
    bodyHtml = `
      <div class="two-col-stage">
        <div class="two-col-grid">
          ${slide.columns
            .map(
              (col, idx) => `
            <div class="col-card anim-card" style="--stagger:${idx}">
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
        ${slide.takeaway ? `<div class="takeaway-bar"><strong>核心结论：</strong>${escapeHtml(stripTakeawayPrefix(slide.takeaway))}</div>` : ''}
      </div>`;
  } else if (slide.layout === 'timeline') {
    const steps = (slide.steps || []).slice(0, 5);
    bodyHtml = `
      <div class="timeline-stage">
        <div class="timeline-track-wrap">
          <div class="timeline-rail" aria-hidden="true"></div>
          <div class="timeline-grid cols-${Math.max(1, steps.length)}">
            ${steps
              .map(
                (st, idx) => `
              <div class="timeline-item anim-card" style="--stagger:${idx}">
                <div class="timeline-node mono">${String(idx + 1).padStart(2, '0')}</div>
                <div class="timeline-card">
                  <div class="timeline-phase mono">${escapeHtml(st.phase || `STAGE 0${idx + 1}`)}</div>
                  <div class="timeline-title">${escapeHtml(st.title)}</div>
                  <div class="timeline-detail">${escapeHtml(st.detail)}</div>
                </div>
              </div>`,
              )
              .join('')}
          </div>
        </div>
        ${slide.takeaway ? `<div class="takeaway-bar"><strong>核心结论：</strong>${escapeHtml(stripTakeawayPrefix(slide.takeaway))}</div>` : ''}
      </div>`;
  } else if (slide.layout === 'quote_spotlight') {
    const quoteBody = slide.subtitle || slide.title;
    const attribution = slide.quoteAuthor || slide.kicker || '核心战略洞察';
    bodyHtml = `
      <div class="quote-stage">
        <div class="quote-box anim-card" style="--stagger:0">
          <div class="quote-glyph" aria-hidden="true">“</div>
          <blockquote class="quote-body">${escapeHtml(quoteBody)}</blockquote>
          <div class="quote-divider"></div>
          <div class="quote-author mono">— ${escapeHtml(attribution)}</div>
        </div>
        ${slide.takeaway ? `<div class="takeaway-bar"><strong>核心结论：</strong>${escapeHtml(stripTakeawayPrefix(slide.takeaway))}</div>` : ''}
      </div>`;
  } else if (slide.layout === 'image_text_split') {
    const bullets = (slide.bullets || []).slice(0, 4);
    const displayBullets =
      bullets.length > 0 ? bullets : [slide.subtitle || slide.title];
    const mediaHtml = visualDataUri
      ? `
        <figure class="editorial-media-card anim-card" style="--stagger:1">
          <div class="editorial-media-photo-wrap">
            <img class="editorial-media-photo" src="${visualDataUri}" alt="${escapeHtml(slide.visualCaption || slide.title)}" />
          </div>
          ${slide.visualCaption ? `<figcaption class="editorial-media-caption mono">${escapeHtml(slide.visualCaption)}</figcaption>` : ''}
        </figure>`
      : `
        <div class="editorial-media-fallback anim-card" style="--stagger:1">
          <div class="editorial-fallback-rule"></div>
          <div class="editorial-fallback-kicker mono">${escapeHtml(slide.kicker || 'EDITORIAL FOCUS')}</div>
          <div class="editorial-fallback-title">${escapeHtml(slide.visualCaption || slide.subtitle || slide.title)}</div>
          <div class="editorial-fallback-badge mono">VISUAL SPOTLIGHT · EDITORIAL EDITION</div>
        </div>`;

    bodyHtml = `
      <div class="editorial-split-grid">
        <div class="editorial-copy-col anim-card" style="--stagger:0">
          <ul class="editorial-bullet-list">
            ${displayBullets
              .map(
                (b, idx) => `
              <li class="editorial-bullet-item">
                <span class="editorial-bullet-num mono">${String(idx + 1).padStart(2, '0')}</span>
                <span class="editorial-bullet-text">${escapeHtml(b)}</span>
              </li>`,
              )
              .join('')}
          </ul>
          ${slide.takeaway ? `<div class="insight-callout"><strong>核心洞察：</strong>${escapeHtml(stripTakeawayPrefix(slide.takeaway))}</div>` : ''}
        </div>
        <div class="editorial-media-col">
          ${mediaHtml}
        </div>
      </div>`;
  } else if (slide.layout === 'funnel_flow' && slide.funnel && slide.funnel.stages.length >= 2) {
    bodyHtml = renderFunnelFlowHtml(slide, theme);
  } else if (
    slide.layout === 'layered_architecture' &&
    slide.architecture &&
    slide.architecture.layers.length >= 2
  ) {
    bodyHtml = renderLayeredArchitectureHtml(slide, theme);
  } else if (slide.layout === 'quadrant_matrix' && slide.quadrant) {
    bodyHtml = renderQuadrantMatrixHtml(slide);
  } else {
    const bullets = (slide.bullets || []).slice(0, 6);
    bodyHtml = `
      <div class="summary-stage">
        <ul class="summary-list">
          ${bullets
            .map(
              (b, idx) => `
            <li class="anim-card" style="--stagger:${idx}">
              <span class="summary-num mono">${String(idx + 1).padStart(2, '0')}</span>
              <span>${escapeHtml(b)}</span>
            </li>`,
            )
            .join('')}
        </ul>
        ${slide.takeaway ? `<div class="takeaway-bar"><strong>核心行动建议：</strong>${escapeHtml(stripTakeawayPrefix(slide.takeaway))}</div>` : ''}
      </div>`;
  }

  return `
    <div class="slide-inner">
      ${headerHtml}
      <div class="slide-body">${bodyHtml}</div>
      ${footerHtml}
    </div>`;
}
