import type { PresentationThemePalette } from '../../../presentation-themes';

export interface StageStyleTokens {
  stageBackdrop: string;
  accentOnText: string;
}

/**
 * 构建主题变量、舞台视口、封面页与章节过渡页样式
 */
export function buildStageAndCoverStyles(
  theme: PresentationThemePalette,
  tokens: StageStyleTokens,
): string {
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
    --accent-on: ${tokens.accentOnText};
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
    background: ${tokens.stageBackdrop};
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
  .layout-cover.has-visual .cover-title { font-size: 31px; }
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
  .cover-editorial-frame:hover .cover-photo { transform: scale(1.02); }
  .cover-frame-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 2px 2px 0;
    flex-shrink: 0;
  }
  .cover-frame-theme { font-size: 11px; font-weight: 700; color: var(--cover-ink); }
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
  .arch-1 { background: var(--cover-decor-a); border: 1px solid var(--cover-accent); }
  .arch-label { font-size: 14px; font-weight: 700; color: var(--cover-ink); }
  .arch-sub { margin-top: 4px; font-size: 10.5px; color: var(--cover-accent); letter-spacing: 0.06em; }
  .arch-2 { background: var(--cover-decor-b); padding: 16px; justify-content: center; }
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
  .section-title { font-size: 34px; font-weight: 700; line-height: 1.22; color: var(--cover-ink); }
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
  .section-rail-num { font-size: 12px; font-weight: 700; color: var(--cover-accent); }
`;
}
