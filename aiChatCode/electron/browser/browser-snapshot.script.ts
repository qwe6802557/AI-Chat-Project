/**
 * 注入受控页面侧执行的轻量语义 DOM 快照与元素定位脚本生成器
 * 零外部依赖，支持常规 DOM 与开放 Shadow DOM，并为交互节点分配稳定短句柄 (@e1, @e2...)
 */

export interface SnapshotScriptOptions {
  selector?: string
  interactiveOnly?: boolean
  maxChars?: number
}

/**
 * 生成语义 DOM + ARIA 树快照表达式（返回值通过 CDP Runtime.evaluate returnByValue 获取）
 */
export function buildBrowserSnapshotExpression(options: SnapshotScriptOptions): string {
  const payload = JSON.stringify({
    selector: options.selector?.trim() || '',
    interactiveOnly: Boolean(options.interactiveOnly),
    maxChars: Math.max(1_500, Math.min(28_000, options.maxChars ?? 12_000)),
  })

  return `(() => {
    const cfg = ${payload};
    const w = window;
    const prev = w.__erjBrowserRefRegistry;
    const nextGen = (prev && typeof prev.gen === 'number' ? prev.gen : 0) + 1;
    const refMap = Object.create(null);
    w.__erjBrowserRefRegistry = { gen: nextGen, map: refMap };

    const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'PATH', 'META', 'LINK', 'HEAD']);
    const INTERACTIVE_TAGS = new Set(['A', 'BUTTON', 'INPUT', 'TEXTAREA', 'SELECT', 'OPTION', 'SUMMARY', 'DETAILS', 'LABEL']);
    const INTERACTIVE_ROLES = new Set([
      'button', 'link', 'textbox', 'searchbox', 'checkbox', 'radio', 'switch',
      'combobox', 'listbox', 'option', 'menuitem', 'tab', 'slider', 'spinbutton', 'treeitem'
    ]);
    const LANDMARK_TAGS = new Set([
      'MAIN', 'NAV', 'HEADER', 'FOOTER', 'SECTION', 'ARTICLE', 'ASIDE', 'FORM', 'DIALOG',
      'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'UL', 'OL', 'LI'
    ]);

    const cleanText = (str, limit) => {
      const s = String(str || '').replace(/\\s+/g, ' ').trim();
      if (!s) return '';
      return s.length > limit ? s.slice(0, limit) + '…' : s;
    };

    const isVisible = (el) => {
      if (!(el instanceof Element)) return false;
      const style = w.getComputedStyle(el);
      if (!style) return false;
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
      if (parseFloat(style.opacity || '1') <= 0) return false;
      if (style.display === 'contents') return true;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 || rect.height > 0;
    };

    const isInteractive = (el) => {
      const tag = el.tagName;
      if (INTERACTIVE_TAGS.has(tag)) return true;
      const role = (el.getAttribute('role') || '').toLowerCase();
      if (role && INTERACTIVE_ROLES.has(role)) return true;
      if (el.hasAttribute('contenteditable') && el.getAttribute('contenteditable') !== 'false') return true;
      if (el.hasAttribute('onclick') || el.getAttribute('tabindex') === '0') return true;
      return false;
    };

    const directText = (el) => {
      let buf = '';
      for (const node of el.childNodes) {
        if (node.nodeType === 3) {
          buf += node.textContent || '';
        }
      }
      return cleanText(buf, 120);
    };

    const root = cfg.selector ? document.querySelector(cfg.selector) : document.body || document.documentElement;
    if (!root) {
      return {
        ok: false,
        error: cfg.selector ? '未找到匹配选择器的根容器: ' + cfg.selector : '文档根节点尚未就绪',
      };
    }

    const lines = [];
    let refCounter = 0;
    let charCount = 0;
    let truncated = false;
    const MAX_ELEMENTS = 450;

    const pushLine = (line) => {
      if (charCount + line.length + 1 > cfg.maxChars) {
        truncated = true;
        return false;
      }
      lines.push(line);
      charCount += line.length + 1;
      return true;
    };

    const describeElement = (el, interactive) => {
      const tag = el.tagName.toLowerCase();
      const role = (el.getAttribute('role') || '').toLowerCase();
      const typeAttr = tag === 'input' ? (el.getAttribute('type') || 'text').toLowerCase() : '';
      const label = role && role !== tag ? tag + '[role=' + role + ']' : typeAttr ? tag + '[' + typeAttr + ']' : tag;

      const attrs = [];
      const ariaLabel = cleanText(el.getAttribute('aria-label'), 80);
      const placeholder = cleanText(el.getAttribute('placeholder'), 60);
      const testId = cleanText(el.getAttribute('data-testid') || el.getAttribute('id'), 48);
      if (ariaLabel) attrs.push('aria="' + ariaLabel + '"');
      if (placeholder) attrs.push('placeholder="' + placeholder + '"');
      if (testId) attrs.push('#' + testId);

      if (tag === 'a') {
        const href = cleanText(el.getAttribute('href'), 80);
        if (href) attrs.push('href="' + href + '"');
      }
      if (tag === 'input' || tag === 'textarea' || tag === 'select') {
        if (typeAttr === 'password') {
          attrs.push('value="***"');
        } else if (typeAttr === 'checkbox' || typeAttr === 'radio') {
          attrs.push(el.checked ? 'checked' : 'unchecked');
        } else {
          const val = cleanText(el.value, 60);
          if (val) attrs.push('value="' + val + '"');
        }
      }
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') attrs.push('disabled');
      const expanded = el.getAttribute('aria-expanded');
      if (expanded === 'true' || expanded === 'false') attrs.push('expanded=' + expanded);
      const selected = el.getAttribute('aria-selected');
      if (selected === 'true') attrs.push('selected');

      const ownText = interactive
        ? cleanText(el.innerText || el.textContent, 100)
        : directText(el);

      let boxText = '';
      if (interactive) {
        const r = el.getBoundingClientRect();
        boxText = ' [' + Math.round(r.left) + ',' + Math.round(r.top) + ',' + Math.round(r.width) + 'x' + Math.round(r.height) + ']';
      }

      const parts = [label];
      if (ownText && ownText !== ariaLabel) parts.push('"' + ownText + '"');
      if (attrs.length > 0) parts.push(attrs.join(' '));
      return parts.join(' ') + boxText;
    };

    const walk = (el, depth) => {
      if (truncated || refCounter >= MAX_ELEMENTS) {
        truncated = true;
        return;
      }
      if (!(el instanceof Element) || SKIP_TAGS.has(el.tagName)) return;
      if (!isVisible(el)) return;

      const interactive = isInteractive(el);
      const isLandmark = LANDMARK_TAGS.has(el.tagName) || Boolean(el.getAttribute('role'));
      const ownText = !interactive ? directText(el) : '';
      const shouldEmit = interactive || (!cfg.interactiveOnly && (isLandmark || ownText.length > 0));

      let nextDepth = depth;
      if (shouldEmit) {
        let prefix = '  '.repeat(Math.min(depth, 10));
        if (interactive) {
          refCounter += 1;
          const refKey = '@e' + refCounter;
          refMap[refKey] = el;
          prefix += '[' + refKey + '] ';
        }
        const desc = describeElement(el, interactive);
        if (!pushLine(prefix + desc)) return;
        nextDepth = depth + 1;
      }

      if (el.shadowRoot) {
        for (const child of el.shadowRoot.children) {
          walk(child, nextDepth);
          if (truncated) return;
        }
      }
      for (const child of el.children) {
        walk(child, nextDepth);
        if (truncated) return;
      }
    };

    walk(root, 0);
    return {
      ok: true,
      url: location.href,
      title: document.title || '',
      viewport: { width: w.innerWidth, height: w.innerHeight },
      snapshotGen: nextGen,
      elementCount: refCounter,
      truncated,
      treeText: lines.join('\\n'),
    };
  })()`
}

