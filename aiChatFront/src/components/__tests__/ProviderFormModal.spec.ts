import { defineComponent, h } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProviderFormModal from '../ProviderFormModal.vue'

const {
  createProviderMock,
  updateProviderMock,
  testProviderConnectionMock,
  messageSuccessMock,
} = vi.hoisted(() => ({
  createProviderMock: vi.fn(),
  updateProviderMock: vi.fn(),
  testProviderConnectionMock: vi.fn(),
  messageSuccessMock: vi.fn(),
}))

vi.mock('@/api/model', () => ({
  createProvider: createProviderMock,
  updateProvider: updateProviderMock,
  testProviderConnection: testProviderConnectionMock,
}))

vi.mock('ant-design-vue', () => ({
  message: {
    success: messageSuccessMock,
    error: vi.fn(),
    warning: vi.fn(),
  },
}))

const AInputStub = defineComponent({
  name: 'AInput',
  props: { value: { type: String, default: '' } },
  emits: ['update:value', 'input'],
  setup(props, { emit }) {
    return () =>
      h('input', {
        value: props.value,
        onInput: (e: Event) => {
          const val = (e.target as HTMLInputElement).value
          emit('update:value', val)
          emit('input', e)
        },
      })
  },
})

const AModalStub = defineComponent({
  name: 'AModal',
  props: { open: Boolean, title: String },
  emits: ['ok', 'update:open'],
  setup(props, { slots, emit }) {
    return () =>
      props.open
        ? h('div', { class: 'modal-stub' }, [
            slots.default?.(),
            h('button', { type: 'button', class: 'modal-ok', onClick: () => emit('ok') }, 'OK'),
          ])
        : null
  },
})

describe('ProviderFormModal 预设模板与连通性测试', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    testProviderConnectionMock.mockResolvedValue({
      code: 0,
      data: {
        ok: true,
        latencyMs: 120,
        modelCount: 73,
        sampleModels: ['GLM-5.4'],
        testedAt: new Date().toISOString(),
      },
    })
    createProviderMock.mockResolvedValue({
      code: 0,
      data: {
        id: 'p-qiniu',
        name: 'Qiniu',
        adapterType: 'openai_compatible',
        baseUrl: 'https://api.qnaigc.com/v1',
        hasApiKey: true,
        apiKeyMasked: 'sk-dc****a33db',
        isActive: true,
      },
    })
  })

  it('默认预填七牛云模板，支持连通性测试并提交创建动态供应商', async () => {
    const wrapper = mount(ProviderFormModal, {
      props: { open: true, editingProvider: null },
      global: {
        stubs: {
          'a-modal': AModalStub,
          'a-form': { template: '<form><slot /></form>' },
          'a-form-item': {
            props: ['label', 'help'],
            template: '<div :data-label="label"><slot /><span class="help">{{ help }}</span></div>',
          },
          'a-input': AInputStub,
          'a-input-password': AInputStub,
          'a-switch': { template: '<button type="button" />' },
          'a-button': { template: '<button type="button"><slot /></button>' },
          ApiOutlined: true,
        },
      },
    })

    await flushPromises()
    const inputs = wrapper.findAll('input')
    expect((inputs[0]?.element as HTMLInputElement).value).toBe('Qiniu')
    expect((inputs[1]?.element as HTMLInputElement).value).toBe('https://api.qnaigc.com/v1')

    await inputs[2]!.setValue('sk-qiniu-test-key-12345')
    await wrapper.find('.connection-probe-bar button').trigger('click')
    await flushPromises()

    expect(testProviderConnectionMock).toHaveBeenCalledWith({
      providerId: undefined,
      baseUrl: 'https://api.qnaigc.com/v1',
      apiKey: 'sk-qiniu-test-key-12345',
    })
    expect(wrapper.find('.probe-status').text()).toContain('发现 73 个上游模型')

    await wrapper.find('.modal-ok').trigger('click')
    await flushPromises()

    expect(createProviderMock).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Qiniu',
        adapterType: 'openai_compatible',
        baseUrl: 'https://api.qnaigc.com/v1',
        apiKey: 'sk-qiniu-test-key-12345',
      }),
    )
  })
})
