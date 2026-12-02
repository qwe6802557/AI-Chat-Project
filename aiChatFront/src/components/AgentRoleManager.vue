<template>
  <div class="role-manager-container">
    <!-- 头部工具栏 -->
    <div class="role-header-bar">
      <div class="role-header-left">
        <span class="role-count-text">共 {{ roles.length }} 个独立智能体角色</span>
        <span class="role-tip-text">角色人设与驱动大模型已彻底解耦，可任意挂载至各个通道</span>
      </div>
      <a-button type="primary" size="small" @click="openCreateModal">
        <template #icon><PlusOutlined /></template>
        新建角色
      </a-button>
    </div>

    <!-- 骨架屏 / 角色列表 -->
    <div v-if="loading && roles.length === 0" class="loading-box">
      <a-skeleton active :paragraph="{ rows: 3 }" />
    </div>

    <div v-else-if="roles.length === 0" class="empty-box">
      <a-empty description="暂无智能体角色，点击上方按钮创建" />
    </div>

    <div v-else class="role-cards-stack">
      <div
        v-for="role in roles"
        :key="role.id"
        class="role-card-item"
        :class="{ 'is-default': role.isDefault }"
      >
        <div class="role-card-main">
          <div class="role-avatar-col">
            <div class="role-icon-box">
              <RobotOutlined class="role-svg-icon" />
            </div>
          </div>

          <div class="role-content-col">
            <div class="role-title-row">
              <span class="role-name">{{ role.name }}</span>
              <span v-if="role.isDefault" class="role-pill pill-accent">默认助理</span>
              <span v-if="role.boundModelId" class="role-pill pill-slate mono-pill">
                模型: {{ role.boundModelId }}
              </span>
              <span v-else class="role-pill pill-amber">跟随系统默认模型</span>
              <a-tooltip
                v-if="role.knowledgeBaseIds && role.knowledgeBaseIds.length > 0"
                :title="getKnowledgeBaseNames(role.knowledgeBaseIds)"
              >
                <span class="role-pill pill-mint">
                  <BookOutlined />
                  <span>知识库 ({{ role.knowledgeBaseIds.length }})</span>
                </span>
              </a-tooltip>
              <a-tooltip
                v-if="role.enabledTools && role.enabledTools.length > 0"
                :title="getToolTitles(role.enabledTools)"
              >
                <span class="role-pill pill-accent">
                  <ToolOutlined />
                  <span>工具 ({{ role.enabledTools.length }})</span>
                </span>
              </a-tooltip>
            </div>

            <p class="role-desc">
              {{ role.description || '暂无描述' }}
            </p>

            <div v-if="role.systemPrompt" class="prompt-preview-box">
              <span class="prompt-label">人设 Prompt：</span>
              <span class="prompt-text">{{ role.systemPrompt }}</span>
            </div>
          </div>

          <div class="role-actions-col">
            <a-button size="small" class="subtle-btn" @click="openEditModal(role)">
              <template #icon><EditOutlined /></template>
              编辑
            </a-button>
            <a-popconfirm
              v-if="!role.isDefault"
              title="确定删除此角色吗？关联的通道将重置为人设未绑定。"
              ok-text="确认删除"
              cancel-text="取消"
              @confirm="handleDelete(role.id)"
            >
              <a-button size="small" class="role-delete-btn">
                <template #icon><DeleteOutlined /></template>
                删除
              </a-button>
            </a-popconfirm>
          </div>
        </div>
      </div>
    </div>

    <!-- 新建/编辑角色弹窗 -->
    <a-modal
      :open="editModalVisible"
      :title="isEditing ? '编辑智能体角色' : '新建智能体角色'"
      width="560px"
      :confirm-loading="submitting"
      @ok="handleSaveRole"
      @cancel="editModalVisible = false"
    >
      <div class="role-form">
        <div class="form-item">
          <label class="form-label required">角色名称</label>
          <a-input
            v-model:value="formData.name"
            placeholder="例如：技术支持专家、HR助手、通用助理..."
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
            <span class="form-tip">智能体可在思考过程中自主调用此白名单中的工具</span>
          </div>
          <a-select
            v-model:value="formData.enabledTools"
            mode="multiple"
            placeholder="选择允许智能体自主调用的工具（支持多选）"
            allow-clear
            :max-tag-count="3"
            style="width: 100%"
          >
            <a-select-option v-for="t in availableTools" :key="t.id" :value="t.id">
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
                v-for="r in roles.filter(item => !item.isTeam && item.id !== editingId)"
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
              <a-select-option value="supervisor">主控自主动态分发与交接 (Supervisor Swarm)</a-select-option>
              <a-select-option value="sequential">依序流水线执行 (Sequential Pipeline)</a-select-option>
            </a-select>
          </div>

          <div class="form-item">
            <label class="form-label">最大交接跳数 (防止循环死锁)</label>
            <a-input-number v-model:value="formData.teamMaxHandoffs" :min="1" :max="5" style="width: 100%" />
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
import { ref, onMounted } from 'vue'
import { message } from 'ant-design-vue'
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  RobotOutlined,
  BookOutlined,
  ToolOutlined,
  BranchesOutlined,
} from '@ant-design/icons-vue'
import {
  getRoleList,
  createRole,
  updateRole,
  deleteRole,
  type AgentRole,
} from '@/api/channel'
import { getKnowledgeBases } from '@/api/knowledge'
import type { KnowledgeBaseItem } from '@/interface/knowledge'
import type { BackendAiModel } from '@/api/model'

