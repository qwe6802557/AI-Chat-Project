<template>
  <div class="panel-root">
    <div class="panel-head-row">
      <div class="section-header">
        <h3 class="section-title">跨会话长期记忆</h3>
        <p class="section-subtitle">
          云端按工作区作用域隔离存储脱敏编码偏好与工程事实，防止通用闲聊记忆误注入本地代码任务。
        </p>
      </div>
      <div class="head-actions">
        <button
          type="button"
          class="ghost-btn"
          :disabled="cloudSyncStore.extractingSession || !agentStore.activeSessionId"
          @click="handleExtractSession"
        >
          <Bookmark :size="13" :stroke-width="1.5" />
          <span>{{ cloudSyncStore.extractingSession ? '提炼中' : '从当前会话沉淀' }}</span>
        </button>
        <button
          type="button"
          class="primary-btn"
          :disabled="cloudSyncStore.distillingProfile"
          @click="handleDistillProfile"
        >
          {{ cloudSyncStore.distillingProfile ? '蒸馏中' : '蒸馏核心档案' }}
        </button>
      </div>
    </div>

    <div
      v-if="cloudSyncStore.lastExtractedNotice"
      class="notice-strip"
    >
      <span class="notice-text">
        最近已完成会话脱敏沉淀（新增/合并 {{ cloudSyncStore.lastExtractedNotice.extractedCount }} 条记忆）
      </span>
    </div>

    <section class="profile-card" aria-label="Layer 3 核心画像">
      <div class="card-head">
        <div>
          <div class="card-title">Layer 3 核心开发者档案</div>
          <div class="card-sub">全工作区共享的技术栈偏好与底层开发风格</div>
        </div>
        <button
          type="button"
          class="row-btn"
          :disabled="savingProfile"
          @click="editingProfile ? saveProfile() : startEditProfile()"
        >
          {{ editingProfile ? (savingProfile ? '保存中' : '保存档案') : '编辑摘要' }}
        </button>
      </div>

      <div v-if="cloudSyncStore.loadingProfile" class="skeleton-line" />
      <template v-else>
        <textarea
          v-if="editingProfile"
          v-model="profileSummaryDraft"
          rows="3"
          class="field-textarea"
          placeholder="描述你的通用编码偏好、语言规范与技术风格..."
        />
        <p v-else class="profile-summary">
          {{ cloudSyncStore.coreProfile?.rawSummary || '暂未生成核心画像摘要，可点击右上角「蒸馏核心档案」或手动编辑。' }}
        </p>

        <div
          v-if="profileFactEntries.length > 0"
          class="facts-wrap"
        >
          <span
            v-for="[factKey, factVal] in profileFactEntries"
            :key="factKey"
            class="fact-pill"
          >
            {{ factVal }}
          </span>
        </div>
      </template>
    </section>

    <section class="memories-section" aria-label="Layer 2 作用域编码记忆">
      <div class="toolbar-row">
        <div class="filter-chips" role="tablist" aria-label="记忆作用域过滤">
          <button
            v-for="tab in scopeTabs"
            :key="tab.value"
            type="button"
            :class="['chip-btn', { active: cloudSyncStore.memoryScopeMode === tab.value }]"
            @click="switchScope(tab.value)"
          >
            {{ tab.label }}
          </button>
        </div>

        <div class="search-controls">
          <input
            v-model="keyword"
            type="text"
            class="field-input search-input"
            placeholder="搜索记忆关键词..."
            @keydown.enter.prevent="refreshMemories"
          />
          <button type="button" class="row-btn" @click="refreshMemories">
            查询
          </button>
          <button type="button" class="row-btn" @click="showCreateForm = !showCreateForm">
            <Plus :size="12" :stroke-width="1.8" />
            <span>{{ showCreateForm ? '收起' : '记一条' }}</span>
          </button>
        </div>
      </div>

      <form v-if="showCreateForm" class="create-box" @submit.prevent="handleCreateMemory">
        <div class="create-top">
          <select v-model="newCategory" class="cat-select">
            <option value="fact">工程事实 (fact)</option>
            <option value="preference">风格偏好 (preference)</option>
            <option value="decision">架构决策 (decision)</option>
            <option value="todo">待办约定 (todo)</option>
          </select>
          <span class="scope-hint">
            将写入当前{{ cloudSyncStore.isStandalone ? '独立自由' : '项目' }}编码记忆作用域（禁止密钥/源码片段）
          </span>
        </div>
        <textarea
          v-model="newContent"
          rows="2"
          class="field-textarea"
          placeholder="例如：本仓前端弹窗组件禁止使用旋转图标加载器，统一使用 CSS 骨架屏 shimmer。"
          required
        />
        <div class="create-foot">
          <button type="button" class="ghost-btn" @click="showCreateForm = false">取消</button>
          <button type="submit" class="primary-btn" :disabled="creating || !newContent.trim()">
            {{ creating ? '写入中' : '写入云端记忆' }}
          </button>
        </div>
      </form>

      <div v-if="cloudSyncStore.loadingMemories" class="skeleton-stack">
        <div class="skeleton-card" />
        <div class="skeleton-card" />
      </div>

      <div v-else-if="cloudSyncStore.dailyMemories.length === 0" class="empty-card">
        <div class="empty-title">当前作用域暂无记忆条目</div>
        <div class="empty-desc">
          可通过对话工具 save_coding_memory、180s 空闲自动沉淀或上方「记一条」建立团队与个人工程知识。
        </div>
      </div>

      <div v-else class="memory-list">
        <article
          v-for="item in cloudSyncStore.dailyMemories"
          :key="item.id"
          :class="['memory-card', `cat-${item.category}`]"
        >
          <div class="memory-body">
            <div class="memory-meta">
              <span :class="['cat-badge', `c-${item.category}`]">
                {{ categoryLabel(item.category) }}
              </span>
              <span class="source-badge mono-num">
                {{ item.source === 'code' ? 'ERJ Code' : '主聊天' }}
              </span>
              <span v-if="item.dateKey" class="date-tag mono-num">
                {{ item.dateKey }}
              </span>
            </div>
            <p class="memory-text">{{ item.content }}</p>
          </div>
          <button
            type="button"
            class="del-btn"
            title="删除这条云端记忆"
            @click="handleDeleteMemory(item.id)"
          >
            <Trash2 :size="13" :stroke-width="1.6" />
          </button>
        </article>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { message } from 'ant-design-vue'
