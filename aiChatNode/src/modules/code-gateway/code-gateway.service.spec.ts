import { BadRequestException, ValidationPipe } from '@nestjs/common';
import {
  CodeGatewayService,
  type CodeGatewayStreamPayload,
} from './code-gateway.service';
import { CreateCodeCompletionDto } from './dto/code-completion.dto';
import type { CompletionChunk } from '../chat/types/completion.types';
import { ChatCreditChargeStatus } from '../credits/types/credits.types';

async function* createAsyncChunks(
  chunks: CompletionChunk[],
): AsyncIterable<CompletionChunk> {
  for (const chunk of chunks) {
    yield chunk;
  }
}

describe('CodeGatewayService', () => {
  const activeModel = {
    id: 'model-uuid-1',
    modelId: 'anthropic/claude-haiku-5.5',
    modelName: 'Claude Haiku 5.5',
    category: 'chat' as const,
    isActive: true,
    maxOutput: 64000,
    billingMode: 'token_usage_with_reserve',
    creditCost: 10,
    inputPrice: 0.1,
    outputPrice: 0.45,
    plazaMeta: {
      pricingRule: {
        minCredits: 10,
        cachedInputRatio: 0.1,
      },
    },
    provider: { isActive: true, name: 'qiniu' },
  };

  const createMocks = () => {
    const aiModelService = {
      findByModelIdOrNull: jest.fn(),
    };
    const aiClientService = {
      createStreamChatCompletion: jest.fn(),
    };
    const creditsService = {
      reserveChatCharge: jest.fn().mockResolvedValue({
        charge: {
          id: 'charge-1',
          clientRequestId: 'cg_req_1',
          modelId: activeModel.modelId,
          billingMode: activeModel.billingMode,
          credits: 10,
          status: ChatCreditChargeStatus.RESERVED,
        },
        creditsSnapshot: { total: 100, consumed: 0, remaining: 90, reserved: 10 },
      }),
      captureChatCharge: jest.fn().mockResolvedValue({
        charge: {
          id: 'charge-1',
          clientRequestId: 'cg_req_1',
          modelId: activeModel.modelId,
          billingMode: activeModel.billingMode,
          credits: 10,
          status: ChatCreditChargeStatus.CAPTURED,
        },
        creditsSnapshot: { total: 100, consumed: 10, remaining: 90, reserved: 0 },
      }),
      releaseChatCharge: jest.fn().mockResolvedValue({
        charge: {
          id: 'charge-1',
          clientRequestId: 'cg_req_1',
          modelId: activeModel.modelId,
          billingMode: activeModel.billingMode,
          credits: 10,
          status: ChatCreditChargeStatus.RELEASED,
        },
        creditsSnapshot: { total: 100, consumed: 0, remaining: 100, reserved: 0 },
      }),
    };

    const service = new CodeGatewayService(
      aiModelService as any,
      aiClientService as any,
      creditsService as any,
    );

    return { service, aiModelService, aiClientService, creditsService };
  };

  it('应该透传思维链、工具调用分片与正文并按实际用量实扣积分', async () => {
    const { service, aiModelService, aiClientService, creditsService } =
      createMocks();
    aiModelService.findByModelIdOrNull.mockResolvedValue(activeModel);
    aiClientService.createStreamChatCompletion.mockResolvedValue(
      createAsyncChunks([
        { type: 'reasoning_start', reasoning: { mode: 'raw', source: 'provider_block' } },
        { type: 'reasoning_delta', delta: { content: '先定位目标文件' } },
        { type: 'reasoning_done', reasoning: { mode: 'raw', source: 'provider_block', content: '先定位目标文件' } },
        {
          type: 'answer_delta',
          delta: {
            content: '',
            tool_calls: [
              {
                index: 0,
                id: 'call_1',
                type: 'function',
                function: { name: 'read_file', arguments: '{"path":"src/main.ts"}' },
              },
            ],
          },
          finish_reason: 'tool_calls',
        },
        {
          type: 'done',
          delta: {},
          usage: { promptTokens: 1200, completionTokens: 200, totalTokens: 1400 },
          finish_reason: 'tool_calls',
        },
      ]),
    );

    const events: CodeGatewayStreamPayload[] = [];
    await service.streamCompletion({
      userId: 'user-1',
      dto: {
        model: activeModel.modelId,
        clientRequestId: 'cg_req_1',
        messages: [{ role: 'user', content: '检查入口文件' }],
        tools: [{ type: 'function', function: { name: 'read_file' } }],
      },
      abortSignal: new AbortController().signal,
      onEvent: (evt) => events.push(evt),
    });

    expect(events.map((e) => e.type)).toEqual([
      'reasoning_start',
      'reasoning_delta',
      'reasoning_done',
      'tool_call_delta',
      'done',
    ]);
    expect(creditsService.reserveChatCharge).toHaveBeenCalledTimes(1);
    expect(creditsService.captureChatCharge).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        clientRequestId: 'cg_req_1',
        totalCredits: 10,
      }),
    );
    expect(creditsService.releaseChatCharge).not.toHaveBeenCalled();
  });

  it('上游未返回 usage 时应按输出字符保守估算并正常结算', async () => {
    const { service, aiModelService, aiClientService, creditsService } =
      createMocks();
    aiModelService.findByModelIdOrNull.mockResolvedValue(activeModel);
    aiClientService.createStreamChatCompletion.mockResolvedValue(
      createAsyncChunks([
        { type: 'answer_delta', delta: { content: '已修复空指针问题。' } },
      ]),
    );

    const events: CodeGatewayStreamPayload[] = [];
    await service.streamCompletion({
      userId: 'user-1',
      dto: {
        model: activeModel.modelId,
        clientRequestId: 'cg_req_2',
        messages: [{ role: 'user', content: '修 bug' }],
      },
      abortSignal: new AbortController().signal,
      onEvent: (evt) => events.push(evt),
    });

    const doneEvt = events.find((e) => e.type === 'done');
    expect(doneEvt?.usage?.promptTokens).toBeGreaterThan(0);
    expect(doneEvt?.usage?.completionTokens).toBeGreaterThan(0);
    expect(creditsService.captureChatCharge).toHaveBeenCalledTimes(1);
  });

  it('客户端中止或上游异常时应全额释放预占积分', async () => {
    const { service, aiModelService, aiClientService, creditsService } =
      createMocks();
    aiModelService.findByModelIdOrNull.mockResolvedValue(activeModel);
    aiClientService.createStreamChatCompletion.mockRejectedValue(
      new Error('upstream 502'),
    );

    const events: CodeGatewayStreamPayload[] = [];
    await service.streamCompletion({
      userId: 'user-1',
      dto: {
        model: activeModel.modelId,
        clientRequestId: 'cg_req_3',
        messages: [{ role: 'user', content: 'test' }],
      },
      abortSignal: new AbortController().signal,
      onEvent: (evt) => events.push(evt),
    });

    expect(creditsService.releaseChatCharge).toHaveBeenCalledTimes(1);
    expect(creditsService.captureChatCharge).not.toHaveBeenCalled();
    expect(events[0]?.type).toBe('error');
  });

  it('未启用或非对话模型应在预占前直接拒绝', async () => {
    const { service, aiModelService, creditsService } = createMocks();
    aiModelService.findByModelIdOrNull.mockResolvedValue({
      ...activeModel,
      isActive: false,
    });

    await expect(
      service.streamCompletion({
        userId: 'user-1',
        dto: {
          model: 'disabled/model',
          clientRequestId: 'cg_req_4',
          messages: [{ role: 'user', content: 'hi' }],
        },
        abortSignal: new AbortController().signal,
        onEvent: () => undefined,
      }),
    ).rejects.toThrow(BadRequestException);

    expect(creditsService.reserveChatCharge).not.toHaveBeenCalled();
  });

  it('在全局 ValidationPipe 开启 enableImplicitConversion 时应原样保留 tools 与 tool_calls 一维数组', async () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: false,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    });

    const rawBody = {
      model: 'z-ai/glm-5.4',
      clientRequestId: 'cg_pipe_regression_1',
      messages: [
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: 'call_1',
              type: 'function',
              function: { name: 'read_file', arguments: '{"path":"package.json"}' },
            },
          ],
        },
      ],
      tools: [
        {
          type: 'function',
          function: {
            name: 'read_file',
            description: 'Read local file',
            parameters: {
              type: 'object',
              properties: { path: { type: 'string' } },
              required: ['path'],
            },
          },
        },
      ],
      toolChoice: 'auto',
      unknownField: 'should_be_stripped',
    };

    const transformed = (await pipe.transform(rawBody, {
      type: 'body',
      metatype: CreateCodeCompletionDto,
    })) as CreateCodeCompletionDto & { unknownField?: string };

    expect(transformed.unknownField).toBeUndefined();
    expect(Array.isArray(transformed.tools)).toBe(true);
    expect(Array.isArray(transformed.tools?.[0])).toBe(false);
    expect((transformed.tools?.[0] as { type?: string })?.type).toBe('function');
    expect(Array.isArray(transformed.messages[0]?.tool_calls)).toBe(true);
    expect(Array.isArray(transformed.messages[0]?.tool_calls?.[0])).toBe(false);
    expect(transformed.messages[0]?.content).toBeNull();
    expect(transformed.toolChoice).toBe('auto');
  });
});
