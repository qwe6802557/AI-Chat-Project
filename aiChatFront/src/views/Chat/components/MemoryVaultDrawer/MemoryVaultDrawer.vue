<template>
  <a-drawer
    v-model:open="visible"
    :title="null"
    placement="right"
    width="520"
    :closable="false"
    class="memory-vault-drawer"
    :destroy-on-close="false"
  >
    <div class="vault-container">
      <!-- 顶栏导航与操作区 -->
      <div class="vault-header">
        <div class="header-main">
          <div class="header-titles">
            <div class="badge-row">
              <span class="mono-badge">MEMORY VAULT</span>
              <span v-if="coreProfile" class="version-badge font-mono">v{{ coreProfile.version }}</span>
            </div>
            <h2 class="vault-title">记忆工坊</h2>
            <p class="vault-subtitle">三层长短期记忆引擎 · 长期核心画像与每日情境记忆</p>
          </div>
          <button type="button" class="close-btn" @click="visible = false">
            <CloseOutlined />
          </button>
        </div>

        <div class="header-actions">
          <div class="segmented-tabs">
            <button
              type="button"
              :class="['tab-btn', { active: activeTab === 'profile' }]"
              @click="activeTab = 'profile'"
            >
              核心画像 (Layer 3)
            </button>
            <button
              type="button"
              :class="['tab-btn', { active: activeTab === 'daily' }]"
              @click="activeTab = 'daily'"
            >
              每日情境 (Layer 2)
              <span v-if="dailyTotal > 0" class="tab-count font-mono">{{ dailyTotal }}</span>
            </button>
          </div>

          <div class="vault-action-btns">
            <button
              type="button"
              class="cloud-distill-btn"
              :disabled="isPreviewingCloudDistill || isWritingCloudDistill"
              title="将近 7 天记忆与高价值对话蒸馏为周报并归档至囧人云笔记"
              @click="handleOpenCloudDistillPreview"
            >
              <BookOutlined v-if="!isPreviewingCloudDistill" />
              <LoadingOutlined v-else spin />
              <span>{{ isPreviewingCloudDistill ? '提炼中...' : '沉淀云笔记' }}</span>
            </button>

            <button
              type="button"
              class="distill-btn"
              :disabled="isDistilling"
              @click="handleDistill"
            >
              <SyncOutlined :spin="isDistilling" class="distill-icon" />
              <span>{{ isDistilling ? '正在蒸馏...' : '增量蒸馏' }}</span>
            </button>
          </div>
        </div>
      </div>

      <!-- Tab 1: 长期核心画像 (Layer 3) -->
      <div v-if="activeTab === 'profile'" class="tab-content profile-tab">
        <div v-if="profileLoading" class="loading-state">
          <LoadingOutlined spin class="loading-spinner" />
          <span>读取核心画像...</span>
        </div>

        <div v-else class="profile-scroll-body">
          <div class="card-section">
            <div class="section-header">
              <span class="section-title">核心画像与工作态势摘要</span>
              <span class="section-hint">AI 依据日常交互持续蒸馏的长期用户设定</span>
            </div>
            <div class="summary-editor-wrapper">
              <a-textarea
                v-model:value="editingSummary"
                :rows="4"
                placeholder="暂无核心画像摘要。可在此处手动补充或修正您的角色、技术栈偏好与工作上下文..."
                class="summary-textarea font-mono"
              />
              <div class="editor-footer">
                <span class="update-time font-mono">
                  更新于 {{ formatTimestamp(coreProfile?.updatedAt) }}
                </span>
                <button
                  type="button"
                  class="save-profile-btn"
                  :disabled="isSavingProfile || editingSummary === (coreProfile?.rawSummary || '')"
                  @click="handleSaveProfile"
                >
                  <CheckOutlined v-if="!isSavingProfile" />
                  <LoadingOutlined v-else spin />
                  <span>{{ isSavingProfile ? '正在保存...' : '保存纠偏' }}</span>
                </button>
              </div>
            </div>
          </div>

          <!-- 偏好规约 -->
          <div class="card-section">
            <div class="section-header">
              <span class="section-title">固化偏好与行为规约 (Preferences)</span>
            </div>
            <div v-if="hasPreferences" class="key-value-list">
              <div
                v-for="(val, key) in coreProfile?.preferences"
                :key="key"
                class="kv-item"
              >
                <div class="kv-key font-mono">{{ key }}</div>
                <div class="kv-val">{{ formatValue(val) }}</div>
              </div>
            </div>
            <div v-else class="empty-hint">暂无提取到的偏好规约</div>
          </div>

          <!-- 事实记忆 -->
          <div class="card-section">
            <div class="section-header">
              <span class="section-title">已确认事实库 (Facts)</span>
            </div>
            <div v-if="hasFacts" class="key-value-list">
              <div
                v-for="(val, key) in coreProfile?.facts"
                :key="key"
                class="kv-item"
              >
                <div class="kv-key font-mono">{{ key }}</div>
                <div class="kv-val">{{ formatValue(val) }}</div>
              </div>
            </div>
            <div v-else class="empty-hint">暂无确认的事实条目</div>
          </div>
        </div>
      </div>

      <!-- Tab 2: 每日情境记忆 (Layer 2) -->
      <div v-else class="tab-content daily-tab">
        <!-- 分类过滤、语义检索与手动录入 -->
        <div class="daily-filter-bar">
          <div class="daily-toolbar">
            <a-input
              v-model:value="searchKeyword"
              allow-clear
              size="small"
              placeholder="语义搜索历史记忆（支持自然语言与关键词）"
              class="memory-search-input"
              @press-enter="handleSearchImmediate"
            >
              <template #prefix>
                <SearchOutlined class="search-prefix-icon" />
              </template>
            </a-input>
            <button
              type="button"
              :class="['add-memory-toggle-btn', { active: showCreateForm }]"
              @click="showCreateForm = !showCreateForm"
            >
              <PlusOutlined />
              <span>记一条</span>
            </button>
          </div>

          <div v-if="showCreateForm" class="create-memory-card">
            <div class="create-category-row">
              <button
                v-for="cat in CREATE_CATEGORY_OPTIONS"
                :key="cat.value"
                type="button"
                :class="['filter-chip', { active: newMemoryCategory === cat.value }]"
                @click="newMemoryCategory = cat.value"
              >
                {{ cat.label }}
              </button>
            </div>
            <a-textarea
              v-model:value="newMemoryContent"
              :rows="2"
              :maxlength="1000"
              placeholder="记录需要长期记住的偏好、事实、技术决策或待办..."
              class="create-memory-textarea"
            />
            <div class="create-memory-actions">
              <button
                type="button"
                class="cancel-create-btn"
                :disabled="isCreatingMemory"
                @click="showCreateForm = false"
              >
                取消
              </button>
              <button
                type="button"
                class="submit-create-btn"
                :disabled="isCreatingMemory || newMemoryContent.trim().length < 2"
                @click="handleCreateMemory"
              >
                <LoadingOutlined v-if="isCreatingMemory" spin />
                <span>{{ isCreatingMemory ? '向量化入库...' : '保存记忆' }}</span>
              </button>
            </div>
          </div>

          <div class="category-chips">
            <button
              v-for="cat in CATEGORY_OPTIONS"
              :key="cat.value"
              type="button"
              :class="['filter-chip', { active: selectedCategory === cat.value }]"
              @click="handleCategoryChange(cat.value)"
            >
              {{ cat.label }}
            </button>
          </div>
        </div>

        <div v-if="dailyLoading" class="loading-state">
          <LoadingOutlined spin class="loading-spinner" />
          <span>正在检索日常记忆...</span>
        </div>

        <div v-else-if="dailyList.length === 0" class="empty-state">
          <p class="empty-title">{{ searchKeyword.trim() ? '未检索到匹配记忆' : '暂无匹配的情境记忆' }}</p>
          <span class="empty-desc">
            {{
              searchKeyword.trim()
                ? '可以换个语义描述，或点击「记一条」直接补充录入。'
                : '在会话中深入交流 3 分钟后，系统将自动提炼关键决策与偏好。'
            }}
          </span>
        </div>

        <div v-else class="daily-list-body">
          <div
            v-for="item in dailyList"
            :key="item.id"
            class="daily-memory-card"
          >
            <div class="card-top-row">
              <div class="tag-group">
                <span class="category-tag font-mono">{{ formatCategoryLabel(item.category) }}</span>
                <span class="date-tag font-mono">{{ item.dateKey }}</span>
                <span v-if="item.isArchived" class="archived-tag font-mono">已蒸馏</span>
                <span
                  v-if="searchKeyword.trim() && typeof item.score === 'number'"
                  class="relevance-tag font-mono"
                >
                  相关度 {{ Math.round(item.score * 100) }}%
                </span>
              </div>
              <a-popconfirm
                title="确定彻底遗忘此条记忆？"
                ok-text="遗忘"
                cancel-text="取消"
                ok-type="danger"
                @confirm="handleDeleteMemory(item.id)"
              >
                <button
                  type="button"
                  class="forget-btn"
                  title="彻底遗忘并删除此条记忆"
                >
                  <DeleteOutlined />
                </button>
              </a-popconfirm>
            </div>
            <div class="card-content-text">{{ item.content }}</div>
          </div>
        </div>
      </div>
    </div>

    <CloudNotesDistillPreviewModal
      :open="cloudDistillPreviewOpen"
      :submitting="isWritingCloudDistill"
      :result="cloudDistillPreviewResult"
      @confirm="handleConfirmCloudDistillWrite"
      @cancel="cloudDistillPreviewOpen = false"
    />
  </a-drawer>