import { Bookmark, Plus, Trash2 } from 'lucide-vue-next'
import type { SharedMemoryCategory } from '@erj/shared'
import { useAgentTaskStore } from '@/stores/agentTask'
import { type CloudMemoryScopeMode, useCloudSyncStore } from '@/stores/cloudSync'

const cloudSyncStore = useCloudSyncStore()
const agentStore = useAgentTaskStore()

const scopeTabs: { value: CloudMemoryScopeMode; label: string }[] = [
  { value: 'workspace', label: '当前工作区' },
  { value: 'code', label: '全部 Code 记忆' },
  { value: 'all', label: '含主聊天记录' },
]

const keyword = ref('')
const showCreateForm = ref(false)
const newCategory = ref<SharedMemoryCategory>('fact')
const newContent = ref('')
const creating = ref(false)

const editingProfile = ref(false)
const profileSummaryDraft = ref('')
const savingProfile = ref(false)

const profileFactEntries = computed(() => {
  const facts = cloudSyncStore.coreProfile?.facts
  if (!facts || typeof facts !== 'object') return []
  return Object.entries(facts)
    .filter(([, v]) => v !== null && v !== undefined && String(v).trim().length > 0)
    .map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)] as const)
})

const categoryLabel = (category: SharedMemoryCategory) => {
  if (category === 'preference') return '偏好'
  if (category === 'decision') return '决策'
  if (category === 'todo') return '待办'
  return '工程事实'
}

