import type { PresentationSpec } from '../../../types/presentation.types';
import type { PresentationThemePalette } from '../../presentation-themes';
import { SLIDE_LAYOUT_LABELS } from '../spec-normalizer';
import { escapeHtml } from './html-chart-svg';
import { isDarkFrameLayout, renderSlideBodyHtml } from './html-layouts';
import { buildPresentationStyles } from './html-styles';
import { isVisualEligibleSlideLayout } from '../presentation-visual.service';

/**
 * 构建零外部依赖、16:9 等比自适应交互放映 HTML（与 .pptx 视觉同源）
 * - 支持键盘翻页、G 键网格总览、N 键底部演讲词、P 键双栏演讲者提词台（含计时器/字号/下一页预告）、16:9 矢量 PDF 打印及宿主双向微调联动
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
  const slideMetaList = spec.slides.map((s) => ({
    title: s.title,
    layoutLabel: SLIDE_LAYOUT_LABELS[s.layout] || s.layout,
  }));
  const hasAnyNotes = notesList.some(Boolean);
  const serializeSafeJson = (data: unknown) =>
    JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  const serializedNotes = serializeSafeJson(notesList);
  const serializedMeta = serializeSafeJson(slideMetaList);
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
      const layoutLabel = SLIDE_LAYOUT_LABELS[slide.layout] || slide.layout;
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
  <div class="presenter-topbar" id="presenterTopbar" aria-hidden="true">
    <div class="presenter-topbar-left">
      <span class="presenter-pill mono">PRESENTER</span>
      <span class="presenter-deck-title">${escapeHtml(spec.title)}</span>
    </div>
    <div class="presenter-topbar-right">
      <div class="presenter-timer-group">
        <span class="presenter-timer mono" id="presenterTimer">00:00</span>
        <button type="button" class="nav-btn" id="timerToggleBtn">开始</button>
        <button type="button" class="nav-btn" id="timerResetBtn">重置</button>
      </div>
      <button type="button" class="nav-btn" id="presenterExitBtn">退出提词台 (ESC)</button>
    </div>
  </div>
  <div class="presenter-workspace">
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
    <aside class="presenter-sidebar" id="presenterSidebar" aria-hidden="true">
      <div class="presenter-notes-head">
        <div class="presenter-slide-meta">
          <span class="presenter-page-tag mono" id="presenterPageTag">01 / ${totalStr}</span>
          <span class="presenter-layout-tag" id="presenterLayoutTag">封面</span>
        </div>
        <div class="presenter-font-controls">
          <button type="button" class="nav-btn" id="fontDecBtn" title="缩小演讲词字号">A-</button>
          <button type="button" class="nav-btn" id="fontIncBtn" title="放大演讲词字号">A+</button>
        </div>
      </div>
      <div class="presenter-current-title" id="presenterCurrentTitle"></div>
      <div class="presenter-script-box" id="presenterScriptBox">
        <div class="presenter-script-text" id="presenterScriptText"></div>
      </div>
      <div class="presenter-next-card" id="presenterNextCard">
        <div class="presenter-next-label mono" id="presenterNextLabel">NEXT SLIDE</div>
        <div class="presenter-next-title" id="presenterNextTitle"></div>
      </div>
    </aside>
  </div>
  ${
    hasAnyNotes
      ? `<div class="notes-drawer" id="notesDrawer" aria-hidden="true">
          <div class="notes-head">
            <span id="notesHeaderLabel">演讲者备注 · 第 01 页</span>
            <span class="mono" style="opacity:0.75">快捷键 N 展开/收起 · P 演讲台</span>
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
      <button type="button" class="nav-btn nav-btn-accent" id="editSlideBtn" hidden title="0 积分在线微调此页文案与演讲词">微调此页</button>
      <button type="button" class="nav-btn nav-btn-revisual" id="revisualBtn" hidden title="打开单页配图精修工作室">配图</button>
      <button type="button" class="nav-btn" id="presenterBtn" title="切换演讲者提词台模式 (快捷键 P)">提词台</button>
      <button type="button" class="nav-btn" id="printPdfBtn" title="导出 16:9 矢量 PDF（浏览器打印另存为 PDF）">PDF</button>
      ${hasAnyNotes ? '<button type="button" class="nav-btn" id="notesBtn" title="切换底部演讲者备注 (快捷键 N)">演讲词</button>' : ''}
      <button type="button" class="nav-btn" id="overviewBtn" title="查看全片总览网格 (快捷键 G)">总览</button>
    </div>
  </div>
<script>
(function() {
  var BASE_W = 960;
  var BASE_H = 540;
  var NOTES = ${serializedNotes};
  var SLIDE_META = ${serializedMeta};
  var VISUAL_ELIGIBLE = ${visualEligibleFlags};
  var viewport = document.getElementById('stageViewport');
  var shell = document.getElementById('slideScaleShell');
  var box = document.getElementById('slideAspectBox');
  var slides = Array.prototype.slice.call(document.querySelectorAll('.slide-frame'));
  var pills = Array.prototype.slice.call(document.querySelectorAll('.nav-pill'));
  var overviewCards = Array.prototype.slice.call(document.querySelectorAll('.overview-card'));
  var prevBtn = document.getElementById('prevBtn');
  var nextBtn = document.getElementById('nextBtn');
  var editSlideBtn = document.getElementById('editSlideBtn');
  var revisualBtn = document.getElementById('revisualBtn');
  var presenterBtn = document.getElementById('presenterBtn');
  var presenterExitBtn = document.getElementById('presenterExitBtn');
  var presenterTopbar = document.getElementById('presenterTopbar');
  var presenterSidebar = document.getElementById('presenterSidebar');
  var presenterPageTag = document.getElementById('presenterPageTag');
  var presenterLayoutTag = document.getElementById('presenterLayoutTag');
  var presenterCurrentTitle = document.getElementById('presenterCurrentTitle');
  var presenterScriptText = document.getElementById('presenterScriptText');
  var presenterNextLabel = document.getElementById('presenterNextLabel');
  var presenterNextTitle = document.getElementById('presenterNextTitle');
  var presenterTimerEl = document.getElementById('presenterTimer');
  var timerToggleBtn = document.getElementById('timerToggleBtn');
  var timerResetBtn = document.getElementById('timerResetBtn');
  var fontDecBtn = document.getElementById('fontDecBtn');
  var fontIncBtn = document.getElementById('fontIncBtn');
  var printPdfBtn = document.getElementById('printPdfBtn');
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
  var presenterOpen = false;
  var fontSizes = [14, 16, 19, 22];
  var fontIdx = 1;
  var elapsedSec = 0;
  var timerHandle = null;

  function isInHostFrame() {
    try { return Boolean(window.parent && window.parent !== window); } catch (e) { return true; }
  }

  function fitStage() {
    if (!viewport || !shell || !box) return;
    var availW = Math.max(240, viewport.clientWidth - 24);
    var availH = Math.max(135, viewport.clientHeight - 24);
    var scale = Math.min(availW / BASE_W, availH / BASE_H);
    shell.style.width = Math.round(BASE_W * scale) + 'px';
    shell.style.height = Math.round(BASE_H * scale) + 'px';
    box.style.transform = 'scale(' + scale.toFixed(4) + ')';
  }

  function pad(n) { return n < 9 ? '0' + (n + 1) : String(n + 1); }

  function formatElapsed(sec) {
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return (m < 10 ? '0' + m : String(m)) + ':' + (s < 10 ? '0' + s : String(s));
  }

  function updateTimerDisplay() {
    if (presenterTimerEl) presenterTimerEl.textContent = formatElapsed(elapsedSec);
    if (timerToggleBtn) timerToggleBtn.textContent = timerHandle ? '暂停' : '开始';
  }

  function stopTimer() {
    if (timerHandle) {
      clearInterval(timerHandle);
      timerHandle = null;
    }
    updateTimerDisplay();
  }

  function toggleTimer() {
    if (timerHandle) {
      stopTimer();
    } else {
      timerHandle = setInterval(function() {
        elapsedSec += 1;
        updateTimerDisplay();
      }, 1000);
      updateTimerDisplay();
    }
  }

  function applyScriptFontSize() {
    if (presenterScriptText) {
      presenterScriptText.style.fontSize = fontSizes[fontIdx] + 'px';
    }
  }

  function syncNotes() {
    var note = NOTES[active] || '';
    var meta = SLIDE_META[active] || { title: '', layoutLabel: '' };
    var totalLabel = slides.length < 10 ? '0' + slides.length : String(slides.length);

    if (notesDrawer && notesContent && notesHeaderLabel) {
      notesHeaderLabel.textContent = '演讲者备注 · 第 ' + pad(active) + ' 页';
      if (note) {
        notesContent.textContent = note;
        notesContent.classList.remove('is-empty');
      } else {
        notesContent.textContent = '本页暂无演讲者备注';
        notesContent.classList.add('is-empty');
      }
    }

    if (presenterPageTag) presenterPageTag.textContent = pad(active) + ' / ' + totalLabel;
    if (presenterLayoutTag) presenterLayoutTag.textContent = meta.layoutLabel || '';
    if (presenterCurrentTitle) presenterCurrentTitle.textContent = meta.title || '';
    if (presenterScriptText) {
      if (note) {
        presenterScriptText.textContent = note;
        presenterScriptText.classList.remove('is-empty');
      } else {
        presenterScriptText.textContent = '本页暂无演讲词。可点击下方「微调此页」免费补充口语化讲稿并同步写入 .pptx 备注。';
        presenterScriptText.classList.add('is-empty');
      }
    }
    if (presenterNextLabel && presenterNextTitle) {
      if (active + 1 < slides.length) {
        var nextMeta = SLIDE_META[active + 1] || { title: '', layoutLabel: '' };
        presenterNextLabel.textContent = 'NEXT · ' + pad(active + 1) + ' · ' + (nextMeta.layoutLabel || '');
        presenterNextTitle.textContent = nextMeta.title || '';
      } else {
        presenterNextLabel.textContent = 'END OF DECK';
        presenterNextTitle.textContent = '已至末页 · 准备总结致谢';
      }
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

  function setPresenter(open) {
    presenterOpen = Boolean(open);
    document.body.classList.toggle('is-presenter-mode', presenterOpen);
    if (presenterTopbar) presenterTopbar.setAttribute('aria-hidden', presenterOpen ? 'false' : 'true');
    if (presenterSidebar) presenterSidebar.setAttribute('aria-hidden', presenterOpen ? 'false' : 'true');
    if (presenterBtn) presenterBtn.classList.toggle('is-active', presenterOpen);
    if (presenterOpen) {
      setOverview(false);
      if (notesOpen) setNotes(false);
    } else {
      stopTimer();
    }
    requestAnimationFrame(fitStage);
  }

  function triggerPrintPdf() {
    if (isInHostFrame()) {
      try {
        window.parent.postMessage({ type: 'presentation-print-request' }, '*');
        return;
      } catch (e) {}
    }
    window.print();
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
    var inHost = isInHostFrame();
    if (editSlideBtn) {
      editSlideBtn.hidden = !inHost;
    }
    if (revisualBtn) {
      revisualBtn.hidden = !(inHost && Boolean(VISUAL_ELIGIBLE[active]));
    }
    syncNotes();
  }

  prevBtn.addEventListener('click', function() { go(active - 1); });
  nextBtn.addEventListener('click', function() { go(active + 1); });
  if (editSlideBtn) {
    editSlideBtn.addEventListener('click', function() {
      try {
        window.parent.postMessage({
          type: 'presentation-edit-request',
          slideIndex: active
        }, '*');
      } catch (e) {}
    });
  }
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
  if (presenterBtn) {
    presenterBtn.addEventListener('click', function() { setPresenter(!presenterOpen); });
  }
  if (presenterExitBtn) {
    presenterExitBtn.addEventListener('click', function() { setPresenter(false); });
  }
  if (timerToggleBtn) {
    timerToggleBtn.addEventListener('click', toggleTimer);
  }
  if (timerResetBtn) {
    timerResetBtn.addEventListener('click', function() {
      stopTimer();
      elapsedSec = 0;
      updateTimerDisplay();
    });
  }
  if (fontDecBtn) {
    fontDecBtn.addEventListener('click', function() {
      fontIdx = Math.max(0, fontIdx - 1);
      applyScriptFontSize();
    });
  }
  if (fontIncBtn) {
    fontIncBtn.addEventListener('click', function() {
      fontIdx = Math.min(fontSizes.length - 1, fontIdx + 1);
      applyScriptFontSize();
    });
  }
  if (printPdfBtn) {
    printPdfBtn.addEventListener('click', triggerPrintPdf);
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
    if (e.key === 'p' || e.key === 'P') {
      setPresenter(!presenterOpen);
      return;
    }
    if (e.key === 'g' || e.key === 'G') {
      if (presenterOpen) setPresenter(false);
      setOverview(!overviewOpen);
      return;
    }
    if (e.key === 'Escape') {
      if (overviewOpen) { setOverview(false); return; }
      if (presenterOpen) { setPresenter(false); return; }
      return;
    }
    if ((e.key === 'n' || e.key === 'N') && notesDrawer && !presenterOpen) {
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
  applyScriptFontSize();
  updateTimerDisplay();
  fitStage();
  go(0);
})();
</script>
</body>
</html>`;
}
