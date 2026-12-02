import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import Sidebar from '../Sidebar.vue'

vi.mock('vue-router', () => ({
  useRouter: () => ({
    push: vi.fn(),
  }),
  useRoute: () => ({
    fullPath: '/chat',
  }),
}))

vi.mock('ant-design-vue', () => ({
  Modal: {
    confirm: vi.fn(),
  },
  message: {
    info: vi.fn(),
  },
}))

const globalStubs = {
  AboutModal: true,
  'a-button': {
    template: '<button><slot /></button>',
  },
  'a-dropdown': {
    template: '<div><slot /><slot name="overlay" /></div>',
  },
  'a-menu': {
    template: '<div><slot /></div>',
  },
  'a-menu-item': {
    template: '<div><slot /></div>',
  },
}

describe('Sidebar', () => {
  it('does not render cumulative charged credits in conversation list', () => {
    const wrapper = mount(Sidebar, {
      props: {
        conversations: [
          {
            id: 'session-1',
            title: '会话一',
            messages: [],
            createdAt: Date.now(),
            updatedAt: Date.now(),
            sessionId: 'session-1',
            usageSummary: {
              lastModel: 'GLM-5',
              totalPromptTokens: 100,
              totalCompletionTokens: 50,
              totalTokens: 150,
              totalEstimatedCost: 0.03,
              totalChargedCredits: 300,
            },
          },
        ],
        currentConversationId: 'session-1',
      },
      global: { stubs: globalStubs },
    })

    expect(wrapper.text()).not.toContain('已扣 300 积分')
  })

  it('groups conversations into 今天, 近 7 天, 更早 and hides empty groups', () => {
    const now = Date.now()
    const dayMs = 86400000

    const wrapper = mount(Sidebar, {
      props: {
        conversations: [
          {
            id: 's-today',
            title: '今天讨论',
            messages: [],
            createdAt: now,
            updatedAt: now,
            knowledgeBaseIds: ['kb-1', 'kb-2'],
          },
          {
            id: 's-recent',
            title: '三天前讨论',
            messages: [],
            createdAt: now - 3 * dayMs,
            updatedAt: now - 3 * dayMs,
          },
          {
            id: 's-earlier',
            title: '二十天前归档',
            messages: [],
            createdAt: now - 20 * dayMs,
            updatedAt: now - 20 * dayMs,
          },
        ],
        currentConversationId: 's-today',
      },
      global: { stubs: globalStubs },
    })

    const labels = wrapper.findAll('.conversation-group-label').map((el) => el.text())
    expect(labels).toEqual(['今天', '近 7 天', '更早'])
    expect(wrapper.find('.kb-session-badge').text()).toContain('2 知识库')

    const todayOnlyWrapper = mount(Sidebar, {
      props: {
        conversations: [
          {
            id: 's-today-only',
            title: '仅今日会话',
            messages: [],
            createdAt: now,
            updatedAt: now,
          },
        ],
        currentConversationId: 's-today-only',
      },
      global: { stubs: globalStubs },
    })

    expect(todayOnlyWrapper.findAll('.conversation-group-label').map((el) => el.text())).toEqual(['今天'])
  })
})