const refreshMemories = async () => {
  try {
    await cloudSyncStore.loadDailyMemories({
      scopeMode: cloudSyncStore.memoryScopeMode,
      keyword: keyword.value.trim() || undefined,
    })
  } catch (err) {
    message.error(err instanceof Error ? err.message : '加载云端记忆失败')
  }
}

const switchScope = async (scopeMode: CloudMemoryScopeMode) => {
  cloudSyncStore.memoryScopeMode = scopeMode
  await refreshMemories()
}

const startEditProfile = () => {
  profileSummaryDraft.value = cloudSyncStore.coreProfile?.rawSummary || ''
  editingProfile.value = true
}

const saveProfile = async () => {
  savingProfile.value = true
  try {
    await cloudSyncStore.updateMemoryProfile({
      rawSummary: profileSummaryDraft.value.trim(),
    })
    editingProfile.value = false
    message.success('已保存核心开发者档案')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '保存核心档案失败')
  } finally {
    savingProfile.value = false
  }
}

const handleExtractSession = async () => {
  try {
    const res = await cloudSyncStore.extractActiveSessionMemory(true)
    if (res.queued) {
      message.success('已提交当前会话脱敏提炼任务，完成后将自动同步')
    } else {
      message.success(`已从当前会话提炼 ${res.extractedCount ?? 0} 条云端编码记忆`)
    }
  } catch (err) {
    message.error(err instanceof Error ? err.message : '沉淀当前会话记忆失败')
  }
}

const handleDistillProfile = async () => {
  try {
    await cloudSyncStore.distillMemoryProfile()
    message.success('已基于近期记忆蒸馏更新核心画像')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '蒸馏核心档案失败')
  }
}

const handleCreateMemory = async () => {
  const clean = newContent.value.trim()
  if (!clean || creating.value) return
  creating.value = true
  try {
    const res = await cloudSyncStore.createDailyMemory({
      category: newCategory.value,
      content: clean,
    })
    newContent.value = ''
    showCreateForm.value = false
    message.success(res.action === 'merged' ? '已语义合并至相近记忆条目' : '已写入云端记忆')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '写入记忆失败')
  } finally {
    creating.value = false
  }
}

const handleDeleteMemory = async (id: string) => {
  try {
    await cloudSyncStore.deleteDailyMemory(id)
    message.success('已删除记忆条目')
  } catch (err) {
    message.error(err instanceof Error ? err.message : '删除记忆失败')
  }
}
</script>

<style scoped>
.panel-root {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.panel-head-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
}

.section-header {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.section-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--erj-ink-primary);
}

.section-subtitle {
  margin: 0;
  font-size: 12.5px;
  color: var(--erj-ink-muted);
  line-height: 1.5;
}

