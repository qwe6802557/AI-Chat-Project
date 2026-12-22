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
import { computed, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { Network, Plus, RefreshCw } from 'lucide-vue-next'
import ChannelCardItem from './ChannelCardItem.vue'
import AgentRoleManager from './AgentRoleManager.vue'
import { deduplicateMigratedRoles } from '@/utils/agentRoleFilter'
import {
  getInstanceList,
  getRoleList,
  createInstance,
  type ChannelInfo,
  type AgentRole,
} from '@/api/channel'
import { getActiveModels, type BackendAiModel } from '@/api/model'
import { getPublishedWorkflows, type WorkflowItem } from '@/api/workflow'

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  (e: 'update:open', val: boolean): void
}>()

const activeTab = ref<'channels' | 'roles'>('channels')
const modalMaskStyle = {
  backgroundColor: 'rgba(241, 245, 249, 0.56)',
  backdropFilter: 'blur(8px)',
  WebkitBackdropFilter: 'blur(8px)',
}
const loading = ref(false)
const channels = ref<ChannelInfo[]>([])
const roleList = ref<AgentRole[]>([])
const dedupRoleOptions = computed(() =>
  deduplicateMigratedRoles(roleList.value, newInstanceData.value.roleId || null).items,
)
const workflowList = ref<WorkflowItem[]>([])
const modelList = ref<BackendAiModel[]>([])
const roleManagerRef = ref<any>(null)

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

const fetchChannels = async () => {
  try {
    loading.value = true
    const res = await getInstanceList()
    if (res.data) {
      channels.value = res.data
    }
  } catch (err: any) {
    message.error(err.message || '获取接入通道列表失败')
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
  fetchRoles()
  fetchChannels()
}

// 统计每种渠道的实例数，若同渠道实例数大于1或为非默认初始渠道则允许删除
const canDeleteInstance = (ch: ChannelInfo) => {
  if (!ch.id) return false
  const sameTypeCount = channels.value.filter((item) => item.channelType === ch.channelType).length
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
  } catch (err: any) {
    message.error(err.message || '添加通道实例失败')
  } finally {
    creatingInstance.value = false
  }
}

watch(
  () => props.open,
  (val) => {
    if (val) {
      fetchChannels()
      fetchRoles()
      fetchModels()
      fetchWorkflows()
    }
  },
  { immediate: true },
)
</script>

<style scoped>
.assistant-modal-title {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.assistant-title-icon {
  color: var(--erj-accent);
  flex-shrink: 0;
}

.title-main {
  font-family: var(--erj-font-display);
  font-size: 18.5px;
  font-weight: 700;
  color: #0f172a;
}

.title-divider {
  width: 1px;
  height: 15px;
  background: #dce3ec;
}

.title-sub {
  font-size: 13px;
  font-weight: 400;
  color: #64748b;
}

.assistant-modal-body {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  max-height: calc(100vh - 150px);
  font-family: var(--erj-font-body);
}

.modal-tab-nav {
  display: flex;
  justify-content: center;
  margin-bottom: 22px;
  flex-shrink: 0;
}

.assistant-segmented {
  background: #eef1f5;
  border-radius: 10px;
  padding: 3px;
  width: 358px;
}

.assistant-segmented :deep(.ant-segmented-item) {
  flex: 1;
}

.assistant-segmented :deep(.ant-segmented-item-label) {
  min-height: 30px;
  line-height: 30px;
  padding: 0 16px;
  font-size: 13px;
}

.assistant-segmented :deep(.ant-segmented-item-selected) {
  font-weight: 600;
  color: #0f172a;
}

.cobalt-add-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  border-radius: 8px;
  border: none;
  background: linear-gradient(180deg, #3b82f6 0%, #2563eb 100%);
  box-shadow: var(--erj-shadow-cta);
}

.ceramic-refresh-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  border-radius: 8px;
  border-color: #e2e8f0;
  background: #ffffff;
  color: var(--erj-ink-secondary);
  box-shadow: var(--erj-shadow-ceramic-btn);
}

.header-intro {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  padding-bottom: 15px;
  margin-bottom: 18px;
  border-bottom: 1px solid #e2e6ec;
  flex-shrink: 0;
}

.intro-desc {
  font-size: 13px;
  color: #64748b;
  margin: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.intro-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.channels-stack {
  display: flex;
  flex-direction: column;
  gap: 11px;
  max-height: min(620px, calc(100vh - 240px));
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  padding: 0 0 2px;
  scrollbar-width: thin;
  scrollbar-color: rgba(148, 163, 184, 0.35) transparent;
  scroll-behavior: smooth;
}

.channels-stack::-webkit-scrollbar {
  width: 6px;
}

.channels-stack::-webkit-scrollbar-button {
  display: none;
}

.channels-stack::-webkit-scrollbar-track {
  background: transparent;
  border-radius: var(--erj-radius-full);
}

.channels-stack::-webkit-scrollbar-thumb {
  background: rgba(148, 163, 184, 0.35);
  border-radius: var(--erj-radius-full);
  transition: background-color 0.2s ease;
}

.channels-stack::-webkit-scrollbar-thumb:hover {
  background: rgba(100, 116, 139, 0.65);
}

.loading-skeleton {
  padding: 20px;
}

.create-instance-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 10px 0;
}

.form-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.form-label {
  font-size: 13px;
  font-weight: 500;
  color: var(--erj-ink-secondary);
}

.form-label.required::after {
  content: ' *';
  color: var(--erj-coral);
}
</style>
