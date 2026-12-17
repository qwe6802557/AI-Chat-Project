import type { Job, Queue } from 'bullmq';
import { MemoryContextService } from './memory-context.service';
import type { Repository } from 'typeorm';
import type { AgentCoreProfile } from '../entities/agent-core-profile.entity';
import type { AgentDailyMemory } from '../entities/agent-daily-memory.entity';
import type { ChatMessage } from '../../chat/entities/chat.entity';
import type { MemoryExtractorService } from './memory-extractor.service';
import type { MemoryDistillerService } from './memory-distiller.service';
import type { MemoryVectorStoreService } from './memory-vector-store.service';
import {
  MEMORY_IDLE_DELAY_MS,
  buildMemoryExtractJobId,
  type MemoryExtractJobData,
} from '../constants/memory-queue.constants';
import { MemoryExtractProcessor } from '../processors/memory-extract.processor';
import { buildMemoryProviders } from '../memory.module';

describe('MemoryContextService', () => {
  let service: MemoryContextService;
  let coreProfileRepoMock: jest.Mocked<Partial<Repository<AgentCoreProfile>>>;
  let dailyMemoryRepoMock: jest.Mocked<Partial<Repository<AgentDailyMemory>>>;
  let extractorServiceMock: jest.Mocked<Partial<MemoryExtractorService>>;
  let distillerServiceMock: jest.Mocked<Partial<MemoryDistillerService>>;
  let vectorStoreMock: jest.Mocked<Partial<MemoryVectorStoreService>>;

  beforeEach(() => {
    coreProfileRepoMock = {
      findOne: jest.fn().mockResolvedValue({
        id: 'cp_1',
        userId: 'user_1',
        rawSummary: '用户偏好使用 TypeScript 和 Stitch 极简设计规范',
        preferences: {},
        facts: {},
        version: 1,
      } as unknown as AgentCoreProfile),
    };

    dailyMemoryRepoMock = {
      count: jest.fn().mockResolvedValue(2),
    };

    extractorServiceMock = {
      extractFromSession: jest.fn().mockResolvedValue(1),
    };

    distillerServiceMock = {
      distillCoreProfile: jest.fn().mockResolvedValue({} as AgentCoreProfile),
    };

    vectorStoreMock = {
      searchDailyMemories: jest.fn().mockResolvedValue({
        items: [
          {
            id: 'dm_1',
            userId: 'user_1',
            sessionId: null,
            dateKey: '2026-11-26',
            category: 'preference',
            content: '前端组件必须使用等宽字体展示元数据',
            isArchived: false,
            createdAt: new Date(),
            updatedAt: new Date(),
            score: 0.91,
          },
        ],
        total: 1,
        page: 1,
        limit: 3,
        totalPages: 1,
      }),
    };

    service = new MemoryContextService(
      coreProfileRepoMock as Repository<AgentCoreProfile>,
      dailyMemoryRepoMock as Repository<AgentDailyMemory>,
      extractorServiceMock as MemoryExtractorService,
      distillerServiceMock as MemoryDistillerService,
      vectorStoreMock as MemoryVectorStoreService,
    );
  });

  it('应该通过 pgvector+pg_trgm 召回长期核心画像与相关日常情境记忆', async () => {
    const result = await service.buildMemoryInjection('user_1', '前端样式规范');

    expect(vectorStoreMock.searchDailyMemories).toHaveBeenCalledWith(
      'user_1',
      '前端样式规范',
      { limit: 3, forAutoRecall: true },
    );
    expect(result.hasCoreProfile).toBe(true);
    expect(result.promptAddition).toContain('<user_core_profile>');
    expect(result.promptAddition).toContain(
      'TypeScript 和 Stitch 极简设计规范',
    );
    expect(result.promptAddition).toContain('<relevant_past_memory>');
    expect(result.recalledMemories).toHaveLength(1);
    expect(result.recalledMemories[0].content).toContain(
      '前端组件必须使用等宽字体展示元数据',
    );
    expect(result.recalledMemories[0].score).toBe(0.91);
  });

  it('当用户无核心画像且无相似情境记忆时应安全返回空结果', async () => {
    coreProfileRepoMock.findOne = jest.fn().mockResolvedValue(null);
    vectorStoreMock.searchDailyMemories = jest.fn().mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      limit: 3,
      totalPages: 0,
    });

    const result = await service.buildMemoryInjection('user_2', '任意查询');

    expect(result.hasCoreProfile).toBe(false);
    expect(result.promptAddition).toBe('');
    expect(result.recalledMemories).toHaveLength(0);
  });

  it('recordSessionActivity 在注入 BullMQ 队列时投递无冒号延迟任务并在活跃期防抖刷新延迟', async () => {
    const userUuid = '11111111-1111-4111-8111-111111111111';
    const sessionUuid = '22222222-2222-4222-8222-222222222222';
    const changeDelayMock = jest.fn().mockResolvedValue(undefined);
    const getJobMock = jest
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        getState: jest.fn().mockResolvedValue('delayed'),
        changeDelay: changeDelayMock,
        remove: jest.fn(),
      });
    const addJobMock = jest.fn().mockResolvedValue({ id: 'job-1' });

    const queueMock = {
      getJob: getJobMock,
      add: addJobMock,
    } as unknown as Queue<MemoryExtractJobData>;

    const queuedService = new MemoryContextService(
      coreProfileRepoMock as Repository<AgentCoreProfile>,
      dailyMemoryRepoMock as Repository<AgentDailyMemory>,
      extractorServiceMock as MemoryExtractorService,
      distillerServiceMock as MemoryDistillerService,
      vectorStoreMock as MemoryVectorStoreService,
      undefined,
      queueMock,
    );

    queuedService.recordSessionActivity(userUuid, sessionUuid, [
      { role: 'user', content: '第一轮提问' },
      { role: 'assistant', content: '第一轮回答' },
    ]);
    await new Promise((r) => setImmediate(r));

    const expectedJobId = buildMemoryExtractJobId(userUuid, sessionUuid);
    expect(expectedJobId).not.toContain(':');
    expect(addJobMock).toHaveBeenCalledWith(
      'extract-session',
      { userId: userUuid, sessionId: sessionUuid },
      expect.objectContaining({
        jobId: expectedJobId,
        delay: MEMORY_IDLE_DELAY_MS,
      }),
    );

    // 同一会话二次发言：直接 changeDelay 刷新 3 分钟空闲计时，不重复创建 Job
    queuedService.recordSessionActivity(userUuid, sessionUuid, [
      { role: 'user', content: '第二轮追问' },
      { role: 'assistant', content: '第二轮回答' },
    ]);
    await new Promise((r) => setImmediate(r));

    expect(changeDelayMock).toHaveBeenCalledWith(MEMORY_IDLE_DELAY_MS);
    expect(addJobMock).toHaveBeenCalledTimes(1);

    // 含冒号的外部渠道会话也能安全规避 BullMQ jobId 冒号限制
    expect(buildMemoryExtractJobId('u:1', 'feishu:oc_1:ou_2')).not.toContain(
      ':',
    );
  });

  it('MemoryExtractProcessor 按时间正序回查最近会话记录并按进程角色隔离 Worker', async () => {
    const userUuid = '11111111-1111-4111-8111-111111111111';
    const sessionUuid = '22222222-2222-4222-8222-222222222222';
    const chatRepoMock = {
      find: jest.fn().mockResolvedValue([
        {
          id: 'm2',
          userMessage: '第二句用户问题',
          aiMessage: '第二句AI回复',
          createdAt: new Date('2026-12-12T04:01:00Z'),
        },
        {
          id: 'm1',
          userMessage: '第一句用户问题',
          aiMessage: '第一句AI回复',
          createdAt: new Date('2026-12-12T04:00:00Z'),
        },
      ]),
    } as unknown as Repository<ChatMessage>;

    const processor = new MemoryExtractProcessor(chatRepoMock, service);
    const res = await processor.process({
      data: { userId: userUuid, sessionId: sessionUuid },
    } as Job<MemoryExtractJobData>);

    expect(res.extractedCount).toBe(1);
    expect(extractorServiceMock.extractFromSession).toHaveBeenCalledWith(
      userUuid,
      sessionUuid,
      [
        { role: 'user', content: '第一句用户问题' },
        { role: 'assistant', content: '第一句AI回复' },
        { role: 'user', content: '第二句用户问题' },
        { role: 'assistant', content: '第二句AI回复' },
      ],
    );

    expect(buildMemoryProviders('api')).not.toContain(MemoryExtractProcessor);
    expect(buildMemoryProviders('worker')).toContain(MemoryExtractProcessor);
    expect(buildMemoryProviders('all')).toContain(MemoryExtractProcessor);
  });

  it('buildCodeMemoryRecall 在无 query 温启动与语义检索下按编码作用域隔离返回', async () => {
    dailyMemoryRepoMock.find = jest.fn().mockResolvedValue([
      {
        id: 'dm-code-1',
        userId: 'user_1',
        sessionId: null,
        dateKey: '2026-12-17',
        category: 'fact',
        source: 'code',
        workspaceKey: 'ws_1234',
        content: '仓库统一使用 tokens.css 令牌',
        isArchived: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    const warmup = await service.buildCodeMemoryRecall({
      userId: 'user_1',
      workspaceKey: 'ws_1234',
      limit: 5,
    });
    expect(warmup.hasCoreProfile).toBe(true);
    expect(warmup.promptAddition).toContain('<coding_workspace_memory>');
    expect(warmup.recalledMemories[0]?.workspaceKey).toBe('ws_1234');

    await service.buildCodeMemoryRecall({
      userId: 'user_1',
      query: '主题色令牌',
      workspaceKey: 'ws_1234',
      limit: 4,
    });
    expect(vectorStoreMock.searchDailyMemories).toHaveBeenCalledWith(
      'user_1',
      '主题色令牌',
      {
        source: 'code',
        workspaceKey: 'ws_1234',
        limit: 4,
        forAutoRecall: true,
      },
    );
  });

  it('recordCodeSessionActivity 与 MemoryExtractProcessor 支持编码端脱敏消息异步提取', async () => {
    const addJobMock = jest.fn().mockResolvedValue({ id: 'job-code-1' });
    const queueMock = {
      getJob: jest.fn().mockResolvedValue(null),
      add: addJobMock,
    } as unknown as Queue<MemoryExtractJobData>;

    const queuedService = new MemoryContextService(
      coreProfileRepoMock as Repository<AgentCoreProfile>,
      dailyMemoryRepoMock as Repository<AgentDailyMemory>,
      extractorServiceMock as MemoryExtractorService,
      distillerServiceMock as MemoryDistillerService,
      vectorStoreMock as MemoryVectorStoreService,
      undefined,
      queueMock,
    );

    const queuedRes = queuedService.recordCodeSessionActivity({
      userId: 'user_1',
      sessionId: 'ses_abc',
      workspaceKey: 'ws_1234',
      messages: [
        { role: 'user', content: '确认认证边界' },
        { role: 'assistant', content: '采用 JWT 鉴权' },
      ],
    });
    await new Promise((r) => setImmediate(r));

    expect(queuedRes.queued).toBe(true);
    expect(addJobMock).toHaveBeenCalledWith(
      'extract-session',
      expect.objectContaining({
        userId: 'user_1',
        sessionId: 'ses_abc',
        source: 'code',
        workspaceKey: 'ws_1234',
      }),
      expect.any(Object),
    );

    const chatFindMock = jest.fn();
    const chatRepoMock = {
      find: chatFindMock,
    } as unknown as Repository<ChatMessage>;
    const processor = new MemoryExtractProcessor(chatRepoMock, queuedService);
    const procRes = await processor.process({
      data: {
        userId: 'user_1',
        sessionId: 'ses_abc',
        source: 'code',
        workspaceKey: 'ws_1234',
        fallbackMessages: [
          { role: 'user', content: '确认认证边界' },
          { role: 'assistant', content: '采用 JWT 鉴权' },
        ],
      },
    } as Job<MemoryExtractJobData>);

    expect(procRes.extractedCount).toBe(1);
    expect(chatFindMock).not.toHaveBeenCalled();
    expect(extractorServiceMock.extractFromSession).toHaveBeenCalledWith(
      'user_1',
      'ses_abc',
      expect.any(Array),
      { source: 'code', workspaceKey: 'ws_1234' },
    );
  });
});
