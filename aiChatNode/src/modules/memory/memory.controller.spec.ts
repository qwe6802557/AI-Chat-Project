import type { Repository } from 'typeorm';
import type { AgentCoreProfile } from './entities/agent-core-profile.entity';
import type { AgentDailyMemory } from './entities/agent-daily-memory.entity';
import { MemoryController } from './memory.controller';
import type { MemoryContextService } from './services/memory-context.service';
import type { MemoryDistillerService } from './services/memory-distiller.service';
import type { MemoryVectorStoreService } from './services/memory-vector-store.service';

describe('MemoryController', () => {
  let controller: MemoryController;
  let vectorStoreMock: jest.Mocked<Partial<MemoryVectorStoreService>>;
  let contextServiceMock: jest.Mocked<Partial<MemoryContextService>>;
  let dailyRepoMock: jest.Mocked<Partial<Repository<AgentDailyMemory>>>;

  beforeEach(() => {
    vectorStoreMock = {
      searchDailyMemories: jest.fn().mockResolvedValue({
        items: [],
        total: 0,
        page: 1,
        limit: 20,
        totalPages: 0,
      }),
      createManualDailyMemory: jest.fn().mockResolvedValue({
        action: 'created',
        item: { id: 'dm-1' } as AgentDailyMemory,
      }),
    };
    contextServiceMock = {
      buildCodeMemoryRecall: jest.fn().mockResolvedValue({
        promptAddition:
          '<coding_workspace_memory>...</coding_workspace_memory>',
        recalledMemories: [],
        hasCoreProfile: true,
      }),
      recordCodeSessionActivity: jest.fn().mockReturnValue({
        queued: true,
        mode: 'delayed',
      }),
      triggerImmediateSessionExtract: jest.fn().mockResolvedValue(2),
    };
    dailyRepoMock = {
      findAndCount: jest.fn().mockResolvedValue([[], 0]),
    };

    controller = new MemoryController(
      {} as Repository<AgentCoreProfile>,
      dailyRepoMock as Repository<AgentDailyMemory>,
      {} as MemoryDistillerService,
      vectorStoreMock as MemoryVectorStoreService,
      contextServiceMock as MemoryContextService,
    );
  });

  it('POST /memory/code/recall 委托给 buildCodeMemoryRecall', async () => {
    const res = await controller.recallCodeMemories('user-1', {
      query: 'JWT',
      workspaceKey: 'ws_demo_1',
      includeCoreProfile: true,
      includeGlobalChatMemory: false,
      limit: 6,
    });

    expect(contextServiceMock.buildCodeMemoryRecall).toHaveBeenCalledWith({
      userId: 'user-1',
      query: 'JWT',
      workspaceKey: 'ws_demo_1',
      includeCoreProfile: true,
      includeGlobalChatMemory: false,
      limit: 6,
    });
    expect(res.hasCoreProfile).toBe(true);
  });

  it('POST /memory/code/extract 支持延迟队列与立即提取双通道', async () => {
    const delayed = await controller.extractCodeMemories('user-1', {
      sessionId: 'ses_1',
      workspaceKey: 'ws_demo_1',
      messages: [
        { role: 'user', content: 'A' },
        { role: 'assistant', content: 'B' },
      ],
      immediate: false,
    });
    expect(delayed).toEqual({ queued: true, mode: 'delayed' });

    const immediate = await controller.extractCodeMemories('user-1', {
      sessionId: 'ses_1',
      workspaceKey: 'ws_demo_1',
      messages: [
        { role: 'user', content: 'A' },
        { role: 'assistant', content: 'B' },
      ],
      immediate: true,
    });
    expect(immediate).toEqual({
      queued: false,
      mode: 'immediate',
      extractedCount: 2,
    });
  });

  it('GET /memory/daily 支持按 source 与 workspaceKey 精准过滤', async () => {
    await controller.getDailyMemories('user-1', {
      source: 'code',
      workspaceKey: 'ws_demo_1',
      page: 1,
      limit: 10,
    });
    expect(dailyRepoMock.findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 'user-1',
          source: 'code',
          workspaceKey: 'ws_demo_1',
        },
      }),
    );

    await controller.getDailyMemories('user-1', {
      keyword: 'Tokens',
      source: 'code',
      workspaceKey: 'ws_demo_1',
      page: 1,
      limit: 10,
    });
    expect(vectorStoreMock.searchDailyMemories).toHaveBeenCalledWith(
      'user-1',
      'Tokens',
      expect.objectContaining({
        source: 'code',
        workspaceKey: 'ws_demo_1',
        strictWorkspaceOnly: true,
      }),
    );
  });
});
