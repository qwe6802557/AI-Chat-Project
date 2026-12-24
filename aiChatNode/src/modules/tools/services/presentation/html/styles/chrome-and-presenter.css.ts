export interface ChromeStyleTokens {
  toolbarBg: string;
  toolbarBorder: string;
  toolbarInk: string;
  toolbarMuted: string;
  btnBg: string;
  btnHover: string;
}

/**
 * 构建放映器总览缩略图面板、演讲备注抽屉、提词台双栏模式与底部控制栏样式
 */
export function buildChromeAndPresenterStyles(
  tokens: ChromeStyleTokens,
): string {
  return `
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
  .overview-card.is-dark-thumb { background: var(--cover-bg); color: var(--cover-ink); }
  .overview-card:hover { transform: translateY(-2px); border-color: var(--accent); }
  .overview-card.is-active {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 35%, transparent);
  }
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
  .overview-card-note { font-size: 10px; opacity: 0.72; }

  /* Speaker Notes Teleprompter Drawer */
  .notes-drawer {
    display: none;
    background: ${tokens.toolbarBg};
    border-top: 1px solid ${tokens.toolbarBorder};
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
  .notes-text { font-size: 12.5px; line-height: 1.55; color: ${tokens.toolbarInk}; }
  .notes-text.is-empty { color: ${tokens.toolbarMuted}; font-style: italic; }

  /* Presenter Teleprompter Stage (P 键双栏零冗余提词台) */
  .presenter-topbar {
    display: none;
    height: 44px;
    background: ${tokens.toolbarBg};
    border-bottom: 1px solid ${tokens.toolbarBorder};
    padding: 0 14px;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-shrink: 0;
  }
  body.is-presenter-mode .presenter-topbar { display: flex; }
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
    color: ${tokens.toolbarInk};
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
    border: 1px solid ${tokens.toolbarBorder};
    min-width: 62px;
    text-align: center;
  }
  .presenter-workspace { flex: 1; min-height: 0; display: flex; overflow: hidden; }
  .presenter-sidebar {
    display: none;
    width: 38%;
    min-width: 260px;
    max-width: 420px;
    background: ${tokens.toolbarBg};
    border-left: 1px solid ${tokens.toolbarBorder};
    padding: 14px 16px;
    flex-direction: column;
    gap: 12px;
    flex-shrink: 0;
    overflow: hidden;
  }
  body.is-presenter-mode .presenter-sidebar { display: flex; }
  .presenter-notes-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-shrink: 0;
  }
  .presenter-slide-meta { display: flex; align-items: center; gap: 6px; }
  .presenter-page-tag {
    font-size: 11px;
    font-weight: 700;
    padding: 2px 7px;
    border-radius: 5px;
    background: var(--accent-soft);
    color: var(--accent-ink);
  }
  .presenter-layout-tag { font-size: 11px; color: ${tokens.toolbarMuted}; font-weight: 600; }
  .presenter-font-controls { display: flex; align-items: center; gap: 4px; }
  .presenter-current-title {
    font-size: 14px;
    font-weight: 700;
    color: ${tokens.toolbarInk};
    line-height: 1.35;
    flex-shrink: 0;
  }
  .presenter-script-box {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    background: ${tokens.btnHover};
    border: 1px solid ${tokens.toolbarBorder};
    border-radius: 8px;
    padding: 12px 14px;
  }
  .presenter-script-text {
    font-size: 16px;
    line-height: 1.72;
    color: ${tokens.toolbarInk};
    white-space: pre-wrap;
    word-break: break-word;
  }
  .presenter-script-text.is-empty {
    color: ${tokens.toolbarMuted};
    font-size: 13px !important;
    font-style: italic;
  }
  .presenter-next-card {
    background: ${tokens.btnBg};
    border: 1px solid ${tokens.toolbarBorder};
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
    color: ${tokens.toolbarInk};
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Toolbar */
  .deck-toolbar {
    height: 46px;
    background: ${tokens.toolbarBg};
    border-top: 1px solid ${tokens.toolbarBorder};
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
    border: 1px solid ${tokens.toolbarBorder};
    background: ${tokens.btnBg};
    color: ${tokens.toolbarInk};
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.15s ease;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .nav-btn:hover, .nav-pill:hover { background: ${tokens.btnHover}; border-color: var(--accent); }
  .nav-btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .nav-btn.is-active, .nav-pill.is-active {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent-ink);
    font-weight: 600;
  }
  .nav-btn-accent,
  .nav-btn-revisual {
    border-color: color-mix(in srgb, var(--accent) 45%, ${tokens.toolbarBorder});
    color: var(--accent-ink);
    background: var(--accent-soft);
    font-weight: 600;
  }
  .nav-btn-accent[hidden],
  .nav-btn-revisual[hidden] { display: none; }
  .counter-text { font-size: 11.5px; color: ${tokens.toolbarMuted}; white-space: nowrap; margin-left: 2px; }
  body.is-presenter-mode #notesBtn { display: none; }
`;
}
