import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '@/stores/auth'
import type { LocalAgentMessage } from '../../../../../../electron/ipc/protocol'
import AgentMessageList from '../AgentMessageList.vue'

describe('AgentMessageList', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('超过 3 步工具调用默认折叠为单行聚合条，点击后可展开全部明细，且支持代码块一键复制', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    const msg: LocalAgentMessage = {
      id: 'ai-1',
      turnId: 't-1',
      role: 'assistant',
      content: '核心示例：\n\n```ts\nconst answer = 42\n```',
      timestamp: Date.now(),
      status: 'done',
      toolSteps: [
        { id: '1', name: 'list_dir', title: '扫描目录', status: 'success', args: {} },
        { id: '2', name: 'read_file', title: '读取文件', status: 'success', args: {} },
        { id: '3', name: 'read_file', title: '读取文件', status: 'success', args: {} },
        { id: '4', name: 'grep_search', title: '检索', status: 'error', args: {} },
      ],
    }

    const wrapper = mount(AgentMessageList, {
      props: { messages: [msg] },
    })

    const toggleBtn = wrapper.find('.tool-group-toggle')
    expect(toggleBtn.exists()).toBe(true)
    expect(toggleBtn.text()).toContain('已执行 4 步工具')
    expect(toggleBtn.text()).toContain('读取 2')
    expect(toggleBtn.text()).toContain('检索 2')
    expect(toggleBtn.text()).toContain('1 项异常')
    expect(wrapper.findAll('.tool-trace')).toHaveLength(0)

    await toggleBtn.trigger('click')
    expect(wrapper.findAll('.tool-trace')).toHaveLength(4)

    const copyBtn = wrapper.find('.erj-code-copy-btn')
    expect(copyBtn.exists()).toBe(true)
    await copyBtn.trigger('click')
    expect(writeText).toHaveBeenCalledWith('const answer = 42')
  })

  it('按 segments 真实时间线交错渲染旁白与工具组，并支持点击文件路径携带行号与上下文 hintPaths 跳转', async () => {
    const msg: LocalAgentMessage = {
      id: 'ai-seg',
      turnId: 't-seg',
      role: 'assistant',
      content: '先读取登录模块。\n\n已定位 `LoginView.vue:142-150`，请看 [auth.ts](aiChatCode/src/stores/auth.ts#L28)。',
      timestamp: Date.now(),
      status: 'done',
      toolSteps: [
        {
          id: 'step-1',
          name: 'read_file',
          title: '读取文件',
          status: 'success',
          args: { path: 'aiChatCode/src/views/Login/LoginView.vue' },
        },
        {
          id: 'step-2',
          name: 'read_file',
          title: '读取文件',
          status: 'success',
          args: { path: 'aiChatCode/src/stores/auth.ts' },
        },
      ],
      segments: [
        { id: 'seg_txt_1', kind: 'text', content: '先读取登录模块。' },
        { id: 'seg_tools_2', kind: 'tools', stepIds: ['step-1', 'step-2'] },
        {
          id: 'seg_txt_3',
          kind: 'text',
          content:
            '已定位 `LoginView.vue:142-150`，请看 [auth.ts](aiChatCode/src/stores/auth.ts#L28)。',
        },
      ],
    }

    const wrapper = mount(AgentMessageList, {
      props: { messages: [msg] },
    })

    const children = wrapper
      .findAll('.assistant-block > .markdown-body, .assistant-block > .tool-steps-stack')
      .map((el) => (el.classes().includes('tool-steps-stack') ? 'tools' : 'text'))
    expect(children).toEqual(['text', 'tools', 'text'])

    const fileRef = wrapper.find('code.erj-file-ref')
    expect(fileRef.exists()).toBe(true)
    await fileRef.trigger('click')

    const fileLink = wrapper.find('a.erj-file-link')
    expect(fileLink.exists()).toBe(true)
    await fileLink.trigger('click')

    const emitted = wrapper.emitted('open-file')
    expect(emitted).toHaveLength(2)
    expect(emitted?.[0]).toEqual([
      'LoginView.vue',
      {
        line: 142,
        endLine: 150,
        column: undefined,
        hintPaths: [
          'aiChatCode/src/views/Login/LoginView.vue',
          'aiChatCode/src/stores/auth.ts',
        ],
      },
    ])
    expect(emitted?.[1]).toEqual([
      'aiChatCode/src/stores/auth.ts',
      {
        line: 28,
        endLine: undefined,
        column: undefined,
        hintPaths: [
          'aiChatCode/src/views/Login/LoginView.vue',
          'aiChatCode/src/stores/auth.ts',
        ],
      },
    ])
  })

  it('用户消息附带图片时渲染自适应图集，点击图片可打开灯箱预览', async () => {
    const userMsg: LocalAgentMessage = {
      id: 'user-img-1',
      turnId: 't-img',
      role: 'user',
      content: '请帮我还原这张卡片间距',
      timestamp: Date.now(),
      status: 'done',
      images: [
        {
          id: 'img_u1',
          name: 'card-spec.png',
          mimeType: 'image/png',
          sizeBytes: 42_000,
          width: 1200,
          height: 800,
          attachmentFileName: 'img_u1.png',
          source: 'paste',
          previewDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
        },
      ],
    }

    const wrapper = mount(AgentMessageList, {
      props: { messages: [userMsg], sessionId: 'sess-img-1' },
      global: { stubs: { teleport: true } },
    })

    expect(wrapper.find('.msg-image-gallery').exists()).toBe(true)
    expect(wrapper.find('.user-prompt-text').text()).toBe('请帮我还原这张卡片间距')

    await wrapper.find('.gallery-card').trigger('click')
    expect(wrapper.find('.lightbox-overlay').exists()).toBe(true)
    expect(wrapper.find('.lightbox-overlay .meta-name').text()).toBe('card-spec.png')
  })

  it('流式输出阶段冻结已完成的上方 Markdown 块 DOM 节点，避免追加新字时整段重建抖动', async () => {
    const initialMsg: LocalAgentMessage = {
      id: 'ai-stream',
      turnId: 't-stream',
      role: 'assistant',
      content: '第一段已经完整结束的说明。\n\n第二段正在流式输出',
      timestamp: Date.now(),
      status: 'streaming',
    }

    const wrapper = mount(AgentMessageList, {
      props: { messages: [initialMsg], isRunning: true },
    })

    const firstParagraphBefore = wrapper.findAll('.md-block')[0].element.firstElementChild
    expect(firstParagraphBefore?.textContent).toContain('第一段已经完整结束的说明')

    await wrapper.setProps({
      messages: [
        {
          ...initialMsg,
          content: '第一段已经完整结束的说明。\n\n第二段正在流式输出更多字符以验证不重建前置块',
        },
      ],
      isRunning: true,
    })

    const firstParagraphAfter = wrapper.findAll('.md-block')[0].element.firstElementChild
    expect(firstParagraphAfter).toBe(firstParagraphBefore)
  })

  it('用户消息展示复制/撤回至此处/编辑消息悬停操作栏，支持复制、撤回事件、原地编辑重发与只读隐藏', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    const userMsg: LocalAgentMessage = {
      id: 'user-act-1',
      turnId: 't-act',
      role: 'user',
      content: '修复 grep_search 缺陷',
      timestamp: Date.now() - 4 * 60_000,
      status: 'done',
    }

    const wrapper = mount(AgentMessageList, {
      props: { messages: [userMsg] },
    })

    const bar = wrapper.find('.user-msg-actions')
    expect(bar.exists()).toBe(true)
    expect(bar.find('.user-msg-age').text()).toBe('4m ago')
    expect(bar.findAll('.user-act-tooltip').map((el) => el.text())).toEqual([
      '复制',
      '撤回至此处',
      '编辑消息',
    ])

    await bar.find('button[aria-label="复制"]').trigger('click')
    expect(writeText).toHaveBeenCalledWith('修复 grep_search 缺陷')

    await bar.find('button[aria-label="撤回至此处"]').trigger('click')
    expect(wrapper.emitted('rewind-message')).toEqual([['user-act-1']])

    await bar.find('button[aria-label="编辑消息"]').trigger('click')
    const editArea = wrapper.find('.user-edit-textarea')
    expect(editArea.exists()).toBe(true)
    await editArea.setValue('修复 grep_search 单文件检索缺陷')
    await editArea.trigger('keydown', { key: 'Enter', ctrlKey: true })
    expect(wrapper.emitted('edit-message')).toEqual([
      ['user-act-1', '修复 grep_search 单文件检索缺陷'],
    ])
    expect(wrapper.find('.user-edit-textarea').exists()).toBe(false)

    // 只读拆分对比面板仅保留复制按钮
    await wrapper.setProps({ allowUserMutations: false })
    expect(wrapper.findAll('.user-act-tooltip').map((el) => el.text())).toEqual(['复制'])
  })

  it('新建会话空态仅展示品牌大图标与按会话稳定且不连续重复的随机欢迎语', async () => {
    const authStore = useAuthStore()
    authStore.user = { id: 'u1', username: 'luoyang' }
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0)

    try {
      const wrapper = mount(AgentMessageList, {
        props: { messages: [], sessionId: 'sess-empty-1' },
      })

      expect(wrapper.find('.launch-logo-img').exists()).toBe(true)
      expect(wrapper.find('.starter-list').exists()).toBe(false)
      expect(wrapper.find('.launch-context-meta').exists()).toBe(false)
      expect(wrapper.find('.empty-shortcuts').exists()).toBe(false)

      const firstGreeting = wrapper.find('.empty-heading').text()
      expect(firstGreeting).toBe('欢迎回来，luoyang。要从哪里继续？')

      // 同一会话重渲染不切换欢迎语
      await wrapper.setProps({ centered: true })
      expect(wrapper.find('.empty-heading').text()).toBe(firstGreeting)

      // 新建会话即便随机命中同索引也自动顺延避免连续撞句
      await wrapper.setProps({ sessionId: 'sess-empty-2' })
      const secondGreeting = wrapper.find('.empty-heading').text()
      expect(secondGreeting.length).toBeGreaterThan(0)
      expect(secondGreeting).not.toBe(firstGreeting)

      // 无用户名时不出现假名兜底
      authStore.user = null
      await wrapper.setProps({ sessionId: 'sess-empty-3' })
      const anonGreeting = wrapper.find('.empty-heading').text()
      expect(anonGreeting.length).toBeGreaterThan(0)
      expect(anonGreeting).not.toContain('luoyang')
    } finally {
      randomSpy.mockRestore()
    }
  })
})
