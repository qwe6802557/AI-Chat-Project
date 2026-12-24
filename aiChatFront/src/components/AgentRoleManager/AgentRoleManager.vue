<template>
  <div class="role-manager-container">
    <!-- 头部统计与新建入口 -->
    <div class="role-header-bar">
      <div class="role-header-left">
        <div class="role-summary-line">
          <span class="role-count-text">共 {{ roles.length }} 个智能体角色</span>
          <span v-if="dedupResult.collapsedCount > 0" class="dedup-summary-pill">
            精简视图已归并 {{ dedupResult.collapsedCount }} 项重复迁移
          </span>
        </div>
        <span class="role-tip-text">
          角色人设、知识库与 ReAct 工具白名单解耦配置，可挂载至聊天编排与所有 IM 通道
        </span>
      </div>
      <div class="role-header-actions">
        <a-popconfirm
          v-if="dedupResult.collapsedCount > 0"
          :title="`确认清理 ${dedupResult.collapsedCount} 条历史重复迁移角色？自定义、默认与 Swarm 角色绝不受影响，已绑定通道将自动保底重绑。`"
          ok-text="确认清理"
          cancel-text="取消"
          @confirm="handleCleanupDuplicates"
        >
          <button
            type="button"
            class="cleanup-dup-btn"
            data-cleanup-duplicates-btn
            :disabled="cleaningDuplicates"
          >
            <ClearOutlined v-if="!cleaningDuplicates" />
            <LoadingOutlined v-else spin />
            <span>{{ cleaningDuplicates ? '清理中...' : `清理 ${dedupResult.collapsedCount} 项重复` }}</span>
          </button>
        </a-popconfirm>
        <a-button type="primary" size="small" @click="openCreateModal">
          <template #icon><PlusOutlined /></template>
          新建角色
        </a-button>
      </div>
    </div>

    <!-- 分段筛选与实时检索工具带 -->
    <div v-if="roles.length > 0" class="role-filter-toolbar">
      <div class="role-segmented" role="tablist" aria-label="智能体角色视图切换">
        <button
          type="button"
          role="tab"
          data-role-view="dedup"
          :aria-selected="viewMode === 'dedup'"
          :class="['seg-tab', { 'is-active': viewMode === 'dedup' }]"
          @click="switchViewMode('dedup')"
        >
          <span>精选视图</span>
          <span class="seg-count">({{ dedupResult.items.length }})</span>
        </button>
        <button
          type="button"
          role="tab"
          data-role-view="all"
          :aria-selected="viewMode === 'all'"
          :class="['seg-tab', { 'is-active': viewMode === 'all' }]"
          @click="switchViewMode('all')"
        >
          <span>全部角色</span>
          <span class="seg-count">({{ roles.length }})</span>
        </button>
        <button
          type="button"
          role="tab"
          data-role-view="team"
          :aria-selected="viewMode === 'team'"
          :class="['seg-tab', { 'is-active': viewMode === 'team' }]"
          @click="switchViewMode('team')"
        >
          <span>Swarm 团队</span>
          <span class="seg-count">({{ teamCount }})</span>
        </button>
      </div>

      <div class="role-search-box">
        <CompactSearchInput
          v-model="searchQuery"
          size="md"
          placeholder="搜索角色名、模型或 Prompt..."
          aria-label="搜索智能体角色"
        />
      </div>
    </div>

    <!-- 骨架屏 / 空态 / 分页卡片列表 -->
    <div v-if="loading && roles.length === 0" class="loading-box">
      <a-skeleton active :paragraph="{ rows: 3 }" />
    </div>

    <div v-else-if="roles.length === 0" class="empty-box">
      <a-empty description="暂无智能体角色，点击上方按钮创建" />
    </div>

    <div v-else-if="filteredRoleItems.length === 0" class="empty-filter-box">
      <p class="empty-filter-title">未找到匹配的智能体角色</p>
      <button type="button" class="reset-filter-btn" @click="resetFilters">
        清除筛选条件
      </button>
    </div>

    <template v-else>
      <div class="role-cards-stack">
        <AgentRoleCard
          v-for="entry in paginatedRoleItems"
          :key="entry.role.id"
          :role="entry.role"
          :is-migrated="entry.isMigrated"
          :collapsed-duplicates="entry.collapsedDuplicates"
          :knowledge-base-tooltip="getKnowledgeBaseNames(entry.role.knowledgeBaseIds)"
          :tools-tooltip="formatRoleToolTitles(entry.role.enabledTools)"
          @edit="openEditModal"
          @delete="handleDelete"
        />
      </div>

      <!-- 极简分页条 -->
      <div v-if="totalPages > 1" class="role-pagination-bar">
        <span class="pagination-info">
          第 {{ currentPage }} / {{ totalPages }} 页 · 共 {{ filteredRoleItems.length }} 项
        </span>
        <div class="pagination-actions">
          <button
            type="button"
            class="page-btn"
            :disabled="currentPage <= 1"
            @click="currentPage -= 1"
          >
            上一页
          </button>
          <button
            type="button"
            class="page-btn"
            :disabled="currentPage >= totalPages"
            @click="currentPage += 1"
          >
            下一页
          </button>
        </div>
      </div>
    </template>

    <!-- 新建/编辑角色弹窗 -->
    <a-modal
      :open="editModalVisible"
      :title="isEditing ? '编辑智能体角色' : '新建智能体角色'"
      width="580px"
      :confirm-loading="submitting"
      @ok="handleSaveRole"
      @cancel="editModalVisible = false"
    >
      <div class="role-form">
        <div class="form-item">
          <label class="form-label required">角色名称</label>
          <a-input
            v-model:value="formData.name"
            placeholder="例如：技术支持专家、数据分析师、通用助理..."
            :maxlength="50"
          />
        </div>

        <div class="form-item">
          <label class="form-label">角色简述</label>
          <a-input
            v-model:value="formData.description"
            placeholder="简要概括此角色的职责边界..."
            :maxlength="100"
          />
        </div>

        <div class="form-item">
          <label class="form-label">驱动大模型</label>
          <a-select
            v-model:value="formData.boundModelId"
            placeholder="跟随系统默认模型"
            allow-clear
            style="width: 100%"
          >
            <a-select-option v-for="m in modelList" :key="m.modelId" :value="m.modelId">
              {{ m.modelName }} ({{ m.modelId }})
            </a-select-option>
          </a-select>
        </div>

        <div class="form-item">
          <div class="form-label-row">
            <label class="form-label">挂载专属知识库 (Agent RAG)</label>
            <span class="form-tip">对话时自动检索知识库内容注入人设背景</span>
          </div>
          <a-select
            v-model:value="formData.knowledgeBaseIds"
            mode="multiple"
            placeholder="选择关联的知识库（支持多选）"
            allow-clear
            :max-tag-count="3"
            style="width: 100%"
          >
            <a-select-option v-for="kb in knowledgeBases" :key="kb.id" :value="kb.id">
              {{ kb.name }} ({{ kb.documentCount || 0 }} 篇文档)
            </a-select-option>
          </a-select>
        </div>

        <div class="form-item">
          <div class="form-label-row">
            <label class="form-label">启用扩展工具 (ReAct Tools)</label>
            <span class="form-tip">同步全部 9 款内置插件白名单（含多表分析与 PPT 引擎）</span>
          </div>
          <a-select
            v-model:value="formData.enabledTools"
            mode="multiple"
            placeholder="选择允许智能体自主调用的工具（支持多选）"
            allow-clear
            :max-tag-count="3"
            style="width: 100%"
          >
            <a-select-option v-for="t in selectableTools" :key="t.id" :value="t.id">
              {{ t.title }} ({{ t.id }}) - {{ t.description }}
            </a-select-option>
          </a-select>
        </div>

        <div class="form-item">
          <label class="form-label">专属角色设定 (System Prompt)</label>
          <a-textarea
            v-model:value="formData.systemPrompt"
            placeholder="输入角色的具体人设、回答风格与业务准则..."
            :rows="4"
          />
        </div>

        <div class="form-item-inline">
          <label class="form-label">启用多智能体协同团队 (Swarm)</label>
          <a-switch v-model:checked="formData.isTeam" />
        </div>

        <template v-if="formData.isTeam">
          <div class="form-item">
            <div class="form-label-row">
              <label class="form-label required">团队成员子角色 (Sub-Agents)</label>
              <span class="form-tip">主控智能体可将任务自主分发交接给选中的子角色</span>
            </div>
            <a-select
              v-model:value="formData.teamSubAgentRoleIds"
              mode="multiple"
              placeholder="选择此团队包含的专家角色（支持多选）"
              allow-clear
              style="width: 100%"
            >
              <a-select-option
                v-for="r in teamCandidateRoles"
                :key="r.id"
                :value="r.id"
              >
                {{ r.name }} ({{ r.boundModelId || '默认模型' }})
              </a-select-option>
            </a-select>
          </div>

          <div class="form-item">
            <label class="form-label">协作路由策略</label>
            <a-select v-model:value="formData.teamRouterStrategy" style="width: 100%">
              <a-select-option value="supervisor">
                主控自主动态分发与交接 (Supervisor Swarm)
              </a-select-option>
              <a-select-option value="sequential">
                依序流水线执行 (Sequential Pipeline)
              </a-select-option>
            </a-select>
          </div>

          <div class="form-item">
            <label class="form-label">最大交接跳数 (防止循环死锁)</label>
            <a-input-number
              v-model:value="formData.teamMaxHandoffs"
              :min="1"
              :max="5"
              style="width: 100%"
            />
          </div>
        </template>

        <div class="form-item-inline">
          <label class="form-label">设为默认助理</label>
          <a-switch v-model:checked="formData.isDefault" />
        </div>
      </div>
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { ClearOutlined, LoadingOutlined, PlusOutlined } from '@ant-design/icons-vue'
import type { BackendAiModel } from '@/api/model'
import AgentRoleCard from '../AgentRoleCard.vue'
import CompactSearchInput from '../common/CompactSearchInput.vue'
import { useAgentRoleManager } from './AgentRoleManager'

defineOptions({
  name: 'AgentRoleManager',
})

defineProps<{
  modelList: BackendAiModel[]
}>()

const emit = defineEmits<{
  (e: 'roles-updated'): void
}>()

const {
  loading,
  roles,
  knowledgeBases,
  editModalVisible,
  isEditing,
  submitting,
  cleaningDuplicates,
  viewMode,
  searchQuery,
  currentPage,
  formData,
  selectableTools,
  dedupResult,
  teamCount,
  filteredRoleItems,
  totalPages,
  paginatedRoleItems,
  teamCandidateRoles,
  formatRoleToolTitles,
  switchViewMode,
  resetFilters,
  getKnowledgeBaseNames,
  fetchRoles,
  openCreateModal,
  openEditModal,
  handleSaveRole,
  handleDelete,
  handleCleanupDuplicates,
} = useAgentRoleManager(() => emit('roles-updated'))

defineExpose({
  fetchRoles,
})
</script>

<style scoped lang="scss" src="./AgentRoleManager.scss"></style>
