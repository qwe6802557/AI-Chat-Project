<template>
  <div class="channel-card-item" :class="{ 'is-active': isConnected, 'is-pending': isConnecting }">
    <div class="card-main">
      <div class="left-section">
        <div class="channel-avatar" :class="channel.channelType">
          <BrandIcon :name="brandIconName" variant="color" :size="34" />
        </div>

        <div class="channel-meta">
          <div class="name-row">
            <span class="channel-name">{{ channel.instanceName || channel.name }}</span>
          </div>
          <div class="status-row">
            <span class="status-dot" :class="statusColorClass"></span>
            <span class="status-text" :class="statusColorClass">{{ statusText }}</span>
            <span v-if="boundWorkflowName" class="meta-chip meta-chip-role">
              工作流: {{ boundWorkflowName }}
            </span>
            <span v-else-if="channel.roleName" class="meta-chip meta-chip-role">
              角色: {{ channel.roleName }}
            </span>
            <span v-if="channel.boundModelId" class="meta-chip meta-chip-model">
              模型: {{ channel.boundModelId }}
            </span>
          </div>
        </div>
      </div>

      <div class="right-actions">
        <a-button size="small" class="subtle-btn" @click="showAuditModal = true">
          <span>对话日志</span>
        </a-button>

        <a-button size="small" class="subtle-btn" @click="showConfig = !showConfig">
          <span>配置</span>
        </a-button>

        <a-button
          v-if="isConnected"
          size="small"
          class="disconnect-btn"
          :loading="loadingAction"
          @click="handleDisconnect"
        >
          <span>断开</span>
        </a-button>

        <a-button
          v-else-if="!isQrPanelOpen"
          size="small"
          type="primary"
          class="connect-btn"
          :loading="loadingAction"
          @click="handleConnect"
        >
          <span>接入</span>
        </a-button>
      </div>
    </div>

    <!-- 微信内嵌平滑展开扫码区域 -->
    <transition name="fold">
      <div v-if="isQrPanelOpen" class="inline-qr-panel">
        <div class="qr-content-wrapper">
          <div class="qr-frame">
            <template v-if="qrCodeImg">
              <img v-if="isBase64Image" :src="qrCodeImg" alt="微信授权二维码" class="qr-image" />
              <a-qrcode v-else :value="qrCodeImg" :size="108" :bordered="false" />
            </template>
            <div v-else class="qr-loading-box">
              <a-spin tip="生成专属二维码中..." />
            </div>
          </div>

          <div class="qr-info-pane">
            <div class="qr-title-badge">
              <span class="pulse-beacon"></span>
              {{ channel.loginStatus === 'scanned' ? '已扫码，请在手机上点击确认' : '请使用手机微信扫描二维码授权' }}
            </div>
            <p class="qr-desc">采用腾讯微信官方 iLink 智能体协议，授权仅作用于当前实例</p>
            <div class="qr-action-bar">
              <a-button size="small" class="qr-refresh-btn" :loading="loadingQr" @click="refreshQr">
                <template #icon><RefreshCw :size="12" :stroke-width="1.8" /></template>
                刷新二维码
              </a-button>
              <a-button size="small" class="subtle-btn" @click="isExpandingQr = false">收起</a-button>
            </div>
          </div>
        </div>
      </div>
    </transition>

    <!-- 配置面板折叠区域 -->
    <transition name="fold">
      <div v-if="showConfig" class="inline-config-panel">
        <div class="config-grid">
          <!-- 实例备注名 -->
          <div class="config-item">
            <label class="item-label">实例名称</label>
            <a-input
              v-model:value="instanceName"
              placeholder="例如：飞书技术支持机器人"
              size="small"
            />
          </div>

          <!-- 绑定智能体角色 (解耦核心) -->
          <div class="config-item">
            <label class="item-label">绑定智能体角色 (Role)</label>
            <a-select
              v-model:value="selectedRoleId"
              placeholder="选择挂载的角色人设"
              size="small"
              show-search
              option-filter-prop="label"
              style="width: 100%"
              allow-clear
            >
              <a-select-option
                v-for="entry in dedupRoleOptions"
                :key="entry.role.id"
                :value="entry.role.id"
                :label="entry.role.name"
              >
                {{ entry.role.name }}
                {{ entry.role.isDefault ? '(默认)' : '' }}
                {{ entry.collapsedDuplicates > 0 ? `(×${entry.collapsedDuplicates + 1})` : '' }}
              </a-select-option>
            </a-select>
          </div>

          <!-- 可选绑定已发布 DAG 工作流（优先级高于角色） -->
          <div class="config-item">
            <label class="item-label">绑定已发布工作流 (Workflow，可选)</label>
            <a-select
              v-model:value="selectedWorkflowId"
              placeholder="不绑定则走上方角色"
              size="small"
              style="width: 100%"
              allow-clear
            >
              <a-select-option v-for="wf in workflowList" :key="wf.id" :value="wf.id">
                {{ wf.name }} (v{{ wf.version }})
              </a-select-option>
            </a-select>
          </div>

          <!-- QQ 凭据字段 -->
          <div v-if="channel.channelType === 'qq'" class="config-item-full">
            <div class="creds-row">
              <div class="creds-col">
                <label class="item-label">QQ AppID</label>
                <a-input v-model:value="qqAppId" placeholder="开放平台 AppID" size="small" />
              </div>
              <div class="creds-col">
                <label class="item-label">QQ AppSecret</label>
                <a-input-password v-model:value="qqAppSecret" placeholder="开放平台 AppSecret" size="small" />
              </div>
            </div>
          </div>

          <!-- 飞书凭据字段 -->
          <div v-if="channel.channelType === 'feishu'" class="config-item-full">
            <div class="creds-row">
              <div class="creds-col">
                <label class="item-label">飞书 App ID (cli_xxx)</label>
                <a-input v-model:value="feishuAppId" placeholder="飞书开放平台 App ID" size="small" />
              </div>
              <div class="creds-col">
                <label class="item-label">飞书 App Secret</label>
                <a-input-password v-model:value="feishuAppSecret" placeholder="飞书开放平台 App Secret" size="small" />
              </div>
            </div>
          </div>

          <!-- 钉钉凭据字段 -->
          <div v-if="channel.channelType === 'dingtalk'" class="config-item-full">
            <div class="creds-row">
              <div class="creds-col">
                <label class="item-label">钉钉 Client ID (AppKey)</label>
                <a-input v-model:value="dingtalkClientId" placeholder="开放平台 AppKey" size="small" />
              </div>
              <div class="creds-col">
                <label class="item-label">钉钉 Client Secret (AppSecret)</label>
                <a-input-password v-model:value="dingtalkClientSecret" placeholder="开放平台 AppSecret" size="small" />
              </div>
            </div>
          </div>

          <!-- 企业微信智能机器人 (官方 WebSocket 长连接) -->
          <div v-if="channel.channelType === 'wecom_bot'" class="config-item-full">
            <div class="creds-row">
              <div class="creds-col">
                <label class="item-label">企微 Bot ID</label>
                <a-input
                  v-model:value="wecomBotId"
                  :placeholder="channel.credentialsMasked?.botId ? `已配置 (${channel.credentialsMasked.botId})，留空保留原值` : '企业微信智能机器人 Bot ID'"
                  size="small"
                />
              </div>
              <div class="creds-col">
                <label class="item-label">企微 Bot Secret</label>
                <a-input-password
                  v-model:value="wecomSecret"
                  :placeholder="channel.credentialsMasked?.secret ? '已配置密钥，留空保留原值' : '智能机器人 WebSocket Secret'"
                  size="small"
                />
              </div>
            </div>
            <p class="wecom-protocol-hint">
              采用企微官方 API「使用长连接」模式，只需填写 Bot ID 与 Secret，无需配置公网回调域名或 AES 密钥。
            </p>
          </div>
        </div>

        <div class="config-footer">
          <div class="footer-left">
            <a-popconfirm
              v-if="canDelete"
              title="确定删除此机器人实例吗？删除后长连接将立即终止。"
              ok-text="确认删除"
              cancel-text="取消"
              @confirm="handleDeleteInstance"
            >
              <a-button size="small" class="del-btn">
                <template #icon><Trash2 :size="13" :stroke-width="1.7" /></template>
                删除实例
              </a-button>
            </a-popconfirm>
          </div>

          <div class="footer-right">
            <a-button size="small" type="primary" :loading="savingConfig" @click="handleSaveSettings">
              保存配置
            </a-button>
          </div>
        </div>
      </div>
    </transition>

    <!-- 会话记忆与审计日志弹窗 -->
    <ChannelAuditModal
      v-if="showAuditModal"
      v-model:open="showAuditModal"
      :instance="channel"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onUnmounted } from 'vue'
