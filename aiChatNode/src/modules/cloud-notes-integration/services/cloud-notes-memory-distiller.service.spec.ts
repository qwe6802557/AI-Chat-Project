import { CloudNotesMemoryDistillerService } from './cloud-notes-memory-distiller.service';
import type { CloudNotesIntegrationService } from '../cloud-notes-integration.service';
import type { MemoryLlmService } from '../../memory/services/memory-llm.service';

describe('CloudNotesMemoryDistillerService', () => {
  const userId = 'u-distill-1';

  const createDeps = () => {
    const bindingRepo = {
      find: jest.fn(),
      findOne: jest.fn(),
      update: jest.fn().mockResolvedValue(undefined),
    };
    const dailyMemoryRepo = {
      find: jest.fn(),
    };
    const coreProfileRepo = {
      findOne: jest.fn(),
    };
    const chatMessageRepo = {
      find: jest.fn(),
    };
    const upsertNoteForUser = jest.fn();
    const cloudNotesService = {
      upsertNoteForUser,
    } as unknown as CloudNotesIntegrationService;
    const completeJson = jest.fn();
    const memoryLlmService = {
      completeJson,
    } as unknown as MemoryLlmService;

    const service = new CloudNotesMemoryDistillerService(
      bindingRepo as never,
      dailyMemoryRepo as never,
      coreProfileRepo as never,
      chatMessageRepo as never,
      cloudNotesService,
      memoryLlmService,
    );

    return {
      service,
      bindingRepo,
      dailyMemoryRepo,
      coreProfileRepo,
      chatMessageRepo,
      upsertNoteForUser,
      completeJson,
    };
  };

  it('无近期记忆与高价值对话时跳过蒸馏而不创建空白笔记', async () => {
    const deps = createDeps();
    deps.bindingRepo.findOne.mockResolvedValue({
      id: 'b-1',
      userId,
      isEnabled: true,
      distillFolderName: 'AI 记忆周报',
    });
    deps.dailyMemoryRepo.find.mockResolvedValue([]);
    deps.coreProfileRepo.findOne.mockResolvedValue(null);
    deps.chatMessageRepo.find.mockResolvedValue([
      {
        id: 'm-1',
        userMessage: '你好',
        aiMessage: '你好！',
        createdAt: new Date(),
      },
    ]);

    const res = await deps.service.distillUserMemoryToCloudNotes(userId, {
      days: 7,
      dryRun: false,
    });

    expect(res.skipped).toBe(true);
    expect(deps.upsertNoteForUser).not.toHaveBeenCalled();
  });

  it('LLM 成功蒸馏时以幂等 weekKey 覆盖写入云笔记并更新 lastDistilledAt', async () => {
    const deps = createDeps();
    deps.bindingRepo.findOne.mockResolvedValue({
      id: 'b-1',
      userId,
      isEnabled: true,
      defaultNotebookId: 'nb-default',
      distillNotebookId: 'nb-weekly',
      distillFolderName: 'AI 记忆周报',
    });
    deps.dailyMemoryRepo.find.mockResolvedValue([
      {
        id: 'dm-1',
        dateKey: '2026-12-25',
        category: 'decision',
        source: 'code',
        content: '阶段二将 Cloud-Notes 封装为第一方 Streamable HTTP MCP Server',
      },
    ]);
    deps.coreProfileRepo.findOne.mockResolvedValue({
      rawSummary: '资深全栈工程师，偏好组件化分离与严谨实测',
    });
    deps.chatMessageRepo.find.mockResolvedValue([
      {
        id: 'm-2',
        userMessage:
          '如何设计高并发 Node.js 与 PostgreSQL 连接池参数与索引优化？',
        aiMessage:
          '核心建议包括：1) 根据 CPU 核心数设置合理连接池上限；2) 建立覆盖索引减少回表；3) 使用读写分离与短事务。',
        createdAt: new Date(),
      },
    ]);
    deps.completeJson.mockResolvedValue({
      title: 'AI 记忆周报 · 2026-W52',
      markdown:
        '## 本周核心进展与关键决策\n- 完成 Cloud-Notes MCP Server 方案设计与 [[PAT 鉴权体系]] 落地\n\n## 待办事项与后续跟进\n- [ ] 上线阶段二全链路',
    });
    deps.upsertNoteForUser.mockResolvedValue({
      action: 'created',
      note: { id: 'note-weekly-1', title: 'AI 记忆周报 · 2026-W52' },
      notebook: { id: 'nb-weekly', name: '知识沉淀' },
      folder: { id: 'folder-1', name: 'AI 记忆周报' },
    });

    const res = await deps.service.distillUserMemoryToCloudNotes(userId, {
      days: 7,
      dryRun: false,
    });

    expect(res.skipped).toBeUndefined();
    expect(res.preview).toBe(false);
    expect(res.noteId).toBe('note-weekly-1');
    expect(deps.upsertNoteForUser).toHaveBeenCalledWith(
      userId,
      expect.objectContaining({
        notebookId: 'nb-weekly',
        folder: 'AI 记忆周报',
        mode: 'overwrite',
      }),
    );
    expect(deps.bindingRepo.update).toHaveBeenCalledWith(
      { id: 'b-1' },
      expect.objectContaining({
        lastDistilledNoteId: 'note-weekly-1',
        lastDistilledTitle: 'AI 记忆周报 · 2026-W52',
      }),
    );
  });

  it('dryRun 模式且 LLM 异常时回退确定性模板预览，且不调用云笔记写入接口', async () => {
    const deps = createDeps();
    deps.bindingRepo.findOne.mockResolvedValue(null);
    deps.dailyMemoryRepo.find.mockResolvedValue([
      {
        id: 'dm-2',
        dateKey: '2026-12-25',
        category: 'todo',
        source: 'chat',
        content: '完成阶段二 Chrome DevTools 生产验收',
      },
    ]);
    deps.coreProfileRepo.findOne.mockResolvedValue(null);
    deps.chatMessageRepo.find.mockResolvedValue([]);
    deps.completeJson.mockRejectedValue(new Error('model busy'));

    const res = await deps.service.distillUserMemoryToCloudNotes(userId, {
      days: 7,
      dryRun: true,
    });

    expect(res.preview).toBe(true);
    expect(res.markdown).toContain('## 待办事项与后续跟进');
    expect(res.markdown).toContain('完成阶段二 Chrome DevTools 生产验收');
    expect(deps.upsertNoteForUser).not.toHaveBeenCalled();
  });

  it('传入已确认预览 markdown 时直写落库而不重复调用 LLM', async () => {
    const deps = createDeps();
    deps.bindingRepo.findOne.mockResolvedValue({
      id: 'b-1',
      userId,
      isEnabled: true,
      distillFolderName: 'AI 记忆周报',
    });
    deps.dailyMemoryRepo.find.mockResolvedValue([]);
    deps.coreProfileRepo.findOne.mockResolvedValue(null);
    deps.chatMessageRepo.find.mockResolvedValue([]);
    deps.upsertNoteForUser.mockResolvedValue({
      action: 'overwritten',
      note: { id: 'note-weekly-1', title: '确认后的周报标题' },
      folder: { id: 'folder-1', name: 'AI 记忆周报' },
    });

    const res = await deps.service.distillUserMemoryToCloudNotes(userId, {
      days: 7,
      dryRun: false,
      title: '确认后的周报标题',
      markdown: '## 确认正文\n- 已校对完成',
    });

    expect(deps.completeJson).not.toHaveBeenCalled();
    expect(res.action).toBe('overwritten');
    expect(res.noteId).toBe('note-weekly-1');
    expect(deps.upsertNoteForUser).toHaveBeenCalledWith(
      userId,
      expect.objectContaining({
        title: '确认后的周报标题',
        content: '## 确认正文\n- 已校对完成',
        mode: 'overwrite',
      }),
    );
  });

  it('listDueAutoDistillUsers 过滤 6 天内已蒸馏过的用户', async () => {
    const deps = createDeps();
    const now = new Date('2026-12-25T14:00:00Z');
    deps.bindingRepo.find.mockResolvedValue([
      { userId: 'u-due-never', lastDistilledAt: null },
      {
        userId: 'u-due-old',
        lastDistilledAt: new Date('2026-12-18T00:00:00Z'),
      },
      { userId: 'u-recent', lastDistilledAt: new Date('2026-12-24T00:00:00Z') },
    ]);

    const due = await deps.service.listDueAutoDistillUsers(now);
    expect(due).toEqual(['u-due-never', 'u-due-old']);
  });
});
