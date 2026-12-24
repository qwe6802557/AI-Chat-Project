<template>
  <a-modal
    :open="open"
    width="min(1200px, calc(100vw - 48px))"
    :centered="true"
    :footer="null"
    destroy-on-close
    wrap-class-name="erj-ceramic-modal erj-assistant-modal"
    :mask-style="modalMaskStyle"
    class="assistant-channel-modal"
    @update:open="emit('update:open', $event)"
  >
    <template #title>
      <div class="assistant-modal-title">
        <Network class="assistant-title-icon" :size="23" :stroke-width="1.8" />
        <span class="title-main">智能助理接入平台</span>
        <span class="title-divider" aria-hidden="true" />
        <span class="title-sub">多平台 IM 通道实例与智能体角色编排</span>
      </div>
    </template>

    <div class="assistant-modal-body">
      <div class="modal-tab-nav">
        <a-segmented
          v-model:value="activeTab"
          :options="[
            { label: '接入通道实例', value: 'channels' },
            { label: '智能体角色库', value: 'roles' },
          ]"
          size="middle"
          class="assistant-segmented"
        />
      </div>

      <!-- Tab 1: 通道实例 -->
      <div v-show="activeTab === 'channels'" class="tab-pane-channels">
        <div class="header-intro">
          <p class="intro-desc">
            接入通道与机器人实例 · 支持同一平台接入多个机器人实例，每个实例可独立绑定不同的智能体人设角色或已发布工作流
          </p>
          <div class="intro-right">
            <a-button type="primary" size="small" class="cobalt-add-btn" @click="openCreateInstanceModal">
              <template #icon><Plus :size="14" :stroke-width="1.9" /></template>
              <span>添加新实例</span>
            </a-button>
            <a-button size="small" class="ceramic-refresh-btn" :loading="loading" @click="fetchChannels">
              <template #icon><RefreshCw :size="13" :stroke-width="1.8" /></template>
              <span>刷新</span>
            </a-button>
          </div>
        </div>

        <!-- 骨架屏 / 通道实例列表 -->
        <div v-if="loading && channels.length === 0" class="loading-skeleton">
          <a-skeleton active :paragraph="{ rows: 4 }" />
        </div>

        <div v-else class="channels-stack">
          <ChannelCardItem
            v-for="ch in channels"
            :key="ch.id || ch.channelType"
            :channel="ch"
            :model-list="modelList"
            :role-list="roleList"
            :workflow-list="workflowList"
            :can-delete="canDeleteInstance(ch)"
            @refresh="fetchChannels"
          />
        </div>
      </div>

      <!-- Tab 2: 智能体角色库 -->
      <div v-show="activeTab === 'roles'" class="tab-pane-roles">
        <AgentRoleManager
          ref="roleManagerRef"
          :model-list="modelList"
          @roles-updated="handleRolesUpdated"
        />
      </div>
    </div>

    <!-- 添加新通道实例弹窗 -->
    <a-modal
      :open="createModalVisible"
      title="添加机器人通道实例"
      width="480px"
      :confirm-loading="creatingInstance"
      @ok="handleConfirmCreateInstance"
      @cancel="createModalVisible = false"
    >
      <div class="create-instance-form">
        <div class="form-row">
          <label class="form-label required">接入渠道类型</label>
          <a-select v-model:value="newInstanceData.channelType" style="width: 100%">
            <a-select-option value="feishu">飞书机器人 (官方 WebSocket)</a-select-option>
            <a-select-option value="dingtalk">钉钉机器人 (Stream 模式)</a-select-option>
            <a-select-option value="qq">QQ 机器人 (官方开放平台)</a-select-option>
            <a-select-option value="wecom_bot">企微智能机器人</a-select-option>
            <a-select-option value="weixin">微信 (iLink 协议)</a-select-option>
          </a-select>
        </div>

        <div class="form-row">
          <label class="form-label required">实例备注名称</label>
          <a-input
            v-model:value="newInstanceData.instanceName"
            placeholder="例如：飞书技术支持机器人、钉钉HR助手..."
            :maxlength="50"
          />
        </div>

        <div class="form-row">
          <label class="form-label">绑定智能体角色</label>
          <a-select
            v-model:value="newInstanceData.roleId"
            placeholder="请选择预设角色人设 (可选)"
            show-search
            option-filter-prop="label"
            allow-clear
            style="width: 100%"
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
      </div>
    </a-modal>
  </a-modal>
</template>

<script setup lang="ts">
import { Network, Plus, RefreshCw } from 'lucide-vue-next'
import AgentRoleManager from '../AgentRoleManager'
import ChannelCardItem from '../ChannelCardItem'
import {
  useAssistantChannelModal,
  type AssistantChannelModalProps,
} from './AssistantChannelModal'

defineOptions({
  name: 'AssistantChannelModal',
})

const props = defineProps<AssistantChannelModalProps>()

const emit = defineEmits<{
  (e: 'update:open', val: boolean): void
}>()

const {
  activeTab,
  modalMaskStyle,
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
} = useAssistantChannelModal(props)
</script>

<style scoped lang="scss" src="./AssistantChannelModal.scss"></style>
