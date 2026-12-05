/**
 * 智能体角色去重归并、检索过滤与最新内置工具目录映射工具
 * 用于防止历史重复自动迁移角色撑爆编排浮层与角色库列表，同时统一 9 款真实内置工具
 */
import type { AgentRole } from '@/api/channel'
import { DEFAULT_TOOLS } from '@/stores/tools'

export interface RoleDisplayItem {
  role: AgentRole
  /** 是否属于旧通道自动迁移生成的历史角色 */
  isMigrated: boolean
  /** 若同签名重复迁移角色被归并，记录被隐藏的重复条目数（不含当前代表项） */
  collapsedDuplicates: number
}

export interface RoleDeduplicationResult {
  items: RoleDisplayItem[]
  collapsedCount: number
  migratedCount: number
}

export interface SelectableRoleTool {
  id: string
  title: string
  description: string
}

const LEGACY_TOOL_ALIAS_LABELS: Record<string, string> = {
  web_search: '深度联网 (旧版标识)',
}

/**
 * 判断角色是否为旧通道自动迁移产生的历史角色
 */
export function isMigratedLegacyRole(role: AgentRole): boolean {
  const desc = (role.description || '').trim()
  return desc.includes('从旧通道[') || desc.includes('自动迁移的角色设定')
}

/**
 * 对重复的自动迁移角色按（名称 + 绑定模型 + 人设 Prompt）做去重归并：
 * - 自定义角色、默认助理、Swarm 团队与当前已选中角色 100% 保留不折叠
 * - 同签名重复迁移角色仅保留 1 条代表项并统计 collapsedDuplicates
 */
export function deduplicateMigratedRoles(
  roles: AgentRole[],
  selectedRoleId?: string | null,
): RoleDeduplicationResult {
  const items: RoleDisplayItem[] = []
  const migratedGroupIndex = new Map<string, number>()
  let collapsedCount = 0
  let migratedCount = 0

  for (const role of roles) {
    const isMigrated = isMigratedLegacyRole(role)
    if (isMigrated) {
      migratedCount += 1
    }

    const mustKeepStandalone =
      !isMigrated ||
      Boolean(role.isDefault) ||
      Boolean(role.isTeam) ||
      (Boolean(selectedRoleId) && role.id === selectedRoleId)

    if (mustKeepStandalone) {
      items.push({ role, isMigrated, collapsedDuplicates: 0 })
      continue
    }

    const signature = [
      (role.name || '').trim(),
      (role.boundModelId || '').trim(),
      (role.systemPrompt || '').trim().slice(0, 120),
    ].join('::')

    const existingIdx = migratedGroupIndex.get(signature)
    if (existingIdx !== undefined) {
      items[existingIdx]!.collapsedDuplicates += 1
      collapsedCount += 1
    } else {
      migratedGroupIndex.set(signature, items.length)
      items.push({ role, isMigrated: true, collapsedDuplicates: 0 })
    }
  }

  return { items, collapsedCount, migratedCount }
}

/**
 * 按关键词匹配角色名称、描述、模型 ID 与 System Prompt
 */
export function matchesRoleKeyword(role: AgentRole, rawKeyword: string): boolean {
  const kw = rawKeyword.trim().toLowerCase()
  if (!kw) return true
  return (
    (role.name || '').toLowerCase().includes(kw) ||
    (role.description || '').toLowerCase().includes(kw) ||
    (role.boundModelId || '').toLowerCase().includes(kw) ||
    (role.systemPrompt || '').toLowerCase().includes(kw)
  )
}

/**
 * 返回与插件工具中心 100% 同步的 9 款真实内置工具清单供角色白名单配置
 */
export function getRoleSelectableTools(): SelectableRoleTool[] {
  return DEFAULT_TOOLS.map((tool) => ({
    id: tool.id,
    title: tool.title,
    description: tool.description,
  }))
}

/**
 * 将角色绑定的工具 ID 列表解析为可读中文名称（兼容历史 web_search 旧标识）
 */
export function formatRoleToolTitles(toolIds?: string[] | null): string {
  if (!toolIds || toolIds.length === 0) return ''
  const titleMap = new Map<string, string>(DEFAULT_TOOLS.map((t) => [t.id, t.title]))
  return toolIds
    .map((id) => titleMap.get(id) || LEGACY_TOOL_ALIAS_LABELS[id] || id)
    .join('、')
}
