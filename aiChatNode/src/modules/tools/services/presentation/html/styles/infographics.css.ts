/**
 * 构建高阶纯矢量信息图样式（转化漏斗 funnel_flow / 分层架构 layered_architecture / 四象限矩阵 quadrant_matrix）
 */
export function buildInfographicsStyles(): string {
  return `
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
  .funnel-split.is-full { grid-template-columns: 1fr; }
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
  .funnel-overall-label { font-size: 10.5px; font-weight: 700; color: var(--accent-ink); }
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
  .arch-blueprint.has-pillars { grid-template-columns: minmax(0, 1fr) auto; }
  .arch-layers-stack { display: flex; flex-direction: column; gap: 8px; min-height: 0; }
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
  .arch-layer-code { font-size: 9.5px; font-weight: 700; letter-spacing: 0.06em; }
  .arch-layer-name { font-size: 12.5px; font-weight: 700; line-height: 1.25; }
  .arch-layer-sub {
    font-size: 9.5px;
    line-height: 1.25;
    opacity: 0.9;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .arch-layer-modules { display: grid; gap: 8px; align-items: stretch; min-width: 0; }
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
  .arch-layer-row.is-hi .arch-module-card { background: var(--surface); border-color: var(--accent); }
  .arch-module-head {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    flex-wrap: wrap;
  }
  .arch-module-name { font-size: 11.5px; font-weight: 700; color: var(--ink); line-height: 1.25; }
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
  .arch-pillars-col { display: grid; gap: 8px; min-height: 0; }
  .arch-pillars-col.cols-1 { grid-template-columns: 122px; }
  .arch-pillars-col.cols-2 { grid-template-columns: repeat(2, 98px); }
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
  .arch-pillar-kicker { font-size: 8.5px; font-weight: 700; letter-spacing: 0.08em; color: var(--accent-ink); }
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
  .axis-title-y { font-size: 10.5px; font-weight: 700; color: var(--ink); text-align: center; line-height: 1.25; }
  .quadrant-main { display: flex; flex-direction: column; gap: 8px; min-height: 0; min-width: 0; }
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
  .quadrant-cell.is-hi .quadrant-cell-head { border-bottom-color: var(--accent); }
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
  .quadrant-cell.is-hi .quadrant-cell-title { color: var(--accent-ink); }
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
  .quadrant-cell.is-hi .quadrant-cell-badge { background: var(--surface); border-color: var(--accent); }
  .quadrant-item-list {
    list-style: none;
    display: flex;
    flex-direction: column;
    justify-content: space-evenly;
    gap: 4px;
    flex: 1;
    min-height: 0;
  }
  .quadrant-item { display: flex; align-items: flex-start; gap: 7px; min-width: 0; }
  .quadrant-dot {
    width: 5px;
    height: 5px;
    margin-top: 5px;
    border-radius: 1px;
    background: var(--muted);
    flex-shrink: 0;
  }
  .quadrant-cell.is-hi .quadrant-dot { background: var(--accent); }
  .quadrant-item-body { min-width: 0; flex: 1; }
  .quadrant-item-top { display: flex; align-items: center; gap: 6px; min-width: 0; }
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
  .axis-title-x { font-size: 10.5px; font-weight: 700; color: var(--ink); }
  .axis-end { font-size: 9.5px; color: var(--muted); }
  .axis-end.is-hi { color: var(--accent-ink); font-weight: 700; }
`;
}
