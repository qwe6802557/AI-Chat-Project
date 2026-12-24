/**
 * 构建窄屏自适应、16:9 满幅 PDF 打印规则以及克制微动效样式
 */
export function buildPrintAndMotionStyles(): string {
  return `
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
