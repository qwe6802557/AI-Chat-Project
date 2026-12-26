import type {
  PresentationSpec,
  PresentationThemeId,
  PresentationVisualMode,
  SlideLayoutType,
} from '../../tools/types/presentation.types';

/**
 * 将 Markdown 笔记清洗为适合 TTS 神经网络朗读的自然口语讲稿
 * 过滤代码块、Markdown 标记、裸 URL 与双链括号，保留清晰段落与章节停顿
 */
export function markdownToSpokenScript(
  markdown: string,
  title?: string,
): string {
  let text = String(markdown || '');
  // 剔除 YAML Frontmatter
  text = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  // 替换围栏代码块，避免朗读符号噪声
  text = text.replace(
    /```[\s\S]*?```/g,
    '\n此处包含一段代码示例，建议查阅笔记原文。\n',
  );
  // 替换行内代码反引号
  text = text.replace(/`([^`]+)`/g, '$1');
  // 替换图片语法
  text = text.replace(/!\[([^\]]*)\]\([^)]+\)/g, (_, alt: string) =>
    alt.trim() ? `图片：${alt.trim()}。` : '',
  );
  // 替换 Markdown 链接为纯锚文本
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  // 替换双链 [[target|alias]] / [[target]]
  text = text.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2');
  text = text.replace(/\[\[([^\]]+)\]\]/g, '$1');
  // 去除裸 HTTP/HTTPS 及自定义协议链接（如 erjcode://）
  text = text.replace(/https?:\/\/[^\s)）>]+/g, '参考链接');
  text = text.replace(/[a-z][a-z0-9+.-]*:\/\/[^\s)）>]+/gi, '');
  // 清洗水平分隔线、表格分隔线与竖线
  text = text.replace(/^\s*[-*_]{3,}\s*$/gm, '');
  text = text.replace(/^\s*\|?(?:\s*:?-+:?\s*\|)+\s*$/gm, '');
  text = text.replace(/\|/g, '，');
  // 清洗标题前缀、引用前缀、列表符号与强调星号
  text = text.replace(/^#{1,6}\s+(.+)$/gm, '\n$1。\n');
  text = text.replace(/^>\s*(\[![A-Z]+\])?\s*/gm, '');
  text = text.replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, '待办：');
  text = text.replace(/^\s*[-*+]\s+/gm, '');
  text = text.replace(/^\s*\d+\.\s+/gm, '');
  text = text.replace(/(\*\*|__|~~|\*|_)/g, '');
  // 清洗 HTML 标签、角标方括号、零宽字符及 SSML 敏感控制符号
  text = text.replace(/<[^>]+>/g, '');
  text = text.replace(/\[\d+\]/g, '');
  text = text.replace(/[\u200B-\u200D\uFEFF]/g, '');
  text = text.replace(/[<>&{}#]/g, ' ');
  // 规范多行空行与多余空格
  text = text
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const cleanTitle = (title || '').trim();
  const intro = cleanTitle
    ? `欢迎收听笔记语音播客：《${cleanTitle}》。\n\n`
    : '';
  const combined = `${intro}${text}`.trim();
  return combined.slice(0, 12000);
}

/**
 * 将长篇口语讲稿按句号/换行切分为适合 Edge-TTS 单次合成的稳定分段
 */
export function splitTextForTts(
  script: string,
  maxChunkChars = 2000,
): string[] {
  const trimmed = script.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChunkChars) return [trimmed];

  const paragraphs = trimmed
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let buffer = '';

  const flush = () => {
    if (buffer.trim()) {
      chunks.push(buffer.trim());
      buffer = '';
    }
  };

  for (const para of paragraphs) {
    if (para.length > maxChunkChars) {
      flush();
      const sentences = para.split(/(?<=[。！？.!?;；])/);
      for (const s of sentences) {
        if ((buffer + s).length > maxChunkChars && buffer) {
          flush();
        }
        if (s.length > maxChunkChars) {
          for (let i = 0; i < s.length; i += maxChunkChars) {
            chunks.push(s.slice(i, i + maxChunkChars));
          }
        } else {
          buffer += s;
        }
      }
      flush();
      continue;
    }

    if (buffer.length + para.length + 1 > maxChunkChars) {
      flush();
    }
    buffer = buffer ? `${buffer}\n${para}` : para;
  }
  flush();
  return chunks;
}

/**
 * 从 Markdown 笔记确定性提取兜底 PresentationSpec（保证上游大模型超时或返回格式异常时 100% 仍能出稿）
 */
export function buildFallbackPresentationSpecFromMarkdown(params: {
  title: string;
  markdown: string;
  theme: PresentationThemeId;
  visualMode: PresentationVisualMode;
  author?: string;
  maxSlides?: number;
}): Partial<PresentationSpec> {
  const maxSlides = Math.max(5, Math.min(14, params.maxSlides ?? 8));
  const cleanTitle = params.title.trim().slice(0, 72) || '知识演示文稿';
  const lines = String(params.markdown || '').split(/\r?\n/);

  const sections: Array<{ heading: string; bullets: string[] }> = [];
  let current = { heading: '核心概述', bullets: [] as string[] };

  let inFence = false;
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('```')) {
      inFence = !inFence;
      continue;
    }
    if (inFence || !trimmed) continue;

    const headingMatch = trimmed.match(/^#{1,3}\s+(.+)$/);
    if (headingMatch) {
      if (current.bullets.length > 0) {
        sections.push(current);
      }
      current = {
        heading: headingMatch[1]
          .replace(/[*_`[\]]/g, '')
          .trim()
          .slice(0, 40),
        bullets: [],
      };
      continue;
    }

    const cleaned = trimmed
      .replace(/^[-*+]\s+(\[[ xX]\]\s+)?/, '')
      .replace(/^\d+\.\s+/, '')
      .replace(/^>\s*/, '')
      .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
      .replace(/\[\[([^\]]+)\]\]/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_`]/g, '')
      .trim();

    if (cleaned.length >= 6 && current.bullets.length < 6) {
      current.bullets.push(cleaned.slice(0, 96));
    }
  }
  if (current.bullets.length > 0) {
    sections.push(current);
  }

  const effectiveSections =
    sections.length > 0
      ? sections.slice(0, maxSlides - 2)
      : [
          {
            heading: '核心要点',
            bullets: [
              params.markdown
                .replace(/[#*_`>\n]+/g, ' ')
                .trim()
                .slice(0, 120) || '笔记核心内容概览',
            ],
          },
        ];

  const slides: Array<{
    layout: SlideLayoutType;
    title: string;
    subtitle?: string;
    bullets?: string[];
    columns?: {
      leftTitle: string;
      leftBullets: string[];
      rightTitle: string;
      rightBullets: string[];
    };
    speakerNotes?: string;
  }> = [
    {
      layout: 'cover',
      title: cleanTitle,
      subtitle: '由囧人云笔记 × ERJ Chat 演示文稿引擎自动提炼',
      speakerNotes: `欢迎浏览《${cleanTitle}》主题演示文稿。`,
    },
  ];

  if (effectiveSections.length >= 3) {
    slides.push({
      layout: 'agenda',
      title: '演示目录与核心脉络',
      bullets: effectiveSections.map((s) => s.heading),
      speakerNotes: '首先快速概览本次分享的核心结构。',
    });
  }

  effectiveSections.forEach((sec, idx) => {
    if (slides.length >= maxSlides - 1) return;
    if (sec.bullets.length >= 4 && idx % 2 === 1) {
      const mid = Math.ceil(sec.bullets.length / 2);
      slides.push({
        layout: 'two_column',
        title: sec.heading,
        columns: {
          leftTitle: '关键要点',
          leftBullets: sec.bullets.slice(0, mid),
          rightTitle: '落地细节',
          rightBullets: sec.bullets.slice(mid),
        },
        speakerNotes: sec.bullets.join('；'),
      });
    } else {
      slides.push({
        layout: 'bento_grid',
        title: sec.heading,
        bullets: sec.bullets,
        speakerNotes: sec.bullets.join('；'),
      });
    }
  });

  slides.push({
    layout: 'summary',
    title: '核心结论与下一步行动',
    bullets: effectiveSections
      .slice(0, 4)
      .map((s) => `${s.heading}：${s.bullets[0] || '推进落地与复盘'}`),
    speakerNotes: '以上为全篇笔记的核心总结与行动方向。',
  });

  return {
    title: cleanTitle,
    subtitle: '由囧人云笔记驱动生成',
    author: params.author?.trim() || '囧人云笔记',
    theme: params.theme,
    visualMode: params.visualMode,
    slides: slides as PresentationSpec['slides'],
  };
}

/**
 * 从 Markdown 笔记提取用于联网事实核查的兜底检索关键词
 */
export function extractFallbackFactCheckQueries(
  title: string,
  markdown: string,
): string[] {
  const queries: string[] = [];
  const cleanTitle = title.replace(/[#*_`[\]]/g, '').trim();
  if (cleanTitle.length >= 2) {
    queries.push(`${cleanTitle} 最新版本 实践`);
  }

  const headings = Array.from(
    String(markdown || '').matchAll(/^#{1,3}\s+(.+)$/gm),
  )
    .map((m) => m[1].replace(/[#*_`[\]]/g, '').trim())
    .filter((h) => h.length >= 3 && h !== cleanTitle);

  for (const h of headings.slice(0, 2)) {
    queries.push(`${cleanTitle ? `${cleanTitle} ` : ''}${h}`.slice(0, 80));
  }

  return Array.from(new Set(queries)).slice(0, 3);
}
