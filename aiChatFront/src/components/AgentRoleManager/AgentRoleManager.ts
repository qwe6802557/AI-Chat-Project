import { computed, onMounted, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import {
  cleanupDuplicateMigratedRoles,
  createRole,
  deleteRole,
  getRoleList,
  updateRole,
  type AgentRole,
} from '@/api/channel'
import { getKnowledgeBases } from '@/api/knowledge'
import type { KnowledgeBaseItem } from '@/interface/knowledge'
import {
  deduplicateMigratedRoles,
  formatRoleToolTitles,
  getRoleSelectableTools,
  isMigratedLegacyRole,
  matchesRoleKeyword,
  type RoleDisplayItem,
} from '@/utils/agentRoleFilter'

export type RoleViewMode = 'dedup' | 'all' | 'team'

const PAGE_SIZE = 8

function getErrorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback
}

/**
 * 智能体角色管理器核心状态与增删改查逻辑
 */
export function useAgentRoleManager(emitRolesUpdated: () => void) {
  const loading = ref(false)
  const roles = ref<AgentRole[]>([])
  const knowledgeBases = ref<KnowledgeBaseItem[]>([])
  const editModalVisible = ref(false)
  const isEditing = ref(false)
  const editingId = ref<string | null>(null)
  const submitting = ref(false)
  const cleaningDuplicates = ref(false)

  const viewMode = ref<RoleViewMode>('dedup')
  const searchQuery = ref('')
  const currentPage = ref(1)

  const formData = ref({
    name: '',
    description: '',
    boundModelId: undefined as string | undefined,
    systemPrompt: '',
    knowledgeBaseIds: [] as string[],
    enabledTools: [] as string[],
    isDefault: false,
    isTeam: false,
    teamSubAgentRoleIds: [] as string[],
    teamRouterStrategy: 'supervisor' as 'supervisor' | 'sequential',
    teamMaxHandoffs: 3,
  })

  const selectableTools = computed(() => {
    const base = getRoleSelectableTools()
    // 兼容编辑历史角色时保留旧 web_search 标识的可读展示
    const currentSelected = formData.value.enabledTools || []
    const extras = currentSelected
      .filter((id) => !base.some((t) => t.id === id))
      .map((id) => ({
        id,
        title: formatRoleToolTitles([id]),
        description: '历史兼容工具标识',
      }))
    return [...base, ...extras]
  })

  const dedupResult = computed(() => deduplicateMigratedRoles(roles.value))
  const teamCount = computed(() => roles.value.filter((r) => Boolean(r.isTeam)).length)

  const baseViewItems = computed<RoleDisplayItem[]>(() => {
    if (viewMode.value === 'dedup') {
      return dedupResult.value.items
    }
    if (viewMode.value === 'team') {
      return roles.value
        .filter((r) => Boolean(r.isTeam))
        .map((role) => ({ role, isMigrated: isMigratedLegacyRole(role), collapsedDuplicates: 0 }))
    }
    return roles.value.map((role) => ({
      role,
      isMigrated: isMigratedLegacyRole(role),
      collapsedDuplicates: 0,
    }))
  })

  const filteredRoleItems = computed<RoleDisplayItem[]>(() => {
    const kw = searchQuery.value.trim()
    if (!kw) return baseViewItems.value
    return baseViewItems.value.filter((entry) => matchesRoleKeyword(entry.role, kw))
  })

  const totalPages = computed(() =>
    Math.max(1, Math.ceil(filteredRoleItems.value.length / PAGE_SIZE)),
  )

  const paginatedRoleItems = computed<RoleDisplayItem[]>(() => {
    const safePage = Math.min(currentPage.value, totalPages.value)
    const start = (safePage - 1) * PAGE_SIZE
    return filteredRoleItems.value.slice(start, start + PAGE_SIZE)
  })

  const teamCandidateRoles = computed(() =>
    dedupResult.value.items
      .map((e) => e.role)
      .filter((item) => !item.isTeam && item.id !== editingId.value),
  )

  watch([viewMode, searchQuery], () => {
    currentPage.value = 1
  })

  watch(totalPages, (pages) => {
    if (currentPage.value > pages) {
      currentPage.value = pages
    }
  })

  const switchViewMode = (mode: RoleViewMode) => {
    viewMode.value = mode
  }

  const resetFilters = () => {
    searchQuery.value = ''
    viewMode.value = 'dedup'
    currentPage.value = 1
  }

  const fetchKnowledgeBases = async () => {
    try {
      const res = await getKnowledgeBases()
      if (res.data) {
        knowledgeBases.value = res.data
      }
    } catch (err: unknown) {
      console.warn('拉取知识库列表异常:', err)
    }
  }

  const getKnowledgeBaseNames = (ids?: string[] | null): string => {
    if (!ids || ids.length === 0) return ''
    const names = ids
      .map((id) => knowledgeBases.value.find((kb) => kb.id === id)?.name)
      .filter(Boolean)
    return names.length > 0 ? `已关联知识库：${names.join('、')}` : '已关联知识库'
  }

  const fetchRoles = async () => {
    try {
      loading.value = true
      const res = await getRoleList()
      if (res.data) {
        roles.value = res.data
      }
    } catch (err: unknown) {
      message.error(getErrorMessage(err, '获取角色列表失败'))
    } finally {
      loading.value = false
    }
  }

  const openCreateModal = () => {
    void fetchKnowledgeBases()
    isEditing.value = false
    editingId.value = null
    formData.value = {
      name: '',
      description: '',
      boundModelId: undefined,
      systemPrompt: '',
      knowledgeBaseIds: [],
      enabledTools: [],
      isDefault: roles.value.length === 0,
      isTeam: false,
      teamSubAgentRoleIds: [],
      teamRouterStrategy: 'supervisor',
      teamMaxHandoffs: 3,
    }
    editModalVisible.value = true
  }

  const openEditModal = (role: AgentRole) => {
    void fetchKnowledgeBases()
    isEditing.value = true
    editingId.value = role.id
    formData.value = {
      name: role.name,
      description: role.description || '',
      boundModelId: role.boundModelId || undefined,
      systemPrompt: role.systemPrompt || '',
      knowledgeBaseIds: Array.isArray(role.knowledgeBaseIds) ? [...role.knowledgeBaseIds] : [],
      enabledTools: Array.isArray(role.enabledTools) ? [...role.enabledTools] : [],
      isDefault: Boolean(role.isDefault),
      isTeam: Boolean(role.isTeam),
      teamSubAgentRoleIds: Array.isArray(role.teamConfig?.subAgentRoleIds)
        ? [...role.teamConfig.subAgentRoleIds]
        : [],
      teamRouterStrategy: role.teamConfig?.routerStrategy || 'supervisor',
      teamMaxHandoffs: role.teamConfig?.maxHandoffs || 3,
    }
    editModalVisible.value = true
  }

  const handleSaveRole = async () => {
    if (!formData.value.name.trim()) {
      message.warning('请输入角色名称')
      return
    }

    try {
      submitting.value = true
      const payload = {
        name: formData.value.name.trim(),
        description: formData.value.description.trim() || null,
        boundModelId: formData.value.boundModelId || null,
        systemPrompt: formData.value.systemPrompt || null,
        knowledgeBaseIds: formData.value.knowledgeBaseIds || [],
        enabledTools: formData.value.enabledTools || [],
        isDefault: formData.value.isDefault,
        isTeam: formData.value.isTeam,
        teamConfig: formData.value.isTeam
          ? {
              subAgentRoleIds: formData.value.teamSubAgentRoleIds,
              routerStrategy: formData.value.teamRouterStrategy,
              maxHandoffs: formData.value.teamMaxHandoffs,
            }
          : null,
      }

      if (isEditing.value && editingId.value) {
        await updateRole(editingId.value, payload)
        message.success('角色更新成功')
      } else {
        await createRole(payload)
        message.success('角色创建成功')
      }
      editModalVisible.value = false
      await fetchRoles()
      emitRolesUpdated()
    } catch (err: unknown) {
      message.error(getErrorMessage(err, '保存角色失败'))
    } finally {
      submitting.value = false
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteRole(id)
      message.success('角色已删除')
      await fetchRoles()
      emitRolesUpdated()
    } catch (err: unknown) {
      message.error(getErrorMessage(err, '删除角色失败'))
    }
  }

  const handleCleanupDuplicates = async () => {
    if (cleaningDuplicates.value) return
    try {
      cleaningDuplicates.value = true
      const res = await cleanupDuplicateMigratedRoles()
      const removed = res.data?.removedCount ?? 0
      if (removed > 0) {
        message.success(
          `已安全清理 ${removed} 项历史重复迁移角色，当前剩余 ${res.data?.remainingTotal ?? 0} 个唯一角色`,
        )
      } else {
        message.info('当前角色库无冗余重复项')
      }
      await fetchRoles()
      emitRolesUpdated()
    } catch (err: unknown) {
      message.error(getErrorMessage(err, '清理重复角色失败'))
    } finally {
      cleaningDuplicates.value = false
    }
  }

  onMounted(() => {
    void fetchRoles()
    void fetchKnowledgeBases()
  })

  return {
    loading,
    roles,
    knowledgeBases,
    editModalVisible,
    isEditing,
    submitting,
    cleaningDuplicates,
    viewMode,
    searchQuery,
    currentPage,
    formData,
    selectableTools,
    dedupResult,
    teamCount,
    filteredRoleItems,
    totalPages,
    paginatedRoleItems,
    teamCandidateRoles,
    formatRoleToolTitles,
    switchViewMode,
    resetFilters,
    getKnowledgeBaseNames,
    fetchRoles,
    openCreateModal,
    openEditModal,
    handleSaveRole,
    handleDelete,
    handleCleanupDuplicates,
  }
}
