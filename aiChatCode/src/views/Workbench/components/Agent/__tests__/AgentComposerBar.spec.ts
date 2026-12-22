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
          teleport: true,
          NewSessionContextBar: { template: '<div />' },
          ContextRingMeter: { template: '<div />' },
        },
      },
    })

    await wrapper.find('.ghost-mode-btn').trigger('click')
    const modeMenu = wrapper.find('.erj-stacked-menu.is-mode-menu')
    expect(modeMenu.exists()).toBe(true)
    expect(modeMenu.find('.erj-sm-head').text()).toBe('执行模式')
    const modeItems = modeMenu.findAll('.erj-sm-item')
    expect(modeItems).toHaveLength(3)
    expect(modeItems[0].find('.erj-sm-title').text()).toBe('Agent')
    expect(modeItems[0].find('.erj-sm-desc').text()).toContain('自主读写')

    await modeItems[1].trigger('click')
    expect(agentStore.mode).toBe('plan')

    await wrapper.find('.ghost-policy-btn').trigger('click')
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
          teleport: true,
          NewSessionContextBar: { template: '<div />' },
          ContextRingMeter: { template: '<div />' },
          ImageLightboxModal: { template: '<div />' },
        },
      },
    })

    // 打开模型菜单校验支持视觉的模型标注视觉微标
    await wrapper.find('.ghost-model-btn').trigger('click')
    expect(wrapper.findAll('.erj-pop-vision')).toHaveLength(1)
    await wrapper.find('.ghost-model-btn').trigger('click')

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

  it('输入或粘贴长文本时自适应增高并在超出上限后切换内部滚动，清空后回落单行', async () => {
    const prevInnerHeight = window.innerHeight
    Object.defineProperty(window, 'innerHeight', { value: 1000, configurable: true })

    try {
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
      const el = textarea.element as HTMLTextAreaElement
      let mockedScrollHeight = 28
      Object.defineProperty(el, 'scrollHeight', {
        get: () => mockedScrollHeight,
        configurable: true,
      })

      mockedScrollHeight = 148
      await textarea.setValue('第一段要求\n第二段要求\n第三段要求\n第四段要求\n第五段要求')
      await wrapper.vm.$nextTick()
      expect(el.style.height).toBe('148px')
      expect(el.style.overflowY).toBe('hidden')

      mockedScrollHeight = 520
      await textarea.setValue('超长提示词\n'.repeat(24))
      await wrapper.vm.$nextTick()
      expect(el.style.height).toBe('280px')
      expect(el.style.overflowY).toBe('auto')

      mockedScrollHeight = 24
      await textarea.setValue('')
      await wrapper.vm.$nextTick()
      expect(el.style.height).toBe('28px')
      expect(el.style.overflowY).toBe('hidden')
    } finally {
      Object.defineProperty(window, 'innerHeight', {
        value: prevInnerHeight,
        configurable: true,
      })
    }
  })

  it('在长文本段落中间输入 / 可按光标位置触发技能列表、前缀优先排序并原地替换保留后续正文', async () => {
    const ecosystemStore = useEcosystemStore()
    ecosystemStore.workspaceSkills = [
      {
        name: 'debug-stw-web',
        description: 'Web端（STW-WEB）浏览器自动化调试技能',
        scope: 'global',
        relativePath: '~/.gemini/config/skills/DebugStwWeb/SKILL.md',
        resourceFiles: [],
      },
      {
        name: 'record-stw-web-with-notes',
        description: '结项记录到云笔记',
        scope: 'global',
        relativePath: '~/.gemini/config/skills/RecordStwWebWithNotes/SKILL.md',
        resourceFiles: [],
      },
      {
        name: 'stw-web-with-notes',
        description: '读取 STW-WEB 最近工作记录',
        scope: 'global',
        relativePath: '~/.gemini/config/skills/StwWebWithNotes/SKILL.md',
        resourceFiles: [],
      },
      ...Array.from({ length: 18 }, (_, idx) => ({
        name: `alpha-skill-${String(idx + 1).padStart(2, '0')}`,
        description: `辅助技能 ${idx + 1}`,
        scope: 'global' as const,
        relativePath: `~/.gemini/config/skills/alpha-${idx + 1}/SKILL.md`,
        resourceFiles: [],
      })),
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
          ImageLightboxModal: { template: '<div />' },
        },
      },
    })

    const textarea = wrapper.find('.composer-textarea')
    const el = textarea.element as HTMLTextAreaElement

    // 长文本中段键入裸 / 时展开全量技能不截断
    const midSlashText = '深度查看 D:\\newProject\\stw-s2-web 项目代码 和 / 内的文档内容\n后续段落'
    el.value = midSlashText
    const slashPos = midSlashText.indexOf('/') + 1
    el.setSelectionRange(slashPos, slashPos)
    await textarea.trigger('input')
    await wrapper.vm.$nextTick()

    const allRows = wrapper.findAll('.mention-popover .slash-item')
    expect(allRows.length).toBeGreaterThanOrEqual(21)

    // 中段继续键入 /stw，验证前缀命中置顶且带蓝字高亮
    const midQueryText = '深度查看 D:\\newProject\\stw-s2-web 项目代码 和 /stw 内的文档内容\n后续段落'
    el.value = midQueryText
    const queryPos = midQueryText.indexOf('/stw') + 4
    el.setSelectionRange(queryPos, queryPos)
    await textarea.trigger('input')
    await wrapper.vm.$nextTick()

    const filteredRows = wrapper.findAll('.mention-popover .slash-item')
    expect(filteredRows.map((r) => r.find('.match-name').text())).toEqual([
      'stw-web-with-notes',
      'debug-stw-web',
      'record-stw-web-with-notes',
    ])
    expect(filteredRows[0].find('.match-name').classes()).toContain('is-prefix-hit')
    expect(filteredRows[1].find('.match-name').classes()).not.toContain('is-prefix-hit')

    // 回车原地替换 /stw，完整保留后半段正文与单空格
    await textarea.trigger('keydown', { key: 'Enter' })
    await wrapper.vm.$nextTick()
    expect(el.value).toBe(
      '深度查看 D:\\newProject\\stw-s2-web 项目代码 和 /stw-web-with-notes 内的文档内容\n后续段落',
    )
  })

  it('restoreDraft 同步还原撤回文案与图片附件，且粘贴 ERJ 复合图文剪贴板时无损还原多图不重复首图', async () => {
    const pngB64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    const pngUrl = `data:image/png;base64,${pngB64}`

    const wrapper = mount(AgentComposerBar, {
      global: {
        stubs: {
          teleport: true,
          NewSessionContextBar: { template: '<div />' },
          ContextRingMeter: { template: '<div />' },
          ImageLightboxModal: { template: '<div />' },
        },
      },
    })

    const vm = wrapper.vm as unknown as {
      restoreDraft: (prompt: string, images?: unknown[]) => void
    }
    vm.restoreDraft('撤回回填测试', [
      {
        id: 'img_r1',
        name: 'rewound.png',
        mimeType: 'image/png',
        dataBase64: pngB64,
        sizeBytes: 68,
        width: 437,
        height: 436,
        source: 'drop',
        previewDataUrl: pngUrl,
      },
    ])
    await wrapper.vm.$nextTick()

    expect((wrapper.find('.composer-textarea').element as HTMLTextAreaElement).value).toBe(
      '撤回回填测试',
    )
    expect(wrapper.findAll('.image-strip .thumb-tile')).toHaveLength(1)

    // 清空后模拟从 ERJ Code 复合复制粘贴 2 张图 + 原生 image/png 槽位，应只还原 2 张不重复
    await wrapper.find('.image-strip .remove-btn').trigger('click')
    expect(wrapper.findAll('.image-strip .thumb-tile')).toHaveLength(0)

    const clipHtml = `<div data-erj-message-clip="1"><img data-erj-img="1" data-name="p1.png" data-mime="image/png" data-width="100" data-height="100" src="${pngUrl}" /><img data-erj-img="1" data-name="p2.png" data-mime="image/png" data-width="200" data-height="200" src="${pngUrl}" /><p>这是什么</p></div>`
    const fakePngFile = new File([new Uint8Array([137, 80, 78, 71])], 'dup.png', {
      type: 'image/png',
    })
    await wrapper.find('.composer-textarea').trigger('paste', {
      clipboardData: {
        getData: (type: string) =>
          type === 'text/html' ? clipHtml : type === 'text/plain' ? '这是什么' : '',
        items: [
          {
            kind: 'file',
            type: 'image/png',
            getAsFile: () => fakePngFile,
          },
        ],
      },
    })
    await wrapper.vm.$nextTick()

    const tiles = wrapper.findAll('.image-strip .thumb-tile')
    expect(tiles).toHaveLength(2)
    expect(tiles[0]?.attributes('title')).toContain('p1.png')
    expect(tiles[1]?.attributes('title')).toContain('p2.png')
  })
})
