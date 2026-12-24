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
          <div class="config-item">
            <label class="item-label">实例名称</label>
            <a-input
              v-model:value="instanceName"
              placeholder="例如：飞书技术支持机器人"
              size="small"
            />
          </div>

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

    <ChannelAuditModal
      v-if="showAuditModal"
      v-model:open="showAuditModal"
      :instance="channel"
    />
  </div>
</template>

<script setup lang="ts">
import { RefreshCw, Trash2 } from 'lucide-vue-next'
import BrandIcon from '@/components/common/BrandIcon.vue'
import type { AgentRole, ChannelInfo } from '@/api/channel'
import type { BackendAiModel } from '@/api/model'
import type { WorkflowItem } from '@/api/workflow'
import ChannelAuditModal from '../ChannelAuditModal'
import { useChannelCardItem } from './ChannelCardItem'

defineOptions({
  name: 'ChannelCardItem',
})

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

const {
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
} = useChannelCardItem(props, () => emit('refresh'))
</script>

<style scoped lang="scss" src="./ChannelCardItem.scss"></style>
