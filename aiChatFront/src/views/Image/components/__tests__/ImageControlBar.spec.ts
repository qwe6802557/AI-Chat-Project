import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IMAGE_UNIT_COST_CACHE_KEY } from '../../utils/imageCreditCost'

const mockGetActiveModels = vi.hoisted(() => vi.fn())
const mockGetUserModelPreferences = vi.hoisted(() => vi.fn())

vi.mock('@/api/model', () => ({
  getActiveModels: mockGetActiveModels,
}))

vi.mock('@/api/user', () => ({
  getUserModelPreferences: mockGetUserModelPreferences,
  updateUserModelPreferences: vi.fn(),
}))

import { useModelPreferencesStore } from '@/stores'
import ImageControlBar from '../ImageControlBar.vue'

const globalStubs = {
  'a-select': {
    props: ['value', 'dropdownMatchSelectWidth', 'dropdownStyle'],
    emits: ['update:value'],
    template: '<div class="a-select-stub" :data-value="value"><slot /></div>',
  },
  'a-select-option': {
    props: ['value'],
    template: '<div class="a-select-option-stub"><slot /></div>',
  },
}

describe('ImageControlBar', () => {
  beforeEach(() => {
    window.localStorage.clear()
    mockGetActiveModels.mockReset()
    mockGetActiveModels.mockResolvedValue({
      data: [
        {
          modelId: 'cogview-3-flash',
          modelName: 'CogView-3 Flash (智谱)',
          category: 'image',
          isActive: true,
          isDefault: true,
          creditCost: 100,
        },
      ],
    })
  })

  it('disables submit button when prompt is empty', () => {
    const wrapper = mount(ImageControlBar, {
      global: {
        stubs: globalStubs,
      },
    })

    const submitBtn = wrapper.find('.submit-btn')
    expect(submitBtn.attributes('disabled')).toBeDefined()
    expect(submitBtn.classes()).not.toContain('active')
  })

  it('emits submit event and immediately clears prompt text upon submission', async () => {
    const wrapper = mount(ImageControlBar, {
      props: {
        unitCreditCost: 100,
      },
      global: {
        stubs: globalStubs,
      },
    })

    const textarea = wrapper.find('.prompt-textarea')
    await textarea.setValue('A photorealistic futuristic cyberpunk city')

    const submitBtn = wrapper.find('.submit-btn')
    expect(submitBtn.classes()).toContain('active')

    await submitBtn.trigger('click')

    const emitted = wrapper.emitted('submit')
    expect(emitted).toBeTruthy()
    expect(emitted![0][0]).toEqual({
      prompt: 'A photorealistic futuristic cyberpunk city',
      model: 'cogview-3-flash',
      n: 1,
      aspect_ratio: '1:1',
      resolution: '1k',
      quality: 'medium',
    })

    // Prompt must be cleared immediately after submit
    expect((textarea.element as HTMLTextAreaElement).value).toBe('')
    expect(submitBtn.classes()).not.toContain('active')
  })

  it('allows filling and clearing prompt via exposed methods', async () => {
    const wrapper = mount(ImageControlBar, {
      global: {
        stubs: globalStubs,
      },
    })

    const vm = wrapper.vm as any
    vm.setFormValues({
      prompt: 'Retro arcade style',
      model: 'grok-imagine-image-2.0',
      quality: 'low',
      n: 2,
    })
    await wrapper.vm.$nextTick()

    const textarea = wrapper.find('.prompt-textarea')
    expect((textarea.element as HTMLTextAreaElement).value).toBe('Retro arcade style')
    expect(wrapper.find('.model-select').attributes('data-value')).toBe('cogview-3-flash')

    vm.clearPrompt()
    await wrapper.vm.$nextTick()
    expect((textarea.element as HTMLTextAreaElement).value).toBe('')
  })

  it('renders stop button when loading and emits stop event on click', async () => {
    const wrapper = mount(ImageControlBar, {
      props: {
        loading: true,
      },
      global: {
        stubs: globalStubs,
      },
    })

    const submitBtn = wrapper.find('.submit-btn')
    expect(submitBtn.attributes('disabled')).toBeUndefined()
    expect(submitBtn.classes()).toContain('stop-mode')
    expect(wrapper.find('.stop-square-icon').exists()).toBe(true)

    await submitBtn.trigger('click')
    expect(wrapper.emitted('stop')).toBeTruthy()
  })

  it('switches generation count via inline segmented pills and updates estimated cost', async () => {
    const wrapper = mount(ImageControlBar, {
      props: {
        unitCreditCost: 100,
      },
      global: {
        stubs: globalStubs,
      },
    })

    const countBtns = wrapper.findAll('.count-pill-btn')
    expect(countBtns).toHaveLength(4)
    expect(countBtns.map((btn) => btn.text().trim())).toEqual(['1x', '2x', '3x', '4x'])

    await countBtns[1]!.trigger('click')
    expect(countBtns[1]!.classes()).toContain('active')
    expect(wrapper.find('.cost-estimate').text()).toContain('200')

    await wrapper.find('.prompt-textarea').setValue('Architectural glass pavilion at dawn')
    await wrapper.find('.submit-btn').trigger('click')

    expect(wrapper.emitted('submit')![0][0]).toMatchObject({
      prompt: 'Architectural glass pavilion at dawn',
      n: 2,
    })
  })

  it('首帧无缓存时在模型加载阶段显示骨架占位，绝不闪跳 10 积分，加载后展示真实单价并写入缓存', async () => {
    let resolveModels: (val: unknown) => void = () => {}
    mockGetActiveModels.mockReturnValue(
      new Promise((resolve) => {
        resolveModels = resolve
      }),
    )

    const wrapper = mount(ImageControlBar, {
      global: {
        stubs: globalStubs,
      },
    })

    expect(wrapper.find('.cost-skeleton-pill').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('消耗 10 积分')

    resolveModels({
      data: [
        {
          modelId: 'cogview-3-flash',
          modelName: 'CogView-3 Flash (智谱)',
          category: 'image',
          isActive: true,
          isDefault: true,
          creditCost: 100,
        },
      ],
    })
    await flushPromises()

    expect(wrapper.find('.cost-skeleton-pill').exists()).toBe(false)
    expect(wrapper.find('.cost-estimate').text()).toContain('消耗 100 积分')
    expect(window.localStorage.getItem(IMAGE_UNIT_COST_CACHE_KEY)).toBe('100')
  })

  it('模型接口异常时回退至默认 100 积分兜底，不再回退 10 积分', async () => {
    mockGetActiveModels.mockRejectedValueOnce(new Error('network error'))

    const wrapper = mount(ImageControlBar, {
      global: {
        stubs: globalStubs,
      },
    })
    await flushPromises()

    expect(wrapper.find('.cost-estimate').text()).toContain('消耗 100 积分')
  })

  it('退出登录重置 modelPreferencesStore 时不会触发保活控制栏重复拉取受保护接口', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    mockGetUserModelPreferences.mockResolvedValue({
      code: 0,
      data: {
        enabledChatModelIds: [],
        disabledOtherModelIds: ['grok-imagine-image-lite'],
        defaultChatModelIds: [],
        isCustomized: true,
      },
    })

    const wrapper = mount(ImageControlBar, {
      global: {
        plugins: [pinia],
        stubs: globalStubs,
      },
    })
    await flushPromises()

    const callsBeforeLogout = mockGetActiveModels.mock.calls.length
    const prefCallsBeforeLogout = mockGetUserModelPreferences.mock.calls.length

    const store = useModelPreferencesStore()
    store.resetLocalState()
    await flushPromises()

    expect(mockGetActiveModels).toHaveBeenCalledTimes(callsBeforeLogout)
    expect(mockGetUserModelPreferences).toHaveBeenCalledTimes(prefCallsBeforeLogout)
    wrapper.unmount()
  })
})
