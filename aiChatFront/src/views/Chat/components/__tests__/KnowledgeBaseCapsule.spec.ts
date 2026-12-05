import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import KnowledgeBaseCapsule from '../KnowledgeBaseCapsule.vue'
import { useKnowledgeStore } from '@/stores'

const COMMON_STUBS = {
  'a-popover': {
    template: '<div class="a-popover-stub"><slot /><slot name="content" /></div>',
  },
  'a-tooltip': {
    props: ['title', 'open'],
    template: '<div class="a-tooltip-stub" :data-title="title"><slot /></div>',
  },
  'router-link': {
    template: '<a class="router-link-stub"><slot /></a>',
  },
}

describe('KnowledgeBaseCapsule', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    setActivePinia(createPinia())
  })

  it('默认状态渲染正常，展示胶囊按钮', () => {
    const store = useKnowledgeStore()
    vi.spyOn(store, 'fetchKnowledgeBases').mockResolvedValue([] as any)

    const wrapper = mount(KnowledgeBaseCapsule, {
      props: {
        selectedIds: [],
        disabled: false,
      },
      global: { stubs: COMMON_STUBS },
    })

    expect(wrapper.find('.kb-capsule-btn').exists()).toBe(true)
    expect(wrapper.find('.capsule-label').text()).toBe('知识库')
    expect(wrapper.find('.a-tooltip-stub').attributes('data-title')).toBe(
      '选择知识库 (开启混合 RAG 检索)',
    )
  })

  it('选中知识库时高亮展示计数角标', () => {
    const store = useKnowledgeStore()
    vi.spyOn(store, 'fetchKnowledgeBases').mockResolvedValue([] as any)

    const wrapper = mount(KnowledgeBaseCapsule, {
      props: {
        selectedIds: ['kb-1', 'kb-2'],
      },
      global: { stubs: COMMON_STUBS },
    })

    const btn = wrapper.find('.kb-capsule-btn')
    expect(btn.classes()).toContain('active')
    expect(wrapper.find('.capsule-label').text()).toBe('知识库 (2)')
    expect(wrapper.find('.active-dot').exists()).toBe(true)
    expect(wrapper.find('.a-tooltip-stub').attributes('data-title')).toBe(
      '已挂载 2 个知识库 (点击管理混合 RAG 检索)',
    )
  })

  it('有缓存数据时立即渲染知识库列表，无 loading 抖动', async () => {
    const store = useKnowledgeStore()
    vi.spyOn(store, 'fetchKnowledgeBases').mockResolvedValue([] as any)
    store.knowledgeBases = [
      {
        id: 'kb-test-1',
        name: 'AI研报知识库',
        documentCount: 3,
        chunkCount: 120,
        isActive: true,
      } as any,
    ]

    const wrapper = mount(KnowledgeBaseCapsule, {
      props: {
        selectedIds: [],
      },
      global: { stubs: COMMON_STUBS },
    })

    expect(wrapper.find('.dropdown-loading').exists()).toBe(false)
    expect(wrapper.find('.kb-options-list').exists()).toBe(true)
    expect(wrapper.find('.kb-option-name').text()).toBe('AI研报知识库')
    expect(wrapper.find('.kb-option-stats').text()).toContain('3 文档 · 120 切片')

    await wrapper.find('.kb-option-item').trigger('click')
    expect(wrapper.emitted('update:selectedIds')?.[0]).toEqual([['kb-test-1']])
  })

  it('多知识库时支持挂载计数、实时搜索过滤与一键清空挂载', async () => {
    const store = useKnowledgeStore()
    vi.spyOn(store, 'fetchKnowledgeBases').mockResolvedValue([] as any)
    store.knowledgeBases = [
      { id: 'kb-1', name: '架构文档库', isActive: true, documentCount: 8, chunkCount: 120 },
      { id: 'kb-2', name: '产品规范库', isActive: true, documentCount: 3, chunkCount: 42 },
      { id: 'kb-3', name: '财报指标库', isActive: true, documentCount: 5, chunkCount: 80 },
      { id: 'kb-4', name: '法务合规库', isActive: true, documentCount: 2, chunkCount: 30 },
      { id: 'kb-5', name: '设计系统库', isActive: true, documentCount: 6, chunkCount: 95 },
    ] as any

    const wrapper = mount(KnowledgeBaseCapsule, {
      props: { selectedIds: ['kb-1'] },
      global: { stubs: COMMON_STUBS },
    })

    expect(wrapper.find('.selected-counter').text()).toBe('已挂载 1 / 5')
    expect(wrapper.find('.kb-search-wrap').exists()).toBe(true)

    await wrapper.find('.search-input').setValue('规范')
    expect(wrapper.findAll('.kb-option-item')).toHaveLength(1)
    expect(wrapper.find('[data-kb-id="kb-2"]').exists()).toBe(true)

    await wrapper.find('[data-kb-id="kb-2"]').trigger('click')
    expect(wrapper.emitted('update:selectedIds')?.[0]).toEqual([['kb-1', 'kb-2']])

    await wrapper.find('.footer-clear-btn').trigger('click')
    expect(wrapper.emitted('update:selectedIds')?.[1]).toEqual([[]])
  })
})
