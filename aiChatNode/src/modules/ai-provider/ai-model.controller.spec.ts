import type { AIClientService } from '../chat/services/ai-client.service';
import type { AiModelService } from './ai-model.service';
import type { AiModel } from './entities/ai-model.entity';
import { AiModelController } from './ai-model.controller';

describe('AiModelController', () => {
  it('未传 includeProvider 时仍应结合供应商 adapterType 正确计算视觉与思考能力并隐藏 provider 字段', async () => {
    const qiniuProvider = {
      id: 'p-qiniu',
      name: 'Qiniu',
      adapterType: 'openai_compatible',
      isActive: true,
    };
    const mockModelService = {
      findActiveModels: jest.fn().mockResolvedValue([
        {
          id: 'm-glm54',
          modelId: 'z-ai/glm-5.4',
          modelName: 'GLM 5.4',
          category: 'chat',
          isActive: true,
          supportsVision: true,
          supportsReasoning: true,
          contextLength: 1000000,
          creditCost: 15,
          provider: qiniuProvider,
          plazaMeta: {
            shortName: 'GLM 5.4',
            inputModalities: ['text', 'image', 'video', 'file'],
            supportsToolCalling: true,
          },
        } as unknown as AiModel,
        {
          id: 'm-conatus',
          modelId: 'qiniu/conatus-free',
          modelName: 'Conatus Free',
          category: 'chat',
          isActive: true,
          supportsVision: false,
          supportsReasoning: true,
          contextLength: 1000000,
          creditCost: 0,
          provider: qiniuProvider,
          plazaMeta: {
            shortName: 'Conatus Free',
            inputModalities: ['text'],
            supportsToolCalling: true,
          },
        } as unknown as AiModel,
      ]),
    };

    const controller = new AiModelController(
      mockModelService as unknown as AiModelService,
      {} as AIClientService,
    );

    const withoutProvider = await controller.findActiveModels(
      undefined,
      'chat',
    );
    expect(mockModelService.findActiveModels).toHaveBeenCalledWith(
      true,
      'chat',
    );
    expect(withoutProvider[0]?.supportsVision).toBe(true);
    expect(withoutProvider[0]?.visionCapability).toBe('supported');
    expect(withoutProvider[0]?.reasoningCapability).toBe('raw');
    expect(withoutProvider[0]?.provider).toBeUndefined();
    expect(withoutProvider[0]?.plazaMeta.tags).toContain('视频理解');
    expect(withoutProvider[1]?.supportsVision).toBe(false);

    const withProvider = await controller.findActiveModels('true', 'chat');
    expect(withProvider[0]?.provider?.name).toBe('Qiniu');
    expect(withProvider[0]?.provider?.adapterType).toBe('openai_compatible');
  });
});
