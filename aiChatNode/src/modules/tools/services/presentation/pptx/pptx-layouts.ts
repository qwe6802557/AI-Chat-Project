import type PptxGenJS from 'pptxgenjs';
import type { PresentationSlideSpec } from '../../../types/presentation.types';
import type { PresentationThemePalette } from '../../presentation-themes';
import type { PptxHexTokens } from './pptx-chrome';
import {
  renderFunnelFlowLayout,
  renderLayeredArchitectureLayout,
  renderQuadrantMatrixLayout,
} from './pptx-infographics';
import { renderImageTextSplitLayout } from './pptx-visuals';
import {
  renderChartSplitLayout,
  renderComparisonTableLayout,
  renderTwoColumnLayout,
} from './layouts/data-and-columns.layout';
import { renderBentoGridLayout } from './layouts/bento-grid.layout';
import {
  renderHeroMetricLayout,
  renderKpiGridLayout,
} from './layouts/kpi-and-hero.layout';
import {
  renderAgendaLayout,
  renderQuoteSpotlightLayout,
  renderSummaryLayout,
  renderTimelineLayout,
} from './layouts/narrative-and-flow.layout';

/**
 * 分发渲染 14 种内页正文版式（cover 与 section_divider 由 pptx-chrome 处理）
 */
export function renderPptxContentLayout(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  spec: PresentationSlideSpec,
  theme: PresentationThemePalette,
  tokens: PptxHexTokens,
  visualPath?: string,
): void {
  switch (spec.layout) {
    case 'agenda':
      renderAgendaLayout(pptx, slide, spec, tokens);
      return;
    case 'kpi_grid':
      renderKpiGridLayout(pptx, slide, spec, tokens);
      return;
    case 'hero_metric':
      renderHeroMetricLayout(pptx, slide, spec, tokens);
      return;
    case 'bento_grid':
      renderBentoGridLayout(pptx, slide, spec, tokens);
      return;
    case 'chart_split':
      renderChartSplitLayout(pptx, slide, spec, theme, tokens);
      return;
    case 'comparison_table':
      if (spec.table) {
        renderComparisonTableLayout(pptx, slide, spec, tokens);
        return;
      }
      break;
    case 'two_column':
      if (spec.columns) {
        renderTwoColumnLayout(pptx, slide, spec, tokens);
        return;
      }
      break;
    case 'timeline':
      renderTimelineLayout(pptx, slide, spec, tokens);
      return;
    case 'quote_spotlight':
      renderQuoteSpotlightLayout(pptx, slide, spec, tokens);
      return;
    case 'image_text_split':
      renderImageTextSplitLayout(pptx, slide, spec, tokens, visualPath);
      return;
    case 'funnel_flow':
      if (spec.funnel && spec.funnel.stages.length >= 2) {
        renderFunnelFlowLayout(pptx, slide, spec, theme, tokens);
        return;
      }
      break;
    case 'layered_architecture':
      if (spec.architecture && spec.architecture.layers.length >= 2) {
        renderLayeredArchitectureLayout(pptx, slide, spec, theme, tokens);
        return;
      }
      break;
    case 'quadrant_matrix':
      if (spec.quadrant) {
        renderQuadrantMatrixLayout(pptx, slide, spec, theme, tokens);
        return;
      }
      break;
    default:
      break;
  }
  renderSummaryLayout(pptx, slide, spec, tokens);
}
