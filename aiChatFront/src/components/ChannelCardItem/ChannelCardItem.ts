import { computed, onUnmounted, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import type { BrandIconName } from '@/components/common/BrandIcon.vue'
import {
  deleteInstance,
  getWeixinQrCode,
  toggleChannel,
  toggleInstance,
  updateChannelSettings,
  updateInstanceSettings,
  type AgentRole,
  type ChannelInfo,
} from '@/api/channel'
import type { BackendAiModel } from '@/api/model'
import type { WorkflowItem } from '@/api/workflow'
import { deduplicateMigratedRoles } from '@/utils/agentRoleFilter'

export interface ChannelCardItemProps {
  channel: ChannelInfo
  modelList: BackendAiModel[]
  roleList?: AgentRole[]
  workflowList?: WorkflowItem[]
  canDelete?: boolean
}

function getErrorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback
}

/**
 * 单通道实例卡片的状态、扫码轮询、启停与配置保存逻辑
 */
export function useChannelCardItem(
  props: ChannelCardItemProps,
  emitRefresh: () => void,
) {
  const loadingAction = ref(false)
  const showConfig = ref(false)
  const showAuditModal = ref(false)
  const isExpandingQr = ref(false)
  const qrCodeImg = ref(props.channel.qrCodeUrl || '')
  const loadingQr = ref(false)
  const savingConfig = ref(false)

  const instanceName = ref(props.channel.instanceName || props.channel.name)
  const selectedRoleId = ref<string | undefined>(props.channel.roleId || undefined)
  const selectedWorkflowId = ref<string | undefined>(props.channel.workflowId || undefined)

  const qqAppId = ref('')
  const qqAppSecret = ref('')
  const feishuAppId = ref('')
  const feishuAppSecret = ref('')
  const dingtalkClientId = ref('')
  const dingtalkClientSecret = ref('')
  const wecomBotId = ref('')
  const wecomSecret = ref('')

  const dedupRoleOptions = computed(() =>
    deduplicateMigratedRoles(props.roleList || [], selectedRoleId.value || null).items,
  )

  const boundWorkflowName = computed(() => {
    if (!props.channel.workflowId) return ''
    return (
      props.workflowList?.find((w) => w.id === props.channel.workflowId)?.name ||
      '已绑定工作流'
    )
  })

  const isWeixin = computed(() => props.channel.channelType === 'weixin')
  const brandIconName = computed<BrandIconName>(() => {
    switch (props.channel.channelType) {
      case 'weixin':
        return 'wechat'
      case 'qq':
        return 'qq'
      case 'feishu':
        return 'feishu'
      case 'dingtalk':
        return 'dingtalk'
      default:
        return 'wecom'
    }
  })

  const isConnected = computed(() => props.channel.status === 'connected')
  const isConnecting = computed(
    () =>
      props.channel.status === 'connecting' ||
      props.channel.loginStatus === 'waiting_scan' ||
      props.channel.loginStatus === 'scanned',
  )
  const isQrPanelOpen = computed(
    () =>
      isWeixin.value &&
      (isExpandingQr.value ||
        props.channel.loginStatus === 'waiting_scan' ||
        props.channel.loginStatus === 'scanned'),
  )
  const isBase64Image = computed(() => qrCodeImg.value?.startsWith('data:image/') || false)

  watch(
    () => props.channel,
    (val) => {
      if (val) {
        instanceName.value = val.instanceName || val.name
        selectedRoleId.value = val.roleId || undefined
        selectedWorkflowId.value = val.workflowId || undefined
        if (val.qrCodeUrl) qrCodeImg.value = val.qrCodeUrl
      }
    },
    { deep: true },
  )

  const statusColorClass = computed(() => {
    if (isConnected.value) return 'dot-connected'
    if (isConnecting.value) return 'dot-connecting'
    return 'dot-disconnected'
  })

  const statusText = computed(() => {
    if (props.channel.loginStatus === 'waiting_scan') return '等待扫码'
    if (props.channel.loginStatus === 'scanned') return '已扫码待确认'
    if (isConnected.value) return '已连接'
    if (isConnecting.value) return '连接中'
    return '未接入'
  })

  const refreshQr = async () => {
    try {
      loadingQr.value = true
      const res = await getWeixinQrCode(props.channel.id)
      if (res.data?.qrCodeUrl) {
        qrCodeImg.value = res.data.qrCodeUrl
      }
    } catch (err: unknown) {
      message.error(getErrorMessage(err, '获取微信扫码凭据失败'))
    } finally {
      loadingQr.value = false
    }
  }

  const handleConnect = async () => {
    if (isWeixin.value) {
      isExpandingQr.value = true
      await refreshQr()
      return
    }

    try {
      loadingAction.value = true
      if (props.channel.id) {
        await toggleInstance(props.channel.id, true)
      } else {
        await toggleChannel(props.channel.channelType, true)
      }
      message.success(`${instanceName.value} 接入服务已启动`)
      emitRefresh()
    } catch (err: unknown) {
      message.error(getErrorMessage(err, '接入失败'))
    } finally {
      loadingAction.value = false
    }
  }

  const handleDisconnect = async () => {
    try {
      loadingAction.value = true
      if (props.channel.id) {
        await toggleInstance(props.channel.id, false)
      } else {
        await toggleChannel(props.channel.channelType, false)
      }
      message.success(`${instanceName.value} 已断开连接`)
      isExpandingQr.value = false
      emitRefresh()
    } catch (err: unknown) {
      message.error(getErrorMessage(err, '断开失败'))
    } finally {
      loadingAction.value = false
    }
  }

  let pollTimer: ReturnType<typeof setInterval> | null = null

  const stopQrPolling = () => {
    if (pollTimer) {
      clearInterval(pollTimer)
      pollTimer = null
    }
  }

  const startQrPolling = () => {
    stopQrPolling()
    pollTimer = setInterval(() => {
      if (isExpandingQr.value && !isConnected.value) {
        emitRefresh()
      }
    }, 3000)
  }

  watch(isExpandingQr, (val) => {
    if (val) startQrPolling()
    else stopQrPolling()
  })

  onUnmounted(() => {
    stopQrPolling()
  })

  const handleDeleteInstance = async () => {
    if (!props.channel.id) return
    try {
      await deleteInstance(props.channel.id)
      message.success('实例已删除')
      emitRefresh()
    } catch (err: unknown) {
      message.error(getErrorMessage(err, '删除实例失败'))
    }
  }

  const buildCredentialsPayload = (): Record<string, string> | undefined => {
    const type = props.channel.channelType
    if (type === 'qq' && (qqAppId.value || qqAppSecret.value)) {
      return { appId: qqAppId.value, appSecret: qqAppSecret.value }
    }
    if (type === 'feishu' && (feishuAppId.value || feishuAppSecret.value)) {
      return { appId: feishuAppId.value, appSecret: feishuAppSecret.value }
    }
    if (type === 'dingtalk' && (dingtalkClientId.value || dingtalkClientSecret.value)) {
      return { appId: dingtalkClientId.value, appSecret: dingtalkClientSecret.value }
    }
    if (type === 'wecom_bot' && (wecomBotId.value.trim() || wecomSecret.value.trim())) {
      return {
        ...(wecomBotId.value.trim() ? { botId: wecomBotId.value.trim() } : {}),
        ...(wecomSecret.value.trim() ? { secret: wecomSecret.value.trim() } : {}),
      }
    }
    return undefined
  }

  const handleSaveSettings = async () => {
    try {
      savingConfig.value = true
      const credentials = buildCredentialsPayload()
      const payload: Parameters<typeof updateInstanceSettings>[1] = {
        instanceName: instanceName.value.trim(),
        roleId: selectedRoleId.value || null,
        workflowId: selectedWorkflowId.value || null,
        ...(credentials ? { credentials } : {}),
      }

      if (props.channel.id) {
        await updateInstanceSettings(props.channel.id, payload)
      } else {
        await updateChannelSettings(props.channel.channelType, payload)
      }

      message.success('通道配置保存成功')
      showConfig.value = false
      emitRefresh()
    } catch (err: unknown) {
      message.error(getErrorMessage(err, '保存配置失败'))
    } finally {
      savingConfig.value = false
    }
  }

  return {
    loadingAction,
    showConfig,
    showAuditModal,
    isExpandingQr,
    qrCodeImg,
    loadingQr,
    savingConfig,
    instanceName,
    selectedRoleId,
    selectedWorkflowId,
    qqAppId,
    qqAppSecret,
    feishuAppId,
    feishuAppSecret,
    dingtalkClientId,
    dingtalkClientSecret,
    wecomBotId,
    wecomSecret,
    dedupRoleOptions,
    boundWorkflowName,
    brandIconName,
    isConnected,
    isConnecting,
    isQrPanelOpen,
    isBase64Image,
    statusColorClass,
    statusText,
    handleConnect,
    handleDisconnect,
    refreshQr,
    handleDeleteInstance,
    handleSaveSettings,
  }
}