import { message } from 'ant-design-vue'
import { RefreshCw, Trash2 } from 'lucide-vue-next'
import BrandIcon, { type BrandIconName } from '@/components/common/BrandIcon.vue'
import ChannelAuditModal from './ChannelAuditModal.vue'
import type { ChannelInfo, AgentRole } from '@/api/channel'
import {
  toggleInstance,
  updateInstanceSettings,
  deleteInstance,
  getWeixinQrCode,
  toggleChannel,
  updateChannelSettings,
} from '@/api/channel'
import type { BackendAiModel } from '@/api/model'
import type { WorkflowItem } from '@/api/workflow'
import { deduplicateMigratedRoles } from '@/utils/agentRoleFilter'

const props = withDefaults(
  defineProps<{
    channel: ChannelInfo
    modelList: BackendAiModel[]
    roleList?: AgentRole[]
    workflowList?: WorkflowItem[]
    canDelete?: boolean
  }>(),
  {
    roleList: () => [],
    workflowList: () => [],
    canDelete: false,
  },
)

const emit = defineEmits<{
  (e: 'refresh'): void
}>()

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

const qqAppId = ref('')
const qqAppSecret = ref('')
const feishuAppId = ref('')
const feishuAppSecret = ref('')
const dingtalkClientId = ref('')
const dingtalkClientSecret = ref('')
const wecomBotId = ref('')
const wecomSecret = ref('')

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
    emit('refresh')
  } catch (err: any) {
    message.error(err.message || '接入失败')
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
    emit('refresh')
  } catch (err: any) {
    message.error(err.message || '断开失败')
  } finally {
    loadingAction.value = false
  }
}

