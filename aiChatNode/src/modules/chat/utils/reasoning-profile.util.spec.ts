import {
  resolveModelReasoningProfile,
  resolveReasoningPanelTitle,
} from './reasoning-profile.util';

describe('resolveModelReasoningProfile', () => {
  it('marks GLM-5 on Zaiwen as raw reasoning capable', () => {
    expect(
      resolveModelReasoningProfile({
        providerName: 'Zaiwen',
        modelId: 'GLM-5',
      }),
    ).toMatchObject({
      capability: 'raw',
      strategy: 'provider_preferred',
      integration: 'inline_tag',
      badgeLabel: '支持思考过程',
    });
  });

  it('marks Claude compatibility route as reasoning hidden', () => {
    expect(
      resolveModelReasoningProfile({
        providerName: 'Claude',
        modelId: 'claude-opus-4-6',
      }),
    ).toMatchObject({
      capability: 'none',
      strategy: 'summary_preferred',
      integration: 'none',
    });
  });

  it('marks GPT-5 family as summary capable', () => {
    expect(
      resolveModelReasoningProfile({
        providerName: 'OpenAI',
        modelId: 'GPT-5.4',
      }),
    ).toMatchObject({
      capability: 'summary',
      strategy: 'summary_preferred',
      integration: 'responses_summary',
      badgeLabel: '支持思考摘要',
    });
  });

  it('marks DeepSeek-R1 on SiliconFlow as raw reasoning capable', () => {
    expect(
      resolveModelReasoningProfile({
        providerName: 'SiliconFlow',
        modelId: 'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B',
      }),
    ).toMatchObject({
      capability: 'raw',
      strategy: 'provider_preferred',
      integration: 'inline_tag',
      badgeLabel: '支持思考过程',
    });
  });

  it('marks OurFreeModel DeepSeek-R1 as raw reasoning capable', () => {
    expect(
      resolveModelReasoningProfile({
        providerName: 'OurFreeModel',
        modelId: 'deepseek-ai/DeepSeek-R1',
      }),
    ).toMatchObject({
      capability: 'raw',
      strategy: 'provider_preferred',
      integration: 'inline_tag',
      badgeLabel: '支持思考过程',
    });
  });

  it('marks OurFreeModel non-reasoner model as none reasoning capability', () => {
    expect(
      resolveModelReasoningProfile({
        providerName: 'OurFreeModel',
        modelId: 'deepseek-ai/DeepSeek-V4.1-Flash',
      }),
    ).toMatchObject({
      capability: 'none',
      strategy: 'summary_preferred',
      integration: 'none',
    });
  });

  it('uses explicit supportsReasoning flag for openai_compatible dynamic providers', () => {
    expect(
      resolveModelReasoningProfile({
        providerName: 'Qiniu',
        adapterType: 'openai_compatible',
        supportsReasoning: true,
        modelId: 'deepseek-flash',
      }),
    ).toMatchObject({
      capability: 'raw',
      strategy: 'provider_preferred',
      integration: 'inline_tag',
      badgeLabel: '支持思考过程',
    });

    expect(
      resolveModelReasoningProfile({
        providerName: 'Qiniu',
        adapterType: 'openai_compatible',
        supportsReasoning: false,
        modelId: 'deepseek-flash',
      }),
    ).toMatchObject({
      capability: 'none',
      integration: 'none',
    });
  });
});

describe('resolveReasoningPanelTitle', () => {
  it('uses answer-oriented title for summary mode', () => {
    expect(resolveReasoningPanelTitle('summary', 'summary_preferred')).toBe(
      '已思考',
    );
  });

  it('uses process-oriented title for raw provider-preferred mode', () => {
    expect(resolveReasoningPanelTitle('raw', 'provider_preferred')).toBe(
      '思考过程',
    );
  });
});
