import { describe, expect, it } from 'vitest'
import type { BackendAiModel } from '@/interface/model'
import {
  buildOpenAiCodeSnippet,
  filterAndSortPlazaModels,
  formatTokenLength,
  resolveDisplayShortName,
  resolveDisplayVendor,
} from '../modelPlazaFilter'

const makeModel = (overrides: Partial<BackendAiModel>): BackendAiModel => ({
  id: overrides.id || 'id-1',
  modelId: overrides.modelId || 'qiniu/conatus-free',
  modelName: overrides.modelName || 'Conatus Free (Qiniu)',
  inputPrice: 0,
  outputPrice: 0,
  contextLength: overrides.contextLength ?? 1000000,
  maxOutput: overrides.maxOutput ?? 65536,
  availability: 99.9,
  tps: 80,
  isActive: true,
  category: overrides.category || 'chat',
  creditCost: overrides.creditCost ?? 0,
  providerId: 'prov-1',
  ...overrides,
})

describe('modelPlazaFilter utilities', () => {
  it('resolves clean short names and strips vendor suffix parentheses', () => {
    expect(
      resolveDisplayShortName(
        makeModel({
          modelId: 'z-ai/glm-5.4',
          modelName: 'GLM-5.4 (Qiniu)',
          shortName: 'GLM 5.4',
        }),
      ),
    ).toBe('GLM 5.4')

    expect(
      resolveDisplayShortName(
        makeModel({
          modelId: 'minimax/minimax-m4',
          modelName: 'MiniMax M4 (七牛云)',
        }),
      ),
    ).toBe('MiniMax M4')
  })

  it('detects vendors and formats token lengths cleanly', () => {
    expect(resolveDisplayVendor(makeModel({ modelId: 'z-ai/glm-5.4' }))).toBe('zAI')
    expect(resolveDisplayVendor(makeModel({ modelId: 'qwen/qwen4-max' }))).toBe('Aliyun')
    expect(resolveDisplayVendor(makeModel({ modelId: 'bytedance/doubao-seed-2-1-lite' }))).toBe(
      'ByteDance',
    )

    expect(formatTokenLength(1000000)).toBe('1M')
    expect(formatTokenLength(262144)).toBe('262K')
    expect(formatTokenLength(0)).toBe('—')
  })

  it('filters by capabilities/keyword and prioritizes user-enabled ordered models', () => {
    const m1 = makeModel({
      modelId: 'qiniu/conatus-free',
      shortName: 'Conatus Free',
      contextLength: 1000000,
      creditCost: 0,
      supportsVision: true,
    })
    const m2 = makeModel({
      modelId: 'z-ai/glm-5.4',
      shortName: 'GLM 5.4',
      contextLength: 262144,
      creditCost: 15,
      supportsVision: true,
      supportsReasoning: true,
    })
    const m3 = makeModel({
      modelId: 'deepseek/deepseek-v4.1-flash',
      shortName: 'DeepSeek V4.1 Flash',
      contextLength: 262144,
      creditCost: 5,
      supportsReasoning: true,
    })

    const enabledOrder = ['z-ai/glm-5.4', 'qiniu/conatus-free']
    const sorted = filterAndSortPlazaModels(
      [m3, m1, m2],
      {
        scope: 'all',
        enabledFilter: 'all',
        category: 'all',
        capabilities: [],
        vendors: [],
        keyword: '',
        sortBy: 'personal_first',
      },
      {
        isModelEnabled: (m) => enabledOrder.includes(m.modelId),
        getChatModelOrderIndex: (id) => {
          const i = enabledOrder.indexOf(id)
          return i >= 0 ? i + 1 : -1
        },
      },
    )

    expect(sorted.map((m) => m.modelId)).toEqual([
      'z-ai/glm-5.4',
      'qiniu/conatus-free',
      'deepseek/deepseek-v4.1-flash',
    ])

    const freeLongContext = filterAndSortPlazaModels(
      [m3, m1, m2],
      {
        scope: 'all',
        enabledFilter: 'all',
        category: 'chat',
        capabilities: ['free', 'long_context'],
        vendors: [],
        keyword: '',
        sortBy: 'credit_asc',
      },
      {
        isModelEnabled: () => true,
        getChatModelOrderIndex: () => -1,
      },
    )
    expect(freeLongContext.map((m) => m.modelId)).toEqual(['qiniu/conatus-free'])
  })

  it('generates OpenAI compatible code snippets targeting ERJ Chat gateway', () => {
    const snippet = buildOpenAiCodeSnippet({ modelId: 'z-ai/glm-5.4' }, 'python')
    expect(snippet).toContain('https://aichat.yanggenbwebsite.site/v1')
    expect(snippet).toContain('model="z-ai/glm-5.4"')
  })
})
