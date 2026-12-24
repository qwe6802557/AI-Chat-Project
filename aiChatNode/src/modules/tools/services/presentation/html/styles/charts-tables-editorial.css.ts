/**
 * 构建图表拆解、明细表、双栏对比、路线图、金句聚焦、总结与图文分栏版式样式
 */
export function buildChartsTablesEditorialStyles(): string {
  return `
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
  .quote-glyph { font-size: 56px; line-height: 0.8; font-weight: 800; color: var(--cover-accent); }
  .quote-body { font-size: 22px; font-weight: 700; line-height: 1.48; color: var(--cover-ink); }
  .quote-divider { width: 68px; height: 3px; border-radius: 99px; background: var(--cover-accent); }
  .quote-author { font-size: 12.5px; font-weight: 700; color: var(--cover-accent); letter-spacing: 0.04em; }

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

  /* Editorial Image + Text Split */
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
  .editorial-bullet-item { display: flex; align-items: flex-start; gap: 10px; }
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
  .editorial-bullet-text { font-size: 13px; line-height: 1.5; color: var(--ink); }
  .editorial-media-col { display: flex; min-height: 0; }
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
  .editorial-media-card:hover .editorial-media-photo { transform: scale(1.02); }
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
  .editorial-fallback-rule { width: 52px; height: 4px; border-radius: 99px; background: var(--cover-accent); }
  .editorial-fallback-kicker {
    font-size: 10.5px;
    font-weight: 700;
    color: var(--cover-accent);
    letter-spacing: 0.08em;
  }
  .editorial-fallback-title { font-size: 18px; font-weight: 700; line-height: 1.4; color: var(--cover-ink); }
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
`;
}
