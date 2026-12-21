import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAuthStore } from '@/stores/auth'
import { useEcosystemStore } from '@/stores/ecosystem'
import { usePluginsStore } from '@/stores/plugins'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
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

    // 通过右键菜单取消置顶后「已置顶」分区自动隐藏，保留「项目」与「会话」分区
    await wrapper.find('.rail-section .session-row').trigger('contextmenu')
    await wrapper.vm.$nextTick()
    const menuItems = Array.from(document.body.querySelectorAll<HTMLButtonElement>('.session-ctx-menu .ctx-item'))
    const unpinItem = menuItems.find((btn) => btn.textContent?.includes('取消置顶当前会话'))
    expect(unpinItem).toBeTruthy()
    unpinItem!.click()
    await wrapper.vm.$nextTick()
    expect(agentStore.pinnedSessions).toHaveLength(0)
    expect(wrapper.findAll('.section-title').map((el) => el.text())).toEqual(['项目', '会话'])
    wrapper.unmount()
  })

  it('支持右键会话呼出上下文菜单并完成行内重命名、标为未读、置顶项目、分支、拆分视图与归档还原', async () => {
    const authStore = useAuthStore()
    authStore.enterUiPreview()
    const workspaceStore = useWorkspaceStore()
    workspaceStore.hydratePreviewWorkspace()
    const agentStore = useAgentTaskStore()
    agentStore.hydratePreviewSession()
    const layoutStore = useWorkbenchLayoutStore()

    const wrapper = mount(ProjectCapabilityHub, {
      attachTo: document.body,
      global: {
        stubs: {
          'a-dropdown': { template: '<div><slot /><slot name="overlay" /></div>' },
          'a-menu': { template: '<div><slot /></div>' },
          'a-menu-item': { template: '<div><slot /></div>' },
          'a-menu-divider': { template: '<hr />' },
        },
      },
    })

    const clickMenuText = async (label: string) => {
      await wrapper.vm.$nextTick()
      const target = Array.from(
        document.body.querySelectorAll<HTMLButtonElement>(
          '.session-ctx-menu .ctx-item, .session-ctx-submenu .ctx-item',
        ),
      ).find((btn) => btn.textContent?.includes(label))
      expect(target, `未找到菜单项: ${label}`).toBeTruthy()
      target!.click()
      await wrapper.vm.$nextTick()
    }

    const firstRow = wrapper.find('.rail-section .session-row')

    // 点击更多按钮展开菜单，再次点击同一按钮收回弹框
    const moreBtn = firstRow.find('.hover-act[title="更多操作"]')
    expect(moreBtn.exists()).toBe(true)
    await moreBtn.trigger('click')
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector('.session-ctx-menu')).toBeTruthy()
    moreBtn.element.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await moreBtn.trigger('click')
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector('.session-ctx-menu')).toBeNull()

    // 重命名
    await firstRow.trigger('contextmenu')
    await clickMenuText('重命名')
    const renameInput = wrapper.find('.session-rename-input')
    expect(renameInput.exists()).toBe(true)
    await renameInput.setValue('AI-CHAT-1221-新名称')
    await renameInput.trigger('keydown', { key: 'Enter' })
    await wrapper.vm.$nextTick()
    expect(agentStore.sessions.some((s) => s.title === 'AI-CHAT-1221-新名称')).toBe(true)

    // 标为未读
    await wrapper.find('.rail-section .session-row').trigger('contextmenu')
    await clickMenuText('标为未读')
    expect(agentStore.sessions.find((s) => s.title === 'AI-CHAT-1221-新名称')?.unread).toBe(true)

    // 置顶整个项目
    await wrapper.find('.rail-section .session-row').trigger('contextmenu')
    await clickMenuText('置顶整个项目')
    expect(workspaceStore.pinnedProjects.length).toBe(1)

    // 拆分视图 -> 向右拆分
    await wrapper.find('.rail-section .session-row').trigger('contextmenu')
    await clickMenuText('拆分视图')
    await clickMenuText('向右拆分')
    expect(layoutStore.secondarySessionPane?.direction).toBe('horizontal')
    expect(layoutStore.secondarySessionPane?.title).toBe('AI-CHAT-1221-新名称')

    // 分支 -> 创建分支会话
    const countBeforeFork = agentStore.sessions.length
    await wrapper.find('.rail-section .session-row').trigger('contextmenu')
    await clickMenuText('分支')
    await clickMenuText('创建分支会话')
    expect(agentStore.sessions.length).toBe(countBeforeFork + 1)

    // 归档与底部已归档分区展开还原
    await wrapper.find('.rail-section .session-row').trigger('contextmenu')
    await clickMenuText('归档')
    expect(agentStore.archivedSessions.length).toBe(1)
    expect(wrapper.find('.archived-section').exists()).toBe(true)
    await wrapper.find('.archive-toggle-head').trigger('click')
    await wrapper.find('.archived-section .session-row').trigger('contextmenu')
    await clickMenuText('取消归档')
    expect(agentStore.archivedSessions.length).toBe(0)

    wrapper.unmount()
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

  it('二级菜单紧贴触发行与一级菜单外侧且在贴近窗口底部时自动向上收敛防裁切', async () => {
    const authStore = useAuthStore()
    authStore.enterUiPreview()
    const workspaceStore = useWorkspaceStore()
    workspaceStore.hydratePreviewWorkspace()
    const agentStore = useAgentTaskStore()
    agentStore.hydratePreviewSession()

    const prevInnerWidth = window.innerWidth
    const prevInnerHeight = window.innerHeight
    Object.defineProperty(window, 'innerWidth', { value: 1200, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: 620, configurable: true })

    const makeRect = (left: number, top: number, width: number, height: number): DOMRect =>
      ({
        left,
        top,
        right: left + width,
        bottom: top + height,
        width,
        height,
        x: left,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect

    const wrapper = mount(ProjectCapabilityHub, {
      attachTo: document.body,
      global: {
        stubs: {
          'a-dropdown': { template: '<div><slot /><slot name="overlay" /></div>' },
          'a-menu': { template: '<div><slot /></div>' },
          'a-menu-item': { template: '<div><slot /></div>' },
          'a-menu-divider': { template: '<hr />' },
        },
      },
    })

    try {
      await wrapper.find('.rail-section .session-row').trigger('contextmenu')
      await wrapper.vm.$nextTick()

      const menuEl = document.body.querySelector<HTMLElement>('.session-ctx-menu')!
      menuEl.getBoundingClientRect = () => makeRect(180, 180, 226, 400)

      const hosts = Array.from(menuEl.querySelectorAll<HTMLElement>('.ctx-sub-host'))
      const copyHost = hosts[0]
      const splitHost = hosts[2]
      copyHost.getBoundingClientRect = () => makeRect(186, 330, 214, 30)
      splitHost.getBoundingClientRect = () => makeRect(186, 560, 214, 30)

      // 空间充足时「复制」二级菜单与触发行齐平（-6px）且紧贴主菜单右侧 3px（6px 留白 + 3px 间隙）
      copyHost.dispatchEvent(new MouseEvent('mouseenter'))
      await wrapper.vm.$nextTick()
      const copySub = copyHost.querySelector<HTMLElement>('.session-ctx-submenu')!
      copySub.getBoundingClientRect = () => makeRect(409, 324, 212, 132)
      copyHost.dispatchEvent(new MouseEvent('mouseenter'))
      await wrapper.vm.$nextTick()
      await wrapper.vm.$nextTick()
      expect(copySub.style.top).toBe('-6px')
      expect(copySub.style.left).toBe('calc(100% + 9px)')

      // 靠近窗口底部时「拆分视图」二级菜单仍留在视口内，仅向上收敛 52px
      splitHost.dispatchEvent(new MouseEvent('mouseenter'))
      await wrapper.vm.$nextTick()
      const splitSub = splitHost.querySelector<HTMLElement>('.session-ctx-submenu')!
      splitSub.getBoundingClientRect = () => makeRect(409, 554, 212, 104)
      splitHost.dispatchEvent(new MouseEvent('mouseenter'))
      await wrapper.vm.$nextTick()
      await wrapper.vm.$nextTick()
      expect(splitSub.style.top).toBe('-52px')
      expect(splitSub.style.left).toBe('calc(100% + 9px)')
    } finally {
      wrapper.unmount()
      Object.defineProperty(window, 'innerWidth', { value: prevInnerWidth, configurable: true })
      Object.defineProperty(window, 'innerHeight', { value: prevInnerHeight, configurable: true })
    }
  })

  it('项目行悬停操作区支持中文菜单、新建会话提示及安全移除项目', async () => {
    const authStore = useAuthStore()
    authStore.enterUiPreview()
    const workspaceStore = useWorkspaceStore()
    workspaceStore.hydratePreviewWorkspace()
    const agentStore = useAgentTaskStore()
    agentStore.hydratePreviewSession()

    const wrapper = mount(ProjectCapabilityHub, {
      attachTo: document.body,
      global: {
        stubs: {
          'a-dropdown': { template: '<div><slot /><slot name="overlay" /></div>' },
          'a-menu': { template: '<div><slot /></div>' },
          'a-menu-item': { template: '<div><slot /></div>' },
          'a-menu-divider': { template: '<hr />' },
        },
      },
    })

    try {
      const firstProject = wrapper.find('.project-head')
      const newBtn = firstProject.find('.is-project-new')
      const menuBtn = firstProject.find('.is-project-menu')
      expect(newBtn.attributes('aria-label')).toBe('在项目中新建会话')
      expect(menuBtn.attributes('aria-label')).toBe('更多项目操作')

      // 悬停 + 按钮弹出中文胶囊提示，点击后创建绑定项目的会话
      await newBtn.trigger('mouseenter')
      await wrapper.vm.$nextTick()
      const tooltip = document.body.querySelector('.project-float-tooltip')
      expect(tooltip?.textContent?.trim()).toBe('在项目中新建会话')
      await newBtn.trigger('click')
      await wrapper.vm.$nextTick()
      expect(agentStore.isActiveSessionStandalone).toBe(false)
      expect(document.body.querySelector('.project-float-tooltip')).toBeNull()

      // 展开项目菜单并验证再次点击同一触发按钮可收回弹框（模拟真实 pointerdown + click 顺序）
      await menuBtn.trigger('click')
      await wrapper.vm.$nextTick()
      expect(document.body.querySelector('.project-ctx-menu')).toBeTruthy()
      menuBtn.element.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      await menuBtn.trigger('click')
      await wrapper.vm.$nextTick()
      expect(document.body.querySelector('.project-ctx-menu')).toBeNull()

      // 再次展开项目菜单并校验 5 项中文文案与置顶状态联动
      await menuBtn.trigger('click')
      await wrapper.vm.$nextTick()
      const labels = Array.from(
        document.body.querySelectorAll('.project-ctx-menu .ctx-item'),
      ).map((el) => el.textContent?.trim())
      expect(labels).toEqual([
        '置顶项目',
        '复制项目名称',
        '项目设置',
        '在文件资源管理器中显示',
        '删除项目',
      ])

      const pinBtn = Array.from(
        document.body.querySelectorAll<HTMLButtonElement>('.project-ctx-menu .ctx-item'),
      ).find((el) => el.textContent?.includes('置顶项目'))!
      pinBtn.click()
      await wrapper.vm.$nextTick()
      expect(workspaceStore.pinnedProjects).toHaveLength(1)

      // 确认删除项目后从项目栏移除，但保留历史会话记录
      const sessionCountBefore = agentStore.sessions.length
      const projectCountBefore = wrapper.findAll('.project-head').length
      await menuBtn.trigger('click')
      await wrapper.vm.$nextTick()
      const removeBtn = Array.from(
        document.body.querySelectorAll<HTMLButtonElement>('.project-ctx-menu .ctx-item'),
      ).find((el) => el.textContent?.includes('删除项目'))!
      removeBtn.click()
      await wrapper.vm.$nextTick()
      const confirmBtn = Array.from(
        document.body.querySelectorAll<HTMLButtonElement>('.remove-proj-btn.is-danger'),
      )[0]
      expect(confirmBtn).toBeTruthy()
      confirmBtn.click()
      await wrapper.vm.$nextTick()
      expect(wrapper.findAll('.project-head').length).toBe(projectCountBefore - 1)
      expect(workspaceStore.hiddenProjects).toHaveLength(1)
      expect(agentStore.sessions.length).toBe(sessionCountBefore)
    } finally {
      wrapper.unmount()
    }
  })
})
