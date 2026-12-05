import type {
  PresentationSpec,
  SlideLayoutType,
} from '../../../types/presentation.types';
import type { PresentationThemePalette } from '../../presentation-themes';
import { escapeHtml } from './html-chart-svg';
import { isDarkFrameLayout, renderSlideBodyHtml } from './html-layouts';
import { buildPresentationStyles } from './html-styles';
import { isVisualEligibleSlideLayout } from '../presentation-visual.service';

const LAYOUT_BADGE_LABELS: Record<SlideLayoutType, string> = {
  cover: '封面',
  section_divider: '章节页',
  agenda: '目录',
  kpi_grid: '指标看板',
  hero_metric: '焦点指标',
  bento_grid: 'Bento 网格',
  chart_split: '图表拆解',
  comparison_table: '对比明细表',
  two_column: '双栏对比',
  timeline: '行动路线图',
  quote_spotlight: '观点聚焦',
  image_text_split: '图文聚焦',
  funnel_flow: '转化漏斗',
  layered_architecture: '分层架构',
  quadrant_matrix: '战略矩阵',
  summary: '总结建议',
};

/**
 * 构建零外部依赖、16:9 等比自适应交互放映 HTML（与 .pptx 视觉同源）
 * - 支持键盘翻页、G 键/按钮总览网格缩略图跳转、可折叠演讲者备注提词器、内联离线定制配图与减弱动效适配
 */
