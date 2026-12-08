import {
  DEFAULT_USER_ENABLED_CHAT_MODEL_IDS,
  resolveEffectivePlazaMeta,
  resolveModelShortName,
  resolveModelVendor,
} from './types/model-plaza.types';
import {
  QINIU_ACTIVE_CHAT_MODELS,
  QINIU_RETIRED_MODEL_IDS,
} from './constants/qiniu-models';

describe('Model Plaza metadata & Qiniu 46-model catalog', () => {
  it('contains exactly 46 unique Qiniu active OpenAI-compatible chat models', () => {
    expect(QINIU_ACTIVE_CHAT_MODELS).toHaveLength(46);
    const ids = new Set(QINIU_ACTIVE_CHAT_MODELS.map((m) => m.modelId));
    expect(ids.size).toBe(46);
  });

  it('places the 6 default user chat models first in exact order with clean short names', () => {
    const top6 = QINIU_ACTIVE_CHAT_MODELS.slice(0, 6);
    expect(top6.map((m) => m.modelId)).toEqual(DEFAULT_USER_ENABLED_CHAT_MODEL_IDS);
    expect(top6.map((m) => m.plazaMeta.shortName)).toEqual([
      'Conatus Free',
      'Nemotron 3 Ultra',
      'MiniMax M4',
      'Qwen4 Max',
      'GLM 5.4',
      'Doubao Seed 2.1 Lite',
    ]);
    expect(top6.map((m) => m.sortOrder)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(top6.map((m) => m.creditCost)).toEqual([0, 0, 10, 15, 15, 5]);
  });

  it('never overlaps active models with retired model IDs', () => {
    const activeIds = new Set(QINIU_ACTIVE_CHAT_MODELS.map((m) => m.modelId));
    for (const retiredId of QINIU_RETIRED_MODEL_IDS) {
      expect(activeIds.has(retiredId)).toBe(false);
    }
  });

  it('derives clean short names and vendors for legacy models without plazaMeta', () => {
    expect(
      resolveModelShortName({
        modelId: 'z-ai/glm-5.4',
        modelName: 'GLM-5.4 (Qiniu)',
      }),
    ).toBe('GLM-5.4');
    expect(
      resolveModelShortName({
        modelId: 'qiniu/conatus-free',
        modelName: 'Qiniu Conatus Free',
      }),
    ).toBe('Conatus Free');
    expect(
      resolveModelVendor({ modelId: 'deepseek/deepseek-v4.1-flash' }),
    ).toBe('DeepSeek');
    expect(
      resolveModelVendor({ modelId: 'cogview-3-flash' }),
    ).toBe('zAI');

    const meta = resolveEffectivePlazaMeta({
      modelId: 'z-ai/glm-5.4',
      modelName: 'GLM 5.4',
      category: 'chat',
      contextLength: 1000000,
      creditCost: 0,
      supportsVision: true,
      supportsReasoning: true,
      plazaMeta: { shortName: 'GLM 5.4', supportsToolCalling: true },
    });
    expect(meta.shortName).toBe('GLM 5.4');
    expect(meta.vendor).toBe('zAI');
    expect(meta.badges).toContain('免费');
    expect(meta.tags).toEqual(
      expect.arrayContaining(['深度思考', '视觉理解', '工具调用', '1M 上下文']),
    );
  });
});
