import { describe, expect, it } from 'vitest'
import type { AgentRole } from '@/api/channel'
import {
  deduplicateMigratedRoles,
  formatRoleToolTitles,
  getRoleSelectableTools,
  isMigratedLegacyRole,
  matchesRoleKeyword,
} from '../agentRoleFilter'

const makeRole = (overrides: Partial<AgentRole>): AgentRole => ({
  id: 'role-1',
  name: '通用助理',
  description: '',
  boundModelId: 'z-ai/glm-5.4',
  systemPrompt: '你是通用助理',
  isDefault: false,
  isTeam: false,
  knowledgeBaseIds: [],
  enabledTools: [],
  createdAt: '2026-12-05T00:00:00Z',
  updatedAt: '2026-12-05T00:00:00Z',
  ...overrides,
})

describe('agentRoleFilter', () => {
  it('deduplicates repeated migrated legacy roles while keeping custom, team, default, and selected roles', () => {
    const roles: AgentRole[] = [
      makeRole({ id: 'custom-1', name: '架构评审专家', description: '自定义角色' }),
      makeRole({ id: 'team-1', name: 'Swarm 团队', description: '自动迁移的角色设定', isTeam: true }),
      makeRole({ id: 'mig-1', name: '微信专属角色', description: '从旧通道[微信]自动迁移的角色设定', systemPrompt: '猫猫' }),
      makeRole({ id: 'mig-2', name: '微信专属角色', description: '从旧通道[微信]自动迁移的角色设定', systemPrompt: '猫猫' }),
      makeRole({ id: 'mig-3', name: '微信专属角色', description: '从旧通道[微信]自动迁移的角色设定', systemPrompt: '猫猫' }),
      makeRole({ id: 'mig-selected', name: '微信专属角色', description: '从旧通道[微信]自动迁移的角色设定', systemPrompt: '猫猫' }),
    ]

    expect(isMigratedLegacyRole(roles[0]!)).toBe(false)
    expect(isMigratedLegacyRole(roles[2]!)).toBe(true)

    const result = deduplicateMigratedRoles(roles, 'mig-selected')
    expect(result.collapsedCount).toBe(2)
    expect(result.items.map((item) => item.role.id)).toEqual([
      'custom-1',
      'team-1',
      'mig-1',
      'mig-selected',
    ])
    expect(result.items[2]!.collapsedDuplicates).toBe(2)
  })

  it('matches keywords across name, model, and prompt and exposes all 9 real tools with legacy alias support', () => {
    const role = makeRole({
      name: '财报分析师',
      boundModelId: 'qiniu/glm-5.4',
      systemPrompt: '擅长财务报表与 PPT 汇报',
    })
    expect(matchesRoleKeyword(role, 'glm-5.4')).toBe(true)
    expect(matchesRoleKeyword(role, 'ppt')).toBe(true)
    expect(matchesRoleKeyword(role, '不存在')).toBe(false)

    const tools = getRoleSelectableTools()
    expect(tools).toHaveLength(9)
    expect(tools.map((t) => t.id)).toContain('generate_presentation')
    expect(tools.map((t) => t.id)).toContain('web_search_v2')
    expect(formatRoleToolTitles(['web_search', 'generate_presentation'])).toBe(
      '深度联网 (旧版标识)、PPT 生成引擎',
    )
  })
})
