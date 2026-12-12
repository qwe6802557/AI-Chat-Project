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

describe('Model Plaza metadata & Qiniu 50-model catalog', () => {
  it('contains exactly 50 unique Qiniu active OpenAI-compatible chat models (46 domestic + 4 overseas)', () => {
    expect(QINIU_ACTIVE_CHAT_MODELS).toHaveLength(50);
    const ids = new Set(QINIU_ACTIVE_CHAT_MODELS.map((m) => m.modelId));
    expect(ids.size).toBe(50);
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

  it('registers the 4 overseas Qiniu models with Scheme A tiered rules and keeps Muse Spark pre-registered disabled', () => {
    const byId = new Map(QINIU_ACTIVE_CHAT_MODELS.map((m) => [m.modelId, m]));

    const haiku = byId.get('anthropic/claude-haiku-5.5');
    expect(haiku?.billingMode).toBe('token_usage_with_reserve');
    expect(haiku?.creditCost).toBe(10);
    expect(haiku?.plazaMeta.pricingRule?.longContextThreshold).toBe(100000);
    expect(haiku?.plazaMeta.pricingRule?.longContextMinCredits).toBe(35);

    const luna = byId.get('openai/gpt-6-luna');
    expect(luna?.billingMode).toBe('token_usage_with_reserve');
    expect(luna?.creditCost).toBe(10);
    expect(luna?.plazaMeta.pricingRule?.longContextThreshold).toBe(272000);

    const gemini = byId.get('google/gemini-3.8-flash');
    expect(gemini?.billingMode).toBe('token_usage_with_reserve');
    expect(gemini?.creditCost).toBe(15);
    expect(gemini?.supportsVision).toBe(true);

    const muse = byId.get('meta/muse-spark-1.3-contributor');
    expect(muse?.billingMode).toBe('flat_per_request');
    expect(muse?.creditCost).toBe(5);
    expect(muse?.defaultActive).toBe(false);

    expect(resolveModelVendor({ modelId: 'anthropic/claude-haiku-5.5' })).toBe('Anthropic');
    expect(resolveModelVendor({ modelId: 'openai/gpt-6-luna' })).toBe('OpenAI');
    expect(resolveModelVendor({ modelId: 'google/gemini-3.8-flash' })).toBe('Google');
    expect(resolveModelVendor({ modelId: 'meta/muse-spark-1.3-contributor' })).toBe('Meta');

    const effective = resolveEffectivePlazaMeta({
      modelId: haiku!.modelId,
      modelName: haiku!.modelName,
      creditCost: haiku!.creditCost,
      plazaMeta: haiku!.plazaMeta,
    });
    expect(effective.pricingRule?.billingBadge).toBe('10 积分起 · >100K 阶梯');
  });
});
