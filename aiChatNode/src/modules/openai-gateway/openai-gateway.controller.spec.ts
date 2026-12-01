import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { OpenaiGatewayController } from './openai-gateway.controller';
import { OpenaiGatewayService } from './openai-gateway.service';
import { GatewayAuthGuard } from './guards/gateway-auth.guard';
import { AIClientService } from '../chat/services/ai-client.service';
import { AiModelService } from '../ai-provider/ai-model.service';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';

describe('OpenaiGatewayController & GatewayAuthGuard', () => {
  let controller: OpenaiGatewayController;
  let service: OpenaiGatewayService;
  let guard: GatewayAuthGuard;
  let aiClientService: Partial<AIClientService>;
  let aiModelService: Partial<AiModelService>;
  let configService: Partial<ConfigService>;

  beforeEach(async () => {
    configService = {
      get: jest.fn((key: string) => {
        if (key === 'GATEWAY_API_KEY') return 'sk-test-gateway-key';
        return undefined;
      }),
    };

    aiClientService = {
      createChatCompletion: jest.fn().mockResolvedValue({
        content: '这是测试生成的纯净正文',
        usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
      }),
      createStreamChatCompletion: jest.fn().mockImplementation(async function* () {
        yield { type: 'answer_delta', delta: { content: '这是' } };
        yield { type: 'answer_delta', delta: { content: '流式' } };
        yield { type: 'answer_delta', delta: { content: '文本' } };
      }),
    };

    aiModelService = {
      findActiveModels: jest.fn().mockResolvedValue([
        {
          modelId: 'glm-4-flash',
          modelName: '智谱 GLM-4-Flash',
          description: '轻量高速模型',
          category: 'chat',
          supportsVision: false,
          supportsReasoning: false,
          sortOrder: 30,
          isActive: true,
          provider: { name: 'zhipu', adapterType: 'builtin', isActive: true },
        },
        {
          modelId: 'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B',
          modelName: 'DeepSeek R1 7B',
          description: '深度推理模型',
          category: 'chat',
          supportsVision: false,
          supportsReasoning: true,
          sortOrder: 60,
          isActive: true,
          provider: { name: 'siliconflow', adapterType: 'builtin', isActive: true },
        },
        {
          modelId: 'z-ai/glm-5.4',
          modelName: 'GLM-5.4 (Qiniu)',
          description: '思考加视觉综合模型',
          category: 'chat',
          supportsVision: true,
          supportsReasoning: true,
          sortOrder: 18,
          isActive: true,
          provider: {
            name: 'Qiniu',
            adapterType: 'openai_compatible',
            isActive: true,
          },
        },
        {
          modelId: 'qiniu/disabled-provider-model',
          modelName: '已停用供应商模型',
          category: 'chat',
          isActive: true,
          provider: {
            name: 'DisabledVendor',
            adapterType: 'openai_compatible',
            isActive: false,
          },
        },
      ]),
      findByModelIdOrNull: jest.fn().mockImplementation(async (id: string) => {
        if (id === 'glm-4-flash') {
          return {
            modelId: 'glm-4-flash',
            isActive: true,
            provider: { name: 'zhipu', isActive: true },
          };
        }
        if (id === 'z-ai/glm-5.4') {
          return {
            modelId: 'z-ai/glm-5.4',
            isActive: true,
            provider: { name: 'Qiniu', isActive: true },
          };
        }
        if (id === 'inactive-model') {
          return {
            modelId: 'inactive-model',
            isActive: false,
            provider: { name: 'Qiniu', isActive: true },
          };
        }
        if (id === 'disabled-provider-model') {
          return {
            modelId: 'disabled-provider-model',
            isActive: true,
            provider: { name: 'Qiniu', isActive: false },
          };
        }
        return null;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [OpenaiGatewayController],
      providers: [
        OpenaiGatewayService,
        GatewayAuthGuard,
        { provide: ConfigService, useValue: configService },
        { provide: AIClientService, useValue: aiClientService },
        { provide: AiModelService, useValue: aiModelService },
      ],
    }).compile();

    controller = module.get<OpenaiGatewayController>(OpenaiGatewayController);
    service = module.get<OpenaiGatewayService>(OpenaiGatewayService);
    guard = module.get<GatewayAuthGuard>(GatewayAuthGuard);
  });

  describe('GatewayAuthGuard', () => {
    it('缺少 Authorization 头时应抛出 UnauthorizedException', () => {
      const mockContext: any = {
        switchToHttp: () => ({
          getRequest: () => ({ headers: {} }),
        }),
      };
      expect(() => guard.canActivate(mockContext)).toThrow(UnauthorizedException);
    });

    it('提供的 Key 不匹配时应抛出 UnauthorizedException', () => {
      const mockContext: any = {
        switchToHttp: () => ({
          getRequest: () => ({
            headers: { authorization: 'Bearer wrong-key' },
          }),
        }),
      };
      expect(() => guard.canActivate(mockContext)).toThrow(UnauthorizedException);
    });

    it('提供正确的 Key 时应放行并注入管理员身份', () => {
      const req: any = {
        headers: { authorization: 'Bearer sk-test-gateway-key' },
      };
      const mockContext: any = {
        switchToHttp: () => ({
          getRequest: () => req,
        }),
      };
      const result = guard.canActivate(mockContext);
      expect(result).toBe(true);
      expect(req.user.username).toBe('admin');
      expect(req.user.role).toBe('admin');
    });
  });

  describe('OpenaiGatewayController.getModels', () => {
    it('返回兼容 OpenAI 标准格式及动态供应商能力元数据并过滤停用供应商模型', async () => {
      const result = await controller.getModels();
      expect(result.object).toBe('list');
      expect(result.data.length).toBeGreaterThanOrEqual(3);
      expect(result.data.some((m) => m.id === 'glm-4-flash')).toBe(true);
      expect(result.data.some((m) => m.id === 'deepseek-chat')).toBe(true);
      expect(result.data.some((m) => m.id === 'qiniu/disabled-provider-model')).toBe(
        false,
      );

      const qiniuGlm = result.data.find((m) => m.id === 'z-ai/glm-5.4') as any;
      expect(qiniuGlm).toBeDefined();
      expect(qiniuGlm.owned_by).toBe('Qiniu');
      expect(qiniuGlm.display_name).toBe('GLM-5.4 (Qiniu)');
      expect(qiniuGlm.supports_vision).toBe(true);
      expect(qiniuGlm.supports_reasoning).toBe(true);
      expect(qiniuGlm.sort_order).toBe(18);
    });
  });

  describe('OpenaiGatewayService.resolveModelId 零兜底校验', () => {
    it('放行已启用的动态模型并拒绝空模型、未知模型、停用模型与停用供应商模型', async () => {
      await expect(service.resolveModelId('z-ai/glm-5.4')).resolves.toBe(
        'z-ai/glm-5.4',
      );
      await expect(service.resolveModelId('')).rejects.toThrow(BadRequestException);
      await expect(service.resolveModelId('unknown/model-x')).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.resolveModelId('inactive-model')).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.resolveModelId('disabled-provider-model')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('OpenaiGatewayController.createChatCompletion', () => {
    it('非流式请求应返回标准 choices 与 usage 结构', async () => {
      const mockRes: any = {
        json: jest.fn((data) => data),
      };

      const dto = {
        model: 'deepseek-chat', // 别名应智能回退至 glm-4-flash
        messages: [{ role: 'user', content: '测试问题' }],
        stream: false,
      };

      const result = await controller.createChatCompletion(dto as any, mockRes);
      expect(aiClientService.createChatCompletion).toHaveBeenCalledWith(
        'glm-4-flash',
        [{ role: 'user', content: '测试问题' }],
        expect.any(Object),
      );
      expect(mockRes.json).toHaveBeenCalled();
      const payload = mockRes.json.mock.calls[0][0];
      expect(payload.object).toBe('chat.completion');
      expect(payload.choices[0].message.content).toBe('这是测试生成的纯净正文');
      expect(payload.usage.total_tokens).toBe(30);
    });

    it('流式请求应通过 SSE 分块推送并以 [DONE] 结束', async () => {
      const writtenChunks: string[] = [];
      const mockRes: any = {
        setHeader: jest.fn(),
        write: jest.fn((chunk: string) => writtenChunks.push(chunk)),
        end: jest.fn(),
      };

      const dto = {
        model: 'deepseek-reasoner', // 别名应智能映射至 R1
        messages: [{ role: 'user', content: '测试流式' }],
        stream: true,
      };

      await controller.createChatCompletion(dto as any, mockRes);
      expect(mockRes.setHeader).toHaveBeenCalledWith(
        'Content-Type',
        'text/event-stream; charset=utf-8',
      );
      expect(aiClientService.createStreamChatCompletion).toHaveBeenCalledWith(
        'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B',
        [{ role: 'user', content: '测试流式' }],
        expect.any(Object),
      );
      expect(writtenChunks.some((c) => c.includes('这是'))).toBe(true);
      expect(writtenChunks.some((c) => c.includes('[DONE]'))).toBe(true);
      expect(mockRes.end).toHaveBeenCalled();
    });
  });
});
