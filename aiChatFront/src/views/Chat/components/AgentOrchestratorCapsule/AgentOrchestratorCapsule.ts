import { computed, onMounted, ref, watch } from 'vue'
import { getActivePinia } from 'pinia'
import { getRoleList, type AgentRole } from '@/api/channel'
import { getPublishedWorkflows, type WorkflowItem } from '@/api/workflow'
import { useToolsStore } from '@/stores/tools'
import {
  deduplicateMigratedRoles,
  matchesRoleKeyword,
  type RoleDisplayItem,
} from '@/utils/agentRoleFilter'

export interface AgentOrchestratorCapsuleProps {
  workflowId?: string | null
  roleId?: string | null
  disabled?: boolean
}

const MAX_COLLAPSED_ROLE_ITEMS = 6

/**
 * 聊天输入区执行编排模式胶囊的状态、角色归并筛选与模式切换逻辑
 */
export function useAgentOrchestratorCapsule(
  props: AgentOrchestratorCapsuleProps,
  emitWorkflowId: (id: string | null) => void,
  emitRoleId: (id: string | null) => void,
) {
  const isOpen = ref(false)
  const publishedWorkflows = ref<WorkflowItem[]>([])
  const roles = ref<AgentRole[]>([])
  const roleSearchQuery = ref('')
  const showMigratedDuplicates = ref(false)
  const expandedRoleList = ref(false)

  const toolsStore = getActivePinia() ? useToolsStore() : null

  const isDataSuiteSelected = computed(() =>
    Boolean(toolsStore?.isDataPresentationSuiteEnabled()),
  )
  const isActivated = computed(() =>
    Boolean(props.workflowId || props.roleId || isDataSuiteSelected.value),
  )

  const dedupResult = computed(() => deduplicateMigratedRoles(roles.value, props.roleId))

  const baseRoleItems = computed<RoleDisplayItem[]>(() => {
    if (showMigratedDuplicates.value) {
      return roles.value.map((role) => ({
        role,
        isMigrated: false,
        collapsedDuplicates: 0,
      }))
    }
    return dedupResult.value.items
  })

  const filteredRoleItems = computed<RoleDisplayItem[]>(() => {
    const kw = roleSearchQuery.value.trim()
    if (!kw) return baseRoleItems.value
    return baseRoleItems.value.filter((entry) => matchesRoleKeyword(entry.role, kw))
  })

  const visibleRoleItems = computed<RoleDisplayItem[]>(() => {
    if (expandedRoleList.value || roleSearchQuery.value.trim()) {
      return filteredRoleItems.value
    }
    return filteredRoleItems.value.slice(0, MAX_COLLAPSED_ROLE_ITEMS)
  })

  const hiddenRoleCount = computed(() =>
    Math.max(0, filteredRoleItems.value.length - visibleRoleItems.value.length),
  )

  const loadOptions = async () => {
    try {
      const [wfRes, roleRes] = await Promise.all([
        getPublishedWorkflows().catch(() => ({ data: [] })),
        getRoleList().catch(() => ({ data: [] })),
      ])
      publishedWorkflows.value = wfRes.data || []
      roles.value = roleRes.data || []
    } catch {
      // 非核心选项容错
    }
  }

  watch(isOpen, (open) => {
    if (open) {
      roleSearchQuery.value = ''
      expandedRoleList.value = false
      void loadOptions()
    }
  })

  onMounted(() => {
    void loadOptions()
  })

  const activeButtonLabel = computed(() => {
    if (props.workflowId) {
      const found = publishedWorkflows.value.find((w) => w.id === props.workflowId)
      return found ? `流程: ${found.name}` : '工作流'
    }
    if (props.roleId) {
      const found = roles.value.find((r) => r.id === props.roleId)
      return found ? `角色: ${found.name}` : '智能体'
    }
    if (isDataSuiteSelected.value) return 'PPT 智能体'
    return '编排'
  })

  const activeModeTag = computed(() => {
    if (props.workflowId) return 'DAG 流程'
    if (props.roleId) return '专属角色'
    if (isDataSuiteSelected.value) return 'PPT 智能体'
    return ''
  })

  const activeTooltip = computed(() => {
    if (props.workflowId) return '当前使用已发布 DAG 工作流执行对话'
    if (props.roleId) return '当前使用选定智能体角色或 Swarm 团队执行对话'
    if (isDataSuiteSelected.value) return '已启用数据分析与 PPT 生成智能体工具套件'
    return '切换 DAG 工作流或智能体团队协同模式'
  })

  const selectDefault = () => {
    if (isDataSuiteSelected.value) {
      toolsStore?.disableDataPresentationSuite()
    }
    emitWorkflowId(null)
    emitRoleId(null)
    isOpen.value = false
  }

  const selectDataSuite = () => {
    toolsStore?.enableDataPresentationSuite()
    emitWorkflowId(null)
    emitRoleId(null)
    isOpen.value = false
  }

  const selectWorkflow = (id: string) => {
    emitRoleId(null)
    emitWorkflowId(id)
    isOpen.value = false
  }

  const selectRole = (id: string) => {
    emitWorkflowId(null)
    emitRoleId(id)
    isOpen.value = false
  }

  return {
    isOpen,
    publishedWorkflows,
    roles,
    roleSearchQuery,
    showMigratedDuplicates,
    expandedRoleList,
    isDataSuiteSelected,
    isActivated,
    dedupResult,
    filteredRoleItems,
    visibleRoleItems,
    hiddenRoleCount,
    activeButtonLabel,
    activeModeTag,
    activeTooltip,
    selectDefault,
    selectDataSuite,
    selectWorkflow,
    selectRole,
  }
}
