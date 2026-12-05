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

      <!-- 极简分页条（彻底根治 26,220px 超长列表爆框） -->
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
import { computed, onMounted, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { ClearOutlined, LoadingOutlined, PlusOutlined } from '@ant-design/icons-vue'
import {
  cleanupDuplicateMigratedRoles,
  createRole,
  deleteRole,
  getRoleList,
  updateRole,
  type AgentRole,
} from '@/api/channel'
import { getKnowledgeBases } from '@/api/knowledge'
import type { BackendAiModel } from '@/api/model'
import type { KnowledgeBaseItem } from '@/interface/knowledge'
import {
  deduplicateMigratedRoles,
  formatRoleToolTitles,
  getRoleSelectableTools,
  isMigratedLegacyRole,
  matchesRoleKeyword,
  type RoleDisplayItem,
} from '@/utils/agentRoleFilter'
import AgentRoleCard from './AgentRoleCard.vue'
import CompactSearchInput from './common/CompactSearchInput.vue'

defineOptions({
  name: 'AgentRoleManager',
})

defineProps<{
  modelList: BackendAiModel[]
}>()

const emit = defineEmits<{
  (e: 'roles-updated'): void
}>()

type RoleViewMode = 'dedup' | 'all' | 'team'
const PAGE_SIZE = 8

const loading = ref(false)
const roles = ref<AgentRole[]>([])
const knowledgeBases = ref<KnowledgeBaseItem[]>([])
const editModalVisible = ref(false)
const isEditing = ref(false)
const editingId = ref<string | null>(null)
const submitting = ref(false)
const cleaningDuplicates = ref(false)

const viewMode = ref<RoleViewMode>('dedup')
const searchQuery = ref('')
const currentPage = ref(1)

const selectableTools = computed(() => {
  const base = getRoleSelectableTools()
  // 兼容编辑历史角色时保留旧 web_search 标识的可读展示
  const currentSelected = formData.value.enabledTools || []
  const extras = currentSelected
    .filter((id) => !base.some((t) => t.id === id))
    .map((id) => ({
      id,
      title: formatRoleToolTitles([id]),
      description: '历史兼容工具标识',
    }))
  return [...base, ...extras]
})

const dedupResult = computed(() => deduplicateMigratedRoles(roles.value))
const teamCount = computed(() => roles.value.filter((r) => Boolean(r.isTeam)).length)

const baseViewItems = computed<RoleDisplayItem[]>(() => {
  if (viewMode.value === 'dedup') {
    return dedupResult.value.items
  }
  if (viewMode.value === 'team') {
    return roles.value
      .filter((r) => Boolean(r.isTeam))
      .map((role) => ({ role, isMigrated: isMigratedLegacyRole(role), collapsedDuplicates: 0 }))
  }
  return roles.value.map((role) => ({
    role,
    isMigrated: isMigratedLegacyRole(role),
    collapsedDuplicates: 0,
  }))
})

const filteredRoleItems = computed<RoleDisplayItem[]>(() => {
  const kw = searchQuery.value.trim()
  if (!kw) return baseViewItems.value
  return baseViewItems.value.filter((entry) => matchesRoleKeyword(entry.role, kw))
})

const totalPages = computed(() =>
  Math.max(1, Math.ceil(filteredRoleItems.value.length / PAGE_SIZE)),
)

const paginatedRoleItems = computed<RoleDisplayItem[]>(() => {
  const safePage = Math.min(currentPage.value, totalPages.value)
  const start = (safePage - 1) * PAGE_SIZE
  return filteredRoleItems.value.slice(start, start + PAGE_SIZE)
})

const teamCandidateRoles = computed(() =>
  dedupResult.value.items
    .map((e) => e.role)
    .filter((item) => !item.isTeam && item.id !== editingId.value),
)

watch([viewMode, searchQuery], () => {
  currentPage.value = 1
})

watch(totalPages, (pages) => {
  if (currentPage.value > pages) {
    currentPage.value = pages
  }
})

const switchViewMode = (mode: RoleViewMode) => {
  viewMode.value = mode
}

const resetFilters = () => {
  searchQuery.value = ''
  viewMode.value = 'dedup'
  currentPage.value = 1
}

const formData = ref({
  name: '',
  description: '',
  boundModelId: undefined as string | undefined,
  systemPrompt: '',
  knowledgeBaseIds: [] as string[],
  enabledTools: [] as string[],
  isDefault: false,
  isTeam: false,
  teamSubAgentRoleIds: [] as string[],
  teamRouterStrategy: 'supervisor' as 'supervisor' | 'sequential',
  teamMaxHandoffs: 3,
})

const fetchKnowledgeBases = async () => {
  try {
    const res = await getKnowledgeBases()
    if (res.data) {
      knowledgeBases.value = res.data
    }
  } catch (err: any) {
    console.warn('拉取知识库列表异常:', err)
  }
}

const getKnowledgeBaseNames = (ids?: string[] | null): string => {
  if (!ids || ids.length === 0) return ''
  const names = ids
    .map((id) => knowledgeBases.value.find((kb) => kb.id === id)?.name)
    .filter(Boolean)
  return names.length > 0 ? `已关联知识库：${names.join('、')}` : '已关联知识库'
}

const fetchRoles = async () => {
  try {
    loading.value = true
    const res = await getRoleList()
    if (res.data) {
      roles.value = res.data
    }
  } catch (err: any) {
    message.error(err.message || '获取角色列表失败')
  } finally {
    loading.value = false
  }
}

const openCreateModal = () => {
  void fetchKnowledgeBases()
  isEditing.value = false
  editingId.value = null
  formData.value = {
    name: '',
    description: '',
    boundModelId: undefined,
    systemPrompt: '',
    knowledgeBaseIds: [],
    enabledTools: [],
    isDefault: roles.value.length === 0,
    isTeam: false,
    teamSubAgentRoleIds: [],
    teamRouterStrategy: 'supervisor',
    teamMaxHandoffs: 3,
  }
  editModalVisible.value = true
}

const openEditModal = (role: AgentRole) => {
  void fetchKnowledgeBases()
  isEditing.value = true
  editingId.value = role.id
  formData.value = {
    name: role.name,
    description: role.description || '',
    boundModelId: role.boundModelId || undefined,
    systemPrompt: role.systemPrompt || '',
    knowledgeBaseIds: Array.isArray(role.knowledgeBaseIds) ? [...role.knowledgeBaseIds] : [],
    enabledTools: Array.isArray(role.enabledTools) ? [...role.enabledTools] : [],
    isDefault: Boolean(role.isDefault),
    isTeam: Boolean(role.isTeam),
    teamSubAgentRoleIds: Array.isArray(role.teamConfig?.subAgentRoleIds)
      ? [...role.teamConfig.subAgentRoleIds]
      : [],
    teamRouterStrategy: role.teamConfig?.routerStrategy || 'supervisor',
    teamMaxHandoffs: role.teamConfig?.maxHandoffs || 3,
  }
  editModalVisible.value = true
}

const handleSaveRole = async () => {
  if (!formData.value.name.trim()) {
    message.warning('请输入角色名称')
    return
  }

  try {
    submitting.value = true
    const payload = {
      name: formData.value.name.trim(),
      description: formData.value.description.trim() || null,
      boundModelId: formData.value.boundModelId || null,
      systemPrompt: formData.value.systemPrompt || null,
      knowledgeBaseIds: formData.value.knowledgeBaseIds || [],
      enabledTools: formData.value.enabledTools || [],
      isDefault: formData.value.isDefault,
      isTeam: formData.value.isTeam,
      teamConfig: formData.value.isTeam
        ? {
            subAgentRoleIds: formData.value.teamSubAgentRoleIds,
            routerStrategy: formData.value.teamRouterStrategy,
            maxHandoffs: formData.value.teamMaxHandoffs,
          }
        : null,
    }

    if (isEditing.value && editingId.value) {
      await updateRole(editingId.value, payload)
      message.success('角色更新成功')
    } else {
      await createRole(payload)
      message.success('角色创建成功')
    }
    editModalVisible.value = false
    await fetchRoles()
    emit('roles-updated')
  } catch (err: any) {
    message.error(err.message || '保存角色失败')
  } finally {
    submitting.value = false
  }
}

const handleDelete = async (id: string) => {
  try {
    await deleteRole(id)
    message.success('角色已删除')
    await fetchRoles()
    emit('roles-updated')
  } catch (err: any) {
    message.error(err.message || '删除角色失败')
  }
}

const handleCleanupDuplicates = async () => {
  if (cleaningDuplicates.value) return
  try {
    cleaningDuplicates.value = true
    const res = await cleanupDuplicateMigratedRoles()
    const removed = res.data?.removedCount ?? 0
    if (removed > 0) {
      message.success(`已安全清理 ${removed} 项历史重复迁移角色，当前剩余 ${res.data?.remainingTotal ?? 0} 个唯一角色`)
    } else {
      message.info('当前角色库无冗余重复项')
    }
    await fetchRoles()
    emit('roles-updated')
  } catch (err: any) {
    message.error(err.message || '清理重复角色失败')
  } finally {
    cleaningDuplicates.value = false
  }
}

onMounted(() => {
  void fetchRoles()
  void fetchKnowledgeBases()
})

defineExpose({
  fetchRoles,
})
</script>

<style scoped lang="scss">
.role-manager-container {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.role-header-bar {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  padding: 2px 2px 6px;
  flex-shrink: 0;
}

.role-header-left {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.role-header-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.cleanup-dup-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 10px;
  border-radius: var(--erj-radius-sm, 6px);
  border: 1px solid #fecaca;
  background: #fef2f2;
  color: #dc2626;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s ease;

  &:hover:not(:disabled) {
    background: #fee2e2;
    border-color: #f87171;
    color: #b91c1c;
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
}

.role-summary-line {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.role-count-text {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--erj-ink-primary, #0f172a);
}

.dedup-summary-pill {
  font-size: 11px;
  font-weight: 500;
  color: #1d4ed8;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  padding: 1px 8px;
  border-radius: 999px;
}

.role-tip-text {
  font-size: 12px;
  color: var(--erj-ink-muted, #64748b);
}

.role-filter-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.role-segmented {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 9px;
  background: var(--erj-surface-subtle, #f1f5f9);
  border: 1px solid var(--erj-border, #e2e8f0);
}

.seg-tab {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 10px;
  border-radius: 7px;
  border: none;
  background: transparent;
  color: var(--erj-ink-muted, #64748b);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.14s ease;

  &:hover:not(.is-active) {
    color: var(--erj-ink-primary, #0f172a);
  }

  &.is-active {
    background: var(--erj-surface, #ffffff);
    color: var(--erj-ink-primary, #0f172a);
    font-weight: 600;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
  }
}

.seg-count {
  font-size: 11px;
  opacity: 0.78;
}

.role-search-box {
  width: 248px;
  max-width: 100%;
}

.loading-box,
.empty-box {
  padding: 28px 16px;
}

.empty-filter-box {
  padding: 36px 16px;
  border-radius: 12px;
  border: 1px dashed #cbd5e1;
  background: #f8fafc;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.empty-filter-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: #334155;
}

.reset-filter-btn {
  height: 29px;
  padding: 0 12px;
  border-radius: 7px;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  color: #1e293b;
  font-size: 12px;
  cursor: pointer;

  &:hover {
    border-color: var(--erj-accent, #2563eb);
    color: var(--erj-accent, #2563eb);
  }
}

.role-cards-stack {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: min(560px, calc(100vh - 320px));
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  padding-right: 4px;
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

.role-pagination-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 8px;
  border-top: 1px solid var(--erj-border, #e2e8f0);
}

.pagination-info {
  font-family: var(--erj-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11.5px;
  color: var(--erj-ink-muted, #64748b);
}

.pagination-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.page-btn {
  height: 27px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  color: #334155;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;

  &:hover:not(:disabled) {
    border-color: var(--erj-accent, #2563eb);
    color: var(--erj-accent, #2563eb);
    background: #eff6ff;
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.role-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding-top: 6px;
}

.form-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.form-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.form-label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);

  &.required::after {
    content: ' *';
    color: #dc2626;
  }
}

.form-tip {
  font-size: 11px;
  color: var(--erj-ink-muted, #64748b);
}

.form-item-inline {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 0;
}
</style>
