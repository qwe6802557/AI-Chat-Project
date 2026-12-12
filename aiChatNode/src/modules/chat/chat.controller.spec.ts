import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { lastValueFrom, of } from 'rxjs';
import type { Response } from 'express';
import { ResponseDto } from '../../common/dto/response.dto';
import { TransformInterceptor } from '../../common/interceptors/transform.interceptor';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { ActiveStreamRegistry } from './services/active-stream.registry';
import { ChatStreamRunManagerService } from './services/chat-stream-run-manager.service';
import type { CreateChatDto } from './dto';

async function* createStreamChunks() {
  await Promise.resolve();
  yield {
    type: 'reasoning_start',
    reasoning: {
      mode: 'raw',
      source: 'extracted_tag',
      title: 'Think',
    },
    finish_reason: null,
  };
  await Promise.resolve();
  yield {
    type: 'reasoning_delta',
    delta: { content: '内部推理' },
    finish_reason: null,
  };
  await Promise.resolve();
  yield {
    type: 'reasoning_done',
    finish_reason: null,
  };
  await Promise.resolve();
  yield {
    type: 'answer_delta',
    delta: { content: 'Hi' },
    finish_reason: null,
  };
  await Promise.resolve();
  yield {
    delta: { content: '' },
    finish_reason: 'stop',
  };
  await Promise.resolve();
  yield {
    delta: { content: '' },
    finish_reason: null,
    usage: {
      promptTokens: 10,
      completionTokens: 5,
      totalTokens: 15,
      estimatedInputCost: 0.01,
      estimatedOutputCost: 0.02,
      estimatedTotalCost: 0.03,
    },
  };
}

