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

describe('Model Plaza metadata & Qiniu 52-model catalog', () => {
  it('contains exactly 52 unique Qiniu active OpenAI-compatible chat models (48 domestic + 4 overseas)', () => {
    expect(QINIU_ACTIVE_CHAT_MODELS).toHaveLength(52);
    const ids = new Set(QINIU_ACTIVE_CHAT_MODELS.map((m) => m.modelId));
    expect(ids.size).toBe(52);
  });

  it('places the 7 default user chat models first in exact order with clean short names', () => {
    const top7 = QINIU_ACTIVE_CHAT_MODELS.slice(0, 7);
    expect(top7.map((m) => m.modelId)).toEqual(
      DEFAULT_USER_ENABLED_CHAT_MODEL_IDS,
    );
    expect(top7.map((m) => m.plazaMeta.shortName)).toEqual([
      'DeepSeek V4.1 Flash 1214',
      'Conatus Free',
      'Nemotron 3 Ultra',
      'MiniMax M4',
      'Qwen4 Max',
      'GLM 5.4',
      'Doubao Seed 2.1 Lite',
    ]);
    expect(top7.map((m) => m.sortOrder)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(top7.map((m) => m.creditCost)).toEqual([5, 0, 0, 10, 15, 15, 5]);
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

  it('registers DeepSeek V4.1 Flash 1214 and SenseNova 6.9 Flash with accurate multimodal specs and 5-credit pricing', () => {
    const byId = new Map(QINIU_ACTIVE_CHAT_MODELS.map((m) => [m.modelId, m]));

    const deepseek1214 = byId.get('deepseek/deepseek-v4.1-flash-1214');
    expect(deepseek1214).toBeDefined();
    expect(deepseek1214?.creditCost).toBe(5);
    expect(deepseek1214?.sortOrder).toBe(1);
    expect(deepseek1214?.contextLength).toBe(1000000);
    expect(deepseek1214?.maxOutput).toBe(384000);
    expect(deepseek1214?.supportsVision).toBe(true);
    expect(deepseek1214?.supportsReasoning).toBe(true);
    expect(deepseek1214?.plazaMeta.supportsToolCalling).toBe(true);
    expect(deepseek1214?.plazaMeta.inputModalities).toEqual(['text', 'image']);
    expect(
      resolveModelVendor({ modelId: 'deepseek/deepseek-v4.1-flash-1214' }),
    ).toBe('DeepSeek');

    const sensenova69 = byId.get('sensenova/sensenova-6.9-flash');
    expect(sensenova69).toBeDefined();
    expect(sensenova69?.creditCost).toBe(5);
    expect(sensenova69?.sortOrder).toBe(8);
    expect(sensenova69?.contextLength).toBe(1000000);
    expect(sensenova69?.maxOutput).toBe(393216);
    expect(sensenova69?.supportsVision).toBe(true);
    expect(sensenova69?.supportsReasoning).toBe(true);
    expect(sensenova69?.plazaMeta.supportsToolCalling).toBe(true);
    expect(sensenova69?.plazaMeta.inputModalities).toEqual(['text', 'image']);
    expect(resolveModelVendor({ modelId: 'sensenova/sensenova-6.9-flash' })).toBe(
      'SenseTime',
    );
  });
});
