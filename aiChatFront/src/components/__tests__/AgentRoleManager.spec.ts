import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentRole } from '@/api/channel'

const mockRoles = vi.hoisted(() => ({ list: [] as AgentRole[] }))
const mockCleanupDuplicates = vi.hoisted(() =>
  vi.fn(async () => ({ data: { removedCount: 11, keptCount: 1, remainingTotal: 3 } })),
)

vi.mock('@/api/channel', () => ({
  getRoleList: vi.fn(async () => ({ data: mockRoles.list })),
  createRole: vi.fn(async () => ({ data: {} })),
  updateRole: vi.fn(async () => ({ data: {} })),
  deleteRole: vi.fn(async () => ({ data: {} })),
  cleanupDuplicateMigratedRoles: mockCleanupDuplicates,
}))

vi.mock('@/api/knowledge', () => ({
  getKnowledgeBases: vi.fn(async () => ({ data: [] })),
}))

import AgentRoleManager from '../AgentRoleManager.vue'

function makeRole(overrides: Partial<AgentRole>): AgentRole {
  return {
    id: overrides.id ?? 'r-1',
    userId: 'u-1',
    name: overrides.name ?? '通用助理',
    description: overrides.description ?? '默认角色',
    boundModelId: overrides.boundModelId ?? 'z-ai/glm-5.4',
    systemPrompt: overrides.systemPrompt ?? '你是一个高效助理',
    knowledgeBaseIds: overrides.knowledgeBaseIds ?? [],
    enabledTools: overrides.enabledTools ?? [],
    isDefault: overrides.isDefault ?? false,
    isTeam: overrides.isTeam ?? false,
    teamSubAgentRoleIds: overrides.teamSubAgentRoleIds ?? null,
    teamRouterStrategy: overrides.teamRouterStrategy ?? null,
    teamMaxHandoffs: overrides.teamMaxHandoffs ?? 3,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  }
}

const MANAGER_STUBS = {
  'a-button': {
    template: '<button class="a-btn-stub" @click="$emit(\'click\')"><slot name="icon" /><slot /></button>',
  },
  'a-modal': {
    props: ['open', 'title'],
    template: '<div v-if="open" class="a-modal-stub"><slot /></div>',
  },
  'a-select': {
    props: ['value'],
    template: '<div class="a-select-stub"><slot /></div>',
  },
  'a-select-option': {
    props: ['value'],
    template: '<div class="a-select-option-stub" :data-option-value="value"><slot /></div>',
  },
  'a-input': true,
  'a-textarea': true,
  'a-switch': true,
  'a-input-number': true,
  'a-skeleton': true,
  'a-empty': true,
  'a-tooltip': {
    props: ['title'],
    template: '<span :data-tooltip="title"><slot /></span>',
  },
  'a-popconfirm': {
    emits: ['confirm'],
    template: '<span class="a-popconfirm-stub" @click="$emit(\'confirm\')"><slot /></span>',
  },
}

describe('AgentRoleManager', () => {
  beforeEach(() => {
    const migratedRoles = Array.from({ length: 12 }, (_, idx) =>
      makeRole({
        id: `mig-${idx + 1}`,
        name: '自动迁移助理',
        description: `从旧通道[feishu-${idx + 1}]自动迁移的角色设定`,
        boundModelId: 'z-ai/glm-5.4',
        systemPrompt: '历史迁移提示词',
      }),
    )
    mockRoles.list = [
      makeRole({
        id: 'custom-1',
        name: '首席架构师',
        description: '负责系统架构评审',
        isDefault: true,
        enabledTools: ['web_search_v2', 'generate_presentation'],
      }),
      makeRole({
        id: 'team-1',
        name: '增长投研团队',
        description: 'Swarm 协同投研',
        isTeam: true,
        teamSubAgentRoleIds: ['custom-1'],
      }),
      ...migratedRoles,
    ]
  })

  it('默认进入精选视图自动归并重复迁移角色，切换到全部角色按 8 项分页并支持搜索', async () => {
    const wrapper = mount(AgentRoleManager, {
      props: { modelList: [] },
      global: { stubs: MANAGER_STUBS },
    })
    await flushPromises()

    expect(wrapper.find('.role-count-text').text()).toBe('共 14 个智能体角色')
    expect(wrapper.find('.dedup-summary-pill').text()).toContain('已归并 11 项重复迁移')
    expect(wrapper.findAll('.role-card-item')).toHaveLength(3)

    // 切换至「全部角色」应触发每页 8 条分页
    await wrapper.find('[data-role-view="all"]').trigger('click')
    expect(wrapper.findAll('.role-card-item')).toHaveLength(8)
    expect(wrapper.find('.pagination-info').text()).toContain('第 1 / 2 页 · 共 14 项')

    await wrapper.findAll('.page-btn')[1]!.trigger('click')
    expect(wrapper.findAll('.role-card-item')).toHaveLength(6)
    expect(wrapper.find('.pagination-info').text()).toContain('第 2 / 2 页')

    // 切换至「Swarm 团队」
    await wrapper.find('[data-role-view="team"]').trigger('click')
    expect(wrapper.findAll('.role-card-item')).toHaveLength(1)
    expect(wrapper.text()).toContain('增长投研团队')

    // 搜索过滤
    await wrapper.find('[data-role-view="dedup"]').trigger('click')
    await wrapper.find('.search-input').setValue('架构师')
    expect(wrapper.findAll('.role-card-item')).toHaveLength(1)
    expect(wrapper.text()).toContain('首席架构师')
  })

  it('新建角色弹窗同步全部 9 款内置 ReAct 工具', async () => {
    const wrapper = mount(AgentRoleManager, {
      props: { modelList: [] },
      global: { stubs: MANAGER_STUBS },
    })
    await flushPromises()

    await wrapper.find('.a-btn-stub').trigger('click')
    await flushPromises()

    const modal = wrapper.find('.a-modal-stub')
    expect(modal.exists()).toBe(true)

    const optionValues = modal
      .findAll('.a-select-option-stub')
      .map((node) => node.attributes('data-option-value'))

    expect(optionValues).toEqual(
      expect.arrayContaining([
        'code_interpreter',
        'web_search_v2',
        'calculator',
        'weather',
        'clock_calendar',
        'url_fetcher',
        'inspect_spreadsheets',
        'query_spreadsheets',
        'generate_presentation',
      ]),
    )
  })

  it('存在重复迁移角色时展示一键清理按钮并触发后端清理接口与 roles-updated 事件', async () => {
    mockCleanupDuplicates.mockClear()
    const wrapper = mount(AgentRoleManager, {
      props: { modelList: [] },
      global: { stubs: MANAGER_STUBS },
    })
    await flushPromises()

    const cleanupBtn = wrapper.find('[data-cleanup-duplicates-btn]')
    expect(cleanupBtn.exists()).toBe(true)
    expect(cleanupBtn.text()).toContain('清理 11 项重复')

    await cleanupBtn.trigger('click')
    await flushPromises()

    expect(mockCleanupDuplicates).toHaveBeenCalledTimes(1)
    expect(wrapper.emitted('roles-updated')).toHaveLength(1)
  })
})
