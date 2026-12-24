/**
 * 构建内页页眉页脚、目录页、KPI 指标看板、焦点指标与非对称 Bento 网格样式
 */
export function buildContentAndMetricsStyles(): string {
  return `
  /* Content Header & Footer */
  .slide-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--border);
  }
  .slide-header-left { display: flex; align-items: stretch; gap: 11px; }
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
  .slide-subtitle { margin-top: 2px; font-size: 12px; color: var(--ink-2); }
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
  .hero-stage { display: flex; flex-direction: column; gap: 12px; height: 100%; }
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
  .bento-stage { display: flex; flex-direction: column; gap: 12px; height: 100%; }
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
  .bento-sub { background: var(--surface); border: 1px solid var(--border); }
  .bento-sub .bento-tag { font-size: 10px; font-weight: 700; color: var(--accent); letter-spacing: 0.05em; }
  .bento-sub .bento-metric { font-size: 20px; font-weight: 700; color: var(--ink); }
  .bento-sub .bento-title { font-size: 13px; font-weight: 700; color: var(--ink); }
  .bento-sub .bento-detail { font-size: 11.5px; line-height: 1.45; color: var(--ink-2); }
`;
}
