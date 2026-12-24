import {
  resolveInkOnColor,
  type PresentationThemePalette,
} from '../../presentation-themes';
import { buildChartsTablesEditorialStyles } from './styles/charts-tables-editorial.css';
import { buildChromeAndPresenterStyles } from './styles/chrome-and-presenter.css';
import { buildContentAndMetricsStyles } from './styles/content-and-metrics.css';
import { buildInfographicsStyles } from './styles/infographics.css';
import { buildPrintAndMotionStyles } from './styles/print-and-motion.css';
import { buildStageAndCoverStyles } from './styles/stage-and-cover.css';

/**
 * 构建 16:9 演示文稿放映器内联样式表
 * - 禁用外部 URL、纯黑 #000000 与 Inter 字体，严格对齐 DESIGN.md / stitch-design-taste
 */
export function buildPresentationStyles(
  theme: PresentationThemePalette,
): string {
  const stageBackdrop = theme.isDark ? '#0D1320' : '#EBF0F6';
  const accentOnText = resolveInkOnColor(theme.accent).text;

  const chromeTokens = {
    toolbarBg: theme.isDark ? '#141B2D' : '#FFFFFF',
    toolbarBorder: theme.isDark ? '#243047' : '#E2E8F0',
    toolbarInk: theme.isDark ? '#E2E8F0' : '#0F172A',
    toolbarMuted: theme.isDark ? '#94A3B8' : '#64748B',
    btnBg: theme.isDark ? '#1E293B' : '#FFFFFF',
    btnHover: theme.isDark ? '#283548' : '#F8FAFC',
  };

  return [
    buildStageAndCoverStyles(theme, { stageBackdrop, accentOnText }),
    buildContentAndMetricsStyles(),
    buildChartsTablesEditorialStyles(),
    buildInfographicsStyles(),
    buildChromeAndPresenterStyles(chromeTokens),
    buildPrintAndMotionStyles(),
  ].join('\n');
}