/**
 * 解析目标元素（@eN 句柄或 CSS 选择器），可选滚动入视口并返回视口中心与矩形边界
 */
export function buildResolveTargetExpression(options: {
  ref?: string
  selector?: string
  scrollIntoView?: boolean
}): string {
  const payload = JSON.stringify({
    ref: options.ref?.trim() || '',
    selector: options.selector?.trim() || '',
    scrollIntoView: options.scrollIntoView !== false,
  })

  return `(() => {
    const cfg = ${payload};
    let el = null;
    if (cfg.ref) {
      const normalized = cfg.ref.startsWith('@') ? cfg.ref : '@' + cfg.ref;
      const reg = window.__erjBrowserRefRegistry;
      el = reg && reg.map ? reg.map[normalized] : null;
      if (!el) {
        return { ok: false, error: '未找到元素句柄 ' + normalized + '，请先调用 browser_snapshot 获取最新句柄' };
      }
      if (!el.isConnected) {
        return { ok: false, error: '元素句柄 ' + normalized + ' 已从 DOM 卸载（页面可能已刷新），请重新调用 browser_snapshot' };
      }
    } else if (cfg.selector) {
      try {
        el = document.querySelector(cfg.selector);
      } catch (e) {
        return { ok: false, error: '无效的 CSS 选择器: ' + String(e && e.message || e) };
      }
      if (!el) {
        return { ok: false, error: '未找到匹配 CSS 选择器的元素: ' + cfg.selector };
      }
    } else {
      return { ok: false, error: '缺少目标定位参数 ref 或 selector' };
    }

    if (cfg.scrollIntoView && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    }
    const r = el.getBoundingClientRect();
    if (r.width <= 0 && r.height <= 0) {
      return { ok: false, error: '目标元素当前不可见（宽和高均为 0）' };
    }
    const x = Math.max(1, Math.min(window.innerWidth - 1, r.left + r.width / 2));
    const y = Math.max(1, Math.min(window.innerHeight - 1, r.top + r.height / 2));
    return {
      ok: true,
      x,
      y,
      rect: {
        x: Math.max(0, r.left),
        y: Math.max(0, r.top),
        width: r.width,
        height: r.height,
        pageX: Math.max(0, r.left + window.scrollX),
        pageY: Math.max(0, r.top + window.scrollY),
      },
      tagName: el.tagName.toLowerCase(),
      disabled: Boolean(el.disabled || el.getAttribute('aria-disabled') === 'true'),
    };
  })()`
}

