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

        <div class="orchestrator-body">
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
import {
  ApartmentOutlined,
  ArrowRightOutlined,
  CheckOutlined,
  FilePptOutlined,
  RobotOutlined,
  TeamOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons-vue'
import CompactSearchInput from '@/components/common/CompactSearchInput.vue'
import {
  useAgentOrchestratorCapsule,
  type AgentOrchestratorCapsuleProps,
} from './AgentOrchestratorCapsule'

defineOptions({
  name: 'AgentOrchestratorCapsule',
})

const props = withDefaults(defineProps<AgentOrchestratorCapsuleProps>(), {
  workflowId: null,
  roleId: null,
  disabled: false,
})

const emit = defineEmits<{
  'update:workflowId': [id: string | null]
  'update:roleId': [id: string | null]
}>()

const {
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
} = useAgentOrchestratorCapsule(
  props,
  (id) => emit('update:workflowId', id),
  (id) => emit('update:roleId', id),
)
</script>

<style scoped lang="scss" src="./AgentOrchestratorCapsule.scss"></style>
