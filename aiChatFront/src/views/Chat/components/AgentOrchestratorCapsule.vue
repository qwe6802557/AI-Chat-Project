<template>
  <a-popover
    v-model:open="isOpen"
    trigger="click"
    placement="top"
    overlay-class-name="orchestrator-capsule-popover"
    :destroy-tooltip-on-hide="false"
  >
    <template #content>
      <div class="orchestrator-dropdown">
        <div class="dropdown-header">
          <span class="title">执行编排模式</span>
          <router-link to="/workflow" class="manage-link" @click="isOpen = false">
            编排工作室
          </router-link>
        </div>

        <button
          type="button"
          :class="['mode-option-item', { selected: !workflowId && !roleId && !isDataSuiteSelected }]"
          @click="selectDefault"
        >
          <div class="option-info">
            <span class="option-name">标准 ReAct 对话</span>
            <span class="option-desc">直连所选大模型、工具插件与知识库</span>
          </div>
          <CheckOutlined v-if="!workflowId && !roleId && !isDataSuiteSelected" class="check-icon" />
        </button>

        <button
          type="button"
          :class="['mode-option-item', { selected: !workflowId && !roleId && isDataSuiteSelected }]"
          @click="selectDataSuite"
        >
          <div class="option-info">
            <span class="option-name">数据分析与 PPT 智能体</span>
            <span class="option-desc">多表格跨表聚合分析 + 双轨原生 PPT 生成（30 积分/次）</span>
          </div>
          <CheckOutlined v-if="!workflowId && !roleId && isDataSuiteSelected" class="check-icon" />
        </button>

        <div v-if="publishedWorkflows.length > 0" class="group-label">已发布 DAG 工作流</div>
        <button
          v-for="wf in publishedWorkflows"
          :key="wf.id"
          type="button"
          :class="['mode-option-item', { selected: workflowId === wf.id }]"
          @click="selectWorkflow(wf.id)"
        >
          <div class="option-info">
            <span class="option-name">{{ wf.name }}</span>
            <span class="option-desc">DAG v{{ wf.version }} · 多节点拓扑执行</span>
          </div>
          <CheckOutlined v-if="workflowId === wf.id" class="check-icon" />
        </button>

        <div v-if="roles.length > 0" class="group-label">智能体角色 / Swarm 团队</div>
        <button
          v-for="role in roles"
          :key="role.id"
          type="button"
          :class="['mode-option-item', { selected: roleId === role.id }]"
          @click="selectRole(role.id)"
        >
          <div class="option-info">
            <span class="option-name">{{ role.name }}</span>
            <span class="option-desc">
              {{ role.isTeam ? '多智能体 Swarm 协同团队' : (role.description || '定制人设与专属工具') }}
            </span>
          </div>
          <CheckOutlined v-if="roleId === role.id" class="check-icon" />
        </button>
      </div>
    </template>

    <a-tooltip :title="activeTooltip" placement="top" :open="isOpen ? false : undefined">
      <button
        type="button"
        :class="['orchestrator-capsule-btn', { active: Boolean(workflowId || roleId), disabled }]"
        :disabled="disabled"
        aria-label="编排模式"
      >
        <ApartmentOutlined class="capsule-icon" />
        <span class="capsule-label">{{ activeButtonLabel }}</span>
        <span v-if="workflowId || roleId" class="active-dot" />
      </button>
    </a-tooltip>
  </a-popover>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ApartmentOutlined, CheckOutlined } from '@ant-design/icons-vue'
import { getActivePinia } from 'pinia'
import { getPublishedWorkflows, type WorkflowItem } from '@/api/workflow'
import { getRoleList, type AgentRole } from '@/api/channel'
import { useToolsStore } from '@/stores/tools'

defineOptions({
  name: 'AgentOrchestratorCapsule',
})

const props = withDefaults(
  defineProps<{
    workflowId?: string | null
    roleId?: string | null
    disabled?: boolean
  }>(),
  {
    workflowId: null,
    roleId: null,
    disabled: false,
  },
)

const emit = defineEmits<{
  'update:workflowId': [id: string | null]
  'update:roleId': [id: string | null]
}>()

const isOpen = ref(false)
const publishedWorkflows = ref<WorkflowItem[]>([])
const roles = ref<AgentRole[]>([])
const toolsStore = getActivePinia() ? useToolsStore() : null

const isDataSuiteSelected = computed(() =>
  Boolean(toolsStore?.isDataPresentationSuiteEnabled()),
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
  if (isDataSuiteSelected.value) {
    return 'PPT 智能体'
  }
  return '编排'
})

const activeTooltip = computed(() => {
  if (props.workflowId) return '当前使用已发布 DAG 工作流执行对话'
  if (props.roleId) return '当前使用选定智能体角色或 Swarm 团队执行对话'
  if (isDataSuiteSelected.value) return '已启用数据分析与 PPT 生成智能体工具套件'
  return '切换 DAG 工作流或智能体团队协同模式'
})

const selectDefault = () => {
  emit('update:workflowId', null)
  emit('update:roleId', null)
  isOpen.value = false
}

const selectDataSuite = () => {
  toolsStore?.enableDataPresentationSuite()
  emit('update:workflowId', null)
  emit('update:roleId', null)
  isOpen.value = false
}

const selectWorkflow = (id: string) => {
  emit('update:roleId', null)
  emit('update:workflowId', id)
  isOpen.value = false
}

const selectRole = (id: string) => {
  emit('update:workflowId', null)
  emit('update:roleId', id)
  isOpen.value = false
}
</script>

<style scoped>
.orchestrator-capsule-btn {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.16s var(--erj-ease-spring);
  white-space: nowrap;
}

.orchestrator-capsule-btn:hover:not(:disabled) {
  border-color: var(--erj-border-strong);
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.orchestrator-capsule-btn.active {
  background: var(--erj-accent-soft);
  border-color: var(--erj-accent-border);
  color: #1d4ed8;
}

.orchestrator-capsule-btn.disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.capsule-icon {
  font-size: 13px;
}

.capsule-label {
  max-width: 110px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.active-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--erj-accent);
}

.orchestrator-dropdown {
  width: 280px;
  max-height: 340px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.dropdown-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--erj-border);
}

.title {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.manage-link {
  font-size: 11px;
  color: var(--erj-accent);
}

.group-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-ink-subtle);
  margin-top: 4px;
}

.mode-option-item {
  width: 100%;
  background: transparent;
  text-align: left;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 9px;
  border-radius: 7px;
  border: 1px solid transparent;
  cursor: pointer;
}

.mode-option-item:hover {
  background: var(--erj-surface-subtle);
}

.mode-option-item.selected {
  background: var(--erj-accent-soft);
  border-color: var(--erj-accent-border);
}

.option-info {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.option-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.option-desc {
  font-size: 11px;
  color: var(--erj-ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.check-icon {
  color: var(--erj-accent);
  font-size: 12px;
  flex-shrink: 0;
}
</style>