/**
 * 为表单控件（input / textarea / select / contenteditable）安全写入值并派发标准事件，兼容 Vue 3 与 React
 */
export function buildSetFormValueExpression(options: {
  ref?: string
  selector?: string
  text: string
  clearFirst?: boolean
  mode: 'fill' | 'select'
}): string {
  const payload = JSON.stringify({
    ref: options.ref?.trim() || '',
    selector: options.selector?.trim() || '',
    text: options.text,
    clearFirst: options.clearFirst !== false,
    mode: options.mode,
  })

  return `(() => {
    const cfg = ${payload};
    let el = null;
    if (cfg.ref) {
      const normalized = cfg.ref.startsWith('@') ? cfg.ref : '@' + cfg.ref;
      const reg = window.__erjBrowserRefRegistry;
      el = reg && reg.map ? reg.map[normalized] : null;
      if (!el || !el.isConnected) {
        return { ok: false, error: '元素句柄 ' + normalized + ' 不存在或已失效，请重新调用 browser_snapshot' };
      }
    } else if (cfg.selector) {
      el = document.querySelector(cfg.selector);
      if (!el) return { ok: false, error: '未找到元素: ' + cfg.selector };
    } else {
      return { ok: false, error: '缺少目标定位参数 ref 或 selector' };
    }

    if (typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    }
    if (typeof el.focus === 'function') el.focus();

    const tag = el.tagName.toLowerCase();
    if (cfg.mode === 'select' || tag === 'select') {
      if (tag !== 'select') {
        return { ok: false, error: '目标元素不是 <select> 下拉框，当前为 <' + tag + '>' };
      }
      const opts = Array.from(el.options || []);
      const matched = opts.find((o) => o.value === cfg.text) || opts.find((o) => (o.textContent || '').trim() === cfg.text);
      if (!matched) {
        return { ok: false, error: '下拉框中未找到选项: ' + cfg.text };
      }
      el.value = matched.value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { ok: true, summary: '已选择下拉项 "' + (matched.textContent || matched.value).trim() + '"' };
    }

    if (tag === 'input' || tag === 'textarea') {
      const proto = tag === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const desc = Object.getOwnPropertyDescriptor(proto, 'value');
      const nextValue = cfg.clearFirst ? cfg.text : String(el.value || '') + cfg.text;
      if (desc && typeof desc.set === 'function') {
        desc.set.call(el, nextValue);
      } else {
        el.value = nextValue;
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      const masked = tag === 'input' && (el.type || '').toLowerCase() === 'password';
      return { ok: true, summary: '已向 <' + tag + '> 填入 ' + (masked ? '***' : JSON.stringify(nextValue.slice(0, 60))) };
    }

    if (el.isContentEditable) {
      el.textContent = cfg.clearFirst ? cfg.text : String(el.textContent || '') + cfg.text;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return { ok: true, summary: '已更新可编辑区域内容' };
    }

    return { ok: false, error: '目标元素 <' + tag + '> 不支持直接填入文本，请改用 click + type' };
  })()`
}

