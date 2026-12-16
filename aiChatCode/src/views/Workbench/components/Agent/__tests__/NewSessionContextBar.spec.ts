import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAuthStore } from '@/stores/auth'
import { useWorkspaceStore } from '@/stores/workspace'
import NewSessionContextBar from '../NewSessionContextBar.vue'

describe('NewSessionContextBar', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('在新建会话顶部渲染本机环境、当前项目与 Git 分支，并响应项目与分支切换', async () => {
    const authStore = useAuthStore()
    authStore.enterUiPreview()
    const workspaceStore = useWorkspaceStore()
    workspaceStore.hydratePreviewWorkspace()

    const wrapper = mount(NewSessionContextBar, {
      global: {
        stubs: {
          'a-dropdown': { template: '<div><slot /><slot name="overlay" /></div>' },
        },
      },
    })

    expect(wrapper.find('.ctx-pill.is-host').text()).toContain('本机')
    expect(wrapper.find('.ctx-pill.is-project').text()).toContain('aiChatProjects')
    expect(wrapper.find('.ctx-pill.is-branch').text()).toContain('master')

    // 切换当前项目至 Cloud-Notes-Software
    await workspaceStore.switchWorkspaceProject('D:/webstormProjects/Cloud-Notes-Software')
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.ctx-pill.is-project').text()).toContain('Cloud-Notes-Software')
    expect(wrapper.find('.ctx-pill.is-branch').text()).toContain('main')

    // 新建并切换至新分支
    await workspaceStore.checkoutGitBranch('feat/new-session-bar', true)
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.ctx-pill.is-branch').text()).toContain('feat/new-session-bar')
    expect(workspaceStore.gitBranches).toContain('feat/new-session-bar')

    // 搜索唯一匹配已有分支后按 Enter 应切换该分支，而不是误创建新分支
    const branchInput = wrapper.find('.is-branch-panel .ctx-inline-input')
    await branchInput.setValue('offline')
    await branchInput.trigger('keydown.enter')
    await wrapper.vm.$nextTick()
    expect(workspaceStore.gitSummary.branch).toBe('feat/offline-sync')
    expect(workspaceStore.gitBranches).not.toContain('offline')

    // 新增工作区目录并自动置顶
    await workspaceStore.switchWorkspaceProject('D:/webstormProjects/erj-sandbox')
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.ctx-pill.is-project').text()).toContain('erj-sandbox')
    expect(workspaceStore.knownWorkspaces.some((w) => w.name === 'erj-sandbox')).toBe(true)
  })

  it('在 Git 仓库下展示 Worktree 隔离入口并支持提交创建隔离会话', async () => {
    const authStore = useAuthStore()
    authStore.enterUiPreview()
    const workspaceStore = useWorkspaceStore()
    workspaceStore.hydratePreviewWorkspace()
    const agentStore = useAgentTaskStore()

    const createSpy = vi.spyOn(agentStore, 'createWorktreeSession').mockResolvedValue({
      worktreePath: 'C:/AppData/worktrees/demo',
      parentWorkspaceRoot: workspaceStore.workspaceRoot,
      branch: 'wt/feat-isolation',
      baseBranch: 'master',
      createdAt: Date.now(),
    })

    const wrapper = mount(NewSessionContextBar, {
      global: {
        stubs: {
          'a-dropdown': { template: '<div><slot /><slot name="overlay" /></div>' },
        },
      },
    })

    expect(wrapper.find('.is-worktree-pill').text()).toContain('Worktree 隔离')
    const wtInput = wrapper.find('.is-worktree-panel .ctx-inline-input')
    await wtInput.setValue('wt/feat-isolation')
    await wrapper.find('.wt-env-check input').setValue(true)
    await wrapper.find('.wt-create-submit').trigger('click')

    expect(createSpy).toHaveBeenCalledWith({
      branch: 'wt/feat-isolation',
      baseBranch: 'master',
      copyEnvFiles: true,
    })
  })

  it('未打开项目时默认展示「不关联项目」并隐藏分支与 Worktree，且支持随时在项目与不关联项目间切换', async () => {
    const authStore = useAuthStore()
    authStore.enterUiPreview()
    const workspaceStore = useWorkspaceStore()
    const agentStore = useAgentTaskStore()

    const wrapper = mount(NewSessionContextBar, {
      global: {
        stubs: {
          'a-dropdown': { template: '<div><slot /><slot name="overlay" /></div>' },
        },
      },
    })

    // 尚未打开任何项目时，默认显示「不关联项目」并隐藏分支与 Worktree 胶囊
    expect(wrapper.find('.ctx-pill.is-project').text()).toContain('不关联项目')
    expect(wrapper.find('.ctx-pill.is-branch').exists()).toBe(false)
    expect(wrapper.find('.is-worktree-pill').exists()).toBe(false)

    // 打开项目后恢复项目名、分支与 Worktree
    workspaceStore.hydratePreviewWorkspace()
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.ctx-pill.is-project').text()).toContain('aiChatProjects')
    expect(wrapper.find('.ctx-pill.is-branch').exists()).toBe(true)
    expect(wrapper.find('.is-worktree-pill').exists()).toBe(true)

    // 下拉菜单一键切换为「不关联项目」：保留已有项目目录但解绑当前新会话并隐藏分支/Worktree
    await wrapper.find('.is-standalone-opt').trigger('click')
    await wrapper.vm.$nextTick()
    expect(agentStore.isActiveSessionStandalone).toBe(true)
    expect(wrapper.find('.ctx-pill.is-project').text()).toContain('不关联项目')
    expect(wrapper.find('.ctx-pill.is-branch').exists()).toBe(false)
    expect(wrapper.find('.is-worktree-pill').exists()).toBe(false)
    expect(workspaceStore.workspaceRoot).toBeTruthy()
  })
})
