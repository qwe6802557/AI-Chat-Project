import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ConfigService } from '@nestjs/config';
import type { AIClientService } from '../../chat/services/ai-client.service';
import type { FilesService } from '../../files/files.service';
import type { PresentationRendererService } from '../../tools/services/presentation-renderer.service';
import type { VoiceService } from '../../voice/voice.service';
import type { WebSearchService } from '../../web-search/web-search.service';
import * as edgeTtsProvider from '../../voice/providers/edge-tts.provider';
import {
  buildFallbackPresentationSpecFromMarkdown,
  markdownToSpokenScript,
  splitTextForTts,
} from '../helpers/gateway-heavy-tools.helper';
import { GatewayHeavyToolsService } from './gateway-heavy-tools.service';

describe('GatewayHeavyToolsService & helpers', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('markdownToSpokenScript 清洗代码块、双链、URL 与表格符号，并支持长文安全切分', () => {
    const md = `---
title: test
---
# 架构复盘
参考 [[双链笔记|核心双链]] 与 [官方文档](https://example.com/docs)

\`\`\`ts
const a = 1;
\`\`\`

| 维度 | 结果 |
| --- | --- |
| 延迟 | 36ms |

- [ ] 跟进压测`;

    const spoken = markdownToSpokenScript(md, '架构复盘');
    expect(spoken).toContain('欢迎收听笔记语音播客：《架构复盘》');
    expect(spoken).toContain('核心双链');
    expect(spoken).toContain('此处包含一段代码示例');
    expect(spoken).not.toContain('```');
    expect(spoken).not.toContain('[[');
    expect(spoken).not.toContain('https://');

    const longChunks = splitTextForTts('第一句。'.repeat(700), 1000);
    expect(longChunks.length).toBeGreaterThan(2);
    expect(longChunks.every((c) => c.length <= 1000)).toBe(true);
  });

  it('buildFallbackPresentationSpecFromMarkdown 生成包含 cover 与 summary 的合法幻灯片结构', () => {
    const spec = buildFallbackPresentationSpecFromMarkdown({
      title: '阶段三技术架构',
      markdown:
        '## 目标\n- 打通笔记到 PPT\n- 打通联网核查\n\n## 方案\n- 同机网关零配置\n- DiffViewer 并排合并',
      theme: 'editorial_cobalt',
      visualMode: 'none',
    });

    expect(spec.title).toBe('阶段三技术架构');
    expect(spec.slides?.[0]?.layout).toBe('cover');
    expect(spec.slides?.[spec.slides.length - 1]?.layout).toBe('summary');
  });

  it('submitPresentationJob 异步规划、渲染落盘并通过 getPresentationJobStatus 返回签名链接', async () => {
    const configService = {
      get: jest.fn((k: string) =>
        k === 'AICHAT_PUBLIC_API_BASE' ? 'http://127.0.0.1:3000' : undefined,
      ),
    } as unknown as ConfigService;
    const aiClientService = {
      getAvailableModels: jest.fn().mockResolvedValue([
        {
          modelId: 'deepseek-v4',
          category: 'chat',
          isActive: true,
          isDefault: true,
        },
      ]),
      createChatCompletion: jest.fn().mockRejectedValue(new Error('llm busy')),
    } as unknown as AIClientService;
    const presentationRenderer = {
      normalizeAndValidateSpec: jest.fn((s: unknown) => s),
      renderPptxBuffer: jest.fn().mockResolvedValue(Buffer.from('PPTX_BYTES')),
      renderPreviewHtml: jest.fn().mockReturnValue('<html>preview</html>'),
    } as unknown as PresentationRendererService;
    const filesService = {
      saveGeneratedPresentation: jest.fn().mockResolvedValue({
        meta: {
          presentationId: 'ppt_demo1234',
          title: '阶段三架构',
          theme: 'editorial_cobalt',
          slideCount: 4,
          sizeBytes: 10,
          fileName: '阶段三架构.pptx',
          createdAt: '2026-12-26T05:00:00.000Z',
        },
        previewUrl:
          '/files/generated/ppt_demo1234/preview?expires=999&signature=abc',
        downloadUrl:
          '/files/generated/ppt_demo1234/download?expires=999&signature=abc',
      }),
    } as unknown as FilesService;
    const webSearchService = {
      search: jest.fn(),
    } as unknown as WebSearchService;
    const voiceService = {
      getUploadDir: jest.fn(),
    } as unknown as VoiceService;

    const service = new GatewayHeavyToolsService(
      configService,
      aiClientService,
      presentationRenderer,
      filesService,
      webSearchService,
      voiceService,
    );

    const job = await service.submitPresentationJob({
      title: '阶段三架构',
      markdown: '## 概览\n- 笔记驱动重型生产力引擎落地实践',
      theme: 'editorial_cobalt',
      visualMode: 'none',
    });
    expect(job.jobId).toMatch(/^gwppt_/);

    await new Promise((r) => setTimeout(r, 40));
    const done = await service.getPresentationJobStatus(job.jobId);
    expect(done.status).toBe('completed');
    expect(done.result?.previewUrl).toContain(
      '/files/generated/ppt_demo1234/preview',
    );
    expect(done.result?.downloadUrl).toContain(
      '/files/generated/ppt_demo1234/download',
    );
  });

  it('factCheckMarkdown 聚合联网检索结果并产出修订版 Markdown 与溯源清单', async () => {
    const configService = { get: jest.fn() } as unknown as ConfigService;
    const aiClientService = {
      getAvailableModels: jest.fn().mockResolvedValue([
        {
          modelId: 'deepseek-v4',
          category: 'chat',
          isActive: true,
          isDefault: true,
        },
      ]),
      createChatCompletion: jest
        .fn()
        .mockResolvedValueOnce({
          content: JSON.stringify({ queries: ['Node.js 22 特性'] }),
        })
        .mockResolvedValueOnce({
          content: JSON.stringify({
            summary: '已更正过时的 Node.js 版本说明',
            findings: [
              {
                claim: 'Node.js 16 仍是 LTS',
                status: 'outdated',
                correction: 'Node.js 16 已 EOL，推荐使用 Node.js 22 LTS [1]',
                sourceIds: [1],
              },
            ],
            revisedMarkdown:
              '# Node.js 版本选型\n推荐使用 Node.js 22 LTS 版本 [1]。',
          }),
        }),
    } as unknown as AIClientService;
    const webSearchService = {
      search: jest.fn().mockResolvedValue({
        query: 'Node.js 22 特性',
        sources: [
          {
            id: 1,
            title: 'Node.js Release Schedule',
            url: 'https://nodejs.org/en/about/previous-releases',
            snippet: 'Node.js 22 is Active LTS; Node.js 16 reached EOL.',
            sitename: 'nodejs.org',
          },
        ],
        contextPrompt: '',
      }),
    } as unknown as WebSearchService;

    const service = new GatewayHeavyToolsService(
      configService,
      aiClientService,
      {} as PresentationRendererService,
      {} as FilesService,
      webSearchService,
      {} as VoiceService,
    );

    const res = await service.factCheckMarkdown({
      title: 'Node.js 版本选型',
      markdown: '# Node.js 版本选型\n目前推荐使用 Node.js 16 LTS。',
    });

    expect(res.fallbackUsed).toBe(false);
    expect(res.sources).toHaveLength(1);
    expect(res.findings[0]?.status).toBe('outdated');
    expect(res.revisedMarkdown).toContain('Node.js 22 LTS');
  });

  it('synthesizeSpeechFromMarkdown 通过 Edge-TTS 生成非空持久化 MP3 并返回播放链接', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gw-tts-spec-'));
    try {
      jest
        .spyOn(edgeTtsProvider, 'synthesizeWithEdgeTts')
        .mockImplementation(async ({ targetPath }) => {
          await fs.writeFile(targetPath, Buffer.from('FAKE_MP3_HEADER_DATA'));
        });

      const service = new GatewayHeavyToolsService(
        {
          get: jest.fn((k: string) =>
            k === 'AICHAT_PUBLIC_API_BASE'
              ? 'http://127.0.0.1:3000'
              : undefined,
          ),
        } as unknown as ConfigService,
        {} as AIClientService,
        {} as PresentationRendererService,
        {} as FilesService,
        {} as WebSearchService,
        { getUploadDir: () => tmpDir } as unknown as VoiceService,
      );

      const res = await service.synthesizeSpeechFromMarkdown({
        title: '通勤播客测试',
        input: '## 第一节\n这是一段用于测试语音播客生成的 Markdown 正文。',
        mode: 'direct',
      });

      expect(res.filename).toMatch(/^tts_gw_.*\.mp3$/);
      expect(res.sizeBytes).toBeGreaterThan(0);
      expect(res.audioUrl).toBe(
        `http://127.0.0.1:3000/voice/media/${res.filename}`,
      );
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