/**
 * 执行页面或指定容器滚动
 */
export function buildScrollExpression(options: {
  ref?: string
  selector?: string
  deltaY?: number
  scrollTo?: 'top' | 'bottom'
}): string {
  const payload = JSON.stringify({
    ref: options.ref?.trim() || '',
    selector: options.selector?.trim() || '',
    deltaY: typeof options.deltaY === 'number' && Number.isFinite(options.deltaY) ? options.deltaY : 520,
    scrollTo: options.scrollTo || '',
  })

  return `(() => {
    const cfg = ${payload};
    let target = null;
    if (cfg.ref) {
      const normalized = cfg.ref.startsWith('@') ? cfg.ref : '@' + cfg.ref;
      target = window.__erjBrowserRefRegistry && window.__erjBrowserRefRegistry.map
        ? window.__erjBrowserRefRegistry.map[normalized]
        : null;
    } else if (cfg.selector) {
      target = document.querySelector(cfg.selector);
    }

    if (target && target instanceof Element) {
      if (cfg.scrollTo === 'top') target.scrollTop = 0;
      else if (cfg.scrollTo === 'bottom') target.scrollTop = target.scrollHeight;
      else target.scrollTop += cfg.deltaY;
      return { ok: true, scrollY: Math.round(target.scrollTop), scrollHeight: Math.round(target.scrollHeight) };
    }

    const docH = Math.max(document.body ? document.body.scrollHeight : 0, document.documentElement ? document.documentElement.scrollHeight : 0);
    if (cfg.scrollTo === 'top') window.scrollTo(0, 0);
    else if (cfg.scrollTo === 'bottom') window.scrollTo(0, docH);
    else window.scrollBy(0, cfg.deltaY);
    return { ok: true, scrollY: Math.round(window.scrollY), scrollHeight: Math.round(docH) };
  })()`
}

/**
 * 轮询检查目标选择器或页面可见文案是否已出现
 */
export function buildCheckWaitConditionExpression(options: {
  selector?: string
  text?: string
}): string {
  const payload = JSON.stringify({
    selector: options.selector?.trim() || '',
    text: options.text?.trim() || '',
  })

  return `(() => {
    const cfg = ${payload};
    if (cfg.selector) {
      const el = document.querySelector(cfg.selector);
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 || r.height > 0;
    }
    if (cfg.text) {
      const bodyText = document.body ? document.body.innerText || '' : '';
      return bodyText.includes(cfg.text);
    }
    return true;
  })()`
}
