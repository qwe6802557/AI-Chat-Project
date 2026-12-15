import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useAuthStore } from '@/stores/auth'
import { useWorkspaceStore } from '@/stores/workspace'
import ProjectCapabilityHub from '../ProjectCapabilityHub.vue'

describe('ProjectCapabilityHub', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('移除多余的会话分区，项目行无选中态背景，置顶与项目会话互斥去重', async () => {
    const authStore = useAuthStore()
    authStore.enterUiPreview()
    const workspaceStore = useWorkspaceStore()
    workspaceStore.hydratePreviewWorkspace()
    const agentStore = useAgentTaskStore()
    agentStore.hydratePreviewSession()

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
    expect(sectionTitles).toContain('已置顶')
    expect(sectionTitles).toContain('项目')
    expect(sectionTitles).not.toContain('会话')

    // 项目行不应用选中背景态
    const projectHeads = wrapper.findAll('.project-head')
    expect(projectHeads.length).toBeGreaterThan(0)
    expect(projectHeads.every((el) => !el.classes().includes('active'))).toBe(true)

    // 同一会话不同时出现在「已置顶」和「项目」分区
    const pinnedCountBefore = agentStore.pinnedSessions.length
    expect(pinnedCountBefore).toBe(1)
    const activeRows = wrapper.findAll('.session-row.active')
    expect(activeRows).toHaveLength(1)

    // 取消置顶后「已置顶」分区自动隐藏，会话回到对应项目下
    const unpinBtn = wrapper.find('.rail-section .hover-act[title="取消置顶"]')
    await unpinBtn.trigger('click')
    expect(agentStore.pinnedSessions).toHaveLength(0)
    expect(wrapper.findAll('.section-title').map((el) => el.text())).toEqual(['项目'])
  })
})