export function buildPresentationPreviewHtml(
  spec: PresentationSpec,
  theme: PresentationThemePalette,
  visualDataUris?: Map<number, string>,
  brandLogoDataUri?: string | null,
): string {
  const total = spec.slides.length;
  const totalStr = String(total).padStart(2, '0');
  const notesList = spec.slides.map((s) => (s.speakerNotes || '').trim());
  const hasAnyNotes = notesList.some(Boolean);
  const serializedNotes = JSON.stringify(notesList)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e');
  const visualEligibleFlags = JSON.stringify(
    spec.slides.map((s) => isVisualEligibleSlideLayout(s.layout)),
  );

  const slidesHtml = spec.slides
    .map(
      (slide, idx) => `
      <section class="slide-frame ${isDarkFrameLayout(slide.layout) ? 'slide-frame--dark' : ''} ${idx === 0 ? 'is-active' : ''}" data-index="${idx}" data-layout="${escapeHtml(slide.layout)}">
        ${renderSlideBodyHtml(slide, spec, theme, idx, total, visualDataUris?.get(idx), brandLogoDataUri)}
      </section>`,
    )
    .join('\n');

  const navDots = spec.slides
    .map(
      (slide, idx) => `
      <button type="button" class="nav-pill ${idx === 0 ? 'is-active' : ''}" data-jump="${idx}" title="${escapeHtml(slide.title)}">
        <span class="mono">${String(idx + 1).padStart(2, '0')}</span>
      </button>`,
    )
    .join('');

  const overviewCards = spec.slides
    .map((slide, idx) => {
      const darkThumb = isDarkFrameLayout(slide.layout);
      const layoutLabel = LAYOUT_BADGE_LABELS[slide.layout] || slide.layout;
      const hasVisual = Boolean(visualDataUris?.get(idx));
      const metaBadges = [
        hasVisual ? '定制配图' : '',
        slide.speakerNotes ? '含演讲词' : '',
      ].filter(Boolean);
      return `
      <button type="button" class="overview-card ${darkThumb ? 'is-dark-thumb' : ''} ${idx === 0 ? 'is-active' : ''}" data-overview-jump="${idx}">
        <div class="overview-card-top mono">
          <span>${String(idx + 1).padStart(2, '0')} / ${totalStr}</span>
          <span>${escapeHtml(layoutLabel)}</span>
        </div>
        <div class="overview-card-title">${escapeHtml(slide.title)}</div>
        ${metaBadges.length > 0 ? `<div class="overview-card-note">${escapeHtml(metaBadges.join(' · '))}</div>` : ''}
      </button>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(spec.title)}</title>
<style>${buildPresentationStyles(theme)}</style>
</head>
<body>
  <div class="stage-viewport" id="stageViewport">
    <div class="slide-scale-shell" id="slideScaleShell">
      <div class="slide-aspect-box" id="slideAspectBox">
        ${slidesHtml}
      </div>
    </div>
    <div class="overview-overlay" id="overviewOverlay" aria-hidden="true">
      <div class="overview-head">
        <span class="overview-head-title">全片总览 (${total} 页 · 按 G 或 ESC 关闭)</span>
        <button type="button" class="overview-close-btn" id="overviewCloseBtn">返回放映</button>
      </div>
      <div class="overview-grid">${overviewCards}</div>
    </div>
  </div>
  ${
    hasAnyNotes
      ? `<div class="notes-drawer" id="notesDrawer" aria-hidden="true">
          <div class="notes-head">
            <span id="notesHeaderLabel">演讲者备注 · 第 01 页</span>
            <span class="mono" style="opacity:0.75">快捷键 N 展开/收起</span>
          </div>
          <div class="notes-text" id="notesContent"></div>
        </div>`
      : ''
  }
  <div class="deck-toolbar">
    <div class="toolbar-left">
      <button type="button" class="nav-btn" id="prevBtn">上一页</button>
      <button type="button" class="nav-btn" id="nextBtn">下一页</button>
      <span class="counter-text mono" id="counterLabel">01 / ${totalStr}</span>
    </div>
    <div class="toolbar-nav">${navDots}</div>
    <div class="toolbar-right">
      <button type="button" class="nav-btn nav-btn-revisual" id="revisualBtn" hidden title="打开单页配图精修工作室">精修此页配图</button>
      ${hasAnyNotes ? '<button type="button" class="nav-btn" id="notesBtn" title="切换演讲者备注 (快捷键 N)">演讲词</button>' : ''}
      <button type="button" class="nav-btn" id="overviewBtn" title="查看全片总览网格 (快捷键 G)">总览</button>
    </div>
  </div>
<script>
(function() {
  var BASE_W = 960;
  var BASE_H = 540;
  var NOTES = ${serializedNotes};
  var VISUAL_ELIGIBLE = ${visualEligibleFlags};
  var viewport = document.getElementById('stageViewport');
  var shell = document.getElementById('slideScaleShell');
  var box = document.getElementById('slideAspectBox');
  var slides = Array.prototype.slice.call(document.querySelectorAll('.slide-frame'));
  var pills = Array.prototype.slice.call(document.querySelectorAll('.nav-pill'));
  var overviewCards = Array.prototype.slice.call(document.querySelectorAll('.overview-card'));
  var prevBtn = document.getElementById('prevBtn');
  var nextBtn = document.getElementById('nextBtn');
  var revisualBtn = document.getElementById('revisualBtn');
  var overviewBtn = document.getElementById('overviewBtn');
  var overviewCloseBtn = document.getElementById('overviewCloseBtn');
  var overviewOverlay = document.getElementById('overviewOverlay');
  var notesBtn = document.getElementById('notesBtn');
  var notesDrawer = document.getElementById('notesDrawer');
  var notesHeaderLabel = document.getElementById('notesHeaderLabel');
  var notesContent = document.getElementById('notesContent');
  var counter = document.getElementById('counterLabel');
  var active = 0;
  var overviewOpen = false;
  var notesOpen = false;

  function fitStage() {
    if (!viewport || !shell || !box) return;
    var availW = Math.max(240, viewport.clientWidth - 28);
    var availH = Math.max(135, viewport.clientHeight - 28);
    var scale = Math.min(availW / BASE_W, availH / BASE_H);
    shell.style.width = Math.round(BASE_W * scale) + 'px';
    shell.style.height = Math.round(BASE_H * scale) + 'px';
    box.style.transform = 'scale(' + scale.toFixed(4) + ')';
  }

  function pad(n) { return n < 9 ? '0' + (n + 1) : String(n + 1); }

  function syncNotes() {
    if (!notesDrawer || !notesContent || !notesHeaderLabel) return;
    var note = NOTES[active] || '';
    notesHeaderLabel.textContent = '演讲者备注 · 第 ' + pad(active) + ' 页';
    if (note) {
      notesContent.textContent = note;
      notesContent.classList.remove('is-empty');
    } else {
      notesContent.textContent = '本页暂无演讲者备注';
      notesContent.classList.add('is-empty');
    }
  }

  function setOverview(open) {
    if (!overviewOverlay) return;
    overviewOpen = Boolean(open);
    overviewOverlay.classList.toggle('is-open', overviewOpen);
    overviewOverlay.setAttribute('aria-hidden', overviewOpen ? 'false' : 'true');
    if (overviewBtn) overviewBtn.classList.toggle('is-active', overviewOpen);
  }

  function setNotes(open) {
    if (!notesDrawer) return;
    notesOpen = Boolean(open);
    notesDrawer.classList.toggle('is-open', notesOpen);
    notesDrawer.setAttribute('aria-hidden', notesOpen ? 'false' : 'true');
    if (notesBtn) notesBtn.classList.toggle('is-active', notesOpen);
    fitStage();
  }

  function go(index) {
    if (!slides.length) return;
    active = Math.max(0, Math.min(index, slides.length - 1));
    slides.forEach(function(el, i) { el.classList.toggle('is-active', i === active); });
    pills.forEach(function(el, i) { el.classList.toggle('is-active', i === active); });
    overviewCards.forEach(function(el, i) { el.classList.toggle('is-active', i === active); });
    prevBtn.disabled = active === 0;
    nextBtn.disabled = active === slides.length - 1;
    counter.textContent = pad(active) + ' / ' + (slides.length < 10 ? '0' + slides.length : slides.length);
    if (revisualBtn) {
      var inHost = false;
      try { inHost = Boolean(window.parent && window.parent !== window); } catch (e) { inHost = true; }
      revisualBtn.hidden = !(inHost && Boolean(VISUAL_ELIGIBLE[active]));
    }
    syncNotes();
  }

  prevBtn.addEventListener('click', function() { go(active - 1); });
  nextBtn.addEventListener('click', function() { go(active + 1); });
  if (revisualBtn) {
    revisualBtn.addEventListener('click', function() {
      try {
        window.parent.postMessage({
          type: 'presentation-revisual-request',
          slideIndex: active
        }, '*');
      } catch (e) {}
    });
  }
  window.addEventListener('message', function(e) {
    if (e && e.data && e.data.type === 'presentation-goto-slide' && typeof e.data.slideIndex === 'number') {
      setOverview(false);
      go(e.data.slideIndex);
    }
  });
  if (overviewBtn) {
    overviewBtn.addEventListener('click', function() { setOverview(!overviewOpen); });
  }
  if (overviewCloseBtn) {
    overviewCloseBtn.addEventListener('click', function() { setOverview(false); });
  }
  if (notesBtn) {
    notesBtn.addEventListener('click', function() { setNotes(!notesOpen); });
  }
  pills.forEach(function(p) {
    p.addEventListener('click', function() {
      setOverview(false);
      go(Number(p.getAttribute('data-jump') || 0));
    });
  });
  overviewCards.forEach(function(c) {
    c.addEventListener('click', function() {
      go(Number(c.getAttribute('data-overview-jump') || 0));
      setOverview(false);
    });
  });
  window.addEventListener('keydown', function(e) {
    if (e.key === 'g' || e.key === 'G') {
      setOverview(!overviewOpen);
      return;
    }
    if (e.key === 'Escape' && overviewOpen) {
      setOverview(false);
      return;
    }
    if ((e.key === 'n' || e.key === 'N') && notesDrawer) {
      setNotes(!notesOpen);
      return;
    }
    if (overviewOpen) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') go(active + 1);
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(active - 1);
  });
  if (typeof ResizeObserver !== 'undefined' && viewport) {
    new ResizeObserver(fitStage).observe(viewport);
  }
  window.addEventListener('resize', fitStage);
  fitStage();
  go(0);
})();
</script>
</body>
</html>`;
}
