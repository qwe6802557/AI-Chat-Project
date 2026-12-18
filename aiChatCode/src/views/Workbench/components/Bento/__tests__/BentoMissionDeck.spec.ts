import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import { useAgentTaskStore } from '@/stores/agentTask'
import BentoMissionDeck from '../BentoMissionDeck.vue'

describe('BentoMissionDeck', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('任务结束且含失败步骤时不再误报执行中，并展示具体文件名与检索目标', () => {
    const agentStore = useAgentTaskStore()
    agentStore.runStatus = 'idle'
    agentStore.messages = [
      {
        id: 'm-1',
        turnId: 't-1',
        role: 'assistant',
        content: '分析完成',
        timestamp: Date.now(),
        status: 'done',
        toolSteps: [
          {
            id: 's1',
            name: 'read_file',
            title: '读取源码文件',
            status: 'success',
            args: { path: 'aiChatCode/src/views/Login/LoginView.vue' },
          },
          {
            id: 's2',
            name: 'grep_search',
            title: '全局代码检索',
            status: 'error',
            args: { query: 'loadCaptcha' },
            error: '未命中',
          },
        ],
      },
    ]

    const wrapper = mount(BentoMissionDeck)
    expect(wrapper.find('.state-chip').text()).toBe('1 项异常')
    expect(wrapper.find('.spin').exists()).toBe(false)

    const labels = wrapper.findAll('.step-name').map((el) => el.text())
    expect(labels).toEqual(['Read LoginView.vue', 'Search loadCaptcha'])
  })
})
