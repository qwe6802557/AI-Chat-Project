import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAuthStore } from '@/stores/auth'
import { useEcosystemStore } from '@/stores/ecosystem'
import { usePluginsStore } from '@/stores/plugins'
import { useWorkspaceStore } from '@/stores/workspace'
import ProjectCapabilityHub from '../ProjectCapabilityHub.vue'

describe('ProjectCapabilityHub', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('展示已置顶、项目与独立会话三分区，互斥去重且支持点击会话 + 新建不关联项目会话', async () => {
    const authStore = useAuthStore()
    authStore.enterUiPreview()
    const workspaceStore = useWorkspaceStore()
    workspaceStore.hydratePreviewWorkspace()
    const agentStore = useAgentTaskStore()
    agentStore.hydratePreviewSession()
    // 注入一条不关联项目的独立会话
    agentStore.sessions = [
      ...agentStore.sessions,
      {
        id: 'standalone-01',
        title: '自由技术问答',
        workspaceRoot: '',
        updatedAt: Date.now() - 60_000,
        messageCount: 2,
        pinned: false,
      },
    ]

    const wrapper = mount(ProjectCapabilityHub, {
      global: {
        stubs: {
          'a-dropdown': { template: '<div><slot /><slot name="overlay" /></div>' },
          'a-menu': { template: '<div><slot /></div>' },
          'a-menu-item': { template: '<div><slot /></div>' },
          'a-menu-divider': { template: '<hr />' },
        },
      },
    })

    const sectionTitles = wrapper.findAll('.section-title').map((el) => el.text())
    expect(sectionTitles).toEqual(['已置顶', '项目', '会话'])

    // 项目行不应用选中背景态
    const projectHeads = wrapper.findAll('.project-head')
    expect(projectHeads.length).toBeGreaterThan(0)
    expect(projectHeads.every((el) => !el.classes().includes('active'))).toBe(true)

    // 独立会话仅出现在「会话」分区，不污染「项目」分区
    expect(wrapper.find('.standalone-section').text()).toContain('自由技术问答')
    expect(agentStore.groupedSessionsByProject.some((g) => !g.workspaceRoot)).toBe(false)

    // 同一会话不同时出现在「已置顶」和「项目」分区
    expect(agentStore.pinnedSessions).toHaveLength(1)
    expect(wrapper.findAll('.session-row.active')).toHaveLength(1)

    // 点击「会话」右侧 + 按钮新建不关联项目自由会话
    await wrapper.find('.is-standalone-plus').trigger('click')
    expect(agentStore.isActiveSessionStandalone).toBe(true)
    expect(agentStore.messages).toHaveLength(0)

    // 取消置顶后「已置顶」分区自动隐藏，保留「项目」与「会话」分区
    const unpinBtn = wrapper.find('.rail-section .hover-act[title="取消置顶"]')
    await unpinBtn.trigger('click')
    expect(agentStore.pinnedSessions).toHaveLength(0)
    expect(wrapper.findAll('.section-title').map((el) => el.text())).toEqual(['项目', '会话'])
  })

  it('左侧「插件」导航徽章仅统计已启用核心插件与已连接 MCP 服务，不随大量全局技能膨胀', async () => {
    const ecosystemStore = useEcosystemStore()
    const pluginsStore = usePluginsStore()

    ecosystemStore.handleRuntimeEvent({
      kind: 'event',
      type: 'skills:catalog-changed',
      catalog: {
        workspaceRoot: '/repo',
        skills: Array.from({ length: 12 }, (_, idx) => ({
          name: `global-skill-${idx + 1}`,
          description: '全局技能',
          scope: 'global',
          relativePath: `skills/global-skill-${idx + 1}/SKILL.md`,
          resourceFiles: [],
        })),
        diagnostics: [],
      },
    })

    const wrapper = mount(ProjectCapabilityHub, {
      global: {
        stubs: {
          'a-dropdown': { template: '<div><slot /><slot name="overlay" /></div>' },
          'a-menu': { template: '<div><slot /></div>' },
          'a-menu-item': { template: '<div><slot /></div>' },
          'a-menu-divider': { template: '<hr />' },
        },
      },
    })

    // 默认 3 个核心内置插件已启用 + 0 个 MCP 服务，忽略 12 个全局技能噪音
    const pluginsBtn = wrapper.find('.nav-row')
    expect(pluginsBtn.find('.eco-count').text()).toBe('3')
    expect(pluginsBtn.attributes('title')).toContain('3 个核心插件已启用')
    expect(pluginsBtn.attributes('title')).toContain('12 项技能与规则')

    // 停用 ERJ PPT 引擎后徽章实时降为 2
    pluginsStore.enabledPluginIds = []
    await wrapper.vm.$nextTick()
    expect(pluginsBtn.find('.eco-count').text()).toBe('2')

    // 连接 1 个 MCP 服务器后徽章实时升为 3
    ecosystemStore.handleRuntimeEvent({
      kind: 'event',
      type: 'mcp:state-changed',
      servers: [
        {
          config: {
            id: 'srv-1',
            name: 'context7',
            transport: 'stdio',
            command: 'npx',
            enabled: true,
          },
          status: 'connected',
          tools: [],
          resources: [],
          resourceTemplates: [],
          prompts: [],
          stderrTail: [],
        },
      ],
    })
    await wrapper.vm.$nextTick()
    expect(pluginsBtn.find('.eco-count').text()).toBe('3')
  })
})