.head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.ghost-btn,
.primary-btn,
.row-btn,
.chip-btn,
.del-btn {
  border-radius: 7px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.ghost-btn {
  height: 30px;
  padding: 0 11px;
  border: 1px solid var(--erj-border);
  background: transparent;
  color: var(--erj-ink-secondary);
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.ghost-btn:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.primary-btn {
  height: 30px;
  padding: 0 12px;
  border: none;
  background: var(--erj-accent);
  color: #ffffff;
  white-space: nowrap;
}

.primary-btn:disabled,
.ghost-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.notice-strip {
  padding: 8px 12px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-mint-border);
  background: var(--erj-mint-soft);
}

.notice-text {
  font-size: 12px;
  font-weight: 500;
  color: var(--erj-mint-ink);
}

.profile-card {
  padding: 12px 14px;
  border-radius: 9px;
  border: 1px solid var(--erj-border);
  background: var(--erj-bento-card-bg);
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.card-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.card-sub {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.profile-summary {
  margin: 0;
  font-size: 12.5px;
  color: var(--erj-ink-secondary);
  line-height: 1.55;
}

.facts-wrap {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.fact-pill {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 6px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-stage-bg);
  color: var(--erj-ink-secondary);
}

.memories-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.toolbar-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.filter-chips {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.chip-btn {
  height: 27px;
  padding: 0 9px;
  border: 1px solid var(--erj-border);
  background: transparent;
  color: var(--erj-ink-secondary);
}

.chip-btn.active {
  border-color: var(--erj-accent);
  background: var(--erj-accent-soft);
  color: var(--erj-accent);
}

.search-controls {
  display: flex;
  align-items: center;
  gap: 6px;
}

.search-input {
  width: 190px;
}

.field-input,
.field-textarea,
.cat-select {
  padding: 6px 10px;
  border-radius: 7px;
  border: 1px solid var(--erj-border);
  background: var(--erj-stage-bg);
  color: var(--erj-ink-primary);
  font-size: 12.5px;
  outline: none;
}

.field-input {
  height: 29px;
}

.field-textarea {
  width: 100%;
  resize: vertical;
  line-height: 1.5;
}

.field-input:focus,
.field-textarea:focus,
.cat-select:focus {
  border-color: var(--erj-accent);
}

.row-btn {
  height: 29px;
  padding: 0 10px;
  border: 1px solid var(--erj-border);
  background: transparent;
  color: var(--erj-ink-secondary);
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.row-btn:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.create-box {
  padding: 12px;
  border-radius: 8px;
  border: 1px solid var(--erj-border);
  background: var(--erj-bento-card-bg);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.create-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.scope-hint {
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.create-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.skeleton-stack {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.skeleton-card,
.skeleton-line {
  border-radius: 8px;
  background: linear-gradient(
    90deg,
    var(--erj-surface-subtle) 0%,
    var(--erj-border-hairline) 50%,
    var(--erj-surface-subtle) 100%
  );
  background-size: 200% 100%;
  animation: erj-shimmer 1.4s ease-in-out infinite;
}

.skeleton-card {
  height: 64px;
}

.skeleton-line {
  height: 36px;
}

@keyframes erj-shimmer {
  0% {
    background-position: 100% 0;
  }
  100% {
    background-position: -100% 0;
  }
}

.empty-card {
  padding: 22px 16px;
  border-radius: 9px;
  border: 1px dashed var(--erj-border);
  text-align: center;
}

.empty-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.empty-desc {
  margin-top: 4px;
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.memory-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.memory-card {
  padding: 12px 14px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-canvas);
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.memory-card:hover {
  border-color: var(--erj-border-default);
  background: var(--erj-bg-elevated);
}

.memory-body {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.memory-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.cat-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 500;
  padding: 1px 7px 1px 6px;
  border-radius: var(--erj-radius-xs);
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-well);
  color: var(--erj-ink-secondary);
}

.cat-badge::before {
  content: '';
  width: 5px;
  height: 5px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--erj-accent);
}

.cat-badge.c-preference::before {
  background: var(--erj-mint);
}

.cat-badge.c-todo::before {
  background: var(--erj-amber);
}

.cat-badge.c-decision::before {
  background: var(--erj-ink-subtle);
}

.source-badge,
.date-tag {
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.memory-text {
  margin: 0;
  font-size: 12.5px;
  color: var(--erj-ink-primary);
  line-height: 1.55;
}

.del-btn {
  width: 26px;
  height: 26px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--erj-ink-subtle);
  opacity: 0.55;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  transition: opacity 0.14s ease, border-color 0.14s ease, color 0.14s ease, background-color 0.14s ease;
}

.memory-card:hover .del-btn {
  opacity: 1;
}

.del-btn:hover {
  border-color: var(--erj-border);
  color: var(--erj-coral);
  background: var(--erj-surface-subtle);
}
</style>
