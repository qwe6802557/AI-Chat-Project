import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useEcosystemStore } from '@/stores/ecosystem'
import { useWorkspaceStore } from '@/stores/workspace'
import AgentComposerBar from '../AgentComposerBar.vue'

describe('AgentComposerBar', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('执行模式与本地权限下拉菜单均采用双行纵排结构并支持切换选中项', async () => {
    const agentStore = useAgentTaskStore()
    const wrapper = mount(AgentComposerBar, {
      global: {
        stubs: {
          'a-dropdown': { template: '<div><slot /><slot name="overlay" /></div>' },
          'a-menu': { template: '<div><slot /></div>' },
          'a-menu-item': { template: '<div><slot /></div>' },
          'a-menu-divider': { template: '<hr />' },
          NewSessionContextBar: { template: '<div />' },
          ContextRingMeter: { template: '<div />' },
        },
      },
    })

    const modeMenu = wrapper.find('.erj-stacked-menu.is-mode-menu')
    expect(modeMenu.exists()).toBe(true)
    expect(modeMenu.find('.erj-sm-head').text()).toBe('执行模式')
    const modeItems = modeMenu.findAll('.erj-sm-item')
    expect(modeItems).toHaveLength(3)
    expect(modeItems[0].find('.erj-sm-title').text()).toBe('Agent')
    expect(modeItems[0].find('.erj-sm-desc').text()).toContain('自主读写')

    await modeItems[1].trigger('click')
    expect(agentStore.mode).toBe('plan')

    const policyMenu = wrapper.find('.erj-stacked-menu.is-policy-menu')
    expect(policyMenu.exists()).toBe(true)
    expect(policyMenu.find('.erj-sm-head').text()).toBe('本地权限')
    const policyItems = policyMenu.findAll('.erj-sm-item')
    expect(policyItems).toHaveLength(3)
    expect(policyItems[0].find('.erj-sm-title').text()).toBe('严格确认')
    expect(policyItems[2].find('.erj-sm-title').text()).toBe('完全访问')

    await policyItems[2].trigger('click')
    expect(agentStore.permissionMode).toBe('turbo')
  })

  it('键入 / 触发技能匹配弹层时展示无斜杠指令名+紧贴说明、默认高亮首项并支持方向键/Enter/Esc 导航', async () => {
    const agentStore = useAgentTaskStore()
    const workspaceStore = useWorkspaceStore()
    workspaceStore.workspaceRoot = '/repo'
    workspaceStore.fileTree = [
      {
        name: 'src',
        path: '/repo/src',
        relativePath: 'src',
        type: 'directory',
        children: [
          {
            name: 'components',
            path: '/repo/src/components',
            relativePath: 'src/components',
            type: 'directory',
            children: [],
          },
        ],
      },
    ]
    const wrapper = mount(AgentComposerBar, {
      global: {
        stubs: {
          'a-dropdown': { template: '<div><slot /><slot name="overlay" /></div>' },
          'a-menu': { template: '<div><slot /></div>' },
          'a-menu-item': { template: '<div><slot /></div>' },
          'a-menu-divider': { template: '<hr />' },
          NewSessionContextBar: { template: '<div />' },
          ContextRingMeter: { template: '<div />' },
        },
      },
    })

    const textarea = wrapper.find('.composer-textarea')
    await textarea.setValue('/')
    const rows = wrapper.findAll('.mention-popover .slash-item')
    expect(rows.length).toBeGreaterThanOrEqual(5)
    expect(rows[0].classes()).toContain('active')
    expect(rows[0].find('.match-name').text()).toBe('plan')
    expect(rows[0].find('.match-desc').text()).toContain('Plan')

    // 向下切换至第 2 项并按 Enter 选中
    await textarea.trigger('keydown', { key: 'ArrowDown' })
    expect(wrapper.findAll('.mention-popover .slash-item')[1].classes()).toContain('active')
    await textarea.trigger('keydown', { key: 'Enter' })
    expect(agentStore.mode).toBe('ask')
    expect((textarea.element as HTMLTextAreaElement).value).toContain('未提交改动')

    // 再次输入 @ 触发引用匹配（目录行展示相对路径），按 Escape 关闭弹层
    await textarea.setValue('@')
    const mentionRows = wrapper.findAll('.mention-popover .mention-item')
    expect(mentionRows.length).toBeGreaterThanOrEqual(4)
    const nestedDirRow = mentionRows.find((r) => r.find('.match-name').text() === 'components')
    expect(nestedDirRow?.find('.match-desc').text()).toBe('src/components/')
    await textarea.trigger('keydown', { key: 'Escape' })
    expect(wrapper.find('.mention-popover').exists()).toBe(false)
  })

  it('点击 + 号按钮在输入舱上方展开全宽横向单行快捷浮层，支持选技能与切换 @ 引用', async () => {
    const agentStore = useAgentTaskStore()
    const workspaceStore = useWorkspaceStore()
    workspaceStore.workspaceRoot = '/repo'
    const wrapper = mount(AgentComposerBar, {
      global: {
        stubs: {
          'a-dropdown': { template: '<div><slot /><slot name="overlay" /></div>' },
          'a-menu': { template: '<div><slot /></div>' },
          'a-menu-item': { template: '<div><slot /></div>' },
          'a-menu-divider': { template: '<hr />' },
          NewSessionContextBar: { template: '<div />' },
          ContextRingMeter: { template: '<div />' },
        },
      },
    })

    const plusBtn = wrapper.find('.ghost-plus-btn')
    await plusBtn.trigger('click')
    const plusPopover = wrapper.find('.mention-popover.plus-popover')
    expect(plusPopover.exists()).toBe(true)
    const items = plusPopover.findAll('.plus-item')
    expect(items.length).toBeGreaterThanOrEqual(6)
    expect(items[0].classes()).toContain('active')
    expect(items[0].find('.match-name').text()).toBe('plan')

    // 点击「引用上下文」自动关闭 + 浮层并填入 @ 触发引用匹配浮层
    await items[items.length - 1].trigger('mousedown')
    expect(wrapper.find('.plus-popover').exists()).toBe(false)
    expect((wrapper.find('.composer-textarea').element as HTMLTextAreaElement).value).toBe('@')
    expect(wrapper.findAll('.mention-popover .mention-item').length).toBeGreaterThanOrEqual(2)

    // 重新点击 + 选择首项内置技能 plan
    await plusBtn.trigger('click')
    await wrapper.findAll('.plus-popover .plus-item')[0].trigger('mousedown')
    expect(wrapper.find('.plus-popover').exists()).toBe(false)
    expect(agentStore.mode).toBe('plan')
  })

  it('支持句中键入 /skill 联想并原地替换且不误触发文件路径斜杠', async () => {
    const ecosystemStore = useEcosystemStore()
    ecosystemStore.workspaceSkills = [
      {
        name: 'read-aichat',
        description: '从在线云笔记读取最新工作记录',
        scope: 'global',
        relativePath: '~/.gemini/config/skills/read-aichat/SKILL.md',
        resourceFiles: [],
      },
    ]

    const wrapper = mount(AgentComposerBar, {
      global: {
        stubs: {
          'a-dropdown': { template: '<div><slot /><slot name="overlay" /></div>' },
          'a-menu': { template: '<div><slot /></div>' },
          'a-menu-item': { template: '<div><slot /></div>' },
          'a-menu-divider': { template: '<hr />' },
          NewSessionContextBar: { template: '<div />' },
          ContextRingMeter: { template: '<div />' },
        },
      },
    })

    const textarea = wrapper.find('.composer-textarea')
    // 普通文件路径不触发技能浮层
    await textarea.setValue('请检查 src/views/LoginView.vue')
    expect(wrapper.find('.mention-popover').exists()).toBe(false)

    // 句中空格后键入 /read 触发联想，选中后保留前置文本
    await textarea.setValue('深度分析项目并阅读 /read')
    const rows = wrapper.findAll('.mention-popover .slash-item')
    expect(rows).toHaveLength(1)
    expect(rows[0].find('.match-name').text()).toBe('read-aichat')

    await textarea.trigger('keydown', { key: 'Enter' })
    expect((textarea.element as HTMLTextAreaElement).value).toBe(
      '深度分析项目并阅读 /read-aichat ',
    )
  })

  it('粘贴图片后在非视觉模型下展示内联告警条与禁用发送，一键切换视觉模型后立即解锁发送', async () => {
    const agentStore = useAgentTaskStore()
    agentStore.models = [
      {
        id: 'm-text',
        modelId: 'deepseek/deepseek-v3',
        modelName: 'DeepSeek V3',
        supportsVision: false,
        isActive: true,
      },
      {
        id: 'm-vision',
        modelId: 'anthropic/claude-sonnet-4',
        modelName: 'Claude Sonnet 4',
        supportsVision: true,
        isActive: true,
      },
    ]
    agentStore.selectedModelId = 'deepseek/deepseek-v3'

    const wrapper = mount(AgentComposerBar, {
      global: {
        stubs: {
          'a-dropdown': { template: '<div><slot /><slot name="overlay" /></div>' },
          'a-menu': { template: '<div><slot /></div>' },
          'a-menu-item': { template: '<div><slot /></div>' },
          'a-menu-divider': { template: '<hr />' },
          NewSessionContextBar: { template: '<div />' },
          ContextRingMeter: { template: '<div />' },
          ImageLightboxModal: { template: '<div />' },
        },
      },
    })

    // 模型菜单中应为支持视觉的模型标注视觉微标
    expect(wrapper.findAll('.erj-pop-vision')).toHaveLength(1)

    // 通过隐藏文件选择器模拟添加合法 1×1 PNG 截图
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    const pngBytes = Uint8Array.from(atob(pngBase64), (c) => c.charCodeAt(0))
    const fakeFile = new File([pngBytes], 'console-err.png', { type: 'image/png' })
    const fileInput = wrapper.find('.hidden-file-input')
    Object.defineProperty(fileInput.element, 'files', {
      value: [fakeFile],
      configurable: true,
    })
    await fileInput.trigger('change')
    await new Promise((r) => setTimeout(r, 30))

    // 缩略图胶片轨与非视觉模型告警条同时显现，发送按钮被阻断
    expect(wrapper.find('.image-strip').exists()).toBe(true)
    expect(wrapper.find('.vision-gate-banner').exists()).toBe(true)
    expect(wrapper.find('.vision-gate-banner').text()).toContain('DeepSeek V3')
    expect((wrapper.find('.circle-send-btn').element as HTMLButtonElement).disabled).toBe(true)

    // 点击「切换至 Claude Sonnet 4」一键解锁（即使未输入文字也允许纯图发送）
    await wrapper.find('.vision-switch-btn').trigger('click')
    expect(agentStore.effectiveModelId).toBe('anthropic/claude-sonnet-4')
    expect(wrapper.find('.vision-gate-banner').exists()).toBe(false)
    expect((wrapper.find('.circle-send-btn').element as HTMLButtonElement).disabled).toBe(false)
  })

  it('键入 @kb 时过滤云端知识库并支持插入 kb: 上下文引用标签', async () => {
    const cloudStore = useCloudSyncStore()
    cloudStore.hydratePreviewCloud()

    const wrapper = mount(AgentComposerBar, {
      global: {
        stubs: {
          'a-dropdown': { template: '<div><slot /><slot name="overlay" /></div>' },
          'a-menu': { template: '<div><slot /></div>' },
          'a-menu-item': { template: '<div><slot /></div>' },
          'a-menu-divider': { template: '<hr />' },
          NewSessionContextBar: { template: '<div />' },
          ContextRingMeter: { template: '<div />' },
          ImageLightboxModal: { template: '<div />' },
        },
      },
    })

    const textarea = wrapper.find('.composer-textarea')
    await textarea.setValue('@kb:')
    await wrapper.vm.$nextTick()

    const rows = wrapper.findAll('.mention-popover .mention-item')
    expect(rows.some((r) => r.text().includes('aiChatProjects 架构规范库'))).toBe(true)

    const targetRow = rows.find((r) => r.text().includes('aiChatProjects 架构规范库'))
    await targetRow!.trigger('mousedown')
    await wrapper.vm.$nextTick()

    expect(wrapper.find('.mentioned-strip').text()).toContain('KB:aiChatProjects 架构规范库')
  })
})