const refreshQr = async () => {
  try {
    loadingQr.value = true
    const res = await getWeixinQrCode(props.channel.id)
    if (res.data?.qrCodeUrl) {
      qrCodeImg.value = res.data.qrCodeUrl
    }
  } catch (err: any) {
    message.error(err.message || '获取微信扫码凭据失败')
  } finally {
    loadingQr.value = false
  }
}

let pollTimer: ReturnType<typeof setInterval> | null = null

const startQrPolling = () => {
  stopQrPolling()
  pollTimer = setInterval(() => {
    if (isExpandingQr.value && !isConnected.value) {
      emit('refresh')
    }
  }, 3000)
}

const stopQrPolling = () => {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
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
    emit('refresh')
  } catch (err: any) {
    message.error(err.message || '删除实例失败')
  }
}

const handleSaveSettings = async () => {
  try {
    savingConfig.value = true
    const payload: any = {
      instanceName: instanceName.value.trim(),
      roleId: selectedRoleId.value || null,
      workflowId: selectedWorkflowId.value || null,
    }

    if (props.channel.channelType === 'qq' && (qqAppId.value || qqAppSecret.value)) {
      payload.credentials = {
        appId: qqAppId.value,
        appSecret: qqAppSecret.value,
      }
    } else if (props.channel.channelType === 'feishu' && (feishuAppId.value || feishuAppSecret.value)) {
      payload.credentials = {
        appId: feishuAppId.value,
        appSecret: feishuAppSecret.value,
      }
    } else if (
      props.channel.channelType === 'dingtalk' &&
      (dingtalkClientId.value || dingtalkClientSecret.value)
    ) {
      payload.credentials = {
        appId: dingtalkClientId.value,
        appSecret: dingtalkClientSecret.value,
      }
    } else if (
      props.channel.channelType === 'wecom_bot' &&
      (wecomBotId.value.trim() || wecomSecret.value.trim())
    ) {
      payload.credentials = {
        ...(wecomBotId.value.trim() ? { botId: wecomBotId.value.trim() } : {}),
        ...(wecomSecret.value.trim() ? { secret: wecomSecret.value.trim() } : {}),
      }
    }

    if (props.channel.id) {
      await updateInstanceSettings(props.channel.id, payload)
    } else {
      await updateChannelSettings(props.channel.channelType, payload)
    }

    message.success('通道配置保存成功')
    showConfig.value = false
    emit('refresh')
  } catch (err: any) {
    message.error(err.message || '保存配置失败')
  } finally {
    savingConfig.value = false
  }
}
</script>

<style scoped>
.channel-card-item {
  border: 1px solid #e2e5ea;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.025);
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
  overflow: hidden;
  flex-shrink: 0;
  font-family: var(--erj-font-body);
}

.channel-card-item:hover {
  border-color: #cbd5e1;
  box-shadow: 0 6px 18px -6px rgba(15, 23, 42, 0.08);
}

.channel-card-item.is-active {
  border-color: #e2e5ea;
  background: #ffffff;
}

.card-main {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 70px;
  padding: 12px 18px;
  box-sizing: border-box;
  gap: 16px;
}

.left-section {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
}

.channel-avatar {
  width: 38px;
  height: 38px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  flex-shrink: 0;
}

.channel-meta {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.name-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.channel-name {
  font-family: var(--erj-font-display);
  font-size: 14.5px;
  font-weight: 650;
  color: var(--erj-ink-primary);
}

.meta-chip {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 6px;
  background: #f1f5f9;
  color: #475569;
  font-weight: 500;
  line-height: 1.4;
}

.meta-chip-model {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
}

.status-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  display: inline-block;
  flex-shrink: 0;
}

.dot-connected {
  background: #10b981;
  box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.18);
}

.dot-connecting {
  background: #f59e0b;
  box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.22);
  animation: pulse 1.5s infinite;
}