describe('ChatController', () => {
  let controller: ChatController;
  const chatService = {
    create: jest.fn(),
    createStream: jest.fn(),
    saveStreamMessage: jest.fn(),
    releaseReservedChatChargeSafely: jest.fn(),
  };

  let activeStreamRegistry: ActiveStreamRegistry;
  let runManager: ChatStreamRunManagerService;

  beforeEach(async () => {
    jest.clearAllMocks();
    activeStreamRegistry = new ActiveStreamRegistry();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ChatController],
      providers: [
        {
          provide: ChatService,
          useValue: chatService,
        },
        {
          provide: ActiveStreamRegistry,
          useValue: activeStreamRegistry,
        },
        ChatStreamRunManagerService,
      ],
    }).compile();

    controller = module.get(ChatController);
    runManager = module.get(ChatStreamRunManagerService);
  });

  afterEach(async () => {
    await runManager.onModuleDestroy();
  });

  it('rejects create when current user is missing', async () => {
    await expect(
      controller.create({ message: 'hello' }, undefined),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects create when dto userId does not match current user', async () => {
    await expect(
      controller.create(
        { userId: 'other-user', message: 'hello' },
        'current-user',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('injects current user id before delegating create', async () => {
    chatService.create.mockResolvedValue({ id: 'msg-1' });

    const dto: CreateChatDto = { message: 'hello' };
    await controller.create(dto, 'current-user');

    expect(chatService.create).toHaveBeenCalledWith({
      message: 'hello',
      userId: 'current-user',
    });
  });

  it('rejects createStream when dto userId does not match current user', async () => {
    await expect(
      controller.createStream(
        { userId: 'other-user', message: 'hello' },
        { on: jest.fn() } as unknown as Response,
        'current-user',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('persists stream usage after the final usage chunk arrives', async () => {
    const res = {
      on: jest.fn(),
      setHeader: jest.fn(),
      write: jest.fn(),
      end: jest.fn(),
      status: jest.fn().mockReturnThis(),
      writableEnded: false,
    } as unknown as Response;

    chatService.createStream.mockResolvedValue({
      sessionId: 'session-1',
      userId: 'current-user',
      userMessage: 'hello',
      modelId: 'GLM-5',
      clientRequestId: 'request-1',
      attachmentIds: ['file-1'],
      stream: createStreamChunks(),
    });
    chatService.saveStreamMessage.mockResolvedValue({
      savedMessage: { id: 'msg-1' },
      charge: {
        id: 'charge-1',
        clientRequestId: 'request-1',
        modelId: 'GLM-5',
        billingMode: 'flat_per_request',
        credits: 100,
        status: 'captured',
      },
      creditsSnapshot: {
        total: 2000,
        consumed: 100,
        remaining: 1900,
        reserved: 0,
      },
    });

    await controller.createStream({ message: 'hello' }, res, 'current-user');

    expect(chatService.saveStreamMessage).toHaveBeenCalledWith(
      'current-user',
      'session-1',
      'request-1',
      'hello',
      'Hi',
      {
        mode: 'raw',
        source: 'extracted_tag',
        title: 'Think',
        content: '内部推理',
      },
      'GLM-5',
      {
        promptTokens: 10,
        completionTokens: 5,
        totalTokens: 15,
        estimatedInputCost: 0.01,
        estimatedOutputCost: 0.02,
        estimatedTotalCost: 0.03,
      },
      ['file-1'],
      expect.any(Number),
      null,
      null,
    );
  });

  it('流式失败且 headersSent=false 时先设置状态码再写入中文错误事件', async () => {
    const callOrder: string[] = [];
    const res = {
      on: jest.fn(),
      setHeader: jest.fn(),
      status: jest.fn().mockImplementation(() => {
        callOrder.push('status');
        return res;
      }),
      write: jest.fn().mockImplementation(() => {
        callOrder.push('write');
        return true;
      }),
      end: jest.fn().mockImplementation(() => {
        callOrder.push('end');
      }),
      headersSent: false,
      writableEnded: false,
    } as unknown as Response;

    chatService.createStream.mockRejectedValue(
      Object.assign(
        new Error(
          '403 no valid authorization: the account lacks an active order, has insufficient quota',
        ),
        { status: 403 },
      ),
    );

    await controller.createStream({ message: 'hello' }, res, 'current-user');

    expect(callOrder).toEqual(['status', 'write', 'end']);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.write).toHaveBeenCalledWith(
      expect.stringContaining('模型服务授权失败（403）'),
    );
  });

  it('流式失败且 headersSent=true 时不重复设置 status 并正常写入中文错误帧', async () => {
    const res = {
      on: jest.fn(),
      setHeader: jest.fn(),
      status: jest.fn().mockReturnThis(),
      write: jest.fn(),
      end: jest.fn(),
      headersSent: true,
      writableEnded: false,
    } as unknown as Response;

    chatService.createStream.mockRejectedValue(
      new Error('403 insufficient quota'),
    );

    await controller.createStream({ message: 'hello' }, res, 'current-user');

    expect(res.status).not.toHaveBeenCalled();
    expect(res.write).toHaveBeenCalledWith(
      expect.stringContaining('模型服务授权失败（403）'),
    );
    expect(res.end).toHaveBeenCalled();
  });

  it('流式结束但未返回任何正文时应释放预占积分、拒绝落库并返回中文诊断错误帧', async () => {
    async function* createEmptyAnswerChunks() {
      await Promise.resolve();
      yield {
        type: 'reasoning_start',
        reasoning: { mode: 'raw', source: 'provider_block' },
      };
      yield {
        type: 'reasoning_delta',
        delta: { content: '仅输出思考链' },
      };
      yield {
        delta: { content: '' },
        finish_reason: 'length',
      };
    }

    const res = {
      on: jest.fn(),
      setHeader: jest.fn(),
      status: jest.fn().mockReturnThis(),
      write: jest.fn(),
      end: jest.fn(),
      headersSent: true,
      writableEnded: false,
    } as unknown as Response;

    chatService.createStream.mockResolvedValue({
      sessionId: 'session-empty',
      userId: 'current-user',
      userMessage: '测试空正文',
      modelId: 'qwen/qwen4-max',
      clientRequestId: 'request-empty',
      attachmentIds: [],
      toolExecutions: [],
      stream: createEmptyAnswerChunks(),
    });

    await controller.createStream({ message: '测试空正文' }, res, 'current-user');

    expect(chatService.saveStreamMessage).not.toHaveBeenCalled();
    expect(chatService.releaseReservedChatChargeSafely).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'current-user',
        clientRequestId: 'request-empty',
        sessionId: 'session-empty',
        failureReason: expect.stringContaining('思考过程已耗尽输出长度上限'),
      }),
    );
    expect(res.write).toHaveBeenCalledWith(
      expect.stringContaining('模型思考过程已耗尽输出长度上限'),
    );
    expect(res.end).toHaveBeenCalled();
  });

  it('GET /runs/active、GET /sessions/:id/stream(不存在回退) 与 POST /sessions/:id/cancel 接口正常响应且不被 TransformInterceptor 二次包装', async () => {
    const interceptor = new TransformInterceptor();
    const mockCtx = {
      switchToHttp: () => ({
        getRequest: () => ({ url: '/chat/runs/active' }),
      }),
    } as unknown as ExecutionContext;

    const activeRes = await controller.getActiveRuns('current-user');
    expect(activeRes).toBeInstanceOf(ResponseDto);
    const interceptedActive = (await lastValueFrom(
      interceptor.intercept(mockCtx, { handle: () => of(activeRes) }),
    )) as ResponseDto<unknown>;
    expect(interceptedActive.code).toBe(0);
    expect(Array.isArray(interceptedActive.data)).toBe(true);
    expect(interceptedActive.data).toEqual([]);

    const writeMock = jest.fn();
    const endMock = jest.fn();
    const res = {
      on: jest.fn(),
      off: jest.fn(),
      setHeader: jest.fn(),
      write: writeMock,
      end: endMock,
      writableEnded: false,
    } as unknown as Response;

    await controller.subscribeSessionStream(
      'non-existent',
      res,
      undefined,
      'current-user',
    );
    expect(writeMock).toHaveBeenCalledWith(
      expect.stringContaining('run_not_found'),
    );
    expect(endMock).toHaveBeenCalled();

    const cancelRes = await controller.cancelSessionStream(
      'non-existent',
      'current-user',
    );
    expect(cancelRes).toBeInstanceOf(ResponseDto);
    const interceptedCancel = (await lastValueFrom(
      interceptor.intercept(mockCtx, { handle: () => of(cancelRes) }),
    )) as ResponseDto<unknown>;
    expect(interceptedCancel.code).toBe(0);
    expect(interceptedCancel.data).toEqual({
      sessionId: 'non-existent',
      cancelled: false,
    });
  });
});
