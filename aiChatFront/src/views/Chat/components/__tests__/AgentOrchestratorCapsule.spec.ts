import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as channelApi from '@/api/channel'
import * as workflowApi from '@/api/workflow'
import { useToolsStore } from '@/stores/tools'
import AgentOrchestratorCapsule from '../AgentOrchestratorCapsule.vue'

describe('AgentOrchestratorCapsule', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    window.localStorage.clear()
    setActivePinia(createPinia())
  })

  it('highlights trigger when PPT data suite is enabled and deduplicates migrated roles', async () => {
    vi.spyOn(workflowApi, 'getPublishedWorkflows').mockResolvedValue({
      code: 0,
      message: 'ok',
      data: [],
    } as any)

    const repeatedRoles = Array.from({ length: 12 }, (_, idx) => ({
      id: `mig-${idx}`,
      name: '微信专属角色',
      description: '从旧通道[微信]自动迁移的角色设定',
      boundModelId: 'kilo-auto/free',
      systemPrompt: '重复迁移人设',
      isDefault: false,
      isTeam: false,
      knowledgeBaseIds: [],
      enabledTools: [],
      createdAt: '2026-12-05T00:00:00Z',
      updatedAt: '2026-12-05T00:00:00Z',
    }))
    vi.spyOn(channelApi, 'getRoleList').mockResolvedValue({
      code: 0,
      message: 'ok',
      data: repeatedRoles,
    } as any)

    const pinia = createPinia()
    setActivePinia(pinia)
    const toolsStore = useToolsStore()
    const wrapper = mount(AgentOrchestratorCapsule, {
      global: {
        plugins: [pinia],
        stubs: {
          'router-link': { template: '<a><slot /></a>' },
          'a-popover': {
            template: '<div><slot /><div class="popover-stub"><slot name="content" /></div></div>',
          },
          'a-tooltip': {
            template: '<div><slot /></div>',
          },
        },
      },
    })

    await flushPromises()

    // 12 条重复迁移角色应自动归并为 1 条代表项
    expect(wrapper.findAll('[data-role-id]')).toHaveLength(1)
    expect(wrapper.find('.dedup-toggle-link').text()).toContain('已归并 11 项重复')

    // 启用数据分析与 PPT 智能体后，触发按钮必须高亮并显示活跃圆点
    expect(wrapper.find('.orchestrator-capsule-btn').classes()).not.toContain('active')
    await wrapper.find('[data-orchestrator-mode="data_ppt_suite"]').trigger('click')
    expect(toolsStore.isDataPresentationSuiteEnabled()).toBe(true)
    expect(wrapper.find('.orchestrator-capsule-btn').classes()).toContain('active')
    expect(wrapper.find('.active-dot').exists()).toBe(true)

    // 切回标准 ReAct 对话时，应同步卸载 PPT 数据套件并取消按钮高亮
    await wrapper.find('[data-orchestrator-mode="default"]').trigger('click')
    expect(toolsStore.isDataPresentationSuiteEnabled()).toBe(false)
    expect(wrapper.find('.orchestrator-capsule-btn').classes()).not.toContain('active')
    expect(wrapper.find('.active-dot').exists()).toBe(false)
  })
})
