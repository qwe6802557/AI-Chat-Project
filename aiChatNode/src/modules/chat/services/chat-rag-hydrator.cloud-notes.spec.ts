import type { ConfigService } from '@nestjs/config';
import type { HybridRagService } from '../../knowledge-base/services/hybrid-rag.service';
import type { CloudNotesIntegrationService } from '../../cloud-notes-integration/cloud-notes-integration.service';
import { CloudNotesReadGraphPlugin } from '../../tools/plugins/cloud-notes-read-graph.plugin';
import { ChatRagHydratorService } from './chat-rag-hydrator.service';

describe('ChatRagHydratorService 云笔记双链挂载与 CloudNotesReadGraphPlugin', () => {
  it('开启挂载云笔记时组装 1024 维检索切片、1-hop 双链提示与带偏移角标的 sources', async () => {
    const cloudNotesService = {
      searchForUser: jest.fn().mockResolvedValue({
        baseUrl: 'https://notes.yanggenbwebsite.site',
        citations: [
          {
            citationIndex: 1,
            chunkId: 'chunk-1',
            noteId: '6aa7a4916dabf8ff7ce16740',
            noteTitle: '架构约定',
            notebookName: '工程笔记',
            headerPath: '一、鉴权方案',
            content: '采用 cn_pat_* 哈希落库与安全箱硬隔离。',
            similarity: 0.86,
            score: 0.02,
          },
        ],
      }),
      readNoteGraphForUser: jest.fn().mockResolvedValue({
        note: {
          id: '6aa7a4916dabf8ff7ce16740',
          title: '架构约定',
          notebookId: 'nb-1',
          notebookName: '工程笔记',
          content: '完整架构正文',
          contentVersion: 2,
          outlinkCount: 1,
          backlinkCount: 1,
          unresolvedLinks: [],
        },
        outlinks: [
          {
            id: '6aa7a4916dabf8ff7ce16741',
            title: '向量检索规范',
            notebookName: '工程笔记',
            summary: '统一使用 1024 维 BAAI/bge-m3',
          },
        ],
        backlinks: [
          {
            id: '6aa7a4916dabf8ff7ce16742',
            title: '阶段二周报',
            notebookName: '工程笔记',
            snippet: '参见 [[架构约定]]',
          },
        ],
      }),
    } as unknown as CloudNotesIntegrationService;

    const hydrator = new ChatRagHydratorService(
      { get: jest.fn() } as unknown as ConfigService,
      { search: jest.fn() } as unknown as HybridRagService,
      undefined,
      cloudNotesService,
    );

    const ctx = await hydrator.resolveCloudNotesContext({
      userId: 'u-1',
      message: '鉴权方案怎么设计的？',
      enabled: true,
      citationOffset: 2,
    });

    expect(ctx.sources).toHaveLength(1);
    expect(ctx.sources[0].id).toBe(3);
    expect(ctx.sources[0].isCloudNote).toBe(true);
    expect(ctx.sources[0].url).toBe(
      'https://notes.yanggenbwebsite.site/?noteId=6aa7a4916dabf8ff7ce16740',
    );
    expect(ctx.promptText).toContain('[3] 《架构约定》');
    expect(ctx.promptText).toContain('[[向量检索规范]]');
    expect(ctx.promptText).toContain('[[阶段二周报]]');
    expect(ctx.promptText).toContain('cloud_notes_read_graph');
  });

  it('上游云笔记异常时优雅降级返回空上下文不阻塞主对话', async () => {
    const cloudNotesService = {
      searchForUser: jest
        .fn()
        .mockRejectedValue(
          new Error('云笔记访问令牌权限不足：缺少 rag:search'),
        ),
    } as unknown as CloudNotesIntegrationService;

    const hydrator = new ChatRagHydratorService(
      { get: jest.fn() } as unknown as ConfigService,
      { search: jest.fn() } as unknown as HybridRagService,
      undefined,
      cloudNotesService,
    );

    const ctx = await hydrator.resolveCloudNotesContext({
      userId: 'u-1',
      message: '查笔记',
      enabled: true,
    });

    expect(ctx.sources).toEqual([]);
    expect(ctx.promptText).toBe('');
    expect(ctx.warning).toContain('rag:search');
  });

  it('CloudNotesReadGraphPlugin 正常返回正文与 1-hop 双链并在缺参时报错', async () => {
    const validId = '6b2e919724f6959ad5d9f4ef';
    const searchForUser = jest.fn().mockResolvedValue({
      baseUrl: 'https://notes.yanggenbwebsite.site',
      citations: [{ noteId: validId, noteTitle: 'MCP 规范' }],
    });
    const readNoteGraphForUser = jest.fn().mockResolvedValue({
      note: {
        id: validId,
        title: 'MCP 规范',
        notebookName: '工程笔记',
        content: 'Streamable HTTP 协议实现细节',
        contentVersion: 1,
        outlinkCount: 0,
        backlinkCount: 0,
        unresolvedLinks: ['后续优化'],
      },
      outlinks: [],
      backlinks: [],
    });
    const cloudNotesService = {
      searchForUser,
      readNoteGraphForUser,
    } as unknown as CloudNotesIntegrationService;

    const plugin = new CloudNotesReadGraphPlugin(cloudNotesService);
    const bad = await plugin.execute({}, { userId: 'u-1' });
    expect(bad.status).toBe('error');

    const ok = await plugin.execute({ noteId: validId }, { userId: 'u-1' });
    expect(ok.status).toBe('success');
    expect((ok.output as { title: string }).title).toBe('MCP 规范');

    const byTitle = await plugin.execute(
      { noteId: 'AI 记忆周报' },
      { userId: 'u-1' },
    );
    expect(byTitle.status).toBe('success');
    expect(searchForUser).toHaveBeenCalledWith(
      'u-1',
      expect.objectContaining({ query: 'AI 记忆周报', limit: 1 }),
    );
    expect(readNoteGraphForUser).toHaveBeenLastCalledWith('u-1', validId, 8000);
  });
});
