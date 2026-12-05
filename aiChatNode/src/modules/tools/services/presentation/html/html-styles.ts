import {
  resolveInkOnColor,
  type PresentationThemePalette,
} from '../../presentation-themes';

/**
 * 构建 16:9 演示文稿放映器内联样式表
 * - 禁用外部 URL、纯黑 #000000 与 Inter 字体，严格对齐 DESIGN.md / stitch-design-taste
 */
export function buildPresentationStyles(theme: PresentationThemePalette): string {
  const stageBackdrop = theme.isDark ? '#0D1320' : '#EBF0F6';
  const toolbarBg = theme.isDark ? '#141B2D' : '#FFFFFF';
  const toolbarBorder = theme.isDark ? '#243047' : '#E2E8F0';
  const toolbarInk = theme.isDark ? '#E2E8F0' : '#0F172A';
  const toolbarMuted = theme.isDark ? '#94A3B8' : '#64748B';
  const btnBg = theme.isDark ? '#1E293B' : '#FFFFFF';
  const btnHover = theme.isDark ? '#283548' : '#F8FAFC';
  const accentOnText = resolveInkOnColor(theme.accent).text;

  return `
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
    --accent-on: ${accentOnText};
    --cover-bg: ${theme.coverBg};
    --cover-surface: ${theme.coverSurface};
    --cover-ink: ${theme.coverInk};
    --cover-ink-muted: ${theme.coverInkMuted};
    --cover-accent: ${theme.coverAccent};
    --cover-decor-a: ${theme.coverDecorA};
    --cover-decor-b: ${theme.coverDecorB};
    --font-sans: 'Plus Jakarta Sans', 'Instrument Sans', 'PingFang SC', 'Microsoft YaHei', sans-serif;
    --font-mono: 'JetBrains Mono', 'Consolas', monospace;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%; height: 100%;
    background: ${stageBackdrop};
    color: var(--ink);
    font-family: var(--font-sans);
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
  .stage-viewport {
    position: relative;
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
    box-shadow: 0 18px 42px rgba(15, 23, 42, 0.16);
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
  .slide-frame--dark {
    background:
      radial-gradient(circle at 86% 18%, color-mix(in srgb, var(--cover-decor-b) 34%, transparent) 0%, transparent 52%),
      radial-gradient(circle at 12% 88%, color-mix(in srgb, var(--cover-decor-a) 45%, transparent) 0%, transparent 48%),
      var(--cover-bg);
    color: var(--cover-ink);
  }
  .slide-inner {
    height: 100%;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 12px;
  }

  /* Cover Hero */
  .layout-cover {
    display: grid;
    grid-template-columns: 1.52fr 0.78fr;
    gap: 28px;
    align-items: center;
  }
  .layout-cover.has-visual {
    grid-template-columns: 1.18fr 0.96fr;
    gap: 30px;
  }
  .layout-cover.has-visual .cover-title {
    font-size: 31px;
  }
  .cover-editorial-frame {
    height: 100%;
    min-height: 0;
    border-radius: 16px;
    padding: 12px 12px 10px;
    background: var(--cover-surface);
    border: 1px solid color-mix(in srgb, var(--cover-decor-a) 70%, transparent);
    box-shadow: 0 18px 38px rgba(15, 23, 42, 0.28);
    display: flex;
    flex-direction: column;
    gap: 9px;
    overflow: hidden;
  }
  .cover-frame-accent {
    width: 44px;
    height: 3px;
    border-radius: 99px;
    background: var(--cover-accent);
    flex-shrink: 0;
  }
  .cover-photo-wrap {
    flex: 1;
    min-height: 0;
    border-radius: 11px;
    overflow: hidden;
    background: var(--cover-bg);
  }
  .cover-photo {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
    transition: transform 0.55s cubic-bezier(0.22, 1, 0.36, 1);
  }
  .cover-editorial-frame:hover .cover-photo {
    transform: scale(1.02);
  }
  .cover-frame-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 2px 2px 0;
    flex-shrink: 0;
  }
  .cover-frame-theme {
    font-size: 11px;
    font-weight: 700;
    color: var(--cover-ink);
  }
  .cover-frame-count {
    font-size: 10px;
    font-weight: 700;
    color: var(--cover-accent);
    letter-spacing: 0.06em;
  }
  .cover-brand-lockup {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 18px;
  }
  .cover-brand-name {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.06em;
    color: var(--cover-ink);
    opacity: 0.92;
  }
  .brand-logo-wrap {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .brand-logo-wrap.is-cover .brand-logo-img {
    max-height: 26px;
    max-width: 112px;
    width: auto;
    height: auto;
    display: block;
    object-fit: contain;
  }
  .brand-logo-wrap.is-section .brand-logo-img {
    max-height: 18px;
    max-width: 82px;
    width: auto;
    height: auto;
    display: block;
    object-fit: contain;
  }
  .brand-logo-wrap.is-footer .brand-logo-img {
    max-height: 16px;
    max-width: 68px;
    width: auto;
    height: auto;
    display: block;
    object-fit: contain;
  }
  .brand-logo-wrap.is-light-pill {
    padding: 3px 8px;
    border-radius: 6px;
    background: rgba(248, 250, 252, 0.92);
    border: 1px solid rgba(226, 232, 240, 0.72);
  }
  .brand-logo-wrap.is-dark-pill {
    padding: 2px 7px;
    border-radius: 5px;
    background: rgba(15, 23, 42, 0.88);
    border: 1px solid rgba(51, 65, 85, 0.72);
  }
  .cover-accent-rule {
    width: 56px;
    height: 4px;
    border-radius: 99px;
    background: var(--cover-accent);
    margin-bottom: 16px;
  }
  .cover-kicker-pill {
    display: inline-block;
    padding: 5px 11px;
    border-radius: 6px;
    background: var(--cover-surface);
    border: 1px solid var(--cover-accent);
    color: var(--cover-accent);
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.08em;
    margin-bottom: 16px;
  }
  .cover-title {
    font-size: 34px;
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: -0.025em;
    color: var(--cover-ink);
  }
  .cover-subtitle {
    margin-top: 14px;
    font-size: 15px;
    line-height: 1.55;
    color: var(--cover-ink-muted);
  }
  .cover-meta {
    margin-top: 28px;
    padding-top: 14px;
    border-top: 1px solid var(--cover-surface);
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    font-size: 11.5px;
    color: var(--cover-ink-muted);
  }
  .cover-visual {
    height: 100%;
    display: grid;
    grid-template-rows: 1fr 1.85fr 0.72fr;
    gap: 12px;
  }
  .arch-block {
    border-radius: 12px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    justify-content: center;
  }
  .arch-1 {
    background: var(--cover-decor-a);
    border: 1px solid var(--cover-accent);
  }
  .arch-label { font-size: 14px; font-weight: 700; color: var(--cover-ink); }
  .arch-sub { margin-top: 4px; font-size: 10.5px; color: var(--cover-accent); letter-spacing: 0.06em; }
  .arch-2 {
    background: var(--cover-decor-b);
    padding: 16px;
    justify-content: center;
  }
  .arch-inset {
    height: 100%;
    border-radius: 9px;
    background: var(--cover-surface);
    border: 1px solid var(--cover-accent);
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .arch-num { font-size: 40px; font-weight: 700; color: var(--cover-accent); line-height: 1; }
  .arch-caption { font-size: 9.5px; color: var(--cover-ink-muted); letter-spacing: 0.1em; }
  .arch-3 {
    background: var(--cover-surface);
    border: 1px solid var(--cover-decor-a);
    color: var(--cover-ink-muted);
    font-size: 12px;
  }

  /* Section Divider */
  .section-backdrop-layer {
    position: absolute;
    inset: 0;
    z-index: 0;
    overflow: hidden;
    pointer-events: none;
  }
  .section-backdrop-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0.92;
    display: block;
  }
  .section-backdrop-scrim {
    position: absolute;
    inset: 0;
    background: linear-gradient(
      95deg,
      color-mix(in srgb, var(--cover-bg) 88%, transparent) 0%,
      color-mix(in srgb, var(--cover-bg) 78%, transparent) 58%,
      color-mix(in srgb, var(--cover-bg) 68%, transparent) 100%
    );
  }
  .layout-section {
    position: relative;
    z-index: 1;
    display: grid;
    grid-template-columns: 1fr 128px;
    gap: 24px;
    height: 100%;
  }
  .layout-section.has-backdrop .section-rail {
    background: color-mix(in srgb, var(--cover-surface) 84%, transparent);
    backdrop-filter: blur(4px);
  }
  .section-main {
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding: 12px 10px;
  }
  .section-watermark {
    font-size: 74px;
    font-weight: 800;
    line-height: 1;
    color: var(--cover-decor-a);
    margin-bottom: 12px;
  }
  .section-accent-rule {
    width: 84px;
    height: 5px;
    border-radius: 99px;
    background: var(--cover-accent);
    margin-bottom: 16px;
  }
  .section-kicker {
    font-size: 11.5px;
    font-weight: 700;
    color: var(--cover-accent);
    letter-spacing: 0.1em;
    margin-bottom: 10px;
  }
  .section-title {
    font-size: 34px;
    font-weight: 700;
    line-height: 1.22;
    color: var(--cover-ink);
  }
  .section-subtitle {
    margin-top: 12px;
    font-size: 15px;
    line-height: 1.55;
    color: var(--cover-ink-muted);
    max-width: 680px;
  }
  .section-footer {
    margin-top: auto;
    padding-top: 18px;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 11px;
    color: var(--cover-ink-muted);
  }
  .section-rail {
    position: relative;
    margin: -26px -34px -26px 0;
    background: var(--cover-surface);
    border-left: 8px solid var(--cover-decor-b);
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    align-items: center;
    padding: 24px 12px;
  }
  .section-rail-num {
    font-size: 12px;
    font-weight: 700;
    color: var(--cover-accent);
  }

  /* Content Header & Footer */
  .slide-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--border);
  }
  .slide-header-left {
    display: flex;
    align-items: stretch;
    gap: 11px;
  }
  .header-accent-bar {
    width: 4px;
    border-radius: 99px;
    background: var(--accent);
    flex-shrink: 0;
  }
  .kicker-tag {
    display: block;
    font-size: 10.5px;
    font-weight: 600;
    color: var(--accent);
    letter-spacing: 0.06em;
    margin-bottom: 3px;
  }
  .slide-title {
    font-size: 20px;
    font-weight: 700;
    letter-spacing: -0.015em;
    color: var(--ink);
  }
  .slide-subtitle {
    margin-top: 2px;
    font-size: 12px;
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
    gap: 12px;
    font-size: 11px;
    color: var(--muted);
    padding-top: 6px;
    border-top: 1px solid var(--border);
  }
  .footer-brand-lockup {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  /* Agenda */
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

  /* KPI Grid + Progress Bar */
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
    gap: 7px;
  }
  .kpi-label { font-size: 12px; font-weight: 600; color: var(--ink-2); }
  .kpi-value { font-size: 24px; font-weight: 700; color: var(--ink); }
  .kpi-delta { font-size: 11.5px; font-weight: 700; }
  .kpi-delta.trend-up { color: #059669; }
  .kpi-delta.trend-down { color: #DC2626; }
  .kpi-delta.trend-neutral { color: var(--muted); }
  .kpi-progress-wrap { display: flex; flex-direction: column; gap: 4px; margin-top: 2px; }
  .kpi-progress-meta {
    display: flex;
    justify-content: space-between;
    font-size: 10px;
    color: var(--muted);
  }
  .kpi-progress-track {
    height: 7px;
    border-radius: 99px;
    background: var(--subtle);
    border: 1px solid var(--border);
    overflow: hidden;
  }
  .kpi-progress-fill {
    height: 100%;
    width: var(--bar-pct, 0%);
    border-radius: 99px;
    background: var(--accent);
  }
  .kpi-hint { font-size: 11px; color: var(--muted); line-height: 1.4; }

  /* Hero Metric */
  .hero-stage {
    display: flex;
    flex-direction: column;
    gap: 12px;
    height: 100%;
  }
  .hero-grid {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 0.92fr 1.18fr;
    gap: 16px;
  }
  .hero-focal-card {
    background: var(--cover-bg);
    border: 1px solid var(--cover-decor-a);
    border-top: 4px solid var(--cover-accent);
    border-radius: 12px;
    padding: 22px 24px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 12px;
  }
  .hero-focal-label { font-size: 11px; font-weight: 700; color: var(--cover-accent); letter-spacing: 0.08em; }
  .hero-focal-value { font-size: 44px; font-weight: 800; color: var(--cover-ink); line-height: 1.05; }
  .hero-focal-delta {
    display: inline-flex;
    width: fit-content;
    padding: 4px 10px;
    border-radius: 99px;
    background: var(--cover-surface);
    border: 1px solid var(--cover-accent);
    color: var(--cover-accent);
    font-size: 11.5px;
    font-weight: 700;
  }
  .hero-progress-track {
    height: 8px;
    border-radius: 99px;
    background: var(--cover-surface);
    overflow: hidden;
  }
  .hero-progress-fill {
    height: 100%;
    width: var(--bar-pct, 0%);
    border-radius: 99px;
    background: var(--cover-accent);
  }
  .hero-focal-hint { font-size: 12px; line-height: 1.5; color: var(--cover-ink-muted); }
  .hero-right-col { display: flex; flex-direction: column; gap: 12px; min-height: 0; }
  .hero-mini-grid { display: grid; gap: 10px; }
  .hero-mini-grid.cols-1 { grid-template-columns: 1fr; }
  .hero-mini-grid.cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .hero-mini-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 12px 14px;
  }
  .hero-mini-label { font-size: 11px; color: var(--muted); }
  .hero-mini-val { font-size: 20px; font-weight: 700; color: var(--ink); margin-top: 3px; }
  .hero-mini-delta { font-size: 10.5px; font-weight: 600; color: var(--accent-ink); margin-top: 2px; }
  .hero-bullets-card {
    flex: 1;
    min-height: 0;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
  }

  /* Asymmetric Bento Grid */
  .bento-stage {
    display: flex;
    flex-direction: column;
    gap: 12px;
    height: 100%;
  }
  .bento-shell {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 0.88fr 1.28fr;
    gap: 14px;
  }
  .bento-shell.is-single { grid-template-columns: 1fr; }
  .bento-card {
    border-radius: 10px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 0;
  }
  .bento-spotlight {
    background: var(--cover-bg);
    border: 1px solid var(--cover-decor-a);
    border-top: 4px solid var(--cover-accent);
    color: var(--cover-ink);
    padding: 20px;
    justify-content: center;
    gap: 10px;
  }
  .bento-spotlight .bento-tag {
    display: inline-block;
    width: fit-content;
    padding: 3px 9px;
    border-radius: 99px;
    background: var(--cover-surface);
    border: 1px solid var(--cover-accent);
    color: var(--cover-accent);
    font-size: 10px;
    font-weight: 700;
  }
  .bento-spotlight .bento-metric { font-size: 32px; font-weight: 800; color: var(--cover-accent); line-height: 1.1; }
  .bento-spotlight .bento-title { font-size: 16px; font-weight: 700; color: var(--cover-ink); }
  .bento-spotlight .bento-detail { font-size: 12px; line-height: 1.55; color: var(--cover-ink-muted); }
  .bento-right { display: grid; gap: 12px; min-height: 0; }
  .bento-right-stack { grid-template-columns: 1fr; }
  .bento-right-quad { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: repeat(2, minmax(0, 1fr)); }
  .bento-right-asym3 { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: 1fr 1fr; }
  .bento-right-asym3 .bento-sub-0 { grid-column: 1 / -1; }
  .bento-sub {
    background: var(--surface);
    border: 1px solid var(--border);
  }
  .bento-sub .bento-tag { font-size: 10px; font-weight: 700; color: var(--accent); letter-spacing: 0.05em; }
  .bento-sub .bento-metric { font-size: 20px; font-weight: 700; color: var(--ink); }
  .bento-sub .bento-title { font-size: 13px; font-weight: 700; color: var(--ink); }
  .bento-sub .bento-detail { font-size: 11.5px; line-height: 1.45; color: var(--ink-2); }

  /* Chart Split */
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

  /* Table */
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

  /* Two Column */
  .two-col-stage, .timeline-stage, .quote-stage {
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
    border-top: 3px solid var(--accent);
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

  /* Connected Timeline */
  .timeline-track-wrap { position: relative; padding-top: 6px; }
  .timeline-rail {
    position: absolute;
    top: 21px;
    left: 10%;
    right: 10%;
    height: 2px;
    background: var(--accent);
    opacity: 0.65;
    z-index: 0;
  }
  .timeline-grid { position: relative; z-index: 1; display: grid; gap: 12px; }
  .timeline-grid.cols-1, .timeline-grid.cols-2, .timeline-grid.cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .timeline-grid.cols-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .timeline-grid.cols-5 { grid-template-columns: repeat(5, minmax(0, 1fr)); }
  .timeline-item { display: flex; flex-direction: column; align-items: center; gap: 10px; }
  .timeline-node {
    width: 30px;
    height: 30px;
    border-radius: 999px;
    background: var(--accent);
    color: #FFFFFF;
    border: 3px solid var(--canvas);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    font-weight: 700;
    box-shadow: 0 2px 8px rgba(15, 23, 42, 0.16);
  }
  .timeline-card {
    width: 100%;
    flex: 1;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 13px;
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  .timeline-phase {
    font-size: 10.5px;
    font-weight: 700;
    color: var(--accent-ink);
    background: var(--accent-soft);
    width: fit-content;
    padding: 2px 8px;
    border-radius: 6px;
  }
  .timeline-title { font-size: 13px; font-weight: 700; color: var(--ink); }
  .timeline-detail { font-size: 11.5px; color: var(--ink-2); line-height: 1.5; }

  /* Quote Spotlight */
  .quote-box {
    flex: 1;
    background: var(--cover-bg);
    border: 1px solid var(--cover-decor-a);
    border-left: 7px solid var(--cover-accent);
    border-radius: 12px;
    padding: 28px 38px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 14px;
  }
  .quote-glyph {
    font-size: 56px;
    line-height: 0.8;
    font-weight: 800;
    color: var(--cover-accent);
  }
  .quote-body {
    font-size: 22px;
    font-weight: 700;
    line-height: 1.48;
    color: var(--cover-ink);
  }
  .quote-divider {
    width: 68px;
    height: 3px;
    border-radius: 99px;
    background: var(--cover-accent);
  }
  .quote-author {
    font-size: 12.5px;
    font-weight: 700;
    color: var(--cover-accent);
    letter-spacing: 0.04em;
  }

  /* Summary */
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

  /* Editorial Image + Text Split (13th Layout) */
  .editorial-split-grid {
    display: grid;
    grid-template-columns: 1.24fr 0.96fr;
    gap: 18px;
    height: 100%;
    min-height: 0;
    align-items: stretch;
  }
  .editorial-copy-col {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 12px;
    min-height: 0;
  }
  .editorial-bullet-list {
    list-style: none;
    flex: 1;
    min-height: 0;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 11px;
  }
  .editorial-bullet-item {
    display: flex;
    align-items: flex-start;
    gap: 10px;
  }
  .editorial-bullet-num {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 24px;
    border-radius: 6px;
    background: var(--accent-soft);
    color: var(--accent);
    font-size: 11px;
    font-weight: 700;
    margin-top: 1px;
  }
  .editorial-bullet-text {
    font-size: 13px;
    line-height: 1.5;
    color: var(--ink);
  }
  .editorial-media-col {
    display: flex;
    min-height: 0;
  }
  .editorial-media-card {
    flex: 1;
    min-height: 0;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 16px;
    padding: 10px;
    box-shadow: 0 12px 28px rgba(15, 23, 42, 0.08);
    display: flex;
    flex-direction: column;
    gap: 8px;
    overflow: hidden;
  }
  .editorial-media-photo-wrap {
    flex: 1;
    min-height: 0;
    border-radius: 11px;
    overflow: hidden;
    background: var(--subtle);
  }
  .editorial-media-photo {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
    transition: transform 0.55s cubic-bezier(0.22, 1, 0.36, 1);
  }
  .editorial-media-card:hover .editorial-media-photo {
    transform: scale(1.02);
  }
  .editorial-media-caption {
    font-size: 10.5px;
    color: var(--muted);
    padding: 0 4px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .editorial-media-fallback {
    flex: 1;
    min-height: 0;
    background: var(--cover-bg);
    border: 1px solid var(--cover-decor-a);
    border-radius: 16px;
    padding: 22px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    color: var(--cover-ink);
  }
  .editorial-fallback-rule {
    width: 52px;
    height: 4px;
    border-radius: 99px;
    background: var(--cover-accent);
  }
  .editorial-fallback-kicker {
    font-size: 10.5px;
    font-weight: 700;
    color: var(--cover-accent);
    letter-spacing: 0.08em;
  }
  .editorial-fallback-title {
    font-size: 18px;
    font-weight: 700;
    line-height: 1.4;
    color: var(--cover-ink);
  }
  .editorial-fallback-badge {
    margin-top: auto;
    padding: 8px 12px;
    border-radius: 8px;
    background: var(--cover-surface);
    border: 1px solid var(--cover-decor-a);
    font-size: 9.5px;
    color: var(--cover-ink-muted);
    letter-spacing: 0.08em;
  }

  /* Overview Grid Overlay */
  .overview-overlay {
    position: absolute;
    inset: 0;
    z-index: 30;
    background: rgba(15, 23, 42, 0.72);
    backdrop-filter: blur(8px);
    display: none;
    flex-direction: column;
    padding: 16px 20px;
    overflow: hidden;
  }
  .overview-overlay.is-open { display: flex; }
  .overview-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    color: #F8FAFC;
    margin-bottom: 12px;
  }
  .overview-head-title { font-size: 13px; font-weight: 700; letter-spacing: 0.03em; }
  .overview-close-btn {
    height: 28px;
    padding: 0 12px;
    border-radius: 6px;
    border: 1px solid rgba(248, 250, 252, 0.24);
    background: rgba(30, 41, 59, 0.85);
    color: #F8FAFC;
    font-size: 12px;
    cursor: pointer;
  }
  .overview-grid {
    flex: 1;
    overflow-y: auto;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(185px, 1fr));
    gap: 12px;
    align-content: start;
  }
  .overview-card {
    text-align: left;
    border-radius: 10px;
    border: 2px solid transparent;
    background: var(--surface);
    color: var(--ink);
    padding: 12px;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 6px;
    transition: transform 0.14s ease, border-color 0.14s ease;
  }
  .overview-card.is-dark-thumb {
    background: var(--cover-bg);
    color: var(--cover-ink);
  }
  .overview-card:hover { transform: translateY(-2px); border-color: var(--accent); }
  .overview-card.is-active { border-color: var(--accent); box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 35%, transparent); }
  .overview-card-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 10.5px;
    opacity: 0.8;
  }
  .overview-card-title {
    font-size: 12.5px;
    font-weight: 700;
    line-height: 1.35;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .overview-card-note {
    font-size: 10px;
    opacity: 0.72;
  }

  /* Speaker Notes Teleprompter Drawer */
  .notes-drawer {
    display: none;
    background: ${toolbarBg};
    border-top: 1px solid ${toolbarBorder};
    padding: 10px 16px;
    flex-shrink: 0;
    max-height: 112px;
    overflow-y: auto;
  }
  .notes-drawer.is-open { display: block; }
  .notes-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 4px;
    font-size: 11px;
    font-weight: 700;
    color: var(--accent);
  }
  .notes-text {
    font-size: 12.5px;
    line-height: 1.55;
    color: ${toolbarInk};
  }
  .notes-text.is-empty { color: ${toolbarMuted}; font-style: italic; }

  /* Phase 2B-3: Vector Infographic Layouts (funnel_flow / layered_architecture / quadrant_matrix) */
  .infographic-stage {
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-height: 0;
  }

  /* 14. Funnel Flow */
  .funnel-split {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1.82fr) minmax(0, 1fr);
    gap: 14px;
    align-items: stretch;
  }
  .funnel-split.is-full {
    grid-template-columns: 1fr;
  }
  .funnel-svg-stage {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 0;
    min-width: 0;
  }
  .funnel-svg {
    width: 100%;
    height: 100%;
    max-height: 100%;
    display: block;
    overflow: visible;
  }
  .funnel-insight-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-top: 3px solid var(--accent);
    border-radius: 10px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-height: 0;
    overflow: hidden;
  }
  .funnel-overall-box {
    background: var(--accent-soft);
    border: 1px solid var(--accent);
    border-radius: 8px;
    padding: 9px 12px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .funnel-overall-label {
    font-size: 10.5px;
    font-weight: 700;
    color: var(--accent-ink);
  }
  .funnel-overall-value {
    font-size: 22px;
    font-weight: 700;
    line-height: 1.15;
    color: var(--accent);
    letter-spacing: -0.02em;
  }

  /* 15. Layered Architecture */
  .arch-blueprint {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 1fr;
    gap: 12px;
  }
  .arch-blueprint.has-pillars {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .arch-layers-stack {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 0;
  }
  .arch-layer-row {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 158px minmax(0, 1fr);
    gap: 10px;
    padding: 6px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 9px;
    align-items: stretch;
  }
  .arch-layer-row.is-hi {
    background: var(--accent-soft);
    border-color: var(--accent);
    border-width: 1.5px;
  }
  .arch-layer-anchor {
    border: 1px solid var(--border);
    border-radius: 7px;
    padding: 7px 10px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    min-width: 0;
  }
  .arch-layer-code {
    font-size: 9.5px;
    font-weight: 700;
    letter-spacing: 0.06em;
  }
  .arch-layer-name {
    font-size: 12.5px;
    font-weight: 700;
    line-height: 1.25;
  }
  .arch-layer-sub {
    font-size: 9.5px;
    line-height: 1.25;
    opacity: 0.9;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .arch-layer-modules {
    display: grid;
    gap: 8px;
    align-items: stretch;
    min-width: 0;
  }
  .arch-module-card {
    background: var(--subtle);
    border: 1px solid var(--border);
    border-radius: 7px;
    padding: 6px 9px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    text-align: center;
    gap: 3px;
    min-width: 0;
  }
  .arch-layer-row.is-hi .arch-module-card {
    background: var(--surface);
    border-color: var(--accent);
  }
  .arch-module-head {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    flex-wrap: wrap;
  }
  .arch-module-name {
    font-size: 11.5px;
    font-weight: 700;
    color: var(--ink);
    line-height: 1.25;
  }
  .arch-module-tag {
    font-size: 9px;
    font-weight: 600;
    padding: 1px 5px;
    border-radius: 4px;
    background: var(--accent-soft);
    color: var(--accent-ink);
  }
  .arch-module-detail {
    font-size: 9.5px;
    color: var(--muted);
    line-height: 1.25;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .arch-pillars-col {
    display: grid;
    gap: 8px;
    min-height: 0;
  }
  .arch-pillars-col.cols-1 {
    grid-template-columns: 122px;
  }
  .arch-pillars-col.cols-2 {
    grid-template-columns: repeat(2, 98px);
  }
  .arch-pillar-card {
    background: var(--subtle);
    border: 1px solid var(--border);
    border-top: 3px solid var(--accent);
    border-radius: 9px;
    padding: 10px 8px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 7px;
    min-height: 0;
  }
  .arch-pillar-kicker {
    font-size: 8.5px;
    font-weight: 700;
    letter-spacing: 0.08em;
    color: var(--accent-ink);
  }
  .arch-pillar-title {
    font-size: 11.5px;
    font-weight: 700;
    color: var(--ink);
    text-align: center;
    line-height: 1.3;
  }
  .arch-pillar-list {
    list-style: none;
    width: 100%;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 5px;
    justify-content: center;
  }
  .arch-pillar-list li {
    font-size: 9.5px;
    color: var(--ink-2);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 5px;
    padding: 5px 6px;
    text-align: center;
    line-height: 1.25;
  }

  /* 16. Quadrant Strategic Matrix */
  .quadrant-shell {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 52px minmax(0, 1fr);
    gap: 10px;
  }
  .quadrant-y-axis {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    padding: 4px 4px 28px 0;
    border-right: 1.5px solid var(--accent);
    position: relative;
  }
  .quadrant-y-axis::before {
    content: '';
    position: absolute;
    top: -1px;
    right: -4.5px;
    border-left: 4px solid transparent;
    border-right: 4px solid transparent;
    border-bottom: 7px solid var(--accent);
  }
  .axis-title-y {
    font-size: 10.5px;
    font-weight: 700;
    color: var(--ink);
    text-align: center;
    line-height: 1.25;
  }
  .quadrant-main {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 0;
    min-width: 0;
  }
  .quadrant-grid {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-rows: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
  .quadrant-cell {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 9px;
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    gap: 7px;
    min-height: 0;
    overflow: hidden;
  }
  .quadrant-cell.is-hi {
    background: var(--accent-soft);
    border: 1.5px solid var(--accent);
    border-top: 3px solid var(--accent);
  }
  .quadrant-cell-head {
    display: flex;
    align-items: center;
    gap: 7px;
    padding-bottom: 6px;
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
  }
  .quadrant-cell.is-hi .quadrant-cell-head {
    border-bottom-color: var(--accent);
  }
  .quadrant-code {
    font-size: 9.5px;
    font-weight: 700;
    padding: 2px 6px;
    border-radius: 4px;
    background: var(--subtle);
    color: var(--accent-ink);
    border: 1px solid var(--border);
    flex-shrink: 0;
  }
  .quadrant-cell.is-hi .quadrant-code {
    background: var(--accent);
    color: var(--accent-on);
    border-color: var(--accent);
  }
  .quadrant-cell-title {
    font-size: 12.5px;
    font-weight: 700;
    color: var(--ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    flex: 1;
    min-width: 0;
  }
  .quadrant-cell.is-hi .quadrant-cell-title {
    color: var(--accent-ink);
  }
  .quadrant-cell-badge {
    font-size: 9px;
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 4px;
    background: var(--subtle);
    border: 1px solid var(--border);
    color: var(--accent-ink);
    flex-shrink: 0;
  }
  .quadrant-cell.is-hi .quadrant-cell-badge {
    background: var(--surface);
    border-color: var(--accent);
  }
  .quadrant-item-list {
    list-style: none;
    display: flex;
    flex-direction: column;
    justify-content: space-evenly;
    gap: 4px;
    flex: 1;
    min-height: 0;
  }
  .quadrant-item {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    min-width: 0;
  }
  .quadrant-dot {
    width: 5px;
    height: 5px;
    margin-top: 5px;
    border-radius: 1px;
    background: var(--muted);
    flex-shrink: 0;
  }
  .quadrant-cell.is-hi .quadrant-dot {
    background: var(--accent);
  }
  .quadrant-item-body {
    min-width: 0;
    flex: 1;
  }
  .quadrant-item-top {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .quadrant-item-title {
    font-size: 11px;
    font-weight: 600;
    color: var(--ink);
    line-height: 1.3;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .quadrant-item-tag {
    font-size: 8.5px;
    font-weight: 600;
    padding: 0 5px;
    border-radius: 3px;
    background: var(--subtle);
    color: var(--accent-ink);
    flex-shrink: 0;
  }
  .quadrant-item-detail {
    font-size: 9.5px;
    color: var(--muted);
    line-height: 1.25;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .quadrant-x-axis {
    height: 22px;
    border-top: 1.5px solid var(--accent);
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-top: 4px;
    position: relative;
    flex-shrink: 0;
  }
  .quadrant-x-axis::after {
    content: '';
    position: absolute;
    top: -4.5px;
    right: -1px;
    border-top: 4px solid transparent;
    border-bottom: 4px solid transparent;
    border-left: 7px solid var(--accent);
  }
  .axis-title-x {
    font-size: 10.5px;
    font-weight: 700;
    color: var(--ink);
  }
  .axis-end {
    font-size: 9.5px;
    color: var(--muted);
  }
  .axis-end.is-hi {
    color: var(--accent-ink);
    font-weight: 700;
  }

  /* Phase 2B-4: Presenter Teleprompter Stage (P 键双栏零冗余提词台) */
  .presenter-topbar {
    display: none;
    height: 44px;
    background: ${toolbarBg};
    border-bottom: 1px solid ${toolbarBorder};
    padding: 0 14px;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-shrink: 0;
  }
  body.is-presenter-mode .presenter-topbar {
    display: flex;
  }
  .presenter-topbar-left,
  .presenter-topbar-right,
  .presenter-timer-group {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .presenter-pill {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.08em;
    padding: 2px 7px;
    border-radius: 5px;
    background: var(--accent-soft);
    border: 1px solid var(--accent);
    color: var(--accent-ink);
    flex-shrink: 0;
  }
  .presenter-deck-title {
    font-size: 12.5px;
    font-weight: 600;
    color: ${toolbarInk};
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .presenter-timer {
    font-size: 14px;
    font-weight: 700;
    color: var(--accent);
    padding: 2px 9px;
    border-radius: 6px;
    background: var(--accent-soft);
    border: 1px solid ${toolbarBorder};
    min-width: 62px;
    text-align: center;
  }
  .presenter-workspace {
    flex: 1;
    min-height: 0;
    display: flex;
    overflow: hidden;
  }
  .presenter-sidebar {
    display: none;
    width: 38%;
    min-width: 260px;
    max-width: 420px;
    background: ${toolbarBg};
    border-left: 1px solid ${toolbarBorder};
    padding: 14px 16px;
    flex-direction: column;
    gap: 12px;
    flex-shrink: 0;
    overflow: hidden;
  }
  body.is-presenter-mode .presenter-sidebar {
    display: flex;
  }
  .presenter-notes-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-shrink: 0;
  }
  .presenter-slide-meta {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .presenter-page-tag {
    font-size: 11px;
    font-weight: 700;
    padding: 2px 7px;
    border-radius: 5px;
    background: var(--accent-soft);
    color: var(--accent-ink);
  }
  .presenter-layout-tag {
    font-size: 11px;
    color: ${toolbarMuted};
    font-weight: 600;
  }
  .presenter-font-controls {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .presenter-current-title {
    font-size: 14px;
    font-weight: 700;
    color: ${toolbarInk};
    line-height: 1.35;
    flex-shrink: 0;
  }
  .presenter-script-box {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    background: ${btnHover};
    border: 1px solid ${toolbarBorder};
    border-radius: 8px;
    padding: 12px 14px;
  }
  .presenter-script-text {
    font-size: 16px;
    line-height: 1.72;
    color: ${toolbarInk};
    white-space: pre-wrap;
    word-break: break-word;
  }
  .presenter-script-text.is-empty {
    color: ${toolbarMuted};
    font-size: 13px !important;
    font-style: italic;
  }
  .presenter-next-card {
    background: ${btnBg};
    border: 1px solid ${toolbarBorder};
    border-left: 3px solid var(--accent);
    border-radius: 7px;
    padding: 9px 11px;
    display: flex;
    flex-direction: column;
    gap: 3px;
    flex-shrink: 0;
  }
  .presenter-next-label {
    font-size: 9.5px;
    font-weight: 700;
    letter-spacing: 0.06em;
    color: var(--accent-ink);
  }
  .presenter-next-title {
    font-size: 12px;
    font-weight: 600;
    color: ${toolbarInk};
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Toolbar (含窄屏半屏工作区自适应，防止右侧按钮贴边截断) */
  .deck-toolbar {
    height: 46px;
    background: ${toolbarBg};
    border-top: 1px solid ${toolbarBorder};
    padding: 0 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-shrink: 0;
    overflow: hidden;
  }
  .toolbar-left, .toolbar-right { display: flex; align-items: center; gap: 5px; flex-shrink: 0; }
  .toolbar-nav {
    flex: 1 1 auto;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    overflow-x: auto;
    min-width: 0;
    scrollbar-width: none;
  }
  .toolbar-nav::-webkit-scrollbar { display: none; }
  .nav-btn, .nav-pill {
    height: 28px;
    padding: 0 9px;
    border-radius: 6px;
    border: 1px solid ${toolbarBorder};
    background: ${btnBg};
    color: ${toolbarInk};
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.15s ease;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .nav-btn:hover, .nav-pill:hover { background: ${btnHover}; border-color: var(--accent); }
  .nav-btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .nav-btn.is-active, .nav-pill.is-active {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent-ink);
    font-weight: 600;
  }
  .nav-btn-accent,
  .nav-btn-revisual {
    border-color: color-mix(in srgb, var(--accent) 45%, ${toolbarBorder});
    color: var(--accent-ink);
    background: var(--accent-soft);
    font-weight: 600;
  }
  .nav-btn-accent[hidden],
  .nav-btn-revisual[hidden] { display: none; }
  .counter-text { font-size: 11.5px; color: ${toolbarMuted}; white-space: nowrap; margin-left: 2px; }

  body.is-presenter-mode #notesBtn {
    display: none;
  }

  @media (max-width: 960px) {
    .deck-toolbar { padding: 0 10px; gap: 6px; }
    .toolbar-left, .toolbar-right { gap: 4px; }
    .nav-btn, .nav-pill { height: 26px; padding: 0 7px; font-size: 11px; }
    .counter-text { display: none; }
    .presenter-sidebar { width: 42%; min-width: 220px; padding: 10px 12px; }
  }

  /* 零后端依赖 16:9 满幅矢量 PDF 打印规则（10in × 5.625in = 960×540px @96DPI，精准无白边） */
  @page {
    size: 10in 5.625in;
    margin: 0;
  }
  @media print {
    * {
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      width: 960px !important;
      height: auto !important;
      overflow: visible !important;
      display: block !important;
      background: transparent !important;
    }
    .deck-toolbar,
    .notes-drawer,
    .overview-overlay,
    .presenter-topbar,
    .presenter-sidebar {
      display: none !important;
    }
    .presenter-workspace,
    .stage-viewport,
    .slide-scale-shell,
    .slide-aspect-box {
      display: block !important;
      position: static !important;
      width: 960px !important;
      height: auto !important;
      padding: 0 !important;
      margin: 0 !important;
      transform: none !important;
      overflow: visible !important;
      box-shadow: none !important;
      border-radius: 0 !important;
    }
    .slide-frame {
      display: block !important;
      position: relative !important;
      width: 960px !important;
      height: 540px !important;
      opacity: 1 !important;
      animation: none !important;
      break-after: page;
      page-break-after: always;
      overflow: hidden !important;
    }
    .slide-frame:last-child {
      break-after: auto;
      page-break-after: auto;
    }
    .anim-card,
    .svg-bar-anim,
    .kpi-progress-fill,
    .hero-progress-fill {
      animation: none !important;
      opacity: 1 !important;
      transform: none !important;
    }
  }

  /* Subtle Micro-motion guarded by prefers-reduced-motion */
  @media (prefers-reduced-motion: no-preference) {
    @keyframes slideReveal {
      from { opacity: 0; transform: translateY(8px); }
      to { opacity: 1; transform: translateY(0); }
    }
    @keyframes cardRise {
      from { opacity: 0; transform: translateY(10px); }
      to { opacity: 1; transform: translateY(0); }
    }
    @keyframes barRise {
      from { transform: scaleY(0.15); opacity: 0.5; }
      to { transform: scaleY(1); opacity: 1; }
    }
    @keyframes progressExpand {
      from { width: 0%; }
      to { width: var(--bar-pct, 0%); }
    }
    .slide-frame.is-active {
      animation: slideReveal 0.28s cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    .slide-frame.is-active .anim-card {
      animation: cardRise 0.34s cubic-bezier(0.22, 1, 0.36, 1) both;
      animation-delay: calc(var(--stagger, 0) * 55ms);
    }
    .slide-frame.is-active .svg-bar-anim {
      animation: barRise 0.42s cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    .slide-frame.is-active .kpi-progress-fill,
    .slide-frame.is-active .hero-progress-fill {
      animation: progressExpand 0.48s cubic-bezier(0.22, 1, 0.36, 1) both;
    }
  }
`;
}
