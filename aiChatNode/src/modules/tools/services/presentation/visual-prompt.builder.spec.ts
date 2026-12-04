import type { PresentationSpec } from '../../types/presentation.types';
import { PRESENTATION_THEMES } from '../presentation-themes';
import {
  composeVisualPrompt,
  computeVisualPromptHash,
  DATA_VISUAL_BANNED_LAYOUTS,
  NO_TEXT_GUARD_CLAUSE,
  planVisualSlots,
  THEME_ART_DIRECTIONS,
} from './visual-prompt.builder';

describe('visual-prompt.builder', () => {
  const baseDeck: PresentationSpec = {
    title: '2026 企业级 AI 智能体战略规划',
    subtitle: '从工具协同到组织级生产力跃迁',
    theme: 'editorial_cobalt',
    slides: [
      {
        layout: 'cover',
        title: '2026 企业级 AI 智能体战略规划',
        subtitle: '面向未来三年的研发与商业蓝图',
        visualPrompt: 'minimalist cobalt architectural glass prism in gallery light',
      },
      {
        layout: 'section_divider',
        title: '第一篇章：技术范式演进',
        visualPrompt: 'deep atmospheric architectural hall with calm light beams',
      },
      {
        layout: 'kpi_grid',
        title: '核心财务 KPI',
        visualPrompt: 'should be ignored on kpi_grid',
        kpis: [{ label: '营收', value: '2,800 万' }],
      },
      {
        layout: 'image_text_split',
        title: '组织协作新范式',
        bullets: ['跨部门知识图谱实时共享', '多智能体自动编排'],
        visualPrompt: 'sculptural alabaster arches and brushed steel desk vignette',
      },
      {
        layout: 'image_text_split',
        title: '产品体验重构',
        bullets: ['零延迟实时交互', '全链路安全合规'],
      },
      {
        layout: 'section_divider',
        title: '第二篇章：商业化落地',
      },
      {
        layout: 'chart_split',
        title: '季度营收趋势',
        visualPrompt: 'should never generate for chart_split',
      },
      {
        layout: 'image_text_split',
        title: '第三张图文页（超出 editorial 3 张上限）',
        bullets: ['生态伙伴共建'],
      },
    ],
  };

  it('provides bespoke stitch-design-taste art direction for all 8 themes', () => {
    const themeIds = Object.keys(PRESENTATION_THEMES);
    expect(themeIds).toHaveLength(8);
    for (const id of themeIds) {
      const dir = THEME_ART_DIRECTIONS[id as keyof typeof THEME_ART_DIRECTIONS];
      expect(dir).toBeDefined();
      expect(dir.paletteMood.length).toBeGreaterThan(20);
      expect(dir.mediumStyle.length).toBeGreaterThan(20);
    }
  });

  it('returns 0 slots for visualMode="none"', () => {
    const slots = planVisualSlots({ ...baseDeck, visualMode: 'none' });
    expect(slots).toHaveLength(0);
  });

  it('plans at most 3 slots (cover + 2 editorial cards) for editorial mode and skips section_divider & data slides', () => {
    const slots = planVisualSlots({ ...baseDeck, visualMode: 'editorial' });
    expect(slots).toHaveLength(3);
    expect(slots.map((s) => s.slideIndex)).toEqual([0, 3, 4]);
    expect(slots.map((s) => s.role)).toEqual([
      'cover_frame',
      'editorial_card',
      'editorial_card',
    ]);
    expect(slots.every((s) => s.aspectRatio === '3:4')).toBe(true);
    for (const slot of slots) {
      expect(DATA_VISUAL_BANNED_LAYOUTS.has(baseDeck.slides[slot.slideIndex].layout)).toBe(false);
      expect(slot.composedPrompt).toContain(NO_TEXT_GUARD_CLAUSE);
      expect(slot.promptHash).toMatch(/^[a-f0-9]{16}$/);
    }
  });

  it('plans up to 4 slots in showcase mode including 16:9 section_divider backdrop when quota allows', () => {
    const showcaseDeck: PresentationSpec = {
      ...baseDeck,
      visualMode: 'showcase',
      slides: [
        baseDeck.slides[0], // cover (idx 0)
        baseDeck.slides[1], // section_divider (idx 1)
        baseDeck.slides[2], // kpi_grid (banned)
        baseDeck.slides[3], // image_text_split (idx 3)
        baseDeck.slides[5], // section_divider (idx 4)
        baseDeck.slides[6], // chart_split (banned)
      ],
    };

    const slots = planVisualSlots(showcaseDeck);
    expect(slots).toHaveLength(4);
    expect(slots[0]).toMatchObject({
      slideIndex: 0,
      role: 'cover_frame',
      aspectRatio: '3:4',
    });
    expect(slots[1]).toMatchObject({
      slideIndex: 3,
      role: 'editorial_card',
      aspectRatio: '3:4',
    });
    expect(slots[2]).toMatchObject({
      slideIndex: 1,
      role: 'section_backdrop',
      aspectRatio: '16:9',
      targetWidth: 1344,
      targetHeight: 768,
    });
    expect(slots[3]).toMatchObject({
      slideIndex: 4,
      role: 'section_backdrop',
      aspectRatio: '16:9',
    });
  });

  it('synthesizes fallback visual subject and produces deterministic prompt hashes', () => {
    const promptA = composeVisualPrompt({
      slide: { layout: 'image_text_split', title: '全球化增长战略' },
      deck: baseDeck,
      role: 'editorial_card',
    });
    const promptB = composeVisualPrompt({
      slide: { layout: 'image_text_split', title: '全球化增长战略' },
      deck: baseDeck,
      role: 'editorial_card',
    });

    expect(promptA).toBe(promptB);
    expect(promptA).toContain('全球化增长战略');
    expect(promptA).toContain(NO_TEXT_GUARD_CLAUSE);
    expect(computeVisualPromptHash(promptA, '3:4', 'editorial_card')).toBe(
      computeVisualPromptHash(promptB, '3:4', 'editorial_card'),
    );
  });
});
