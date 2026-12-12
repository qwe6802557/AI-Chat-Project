import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ModelSelectorPopover, { type ModelOptionItem } from '../ModelSelectorPopover.vue'

const SAMPLE_MODELS: ModelOptionItem[] = [
  {
    label: 'GLM-5.4 (Qiniu)',
    value: 'z-ai/glm-5.4',
    reserveCredits: 10,
    supportsVision: true,
    reasoningBadgeLabel: '支持思考过程',
  },
  {
    label: 'DeepSeek-R1',
    value: 'deepseek-r1',
    reserveCredits: 10,
    supportsVision: false,
    reasoningBadgeLabel: '支持思考过程',
  },
  {
    label: 'Spark-X2.6 Free',
    value: 'spark-x2.6',
    reserveCredits: 0,
    supportsVision: false,
  },
  {
    label: 'GLM-4V-Flash',
    value: 'glm-4v-flash',
    reserveCredits: 10,
    supportsVision: true,
  },
  {
    label: 'Qwen2.5-Coder',
    value: 'qwen2.5-coder',
    reserveCredits: 10,
  },
]

describe('ModelSelectorPopover', () => {
  const createMount = (props: {
    selectedModel: string
    modelOptions: ModelOptionItem[]
  }) => {
    return mount(ModelSelectorPopover, {
      props,
      global: {
        stubs: {
          'a-popover': {
            template: '<div><slot /><div class="popover-stub"><slot name="content" /></div></div>',
          },
          'a-tooltip': {
            props: ['title'],
            template: '<div class="a-tooltip-stub" :data-title="title"><slot /></div>',
          },
          ThunderboltOutlined: true,
          DownOutlined: true,
          CheckOutlined: true,
        },
      },
    })
  }

  it('无可用 Gemini 模型时隐藏顶部分组 Tab 并直接展示现有可用模型列表', () => {
    const wrapper = createMount({
      selectedModel: 'grok-chat-fast',
      modelOptions: [
        { label: 'Grok Chat Fast', value: 'grok-chat-fast', reserveCredits: 10 },
        { label: 'Spark-X2.6-4B (轻量开源)', value: 'spark-x2.6-4b', reserveCredits: 0 },
      ],
    })

    expect(wrapper.find('.category-segmented-container').exists()).toBe(false)
    expect(wrapper.find('.models-scroll-list').exists()).toBe(true)
    expect(wrapper.text()).toContain('选择对话模型')
    expect(wrapper.text()).toContain('Spark-X2.6-4B (轻量开源)')
  })

  it('存在启用的 Gemini 模型时展示 Gemini 系列与其它模型切换 Tab 并支持动态显隐', async () => {
    const wrapper = createMount({
      selectedModel: 'gemini-2.5-flash',
      modelOptions: [
        { label: 'Gemini 2.5 Flash', value: 'gemini-2.5-flash', reserveCredits: 10 },
        { label: 'Grok Chat Fast', value: 'grok-chat-fast', reserveCredits: 10 },
      ],
    })

    expect(wrapper.find('.category-segmented-container').exists()).toBe(true)
    expect(wrapper.text()).toContain('Gemini 系列')
    expect(wrapper.text()).toContain('Gemini 2.5 Flash')
    expect(wrapper.text()).toContain('其它模型')

    await wrapper.findAll('.segmented-pill')[1]!.trigger('click')
    expect(wrapper.emitted('update:selectedModel')?.[0]).toEqual(['grok-chat-fast'])

    await wrapper.setProps({
      selectedModel: 'grok-chat-fast',
      modelOptions: [{ label: 'Grok Chat Fast', value: 'grok-chat-fast', reserveCredits: 10 }],
    })

    expect(wrapper.find('.category-segmented-container').exists()).toBe(false)
    expect(wrapper.find('[data-model-id="grok-chat-fast"]').exists()).toBe(true)
  })

  it('底部信息栏移除重复余额并单行截断超长模型 ID，同时通过 Tooltip 承载完整名称', () => {
    const longModelId = 'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B'
    const wrapper = createMount({
      selectedModel: longModelId,
      modelOptions: [
        {
          label: 'DeepSeek-R1-Distill (7B)',
          value: longModelId,
          reserveCredits: 10,
          reasoningBadgeLabel: '支持思考过程',
        },
      ],
    })

    expect(wrapper.find('.footer-credits').exists()).toBe(false)
    expect(wrapper.find('.popover-footer').text()).not.toContain('余额')
    expect(wrapper.find('.footer-model-id').text()).toBe(longModelId)
    expect(wrapper.find('.a-tooltip-stub').attributes('data-title')).toBe(longModelId)
  })

  it('多模型时支持能力筛选胶囊与实时搜索并触发模型切换', async () => {
    const wrapper = createMount({
      selectedModel: 'z-ai/glm-5.4',
      modelOptions: SAMPLE_MODELS,
    })

    expect(wrapper.findAll('.model-option-row')).toHaveLength(5)

    await wrapper.find('[data-model-filter="free"]').trigger('click')
    expect(wrapper.findAll('.model-option-row')).toHaveLength(1)
    expect(wrapper.find('[data-model-id="spark-x2.6"]').exists()).toBe(true)

    await wrapper.find('[data-model-filter="vision"]').trigger('click')
    expect(wrapper.findAll('.model-option-row')).toHaveLength(2)

    await wrapper.find('[data-model-filter="all"]').trigger('click')
    await wrapper.find('.search-input').setValue('deepseek')
    expect(wrapper.findAll('.model-option-row')).toHaveLength(1)

    await wrapper.find('[data-model-id="deepseek-r1"]').trigger('click')
    expect(wrapper.emitted('update:selectedModel')?.[0]).toEqual(['deepseek-r1'])
  })

  it('对阶梯按量模型展示起步积分标签与完整阶梯费率提示', () => {
    const wrapper = createMount({
      selectedModel: 'anthropic/claude-haiku-5.5',
      modelOptions: [
        {
          label: 'Claude Haiku 5.5',
          value: 'anthropic/claude-haiku-5.5',
          reserveCredits: 10,
          billingMode: 'token_usage_with_reserve',
          billingBadge: '10 积分起 · >100K 阶梯',
          supportsVision: true,
        },
        {
          label: 'GLM 5.4',
          value: 'z-ai/glm-5.4',
          reserveCredits: 15,
          billingMode: 'flat_per_request',
        },
      ],
    })

    expect(wrapper.find('.header-credit-hint').text()).toBe('10 积分起 · >100K 阶梯')
    expect(wrapper.find('[data-model-id="anthropic/claude-haiku-5.5"] .model-cost-tag').text()).toBe(
      '10 积分起',
    )
    expect(wrapper.find('[data-model-id="z-ai/glm-5.4"] .model-cost-tag').text()).toBe('15 积分')
  })
})