defineProps<{
  modelList: BackendAiModel[]
}>()

const emit = defineEmits<{
  (e: 'roles-updated'): void
}>()

const loading = ref(false)
const roles = ref<AgentRole[]>([])
const knowledgeBases = ref<KnowledgeBaseItem[]>([])
const editModalVisible = ref(false)
const isEditing = ref(false)
const editingId = ref<string | null>(null)
const submitting = ref(false)

const availableTools = [
  { id: 'web_search', title: '联网搜索', description: '全网信息实时检索' },
  { id: 'calculator', title: '数学计算器', description: '高精度数值计算' },
  { id: 'code_interpreter', title: '代码沙箱', description: 'Python/JS 安全运算' },
  { id: 'weather', title: '实时天气', description: '城市天气与气温查询' },
  { id: 'url_fetcher', title: '网页抓取', description: '解析外部 URL 网页正文' },
  { id: 'clock_calendar', title: '时钟日历', description: '精准时间与日历查询' },
]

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

const getToolTitles = (toolIds?: string[] | null): string => {
  if (!toolIds || toolIds.length === 0) return ''
  return toolIds
    .map((id) => availableTools.find((t) => t.id === id)?.title || id)
    .join('、')
}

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
  fetchKnowledgeBases()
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
  fetchKnowledgeBases()
  isEditing.value = true
  editingId.value = role.id
  formData.value = {
    name: role.name,
    description: role.description || '',
    boundModelId: role.boundModelId || undefined,
    systemPrompt: role.systemPrompt || '',
    knowledgeBaseIds: Array.isArray(role.knowledgeBaseIds) ? [...role.knowledgeBaseIds] : [],
    enabledTools: Array.isArray(role.enabledTools) ? [...role.enabledTools] : [],
    isDefault: !!role.isDefault,
    isTeam: !!role.isTeam,
    teamSubAgentRoleIds: Array.isArray(role.teamConfig?.subAgentRoleIds) ? [...role.teamConfig.subAgentRoleIds] : [],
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

onMounted(() => {
  fetchRoles()
  fetchKnowledgeBases()
})

defineExpose({
  fetchRoles,
})
</script>

<style scoped>
.role-manager-container {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.role-header-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 4px 4px 8px;
  flex-shrink: 0;
}

.role-header-left {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.role-count-text {
  font-size: 13px;
  font-weight: 600;
  color: #1e293b;
}

.role-tip-text {
  font-size: 12px;
  color: #64748b;
}

.role-cards-stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: min(660px, calc(100vh - 270px));
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  padding-right: 6px;
  padding-bottom: 4px;
  scrollbar-width: thin;
  scrollbar-color: rgba(148, 163, 184, 0.35) transparent;
  scroll-behavior: smooth;
}

.role-cards-stack::-webkit-scrollbar {
  width: 6px;
}

.role-cards-stack::-webkit-scrollbar-track {
  background: transparent;
  border-radius: 9999px;
}

.role-cards-stack::-webkit-scrollbar-thumb {
  background: rgba(148, 163, 184, 0.35);
  border-radius: 9999px;
  transition: background-color 0.2s ease;
}

.role-cards-stack::-webkit-scrollbar-thumb:hover {
  background: rgba(100, 116, 139, 0.65);
}

.role-card-item {
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-lg);
  background: var(--erj-surface);
  transition: all 0.25s var(--erj-ease-spring);
  overflow: hidden;
  flex-shrink: 0;
  font-family: var(--erj-font-body);
}

