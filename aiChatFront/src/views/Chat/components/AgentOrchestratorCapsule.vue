<template>
  <a-popover
    v-model:open="isOpen"
    trigger="click"
    placement="topLeft"
    overlay-class-name="orchestrator-capsule-popover"
    :destroy-tooltip-on-hide="false"
    :overlay-inner-style="{
      padding: '0',
      width: '368px',
      borderRadius: '16px',
      overflow: 'hidden',
      border: '1px solid #e2e8f0',
      boxShadow: '0 20px 44px -14px rgba(15, 23, 42, 0.14)',
    }"
  >
    <template #content>
      <div class="orchestrator-popover-shell">
        <!-- 顶部标题栏 -->
        <div class="popover-header">
          <div class="header-left">
            <span class="header-title">执行编排模式</span>
            <span v-if="isActivated" class="active-mode-pill">{{ activeModeTag }}</span>
          </div>
          <router-link to="/workflow" class="manage-link" @click="isOpen = false">
            <span>编排工作室</span>
            <ArrowRightOutlined class="link-arrow" />
          </router-link>
        </div>

        <!-- 主体滚动容器（4px 细滚动条 + 角色归并，杜绝万级像素爆框） -->
        <div class="orchestrator-body">
          <!-- 组 1：核心内置对话模式 -->
          <div class="group-section">
            <div class="group-label">内置对话模式</div>
            <button
              type="button"
              data-orchestrator-mode="default"
              :class="['mode-option-item', { selected: !workflowId && !roleId && !isDataSuiteSelected }]"
              @click="selectDefault"
            >
              <div class="option-icon-box">
                <ThunderboltOutlined />
              </div>
              <div class="option-info">
                <span class="option-name">标准 ReAct 对话</span>
                <span class="option-desc">直连所选大模型、已挂载工具与混合知识库</span>
              </div>
              <CheckOutlined
                v-if="!workflowId && !roleId && !isDataSuiteSelected"
                class="check-icon"
              />
            </button>

            <button
              type="button"
              data-orchestrator-mode="data_ppt_suite"
              :class="['mode-option-item', { selected: !workflowId && !roleId && isDataSuiteSelected }]"
              @click="selectDataSuite"
            >
              <div class="option-icon-box">
                <FilePptOutlined />
              </div>
              <div class="option-info">
                <div class="option-title-line">
                  <span class="option-name">数据分析与 PPT 智能体</span>
                  <span class="option-mono-tag">30 积分</span>
                </div>
                <span class="option-desc">
                  多表格跨表聚合分析 + 双轨原生 .pptx 与 16:9 交互放映稿
                </span>
              </div>
              <CheckOutlined
                v-if="!workflowId && !roleId && isDataSuiteSelected"
                class="check-icon"
              />
            </button>
          </div>

          <!-- 组 2：已发布 DAG 工作流 -->
          <div v-if="publishedWorkflows.length > 0" class="group-section">
            <div class="group-label-row">
              <span class="group-label">已发布 DAG 工作流</span>
              <span class="group-count">{{ publishedWorkflows.length }}</span>
            </div>
            <button
              v-for="wf in publishedWorkflows"
              :key="wf.id"
              type="button"
              :data-workflow-id="wf.id"
              :class="['mode-option-item', { selected: workflowId === wf.id }]"
              @click="selectWorkflow(wf.id)"
            >
              <div class="option-icon-box">
                <ApartmentOutlined />
              </div>
              <div class="option-info">
                <div class="option-title-line">
                  <span class="option-name">{{ wf.name }}</span>
                  <span class="option-mono-tag">DAG v{{ wf.version }}</span>
                </div>
                <span class="option-desc">多节点拓扑执行与全链路 Trace 观测</span>
              </div>
              <CheckOutlined v-if="workflowId === wf.id" class="check-icon" />
            </button>
          </div>

          <!-- 组 3：智能体角色 / Swarm 团队（支持搜索、重复迁移角色自动归并与限流展开） -->
          <div v-if="roles.length > 0" class="group-section">
            <div class="group-label-row">
              <div class="group-label-left">
                <span class="group-label">智能体角色 / Swarm 团队</span>
                <span class="group-count">{{ filteredRoleItems.length }}</span>
              </div>
              <button
                v-if="dedupResult.collapsedCount > 0"
                type="button"
                class="dedup-toggle-link"
                @click="showMigratedDuplicates = !showMigratedDuplicates"
              >
                {{
                  showMigratedDuplicates
                    ? '归并重复迁移'
                    : `已归并 ${dedupResult.collapsedCount} 项重复`
                }}
              </button>
            </div>

            <div v-if="roles.length > 4" class="role-search-wrap">
              <CompactSearchInput
                v-model="roleSearchQuery"
                placeholder="搜索角色名、模型或人设..."
                aria-label="搜索智能体角色"
              />
            </div>

            <div v-if="visibleRoleItems.length > 0" class="roles-list">
              <button
                v-for="entry in visibleRoleItems"
                :key="entry.role.id"
                type="button"
                :data-role-id="entry.role.id"
                :class="['mode-option-item', { selected: roleId === entry.role.id }]"
                @click="selectRole(entry.role.id)"
              >
                <div class="option-icon-box">
                  <TeamOutlined v-if="entry.role.isTeam" />
                  <RobotOutlined v-else />
                </div>
                <div class="option-info">
                  <div class="option-title-line">
                    <span class="option-name">{{ entry.role.name }}</span>
                    <span v-if="entry.role.isTeam" class="option-team-tag">Swarm</span>
                    <span
                      v-if="entry.collapsedDuplicates > 0"
                      class="option-mono-tag"
                      :title="`已自动归并 ${entry.collapsedDuplicates} 条同配置历史迁移角色`"
                    >
                      ×{{ entry.collapsedDuplicates + 1 }}
                    </span>
                  </div>
                  <span class="option-desc">
                    {{
                      entry.role.isTeam
                        ? '多智能体 Swarm 协同团队'
                        : entry.role.description || '定制人设与专属工具'
                    }}
                  </span>
                </div>
                <CheckOutlined v-if="roleId === entry.role.id" class="check-icon" />
              </button>

              <button
                v-if="hiddenRoleCount > 0"
                type="button"
                class="expand-more-btn"
                @click="expandedRoleList = true"
              >
                展开其余 {{ hiddenRoleCount }} 个角色
              </button>
            </div>

            <div v-else class="empty-role-hint">
              <span>未找到匹配的智能体角色</span>
              <button type="button" class="clear-search-link" @click="roleSearchQuery = ''">
                清除搜索
              </button>
            </div>
          </div>
        </div>
      </div>
    </template>

    <a-tooltip :title="activeTooltip" placement="top" :open="isOpen ? false : undefined">
      <button
        type="button"
        :class="['orchestrator-capsule-btn', { active: isActivated, open: isOpen, disabled }]"
        :disabled="disabled"
        aria-label="编排模式"
      >
        <ApartmentOutlined class="capsule-icon" />
        <span class="capsule-label">{{ activeButtonLabel }}</span>
        <span v-if="isActivated" class="active-dot" />
      </button>
    </a-tooltip>
  </a-popover>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  ApartmentOutlined,
  ArrowRightOutlined,
  CheckOutlined,
  FilePptOutlined,
  RobotOutlined,
  TeamOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons-vue'
