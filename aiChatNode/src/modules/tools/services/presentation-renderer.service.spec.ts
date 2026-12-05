import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import sharp from 'sharp';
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
          takeaway: '核心结论：聚焦华北补位。',
        },
        {
          layout: 'timeline' as const,
          title: 'Q4冲刺行动计划',
          steps: [
            { period: '10月', title: '华北订单量攻坚', description: '大客户专项突破至 30 单' },
            { period: '11月', title: 'AI协同套件提毛利', description: '上线高阶套餐提升至 71%' },
          ],
          takeaway: '核心结论：核心行动建议：支撑 Q4 营收突破 3,000 万元。',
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
    expect(html).toContain('<strong>核心结论：</strong>支撑 Q4 营收突破 3,000 万元。');
    expect(html).not.toContain('核心结论：核心结论：');
    expect(html).not.toContain('核心结论：核心行动建议：');
    expect(normalized.slides[3]?.takeaway).toBe('聚焦华北补位。');
    expect(html).toContain('slide-scale-shell');
    expect(html).toContain('ResizeObserver');

    const pptxBuf = await service.renderPptxBuffer(normalized);
    expect(pptxBuf.subarray(0, 2).toString('utf8')).toBe('PK');
  });

  it('supports all 12 layouts, customAccentHex, kpi progress, targetLine, overview grid and speakerNotes', async () => {
    const richSpec: PresentationSpec = {
      title: '年度战略增长复盘（Phase 2A 全特性）',
      theme: 'obsidian_gold',
      customAccentHex: '#0EA5E9',
      density: 'executive',
      slides: [
        {
          layout: 'cover',
          kicker: 'ANNUAL BOARD DECK',
          title: '年度战略增长复盘',
          subtitle: '深浅撞色封面与品牌定制主色测试',
          speakerNotes: '各位董事大家好，今天我们用 8 分钟复盘本季度核心增长亮点。',
        },
        {
          layout: 'section_divider',
          kicker: 'PART 01',
          title: '核心业绩与区域增长态势',
          subtitle: '从总盘营收拆解至三大区域执行表现',
          speakerNotes: '首先进入第一章节，聚焦总盘业绩和华东华南增长动力。',
        },
        {
          layout: 'kpi_grid',
          title: '核心 KPI 达成进度',
          kpis: [
            {
              label: '总营收',
              value: '2,850 万',
              delta: '+6.74%',
              trend: 'up',
              progress: 100,
              hint: '超额完成预算 180 万',
            },
            {
              label: '综合毛利率',
              value: '72.06%',
              delta: '+1.8pt',
              trend: 'up',
              progress: 72,
            },
          ],
          takeaway: '营收与利润率实现双达标。',
        },
        {
          layout: 'hero_metric',
          title: '华东大区领跑全国',
          kpis: [
            {
              label: '华东预算达成率',
              value: '116.67%',
              delta: '+200 万超额',
              trend: 'up',
              progress: 100,
              hint: '云服务大客续费率高达 94%',
            },
            { label: '实际营收', value: '1,400 万', delta: '占比 49.1%' },
            { label: '订单规模', value: '68 单', delta: '客单价 20.6 万' },
          ],
          bullets: [
            '华东金融与制造行业标杆客户复购提速',
            '云服务与 AI 套件捆绑销售拉高单客价值',
          ],
          takeaway: '华东标杆打法可向华南与华北复制。',
        },
        {
          layout: 'bento_grid',
          title: '四大业务增长支柱',
          bentoItems: [
            {
              tag: 'CORE ENGINE',
              metric: '1,930 万',
              title: '云服务主航道',
              detail: '贡献 67.7% 营收与 74% 高毛利，是公司现金牛底座。',
              highlight: true,
            },
            {
              tag: 'FASTEST',
              metric: '920 万',
              title: 'AI 协同套件',
              detail: '交叉销售渗透率持续走高，毛利率稳定在 68%。',
            },
            {
              tag: 'REGION',
              metric: '105.3%',
              title: '华南稳健超额',
              detail: '1,000 万营收稳超 950 万预算目标。',
            },
            {
              tag: 'RECOVERY',
              metric: '-70 万',
              title: '华北专项攻坚',
              detail: 'Q4 通过缩短交付周期补齐缺口。',
            },
          ],
        },
        {
          layout: 'chart_split',
          title: '区域营收与预算基准线对比',
          chart: {
            chartType: 'bar',
            title: '各区实际营收 vs 预算（万元）',
            unit: '万元',
            categories: ['华东', '华南', '华北'],
            series: [{ name: '实际营收', values: [1400, 1000, 450] }],
            targetLine: { value: 900, label: '单区达标线' },
          },
          bullets: ['华东与华南均突破 900 万达标线'],
        },
        {
          layout: 'quote_spotlight',
          kicker: 'EXECUTIVE INSIGHT',
          title: '高质量增长的核心不是摊大饼，而是将高毛利云服务与 AI 套件深度绑定头部行业客户。',
          quoteAuthor: 'Q3 经营复盘委员会共识',
          speakerNotes: '这一页建议停顿 15 秒，强调战略聚焦的重要性。',
        },
      ],
    };

    const validated = service.normalizeAndValidateSpec(richSpec);
    expect(validated.customAccentHex).toBe('#0EA5E9');
    expect(validated.slides[2]?.kpis?.[0]?.progress).toBe(100);
    expect(validated.slides[5]?.chart?.targetLine).toEqual({
      value: 900,
      label: '单区达标线',
    });

    const html = service.renderPreviewHtml(validated);
    expect(html).toContain('layout-section');
    expect(html).toContain('hero-focal-card');
    expect(html).toContain('bento-spotlight');
    expect(html).toContain('quote-box');
    expect(html).toContain('kpi-progress-fill');
    expect(html).toContain('chart-target-line');
    expect(html).toContain('单区达标线');
    expect(html).toContain('overviewOverlay');
    expect(html).toContain('notesDrawer');
    expect(html).toContain('各位董事大家好');
    expect(html).toContain('prefers-reduced-motion');
    expect(html).not.toContain('https://');
    expect(html).not.toContain('http://');
    expect(html).not.toContain('#000000');
    expect(html).not.toMatch(/font-family[^;]*\bInter\b/);

    const pptxBuf = await service.renderPptxBuffer(validated);
    expect(pptxBuf.subarray(0, 2).toString('utf8')).toBe('PK');
    // 验证 .pptx ZIP 中包含原生演讲者备注文件 notesSlide
    expect(pptxBuf.toString('latin1')).toContain('ppt/notesSlides/notesSlide');

    // 验证 patch 清除自定义品牌色
    const cleared = service.applyPatch(validated, {
      updateTheme: 'terracotta_atelier',
      updateCustomAccentHex: null,
    });
    expect(cleared.theme).toBe('terracotta_atelier');
    expect(cleared.customAccentHex).toBeUndefined();
  });

  it('embeds isolated JPEG visuals into both .pptx ZIP and offline HTML for cover, section_divider, and image_text_split while stripping visuals from data slides', async () => {
    const prevUploadDir = process.env.UPLOAD_DIR;
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ppt-render-vis-'));
    process.env.UPLOAD_DIR = tempDir;

    try {
      const visualsDir = path.join(tempDir, 'presentations', 'visuals');
      await fs.mkdir(visualsDir, { recursive: true });
      const jpegBuf = await sharp({
        create: {
          width: 960,
          height: 1280,
          channels: 3,
          background: { r: 29, g: 78, b: 216 },
        },
      })
        .jpeg({ quality: 82 })
        .toBuffer();

      const relAssetPath = 'presentations/visuals/ppt_demo001_s0_abcdef12.jpg';
      await fs.writeFile(path.join(tempDir, ...relAssetPath.split('/')), jpegBuf);

      const visualAsset = {
        assetPath: relAssetPath,
        provider: 'siliconflow' as const,
        modelId: 'Kwai-Kolors/Kolors',
        aspectRatio: '3:4' as const,
        width: 960,
        height: 1280,
        promptHash: 'abcdef1234567890',
      };

      const spec = service.normalizeAndValidateSpec({
        title: 'AI 精装版视觉测试',
        theme: 'editorial_cobalt',
        visualMode: 'showcase',
        slides: [
          {
            layout: 'cover',
            title: 'AI 精装版视觉测试',
            subtitle: '非对称画廊封面',
            visualPrompt: 'cobalt glass monolith',
            visualAsset,
          },
          {
            layout: 'section_divider',
            title: '战略全景',
            visualAsset,
          },
          {
            layout: 'image_text_split',
            title: '组织提效洞察',
            bullets: ['知识流自动沉淀', '跨团队实时协同'],
            visualCaption: '建筑空间光影隐喻协同效率',
            takeaway: '聚焦核心高价值场景落地',
            visualAsset,
          },
          {
            layout: 'kpi_grid',
            title: '核心数据页禁图校验',
            kpis: [{ label: '营收', value: '1,200 万' }],
            visualPrompt: 'must be stripped',
            visualAsset,
          },
        ],
      });

      // 数据页的 visualPrompt / visualAsset 必须被归一化阶段强制剔除
      expect(spec.slides[3].visualPrompt).toBeUndefined();
      expect(spec.slides[3].visualAsset).toBeUndefined();
      expect(spec.slides[0].visualAsset?.assetPath).toBe(relAssetPath);

      const html = service.renderPreviewHtml(spec);
      expect(html).toContain('cover-editorial-frame');
      expect(html).toContain('section-backdrop-img');
      expect(html).toContain('editorial-split-grid');
      expect(html).toContain('建筑空间光影隐喻协同效率');
      expect(html).toContain('data:image/jpeg;base64,');
      expect(html).not.toContain('https://');
      expect(html).not.toContain('http://');

      const pptxBuf = await service.renderPptxBuffer(spec);
      expect(pptxBuf.subarray(0, 2).toString('utf8')).toBe('PK');
      expect(pptxBuf.toString('latin1')).toContain('ppt/media/image');

      // 验证 retheme / patch 改主题后原有未修改页的 visualAsset 被完整保留
      const rethemed = service.applyPatch(spec, {
        updateTheme: 'obsidian_gold',
      });
      expect(rethemed.slides[0].visualAsset?.assetPath).toBe(relAssetPath);
      expect(rethemed.slides[2].visualAsset?.assetPath).toBe(relAssetPath);

      // 验证企业品牌 Logo（深色标）在深色封面套象牙雾白托底胶囊、白底内页透明渲染，并写入 .pptx 与放映器联动按钮
      const brandsDir = path.join(tempDir, 'presentations', 'brands', 'user_demo1');
      await fs.mkdir(brandsDir, { recursive: true });
      const logoPng = await sharp({
        create: {
          width: 180,
          height: 60,
          channels: 4,
          background: { r: 15, g: 23, b: 42, alpha: 1 },
        },
      })
        .png()
        .toBuffer();
      const logoRelPath = 'presentations/brands/user_demo1/logo_abcdef123456.png';
      await fs.writeFile(path.join(tempDir, ...logoRelPath.split('/')), logoPng);

      const brandedSpec = service.applyPatch(spec, {
        updateBrandKit: {
          logoId: 'logo_abcdef123456',
          logoAssetPath: logoRelPath,
          logoTone: 'dark',
          logoWidth: 180,
          logoHeight: 60,
          brandName: '星澜科技战略部',
        },
      });
      const brandedHtml = service.renderPreviewHtml(brandedSpec);
      expect(brandedHtml).toContain('cover-brand-lockup');
      expect(brandedHtml).toContain('星澜科技战略部');
      expect(brandedHtml).toContain('is-light-pill');
      expect(brandedHtml).toContain('data:image/png;base64,');
      expect(brandedHtml).toContain('presentation-revisual-request');
      expect(brandedHtml).toContain('revisualBtn');

      const brandedPptx = await service.renderPptxBuffer(brandedSpec);
      expect(brandedPptx.subarray(0, 2).toString('utf8')).toBe('PK');
      expect(brandedPptx.toString('latin1')).toContain('ppt/media/image');

      const unbranded = service.applyPatch(brandedSpec, {
        updateBrandKit: null,
      });
      expect(unbranded.brandKit).toBeUndefined();
    } finally {
      if (prevUploadDir === undefined) {
        delete process.env.UPLOAD_DIR;
      } else {
        process.env.UPLOAD_DIR = prevUploadDir;
      }
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  it('normalizes and dual-renders Phase 2B-3 vector infographic layouts (funnel_flow, layered_architecture, quadrant_matrix) across light and dark themes', async () => {
    const infographicDeck = service.normalizeAndValidateSpec({
      title: 'AI 商业化增长与技术蓝图',
      theme: 'editorial_cobalt',
      slides: [
        {
          layout: 'funnel_flow',
          title: '年度增长转化漏斗拆解',
          // 信息图页强制屏蔽 AI 配图提示词
          visualPrompt: 'should be stripped',
          funnel: {
            stages: [
              { label: '官网访问', value: '10 万', note: '自然搜索与内容引流' },
              { label: '注册激活', value: '3.2 万', note: '一键登录体验优化' },
              { label: '深度活跃', value: '1.28 万' },
              { label: '企业签约', value: '2,560' },
            ],
          },
          bullets: [
            '注册至激活环节转化率 32.0%，核心流失在首次引导',
            '深度活跃至签约率达 20.0%，企业版留存稳健',
          ],
          takeaway: '聚焦首日引导与模板预置，可将整体转化再抬升 1.5 倍。',
        },
        {
          layout: 'layered_architecture',
          title: '智能体全栈分层架构',
          visualPrompt: 'should also be stripped',
          architecture: {
            layers: [
              {
                name: '交互体验层',
                subtitle: '多端协同工作台',
                modules: [
                  { name: 'Web / Electron', detail: 'Vue 3 + 16:9 放映器' },
                  { name: 'Flutter 移动端', detail: 'Riverpod + 热更新' },
                  { name: 'IM 渠道矩阵', detail: '飞书 / 钉钉 / 企微' },
                ],
              },
              {
                name: '智能编排层',
                subtitle: '核心 Agent 引擎',
                highlight: true,
                modules: [
                  { name: 'ReAct 流式执行', tag: 'CORE' },
                  { name: 'Swarm 蜂群协同' },
                  { name: '双轨 PPT 引擎' },
                ],
              },
              {
                name: '数据与模型层',
                modules: [
                  { name: '9 供应商 AI 路由' },
                  { name: 'Hybrid RAG + pgvector' },
                ],
              },
            ],
            crossCuttingPillars: [
              { title: '可观测治理', items: ['Trace 瀑布', '积分账本', '权限审计'] },
            ],
          },
          takeaway: '通过统一适配网关与横切观测柱，保障高并发下零单点瓶颈。',
        },
        {
          layout: 'quadrant_matrix',
          title: '2026 核心能力战略优先级矩阵',
          quadrant: {
            xAxisLabel: '落地可行性',
            yAxisLabel: '长期商业价值',
            xLowLabel: '高投入',
            xHighLabel: '敏捷落地',
            yLowLabel: '基础支撑',
            yHighLabel: '高壁垒',
            topLeft: {
              title: '战略攻坚区',
              badge: 'LONG-TERM',
              items: [{ title: '企业私有化大模型集群', detail: '满足金融政务合规' }],
            },
            topRight: {
              title: '核心领跑区',
              badge: 'P0 优先',
              highlight: true,
              items: [
                { title: '高阶矢量信息图引擎', detail: '直击咨询级汇报刚需', tag: 'Q1' },
                { title: '企业品牌套件与换肤', detail: '零积分多主题联动' },
              ],
            },
            bottomLeft: {
              title: '审慎观察区',
              items: [{ title: '重度 3D 动效渲染' }],
            },
            bottomRight: {
              title: '速赢提效区',
              items: [{ title: '演讲词快捷导出', detail: '单周可闭环上线' }],
            },
          },
          takeaway: '集中 70% 研发资源优先攻克右上核心领跑区。',
        },
        // 缺失信息图子结构时自动优雅降级为 summary 列表而不报错
        {
          layout: 'funnel_flow',
          title: '定性降级兜底测试页',
          bullets: ['缺失 stages 时自动降级展示要点列表'],
        },
      ],
    });

    // 验证禁图白名单生效（全部 3 套信息图页均剔除 visualPrompt）
    expect(infographicDeck.slides[0].visualPrompt).toBeUndefined();
    expect(infographicDeck.slides[1].visualPrompt).toBeUndefined();
    // 验证从 "10 万" / "3.2 万" 自动提取真实数量级
    expect(infographicDeck.slides[0].funnel?.stages[0].numericValue).toBe(100000);
    expect(infographicDeck.slides[0].funnel?.stages[1].numericValue).toBe(32000);

    // 浅色主题双轨渲染校验
    const lightHtml = service.renderPreviewHtml(infographicDeck);
    expect(lightHtml).toContain('funnel-svg');
    expect(lightHtml).toContain('转化 32.0%');
    expect(lightHtml).toContain('2.56%');
    expect(lightHtml).toContain('arch-blueprint has-pillars');
    expect(lightHtml).toContain('CROSS-CUT');
    expect(lightHtml).toContain('quadrant-grid');
    expect(lightHtml).toContain('转化漏斗');
    expect(lightHtml).toContain('分层架构');
    expect(lightHtml).toContain('战略矩阵');
    expect(lightHtml).toContain('缺失 stages 时自动降级展示要点列表');
    expect(lightHtml).not.toContain('#000000');
    expect(lightHtml).not.toContain('https://');

    const lightPptx = await service.renderPptxBuffer(infographicDeck);
    expect(lightPptx.subarray(0, 2).toString('utf8')).toBe('PK');
    expect(lightPptx.length).toBeGreaterThan(20_000);

    // 深色主题一键换肤双轨渲染校验
    const darkDeck = service.applyPatch(infographicDeck, {
      updateTheme: 'obsidian_gold',
    });
    const darkHtml = service.renderPreviewHtml(darkDeck);
    expect(darkHtml).toContain('--accent-on: #0F172A');
    expect(darkHtml).not.toContain('#000000');

    const darkPptx = await service.renderPptxBuffer(darkDeck);
    expect(darkPptx.subarray(0, 2).toString('utf8')).toBe('PK');

    // 验证 Phase 2B-4 演讲者提词台、16:9 矢量 PDF 打印与微调桥接脚本完整内嵌
    expect(lightHtml).toContain('size: 10in 5.625in');
    expect(lightHtml).toContain('@media print');
    expect(lightHtml).toContain('presenterTopbar');
    expect(lightHtml).toContain('presenterSidebar');
    expect(lightHtml).toContain('presentation-edit-request');
    expect(lightHtml).toContain('presentation-print-request');
  });
});
