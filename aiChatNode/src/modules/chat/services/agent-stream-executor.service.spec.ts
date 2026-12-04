import { AgentStreamExecutorService } from './agent-stream-executor.service';
import { ActiveStreamRegistry } from './active-stream.registry';
import type { AIClientService } from './ai-client.service';
import type { ToolRegistryService } from '../../tools/tools.registry.service';
import type { ApprovalManagerService } from './approval-manager.service';
import type { CompletionChunk } from '../types/completion.types';

describe('AgentStreamExecutorService', () => {
  let service: AgentStreamExecutorService;
  let aiClientServiceMock: jest.Mocked<Partial<AIClientService>>;
  let toolRegistryServiceMock: jest.Mocked<Partial<ToolRegistryService>>;
  let approvalManagerServiceMock: jest.Mocked<Partial<ApprovalManagerService>>;
  let activeStreamRegistry: ActiveStreamRegistry;

  beforeEach(() => {
    activeStreamRegistry = new ActiveStreamRegistry();

    aiClientServiceMock = {
      createStreamChatCompletion: jest.fn(),
    };

    toolRegistryServiceMock = {
      getPlugin: jest.fn().mockReturnValue({
        metadata: { title: '测试工具', icon: 'tool' },
      }),
      executeTool: jest.fn().mockResolvedValue({
        id: 'call_1',
        name: 'test_tool',
        result: { status: 'success', output: '执行结果内容', durationMs: 120 },
      }),
      evaluateToolRisk: jest.fn().mockReturnValue({
        level: 'low',
        requiresApproval: false,
      }),
    };

    approvalManagerServiceMock = {
      createPendingApproval: jest.fn(),
      waitForDecision: jest.fn(),
    };

    service = new AgentStreamExecutorService(
      aiClientServiceMock as AIClientService,
      toolRegistryServiceMock as ToolRegistryService,
      approvalManagerServiceMock as ApprovalManagerService,
      activeStreamRegistry,
    );
  });

  it('应该正常产出流式文本并在退出时清理注册表', async () => {
    async function* mockStream(): AsyncIterable<CompletionChunk> {
      yield { delta: { content: '你好' } };
      yield { delta: { content: '世界' }, finish_reason: 'stop', usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 } };
    }

    (aiClientServiceMock.createStreamChatCompletion as jest.Mock).mockResolvedValueOnce(mockStream());

    const chunks: CompletionChunk[] = [];
    const stream = service.executeStream({
      modelId: 'test-model',
      initialMessages: [{ role: 'user', content: '测试' }],
      context: { userId: 'u1', sessionId: 'sess-1', userMessage: '测试' },
      toolExecutionRecords: [],
    });

    for await (const chunk of stream) {
      chunks.push(chunk);
    }

    const text = chunks.map((c) => c.delta?.content || '').join('');
    expect(text).toBe('你好世界');
    // 验证无论执行结束与否，finally 中均已自动注销
    expect(activeStreamRegistry.has('sess-1')).toBe(false);
  });

  it('应该在 Checkpoint 处捕获并注入即时干预 (Steer) 并产出 steer_applied 事件', async () => {
    // 第一次 LLM 返回工具调用，并在工具执行前模拟外部用户推入 steer 指令
    async function* mockRound1(): AsyncIterable<CompletionChunk> {
      yield {
        delta: {
          tool_calls: [
            {
              index: 0,
              id: 'call_99',
              function: { name: 'search', arguments: '{"q":"weather"}' },
            },
          ],
        },
      };
    }

    async function* mockRound2(): AsyncIterable<CompletionChunk> {
      yield { delta: { content: '收到东京干预，已切换为东京天气。' }, finish_reason: 'stop' };
    }

    (aiClientServiceMock.createStreamChatCompletion as jest.Mock)
      .mockResolvedValueOnce(mockRound1())
      .mockResolvedValueOnce(mockRound2());

    // 监听工具调用时由外部推入 steer
    (toolRegistryServiceMock.executeTool as jest.Mock).mockImplementationOnce(async () => {
      activeStreamRegistry.steer('sess-steer-1', '不要查北京天气，重点查东京天气');
      return {
        id: 'call_99',
        name: 'search',
        result: { status: 'success', output: '北京晴朗', durationMs: 50 },
      };
    });

    const chunks: CompletionChunk[] = [];
    const stream = service.executeStream({
      modelId: 'test-model',
      initialMessages: [{ role: 'user', content: '查天气' }],
      context: { userId: 'u1', sessionId: 'sess-steer-1', userMessage: '查天气' },
      toolExecutionRecords: [],
    });

    for await (const chunk of stream) {
      chunks.push(chunk);
    }

    // 验证事件流中产出了 steer_applied 事件
    const steerChunk = chunks.find((c) => c.type === 'steer_applied');
    expect(steerChunk).toBeDefined();
    expect(steerChunk?.steer?.message).toBe('不要查北京天气，重点查东京天气');

    // 验证第二轮 createStreamChatCompletion 调用时，入参 messages 包含了干预文本
    const secondCallMessages = (aiClientServiceMock.createStreamChatCompletion as jest.Mock).mock.calls[1][1];
    const steerMessage = secondCallMessages.find((m: any) =>
      typeof m.content === 'string' && m.content.includes('不要查北京天气，重点查东京天气'),
    );
    expect(steerMessage).toBeDefined();
  });

  it('在包含工具历史且到达终轮收口时应保留 tools 定义并传入 toolChoice=none', async () => {
    const tools = [
      {
        type: 'function' as const,
        function: {
          name: 'code_interpreter',
          description: 'run code',
          parameters: { type: 'object', properties: {} },
        },
      },
    ];

    async function* mockRound1(): AsyncIterable<CompletionChunk> {
      yield {
        delta: {
          tool_calls: [
            {
              index: 0,
              id: 'call_ci_1',
              function: { name: 'code_interpreter', arguments: '{"language":"javascript","code":"console.log(1)"}' },
            },
          ],
        },
      };
    }

    async function* mockRound2(): AsyncIterable<CompletionChunk> {
      yield { delta: { content: '最终总结' }, finish_reason: 'stop' };
    }

    (aiClientServiceMock.createStreamChatCompletion as jest.Mock)
      .mockResolvedValueOnce(mockRound1())
      .mockResolvedValueOnce(mockRound2());

    const chunks: CompletionChunk[] = [];
    for await (const chunk of service.executeStream({
      modelId: 'qwen/qwen4-max',
      initialMessages: [{ role: 'user', content: '测试' }],
      tools,
      maxLoops: 1,
      context: { userId: 'u1', sessionId: 'sess-maxloop', userMessage: '测试' },
      toolExecutionRecords: [],
    })) {
      chunks.push(chunk);
    }

    const secondCallOptions = (aiClientServiceMock.createStreamChatCompletion as jest.Mock).mock.calls[1][2];
    expect(secondCallOptions.tools).toEqual(tools);
    expect(secondCallOptions.toolChoice).toBe('none');
    expect(chunks.map((c) => c.delta?.content || '').join('')).toBe('最终总结');
  });

  it('高危审批等待耗时不应计入 ReAct 执行超时预算', async () => {
    const tools = [
      {
        type: 'function' as const,
        function: {
          name: 'code_interpreter',
          description: 'run code',
          parameters: { type: 'object', properties: {} },
        },
      },
    ];

    (toolRegistryServiceMock.evaluateToolRisk as jest.Mock).mockReturnValueOnce({
      level: 'high',
      requiresApproval: true,
      reason: '需要人工审批',
    });
    (approvalManagerServiceMock.createPendingApproval as jest.Mock).mockResolvedValueOnce({
      approvalId: 'apr-1',
    });
    (approvalManagerServiceMock.waitForDecision as jest.Mock).mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
      return { decision: 'approved' };
    });

    async function* mockRound1(): AsyncIterable<CompletionChunk> {
      yield {
        delta: {
          tool_calls: [
            {
              index: 0,
              id: 'call_apr_1',
              function: { name: 'code_interpreter', arguments: '{"language":"javascript","code":"1+1"}' },
            },
          ],
        },
      };
    }

    async function* mockRound2(): AsyncIterable<CompletionChunk> {
      yield { delta: { content: '审批后完成' }, finish_reason: 'stop' };
    }

    (aiClientServiceMock.createStreamChatCompletion as jest.Mock)
      .mockResolvedValueOnce(mockRound1())
      .mockResolvedValueOnce(mockRound2());

    for await (const _chunk of service.executeStream({
      modelId: 'qwen/qwen4-max',
      initialMessages: [{ role: 'user', content: '执行代码' }],
      tools,
      maxLoops: 3,
      timeoutMs: 40,
      context: { userId: 'u1', sessionId: 'sess-hitl-timeout', userMessage: '执行代码' },
      toolExecutionRecords: [],
    })) {
      // consume
    }

    // 审批等待 60ms 被扣除后，第 2 轮仍处于有效超时预算内，不应强制设 toolChoice='none'
    const secondCallOptions = (aiClientServiceMock.createStreamChatCompletion as jest.Mock).mock.calls[1][2];
    expect(secondCallOptions.tools).toEqual(tools);
    expect(secondCallOptions.toolChoice).toBeUndefined();
  });

  it('在倒数第二轮尚未调用 generate_presentation 时应注入立即生成演示文稿提示', async () => {
    const tools = [
      {
        type: 'function' as const,
        function: {
          name: 'query_spreadsheets',
          description: 'query sheets',
          parameters: { type: 'object', properties: {} },
        },
      },
      {
        type: 'function' as const,
        function: {
          name: 'generate_presentation',
          description: 'generate ppt',
          parameters: { type: 'object', properties: {} },
        },
      },
    ];

    async function* mockRound1(): AsyncIterable<CompletionChunk> {
      yield {
        delta: {
          tool_calls: [
            {
              index: 0,
              id: 'call_qs_1',
              function: { name: 'query_spreadsheets', arguments: '{}' },
            },
          ],
        },
      };
    }

    async function* mockRound2(): AsyncIterable<CompletionChunk> {
      yield {
        delta: {
          tool_calls: [
            {
              index: 0,
              id: 'call_ppt_1',
              function: { name: 'generate_presentation', arguments: '{}' },
            },
          ],
        },
      };
    }

    async function* mockRound3(): AsyncIterable<CompletionChunk> {
      yield { delta: { content: 'PPT 已生成完毕' }, finish_reason: 'stop' };
    }

    (aiClientServiceMock.createStreamChatCompletion as jest.Mock)
      .mockResolvedValueOnce(mockRound1())
      .mockResolvedValueOnce(mockRound2())
      .mockResolvedValueOnce(mockRound3());

    (toolRegistryServiceMock.executeTool as jest.Mock)
      .mockResolvedValueOnce({
        id: 'call_qs_1',
        name: 'query_spreadsheets',
        result: { status: 'success', output: '{"rows":[]}', durationMs: 30 },
      })
      .mockResolvedValueOnce({
        id: 'call_ppt_1',
        name: 'generate_presentation',
        result: { status: 'success', output: '{"version":1}', durationMs: 80 },
      });

    const chunks: CompletionChunk[] = [];
    for await (const chunk of service.executeStream({
      modelId: 'z-ai/glm-5.4',
      initialMessages: [{ role: 'user', content: '分析数据并做PPT' }],
      tools,
      maxLoops: 2,
      context: { userId: 'u1', sessionId: 'sess-ppt-nudge', userMessage: '分析数据并做PPT' },
      toolExecutionRecords: [],
    })) {
      chunks.push(chunk);
    }

    const secondCallMessages = (aiClientServiceMock.createStreamChatCompletion as jest.Mock).mock.calls[1][1];
    const nudgeMsg = secondCallMessages.find(
      (m: any) => m.role === 'system' && typeof m.content === 'string' && m.content.includes('generate_presentation'),
    );
    expect(nudgeMsg).toBeDefined();
    expect(chunks.map((c) => c.delta?.content || '').join('')).toBe('PPT 已生成完毕');
  });

  it('终轮收口若上游忽略 toolChoice=none 仅返回工具调用且无正文时应输出显式提示', async () => {
    const tools = [
      {
        type: 'function' as const,
        function: {
          name: 'calculator',
          description: 'calc',
          parameters: { type: 'object', properties: {} },
        },
      },
    ];

    async function* mockToolOnly(): AsyncIterable<CompletionChunk> {
      yield {
        delta: {
          tool_calls: [
            {
              index: 0,
              id: 'call_calc_1',
              function: { name: 'calculator', arguments: '{"expression":"1+1"}' },
            },
          ],
        },
        finish_reason: 'tool_calls',
      };
    }

    (aiClientServiceMock.createStreamChatCompletion as jest.Mock)
      .mockResolvedValueOnce(mockToolOnly())
      .mockResolvedValueOnce(mockToolOnly());

    const chunks: CompletionChunk[] = [];
    for await (const chunk of service.executeStream({
      modelId: 'z-ai/glm-5.4',
      initialMessages: [{ role: 'user', content: '算账' }],
      tools,
      maxLoops: 1,
      context: { userId: 'u1', sessionId: 'sess-empty-final', userMessage: '算账' },
      toolExecutionRecords: [],
    })) {
      chunks.push(chunk);
    }

    const finalText = chunks.map((c) => c.delta?.content || '').join('');
    expect(finalText).toContain('已达到本轮工具调用上限');
  });
});