import { getActivePinia } from 'pinia'
import { getRoleList, type AgentRole } from '@/api/channel'
import { getPublishedWorkflows, type WorkflowItem } from '@/api/workflow'
import CompactSearchInput from '@/components/common/CompactSearchInput.vue'
import { useToolsStore } from '@/stores/tools'
import {
  deduplicateMigratedRoles,
  matchesRoleKeyword,
  type RoleDisplayItem,
} from '@/utils/agentRoleFilter'

defineOptions({
  name: 'AgentOrchestratorCapsule',
})

const MAX_COLLAPSED_ROLE_ITEMS = 6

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
const roleSearchQuery = ref('')
const showMigratedDuplicates = ref(false)
const expandedRoleList = ref(false)

const toolsStore = getActivePinia() ? useToolsStore() : null

const isDataSuiteSelected = computed(() =>
  Boolean(toolsStore?.isDataPresentationSuiteEnabled()),
)

/** 修复漏判 PPT 智能体套件的高亮态逻辑 */
const isActivated = computed(() =>
  Boolean(props.workflowId || props.roleId || isDataSuiteSelected.value),
)

const dedupResult = computed(() =>
  deduplicateMigratedRoles(roles.value, props.roleId),
)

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
  if (isDataSuiteSelected.value) {
    return 'PPT 智能体'
  }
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