.dot-disconnected {
  background: #94a3b8;
}

.status-text {
  font-size: 12px;
  color: #64748b;
  font-weight: 500;
}

.status-text.dot-connected {
  color: #16a34a;
  background: transparent;
  box-shadow: none;
}

.status-text.dot-connecting {
  color: #d97706;
  background: transparent;
  box-shadow: none;
  animation: none;
}

.status-text.dot-disconnected {
  color: #64748b;
  background: transparent;
}

.right-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.subtle-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 30px;
  padding: 0 12px;
  border-radius: 8px;
  border-color: #e2e8f0;
  background: #ffffff;
  color: #334155;
  font-size: 12.5px;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
}

.subtle-btn:hover {
  border-color: #cbd5e1 !important;
  color: var(--erj-ink-primary) !important;
  background: #f8fafc !important;
}

.disconnect-btn {
  height: 30px;
  padding: 0 12px;
  border-radius: 8px;
  background: #fff1f0;
  border-color: #fecaca;
  color: #dc2626;
  font-size: 12.5px;
  font-weight: 500;
}

.disconnect-btn:hover {
  background: #fee2e2 !important;
  border-color: #fca5a5 !important;
  color: #b91c1c !important;
}

.connect-btn {
  height: 30px;
  padding: 0 12px;
  border-radius: 8px;
  border: none;
  background: #2563eb;
  font-size: 12.5px;
  font-weight: 500;
}

.connect-btn:hover {
  background: linear-gradient(180deg, #2563eb 0%, #1d4ed8 100%) !important;
}

.inline-qr-panel {
  margin: 0 18px 13px;
  border: 1px solid #e6ecf5;
  border-radius: 10px;
  background: #f8fafc;
  padding: 12px 16px;
}

.qr-content-wrapper {
  display: flex;
  align-items: center;
  gap: 18px;
}

.qr-frame {
  width: 120px;
  height: 120px;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  box-shadow: 0 4px 12px -4px rgba(15, 23, 42, 0.08);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.qr-image {
  width: 108px;
  height: 108px;
  object-fit: contain;
}

.qr-refresh-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  border-radius: 8px;
  border-color: #bfdbfe;
  background: #ffffff;
  color: var(--erj-accent);
}

.qr-refresh-btn:hover {
  border-color: var(--erj-accent) !important;
  background: var(--erj-accent-soft) !important;
}

.qr-loading-box {
  display: flex;
  align-items: center;
  justify-content: center;
}

.qr-info-pane {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.qr-title-badge {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.pulse-beacon {
  width: 8px;
  height: 8px;
  background: var(--erj-mint);
  border-radius: 50%;
  box-shadow: 0 0 0 2px rgba(16, 185, 129, 0.25);
  animation: pulse 1.8s infinite;
}

.qr-desc {
  font-size: 12px;
  color: var(--erj-ink-muted);
  margin: 0;
}

.qr-action-bar {
  display: flex;
  gap: 8px;
}

.inline-config-panel {
  border-top: 1px solid var(--erj-surface-subtle);
  background: var(--erj-canvas);
  padding: 16px 20px;
}

.config-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
  margin-bottom: 14px;
}

.config-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.config-item-full {
  grid-column: span 2;
}

.creds-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}

.creds-col {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.item-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--erj-ink-secondary);
}

.wecom-protocol-hint {
  margin: 8px 0 0;
  padding: 6px 10px;
  border-radius: var(--erj-radius-sm);
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  font-size: 11px;
  line-height: 1.5;
  color: var(--erj-ink-muted);
}

.config-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-top: 8px;
  border-top: 1px dashed var(--erj-border);
}

.footer-left {
  display: flex;
  align-items: center;
}

.footer-right {
  display: flex;
  align-items: center;
}

.fold-enter-active,
.fold-leave-active {
  transition: all 0.28s var(--erj-ease-spring);
  max-height: 500px;
}

.fold-enter-from,
.fold-leave-to {
  max-height: 0;
  opacity: 0;
  padding-top: 0;
  padding-bottom: 0;
  overflow: hidden;
}

@keyframes pulse {
  0% {
    transform: scale(0.95);
    opacity: 0.8;
  }
  50% {
    transform: scale(1.1);
    opacity: 1;
  }
  100% {
    transform: scale(0.95);
    opacity: 0.8;
  }
}

.footer-left :deep(.del-btn),
.del-btn {
  color: var(--erj-error) !important;
  border-color: #fecaca !important;
  background-color: var(--erj-surface);
  transition: all 0.2s ease;
}

.footer-left :deep(.del-btn:hover),
.del-btn:hover {
  color: var(--erj-coral) !important;
  border-color: #fca5a5 !important;
  background-color: var(--erj-coral-soft) !important;
}
</style>