.role-card-item:hover {
  border-color: var(--erj-border-strong);
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.04);
}

.role-card-item.is-default {
  border-color: var(--erj-accent-border);
  background: var(--erj-canvas);
}

.role-card-main {
  display: flex;
  align-items: flex-start;
  padding: 14px 18px;
  gap: 14px;
}

.role-avatar-col {
  flex-shrink: 0;
  padding-top: 2px;
}

.role-icon-box {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: var(--erj-mint-soft);
  border: 1px solid #a7f3d0;
  color: var(--erj-mint);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
}

.role-card-item.is-default .role-icon-box {
  background: var(--erj-accent-soft);
  border-color: var(--erj-accent-border);
  color: var(--erj-accent);
}

.role-content-col {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.role-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.role-name {
  font-family: var(--erj-font-display);
  font-size: 14px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.role-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin: 0;
  padding: 1px 8px;
  font-size: 11px;
  font-weight: 500;
  border-radius: var(--erj-radius-full);
  line-height: 18px;
  border: 1px solid var(--erj-border);
}

.pill-accent {
  background: var(--erj-accent-soft);
  border-color: var(--erj-accent-border);
  color: var(--erj-accent-hover);
}

.pill-mint {
  background: var(--erj-mint-soft);
  border-color: #a7f3d0;
  color: var(--erj-mint-ink);
}

.pill-amber {
  background: var(--erj-amber-soft);
  border-color: #fde68a;
  color: #92400e;
}

.pill-slate {
  background: var(--erj-surface-subtle);
  border-color: var(--erj-border);
  color: var(--erj-ink-secondary);
}

.mono-pill {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
}

.role-desc {
  font-size: 12px;
  color: var(--erj-ink-muted);
  margin: 0;
  line-height: 1.5;
}

.prompt-preview-box {
  margin-top: 6px;
  background: var(--erj-canvas);
  border: 1px dashed var(--erj-border);
  border-radius: var(--erj-radius-sm);
  padding: 6px 10px;
  font-size: 11px;
  color: var(--erj-ink-secondary);
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.prompt-label {
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.role-actions-col {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.subtle-btn {
  color: var(--erj-ink-secondary);
}

.role-actions-col :deep(.role-delete-btn),
.role-delete-btn {
  color: var(--erj-error) !important;
  border-color: #fecaca !important;
  background-color: var(--erj-coral-soft) !important;
  transition: all 0.2s ease;
}

.role-actions-col :deep(.role-delete-btn:hover),
.role-delete-btn:hover {
  color: var(--erj-coral) !important;
  border-color: #fca5a5 !important;
  background-color: #fee2e2 !important;
}

.loading-box,
.empty-box {
  padding: 30px;
  text-align: center;
}

.role-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 8px 0;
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
}

.form-tip {
  font-size: 11px;
  color: var(--erj-ink-subtle);
  font-weight: normal;
}

.form-item-inline {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 4px;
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