<style scoped lang="scss">
.orchestrator-capsule-btn {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border-radius: var(--erj-radius-sm, 6px);
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  color: var(--erj-ink-secondary, #1e293b);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.16s ease;
  white-space: nowrap;

  &:hover:not(:disabled) {
    border-color: #cbd5e1;
    background: var(--erj-canvas, #f8fafc);
    color: var(--erj-ink-primary, #0f172a);
  }

  &.active {
    background: var(--erj-accent-soft, #eff6ff);
    border-color: #bfdbfe;
    color: #1d4ed8;
    font-weight: 600;
  }

  &.open {
    border-color: var(--erj-accent, #2563eb);
    box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.12);
  }

  &.disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.capsule-icon {
  font-size: 13px;
}

.capsule-label {
  max-width: 112px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.active-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--erj-accent, #2563eb);
}

.orchestrator-popover-shell {
  width: 368px;
  max-width: calc(100vw - 24px);
  background: var(--erj-surface, #ffffff);
  display: flex;
  flex-direction: column;
}

.popover-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px 9px;
  border-bottom: 1px solid var(--erj-border, #e2e8f0);
}

.header-left {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.header-title {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--erj-ink-primary, #0f172a);
}

.active-mode-pill {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--erj-accent, #2563eb);
  background: var(--erj-accent-soft, #eff6ff);
  border: 1px solid #dbeafe;
  padding: 1px 7px;
  border-radius: 999px;
  line-height: 16px;
  white-space: nowrap;
}

.manage-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--erj-accent, #2563eb);
  text-decoration: none;
  flex-shrink: 0;

  &:hover {
    text-decoration: underline;
  }
}

.link-arrow {
  font-size: 10px;
}

.orchestrator-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 10px 12px;
  max-height: min(480px, calc(100vh - 200px));
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-width: thin;
  scrollbar-color: #cbd5e1 transparent;

  &::-webkit-scrollbar {
    width: 4px;
  }

  &::-webkit-scrollbar-track {
    background: transparent;
  }

  &::-webkit-scrollbar-thumb {
    background: rgba(148, 163, 184, 0.45);
    border-radius: 999px;
  }
}

.group-section {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.group-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 6px 2px;
}

.group-label-left {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.group-label {
  font-size: 10.5px;
  font-weight: 600;
  color: #94a3b8;
  letter-spacing: 0.03em;
  padding: 0 6px;
}

.group-label-row .group-label {
  padding: 0;
}

.group-count {
  font-family: var(--erj-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 10px;
  font-weight: 600;
  color: #64748b;
  background: #f1f5f9;
  padding: 0 5px;
  border-radius: 999px;
  line-height: 15px;
}

.dedup-toggle-link {
  border: none;
  background: transparent;
  padding: 0;
  font-size: 10.5px;
  font-weight: 500;
  color: var(--erj-accent, #2563eb);
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
}

.role-search-wrap {
  padding: 2px 4px 4px;
}

.roles-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.mode-option-item {
  width: 100%;
  background: transparent;
  text-align: left;
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 7px 8px;
  border-radius: 9px;
  border: 1px solid transparent;
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease;

  &:hover {
    background: #f8fafc;
  }

  &.selected {
    background: #eff6ff;
    border-color: #bfdbfe;

    .option-icon-box {
      background: #dbeafe;
      color: var(--erj-accent, #2563eb);
    }

    .option-name {
      color: #1d4ed8;
    }
  }
}

.option-icon-box {
  width: 28px;
  height: 28px;
  border-radius: 7px;
  background: var(--erj-surface-subtle, #f1f5f9);
  color: #64748b;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  flex-shrink: 0;
  margin-top: 1px;
}

.option-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.option-title-line {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.option-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.option-mono-tag {
  font-family: var(--erj-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 10px;
  font-weight: 600;
  color: #475569;
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
  padding: 0 5px;
  border-radius: 4px;
  line-height: 15px;
  white-space: nowrap;
  flex-shrink: 0;
}

.option-team-tag {
  font-size: 10px;
  font-weight: 600;
  color: #1d4ed8;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  padding: 0 5px;
  border-radius: 4px;
  line-height: 15px;
  white-space: nowrap;
  flex-shrink: 0;
}

.option-desc {
  font-size: 11px;
  color: var(--erj-ink-muted, #64748b);
  line-height: 1.4;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.check-icon {
  color: var(--erj-accent, #2563eb);
  font-size: 12px;
  flex-shrink: 0;
  margin-top: 6px;
}

.expand-more-btn {
  width: 100%;
  height: 28px;
  margin-top: 2px;
  border-radius: 7px;
  border: 1px dashed #cbd5e1;
  background: #f8fafc;
  color: #475569;
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;

  &:hover {
    border-color: var(--erj-accent, #2563eb);
    color: var(--erj-accent, #2563eb);
    background: #eff6ff;
  }
}

.empty-role-hint {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 14px 8px;
  font-size: 11.5px;
  color: var(--erj-ink-muted, #64748b);
}

.clear-search-link {
  border: none;
  background: transparent;
  padding: 0;
  color: var(--erj-accent, #2563eb);
  font-size: 11.5px;
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
}
</style>
