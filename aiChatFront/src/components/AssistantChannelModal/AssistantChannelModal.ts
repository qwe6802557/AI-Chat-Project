import { computed, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import {
  createInstance,
  getInstanceList,
  getRoleList,
  type AgentRole,
  type ChannelInfo,
} from '@/api/channel'
import { getActiveModels, type BackendAiModel } from '@/api/model'
import { getPublishedWorkflows, type WorkflowItem } from '@/api/workflow'
import { deduplicateMigratedRoles } from '@/utils/agentRoleFilter'

/** 智能助理接入平台弹窗 Props */
export interface AssistantChannelModalProps {
  open: boolean
}

/** 角色管理子组件暴露实例接口 */
export interface AgentRoleManagerExposed {
  fetchRoles: () => Promise<void>
}

const MODAL_MASK_STYLE = {
  backgroundColor: 'rgba(241, 245, 249, 0.56)',
  backdropFilter: 'blur(8px)',
  WebkitBackdropFilter: 'blur(8px)',
}

/** 智能助理通道实例与角色库协同管理逻辑 */
export function useAssistantChannelModal(props: AssistantChannelModalProps) {
  const activeTab = ref<'channels' | 'roles'>('channels')
  const loading = ref(false)
  const channels = ref<ChannelInfo[]>([])
  const roleList = ref<AgentRole[]>([])
  const workflowList = ref<WorkflowItem[]>([])
  const modelList = ref<BackendAiModel[]>([])
  const roleManagerRef = ref<AgentRoleManagerExposed | null>(null)

  const createModalVisible = ref(false)
  const creatingInstance = ref(false)
  const newInstanceData = ref<{
    channelType: string
    instanceName: string
    roleId?: string
  }>({
    channelType: 'feishu',
    instanceName: '',
    roleId: undefined,
  })

  const dedupRoleOptions = computed(
    () => deduplicateMigratedRoles(roleList.value, newInstanceData.value.roleId || null).items,
  )

  const fetchChannels = async () => {
    try {
      loading.value = true
      const res = await getInstanceList()
      if (res.data) {
        channels.value = res.data
      }
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : '获取接入通道列表失败'
      message.error(detail)
    } finally {
      loading.value = false
    }
  }

  const fetchRoles = async () => {
    try {
      const res = await getRoleList()
      if (res.data) {
        roleList.value = res.data
      }
    } catch {
      // 忽略加载失败
    }
  }

  const fetchModels = async () => {
    try {
      const res = await getActiveModels({ category: 'chat', includeProvider: true })
      if (res.data) {
        modelList.value = res.data
      }
    } catch {
      // 忽略加载失败
    }
  }

  const fetchWorkflows = async () => {
    try {
      const res = await getPublishedWorkflows()
      if (res.data) {
        workflowList.value = res.data
      }
    } catch {
      // 忽略加载失败
    }
  }

  const handleRolesUpdated = () => {
    void fetchRoles()
    void fetchChannels()
  }

  // 统计每种渠道的实例数，若同渠道实例数大于 1 则允许删除
  const canDeleteInstance = (ch: ChannelInfo) => {
    if (!ch.id) return false
    const sameTypeCount = channels.value.filter(
      (item) => item.channelType === ch.channelType,
    ).length
    return sameTypeCount > 1
  }

  const openCreateInstanceModal = () => {
    newInstanceData.value = {
      channelType: 'feishu',
      instanceName: '',
      roleId: roleList.value.find((r) => r.isDefault)?.id || undefined,
    }
    createModalVisible.value = true
  }

  const handleConfirmCreateInstance = async () => {
    if (!newInstanceData.value.instanceName.trim()) {
      message.warning('请输入实例名称')
      return
    }

    try {
      creatingInstance.value = true
      await createInstance({
        channelType: newInstanceData.value.channelType,
        instanceName: newInstanceData.value.instanceName.trim(),
        roleId: newInstanceData.value.roleId || null,
      })
      message.success('通道实例添加成功')
      createModalVisible.value = false
      await fetchChannels()
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : '添加通道实例失败'
      message.error(detail)
    } finally {
      creatingInstance.value = false
    }
  }

  watch(
    () => props.open,
    (val) => {
      if (val) {
        void fetchChannels()
        void fetchRoles()
        void fetchModels()
        void fetchWorkflows()
      }
    },
    { immediate: true },
  )

  return {
    activeTab,
    modalMaskStyle: MODAL_MASK_STYLE,
    loading,
    channels,
    roleList,
    dedupRoleOptions,
    workflowList,
    modelList,
    roleManagerRef,
    createModalVisible,
    creatingInstance,
    newInstanceData,
    fetchChannels,
    handleRolesUpdated,
    canDeleteInstance,
    openCreateInstanceModal,
    handleConfirmCreateInstance,
  }
}