</template>

<script setup lang="ts">
/**
 * 记忆工坊侧边抽屉组件
 * 支持长期核心画像查看与纠偏、日常情境记忆语义检索/手动录入/一键遗忘、手动增量蒸馏与云笔记周报沉淀
 */
import {
  BookOutlined,
  CloseOutlined,
  SyncOutlined,
  LoadingOutlined,
  CheckOutlined,
  DeleteOutlined,
  SearchOutlined,
  PlusOutlined,
} from '@ant-design/icons-vue'
import CloudNotesDistillPreviewModal from '../CloudNotesDistillPreviewModal'
import {
  CREATE_CATEGORY_OPTIONS,
  CATEGORY_OPTIONS,
  formatCategoryLabel,
  formatTimestamp,
  formatValue,
} from './MemoryVaultDrawer.types'
import { useMemoryVaultDrawer } from './MemoryVaultDrawer'

defineOptions({
  name: 'MemoryVaultDrawer',
})

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  'update:open': [val: boolean]
}>()

const {
  visible,
  activeTab,
  coreProfile,
  editingSummary,
  profileLoading,
  isSavingProfile,
  isDistilling,
  isPreviewingCloudDistill,
  isWritingCloudDistill,
  cloudDistillPreviewOpen,
  cloudDistillPreviewResult,
  dailyList,
  dailyTotal,
  dailyLoading,
  selectedCategory,
  searchKeyword,
  showCreateForm,
  newMemoryCategory,
  newMemoryContent,
  isCreatingMemory,
  hasPreferences,
  hasFacts,
  handleCategoryChange,
  handleSearchImmediate,
  handleCreateMemory,
  handleSaveProfile,
  handleDeleteMemory,
  handleDistill,
  handleOpenCloudDistillPreview,
  handleConfirmCloudDistillWrite,
} = useMemoryVaultDrawer(props, (val) => emit('update:open', val))
</script>

<style scoped lang="scss" src="./MemoryVaultDrawer.scss"></style>
