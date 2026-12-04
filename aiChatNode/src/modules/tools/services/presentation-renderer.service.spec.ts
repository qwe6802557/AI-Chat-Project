import type { PresentationSpec } from '../types/presentation.types';
import { PresentationRendererService } from './presentation-renderer.service';

describe('PresentationRendererService', () => {
  const service = new PresentationRendererService();
  const originalRelease = process.release;

  beforeAll(() => {
    // Jest VM 默认未开启 --experimental-vm-modules，屏蔽 pptxgenjs 无媒体场景的 node:fs 动态导入预热
    Object.defineProperty(process, 'release', {
      value: { ...originalRelease, name: 'jest-vm' },
      configurable: true,
    });
  });

  afterAll(() => {
    Object.defineProperty(process, 'release', {
      value: originalRelease,
      configurable: true,
    });
  });

  const fullDeckSpec: PresentationSpec = {
    title: 'Q3 多区域经营复盘报告',
    subtitle: '基于三份业务明细表的自动化交叉分析',
    author: 'ERJ Chat 智能体',
    dateLabel: '2026-12-03',
    theme: 'editorial_cobalt',
    slides: [
      {
        layout: 'cover',
        kicker: 'QUARTERLY REVIEW',
        title: 'Q3 多区域经营复盘报告',
        subtitle: '覆盖华东与华南大区营收、预算达成与毛利结构',
      },
      {
        layout: 'agenda',
        title: '汇报目录',
        bullets: [
          '核心财务指标总览',
          '各区域预算达成率对比',
          '产品线营收与毛利拆解',
          '重点区域差距复盘',
          'Q4 增长行动路线图',
        ],
      },
      {
        layout: 'kpi_grid',
        title: '核心经营 KPI 看板',
        kpis: [
          { label: '总营收', value: '1,500 万', delta: '+18.5%', trend: 'up' },
          { label: '预算完成率', value: '115.4%', delta: '+15.4pt', trend: 'up' },
          { label: '综合毛利率', value: '58.6%', delta: '-1.2pt', trend: 'down' },
        ],
        takeaway: '华东大区超额完成 25% 带动整体营收大幅超越季度目标。',
      },
      {
        layout: 'chart_split',
        title: '分区域营收与预算对比',
        chart: {
          chartType: 'bar',
          title: '各区营收 vs 预算（万元）',
          unit: '万元',
          categories: ['华东', '华南', '华北'],
          series: [
            { name: '实际营收', values: [1000, 500, 320] },
            { name: '预算目标', values: [800, 500, 350] },
          ],
        },
        bullets: [
          '华东大区实际营收 1,000 万，超额预算 200 万',
          '华南大区稳健达成 100% 预算目标',
          '华北受交付周期影响暂缺口 30 万',
        ],
        takeaway: 'Q4 重点补齐华北交付排期。',
      },
      {
        layout: 'comparison_table',
        title: '产品线结构明细表',
        table: {
          headers: ['产品线', '实际营收', '订单数', '毛利率'],
          rows: [
            ['云服务', '1,100 万', '22', '72%'],
            ['智能硬件', '400 万', '8', '45%'],
          ],
          highlightColumn: 3,
        },
      },
      {
        layout: 'two_column',
        title: '核心优势与待改善项',
        columns: [
          {
            heading: '增长驱动力',
            accentTag: 'STRENGTH',
            points: ['云服务复购率提升', '华东大客户客单价突破'],
          },
          {
            heading: '风险与短板',
            accentTag: 'RISK',
            points: ['硬件毛利率承压', '华北渠道周期较长'],
          },
        ],
      },
      {
        layout: 'timeline',
        title: 'Q4 行动里程碑',
        steps: [
          { phase: '10月', title: '华北交付提速', detail: '压缩供应链交付周期至 14 天' },
          { phase: '11月', title: '云服续约冲刺', detail: '锁定高价值客户年度续约' },
          { phase: '12月', title: '年度复盘收官', detail: '核对全年利润达成与次年预算' },
        ],
      },
      {
        layout: 'summary',
        title: '核心行动建议',
        bullets: [
          '将云服务高毛利套餐作为华东与华南主推组合',
          '优化智能硬件 BOM 成本，止跌毛利率',
        ],
        takeaway: '确保 Q4 整体营收增速保持在 20% 以上。',
      },
    ],
  };

  it('renders a valid native .pptx ZIP buffer across all 8 layouts', async () => {
    const validated = service.normalizeAndValidateSpec(fullDeckSpec);
    const buffer = await service.renderPptxBuffer(validated);

    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.length).toBeGreaterThan(20_000);
    // PPTX 本质为 OOXML ZIP 容器，首两字节必为 PK
    expect(buffer.subarray(0, 2).toString('utf8')).toBe('PK');
  });

  it('renders self-contained 16:9 HTML preview adhering to DESIGN.md constraints', () => {
    const validated = service.normalizeAndValidateSpec(fullDeckSpec);
    const html = service.renderPreviewHtml(validated);

    expect(html).toContain('Q3 多区域经营复盘报告');
    expect(html).toContain('<svg');
    expect(html).toContain('01 / 08');
    expect(html).not.toContain('https://');
    expect(html).not.toContain('http://');
    expect(html).not.toContain('#000000');
    expect(html).not.toMatch(/font-family[^;]*\bInter\b/);
  });

  it('applies incremental patch to switch theme and replace target slide', async () => {
    const patched = service.applyPatch(fullDeckSpec, {
      updateTheme: 'obsidian_slate',
      replaceSlides: [
        {
          slideIndex: 7,
          slide: {
            layout: 'summary',
            title: '更新后的最终行动清单',
            bullets: ['立即启动华东续约激励方案'],
          },
        },
      ],
    });

    expect(patched.theme).toBe('obsidian_slate');
    expect(patched.slides[7]?.title).toBe('更新后的最终行动清单');

    const html = service.renderPreviewHtml(patched);
    expect(html).toContain('#0F172A');
    expect(html).toContain('深炭精密商务');

    const pptxBuf = await service.renderPptxBuffer(patched);
    expect(pptxBuf.subarray(0, 2).toString('utf8')).toBe('PK');
  });

  it('normalizes common LLM field aliases across kpi, chart, table, columns, timeline and summary', async () => {
    const aliasRawSpec = {
      title: 'Q3 别名容错验证',
      theme: 'emerald_finance' as const,
      slides: [
        {
          layout: 'kpi_grid' as const,
          title: '核心 KPI',
          kpis: [
            { label: '总营收', value: '2,850', unit: '万元', trend: '+6.7% vs 预算', note: '3大区合计' },
            { label: '预算达成率', value: '106.7', unit: '%' },
          ],
        },
        {
          layout: 'chart_split' as const,
          title: '大区对比',
          chart: {
            type: 'bar',
            title: '营收 vs 预算',
            xLabels: ['华东', '华南', '华北'],
            series: [
              { name: '实际营收', data: ['1,400', 1000, 450] },
              { name: 'Q3预算', data: [1200, 950, 520] },
            ],
          },
          bullets: ['华东超额 200 万'],
        },
        {
          layout: 'comparison_table' as const,
          title: '区域明细',
          table: {
            columns: ['大区', '营收'],
            rows: [
              { 大区: '华东', 营收: '1,400 万' },
              { 大区: '华南', 营收: '1,000 万' },
            ],
          },
        },
        {
          layout: 'two_column' as const,
          title: '亮点与短板',
          columns: [
            { heading: '亮点', bullets: ['华东达成率 116.7%'] },
            { heading: '短板', bullets: ['华北缺口 70 万'] },
          ],
          takeaway: '聚焦华北补位。',
        },
        {
          layout: 'timeline' as const,
          title: 'Q4冲刺行动计划',
          steps: [
            { period: '10月', title: '华北订单量攻坚', description: '大客户专项突破至 30 单' },
            { period: '11月', title: 'AI协同套件提毛利', description: '上线高阶套餐提升至 71%' },
          ],
          takeaway: '支撑 Q4 营收突破 3,000 万元。',
        },
        {
          layout: 'summary' as const,
          title: '总结',
          steps: [{ phase: '01', title: '守住华东基本盘', detail: '维持高续费率 92%' }],
        },
      ],
    };

    const normalized = service.normalizeAndValidateSpec(
      aliasRawSpec as unknown as Partial<PresentationSpec>,
    );

    expect(normalized.slides[0]?.kpis?.[0]).toEqual({
      label: '总营收',
      value: '2,850 万元',
      delta: '+6.7% vs 预算',
      trend: 'up',
      hint: '3大区合计',
    });
    expect(normalized.slides[0]?.kpis?.[1]?.value).toBe('106.7%');
    expect(normalized.slides[1]?.chart?.categories).toEqual(['华东', '华南', '华北']);
    expect(normalized.slides[1]?.chart?.series[0]?.values).toEqual([1400, 1000, 450]);
    expect(normalized.slides[2]?.table?.headers).toEqual(['大区', '营收']);
    expect(normalized.slides[2]?.table?.rows).toEqual([
      ['华东', '1,400 万'],
      ['华南', '1,000 万'],
    ]);
    expect(normalized.slides[3]?.columns?.[0]?.points).toEqual(['华东达成率 116.7%']);
    expect(normalized.slides[4]?.steps?.[0]).toEqual({
      phase: '10月',
      title: '华北订单量攻坚',
      detail: '大客户专项突破至 30 单',
    });
    expect(normalized.slides[5]?.bullets).toEqual(['守住华东基本盘：维持高续费率 92%']);

    const html = service.renderPreviewHtml(normalized);
    expect(html).toContain('1,400');
    expect(html).toContain('大客户专项突破至 30 单');
    expect(html).toContain('支撑 Q4 营收突破 3,000 万元。');
    expect(html).toContain('slide-scale-shell');
    expect(html).toContain('ResizeObserver');

    const pptxBuf = await service.renderPptxBuffer(normalized);
    expect(pptxBuf.subarray(0, 2).toString('utf8')).toBe('PK');
  });
});
