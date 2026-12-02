<template>
  <a-drawer
    v-model:open="visible"
    :title="null"
    placement="right"
    width="500"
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
  </a-drawer>
</template>

<script setup lang="ts">
/**
 * 记忆工坊侧边抽屉组件
 * 支持长期核心画像查看与纠偏、日常情境记忆语义检索/手动录入/一键遗忘、手动增量蒸馏
 */
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import { message } from 'ant-design-vue'
import {
  CloseOutlined,
  SyncOutlined,
  LoadingOutlined,
  CheckOutlined,
  DeleteOutlined,
  SearchOutlined,
  PlusOutlined,
} from '@ant-design/icons-vue'
import {
  getCoreProfile,
  updateCoreProfile,
  getDailyMemories,
  createDailyMemory,
  deleteDailyMemory,
  triggerDistillMemories,
} from '@/api/memory'
import type { AgentCoreProfile, AgentDailyMemory, MemoryCategory } from '@/interface/memory'

defineOptions({
  name: 'MemoryVaultDrawer',
})

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  'update:open': [val: boolean]
}>()

const visible = computed({
  get: () => props.open,
  set: (val: boolean) => emit('update:open', val),
})

const activeTab = ref<'profile' | 'daily'>('profile')

// Layer 3 核心画像状态
const coreProfile = ref<AgentCoreProfile | null>(null)
const editingSummary = ref('')
const profileLoading = ref(false)
const isSavingProfile = ref(false)
const isDistilling = ref(false)

// Layer 2 日常情境记忆状态
const dailyList = ref<AgentDailyMemory[]>([])
const dailyTotal = ref(0)
const dailyLoading = ref(false)
const selectedCategory = ref<string>('')
const searchKeyword = ref('')
const showCreateForm = ref(false)
const newMemoryCategory = ref<MemoryCategory>('fact')
const newMemoryContent = ref('')
const isCreatingMemory = ref(false)
let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null

const CREATE_CATEGORY_OPTIONS: Array<{ label: string; value: MemoryCategory }> = [
  { label: '事实 (fact)', value: 'fact' },
  { label: '偏好 (preference)', value: 'preference' },
  { label: '决策 (decision)', value: 'decision' },
  { label: '待办 (todo)', value: 'todo' },
]

const CATEGORY_OPTIONS = [
  { label: '全部', value: '' },
  ...CREATE_CATEGORY_OPTIONS,
]

const getErrorMessage = (err: unknown): string => {
  return err instanceof Error ? err.message : '网络异常'
}

const hasPreferences = computed(() => {
  return coreProfile.value?.preferences && Object.keys(coreProfile.value.preferences).length > 0
})

const hasFacts = computed(() => {
  return coreProfile.value?.facts && Object.keys(coreProfile.value.facts).length > 0
})

const fetchProfile = async () => {
  profileLoading.value = true
  try {
    const res = await getCoreProfile()
    if (res.data) {
      coreProfile.value = res.data
      editingSummary.value = res.data.rawSummary || ''
    }
  } catch (err: unknown) {
    message.error('获取核心画像失败: ' + getErrorMessage(err))
  } finally {
    profileLoading.value = false
  }
}

const fetchDaily = async () => {
  dailyLoading.value = true
  try {
    const trimmedKeyword = searchKeyword.value.trim()
    const res = await getDailyMemories({
      category: selectedCategory.value || undefined,
      keyword: trimmedKeyword || undefined,
      limit: 50,
    })
    if (res.data) {
      dailyList.value = res.data.items || []
      dailyTotal.value = res.data.total || 0
    }
  } catch (err: unknown) {
    message.error('获取情境记忆列表失败: ' + getErrorMessage(err))
  } finally {
    dailyLoading.value = false
  }
}

const handleCategoryChange = (val: string) => {
  selectedCategory.value = val
  fetchDaily()
}

const handleSearchImmediate = () => {
  if (searchDebounceTimer) {
    clearTimeout(searchDebounceTimer)
    searchDebounceTimer = null
  }
  fetchDaily()
}

const handleCreateMemory = async () => {
  const content = newMemoryContent.value.trim()
  if (content.length < 2) return

  isCreatingMemory.value = true
  try {
    const res = await createDailyMemory({
      category: newMemoryCategory.value,
      content,
    })
    const actionText =
      res.data?.action === 'merged' ? '已与高度相似记忆合并更新' : '已保存新记忆'
    message.success(actionText)
    newMemoryContent.value = ''
    showCreateForm.value = false
    fetchDaily()
  } catch (err: unknown) {
    message.error('保存记忆失败: ' + getErrorMessage(err))
  } finally {
    isCreatingMemory.value = false
  }
}

const handleSaveProfile = async () => {
  if (!coreProfile.value) return
  isSavingProfile.value = true
  try {
    const res = await updateCoreProfile({
      rawSummary: editingSummary.value,
    })
    if (res.data) {
      coreProfile.value = res.data
      editingSummary.value = res.data.rawSummary || ''
      message.success('核心画像已纠偏保存')
    }
  } catch (err: unknown) {
    message.error('保存核心画像失败: ' + getErrorMessage(err))
  } finally {
    isSavingProfile.value = false
  }
}

const handleDeleteMemory = async (id: string) => {
  const prevList = [...dailyList.value]
  dailyList.value = dailyList.value.filter((item) => item.id !== id)
  dailyTotal.value = Math.max(0, dailyTotal.value - 1)
  try {
    await deleteDailyMemory(id)
    message.success('记忆条目已彻底遗忘')
  } catch (err: unknown) {
    dailyList.value = prevList
    dailyTotal.value = prevList.length
    message.error('遗忘记忆失败: ' + getErrorMessage(err))
  }
}

const handleDistill = async () => {
  isDistilling.value = true
  try {
    const res = await triggerDistillMemories()
    if (res.data) {
      coreProfile.value = res.data
      editingSummary.value = res.data.rawSummary || ''
      message.success('增量蒸馏成功，核心画像已更新')
      fetchDaily()
    }
  } catch (err: unknown) {
    message.error('记忆蒸馏失败: ' + getErrorMessage(err))
  } finally {
    isDistilling.value = false
  }
}

const formatCategoryLabel = (cat: string) => {
  switch (cat) {
    case 'decision':
      return 'DECISION'
    case 'preference':
      return 'PREFERENCE'
    case 'fact':
      return 'FACT'
    case 'todo':
      return 'TODO'
    default:
      return cat.toUpperCase()
  }
}

const formatTimestamp = (ts?: string) => {
  if (!ts) return '-'
  try {
    const d = new Date(ts)
    return d.toLocaleString('zh-CN', { hour12: false })
  } catch {
    return ts
  }
}

const formatValue = (val: unknown): string => {
  if (val === null || val === undefined) return '-'
  if (typeof val === 'object') return JSON.stringify(val)
  return String(val)
}

watch(searchKeyword, () => {
  if (!visible.value) return
  if (searchDebounceTimer) {
    clearTimeout(searchDebounceTimer)
  }
  searchDebounceTimer = setTimeout(() => {
    searchDebounceTimer = null
    fetchDaily()
  }, 300)
})

watch(
  visible,
  (open) => {
    if (open) {
      fetchProfile()
      fetchDaily()
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (searchDebounceTimer) {
    clearTimeout(searchDebounceTimer)
    searchDebounceTimer = null
  }
})
</script>

<style scoped lang="scss">
.vault-container {
  display: flex;
  flex-direction: column;
  height: 100%;
  color: var(--erj-ink-primary);
  font-family: var(--erj-font-body);

  .vault-header {
    padding: 20px 20px 16px 20px;
    border-bottom: 1px solid var(--erj-border);
    background: var(--erj-surface);
    display: flex;
    flex-direction: column;
    gap: 16px;

    .header-main {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;

      .badge-row {
        display: flex;
        align-items: center;
        gap: 6px;
        margin-bottom: 4px;

        .mono-badge {
          font-family: var(--erj-font-mono);
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.08em;
          color: var(--erj-ink-secondary);
          background: var(--erj-surface-subtle);
          border: 1px solid var(--erj-border);
          padding: 1px 6px;
          border-radius: 4px;
        }

        .version-badge {
          font-family: var(--erj-font-mono);
          font-variant-numeric: tabular-nums;
          font-size: 10px;
          color: var(--erj-accent);
          background: var(--erj-accent-soft);
          border: 1px solid var(--erj-accent-border);
          padding: 1px 5px;
          border-radius: 4px;
          font-weight: 600;
        }
      }

      .vault-title {
        font-size: 18px;
        font-weight: 700;
        color: var(--erj-ink-primary);
        margin: 0;
        letter-spacing: -0.02em;
      }

      .vault-subtitle {
        font-size: 12px;
        color: var(--erj-ink-muted);
        margin: 4px 0 0 0;
      }

      .close-btn {
        background: transparent;
        border: none;
        color: var(--erj-ink-subtle);
        font-size: 14px;
        cursor: pointer;
        padding: 4px;
        border-radius: 4px;
        transition: all 0.15s ease;

        &:hover {
          color: var(--erj-ink-primary);
          background: var(--erj-surface-subtle);
        }
      }
    }

    .header-actions {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;

      .segmented-tabs {
        display: flex;
        background: var(--erj-surface-subtle);
        border: 1px solid var(--erj-border);
        padding: 3px;
        border-radius: 6px;
        gap: 2px;

        .tab-btn {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 4px 10px;
          background: transparent;
          border: none;
          border-radius: 4px;
          font-size: 12px;
          font-weight: 500;
          color: var(--erj-ink-muted);
          cursor: pointer;
          transition: all 0.15s ease;

          &:hover {
            color: var(--erj-ink-primary);
          }

          &.active {
            background: var(--erj-surface);
            color: var(--erj-ink-primary);
            font-weight: 600;
            box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
          }

          .tab-count {
            font-family: var(--erj-font-mono);
            font-variant-numeric: tabular-nums;
            font-size: 10px;
            background: var(--erj-border);
            color: var(--erj-ink-secondary);
            padding: 0 4px;
            border-radius: 3px;
          }
        }
      }

      .distill-btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 28px;
        padding: 0 10px;
        background: var(--erj-accent);
        color: var(--erj-surface);
        border: 1px solid var(--erj-accent);
        border-radius: 6px;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.15s ease;

        &:hover:not(:disabled) {
          background: var(--erj-accent-hover);
          border-color: var(--erj-accent-hover);
        }

        &:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .distill-icon {
          font-size: 11px;
        }
      }
    }
  }

  .tab-content {
    flex: 1;
    overflow-y: auto;
    padding: 16px 20px;

    .loading-state {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 10px;
      padding: 60px 0;
      color: var(--erj-ink-muted);
      font-size: 13px;

      .loading-spinner {
        font-size: 20px;
        color: var(--erj-accent);
      }
    }
  }

  .profile-scroll-body {
    display: flex;
    flex-direction: column;
    gap: 16px;

    .card-section {
      background: var(--erj-surface-subtle);
      border: 1px solid var(--erj-border);
      border-radius: var(--erj-radius-sm);
      padding: 14px;

      .section-header {
        display: flex;
        flex-direction: column;
        gap: 2px;
        margin-bottom: 10px;

        .section-title {
          font-size: 12px;
          font-weight: 700;
          color: var(--erj-ink-secondary);
          letter-spacing: -0.01em;
        }

        .section-hint {
          font-size: 11px;
          color: var(--erj-ink-subtle);
        }
      }

      .summary-editor-wrapper {
        display: flex;
        flex-direction: column;
        gap: 8px;

        .summary-textarea {
          font-size: 12px;
          line-height: 1.6;
          border-radius: 6px;
          border: 1px solid var(--erj-border-strong);
          color: var(--erj-ink-primary);

          &:focus {
            border-color: var(--erj-accent);
            box-shadow: 0 0 0 2px var(--erj-accent-soft);
          }
        }

        .editor-footer {
          display: flex;
          justify-content: space-between;
          align-items: center;

          .update-time {
            font-size: 11px;
            color: var(--erj-ink-subtle);
          }

          .save-profile-btn {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            height: 26px;
            padding: 0 10px;
            background: var(--erj-surface);
            border: 1px solid var(--erj-border-strong);
            border-radius: 4px;
            font-size: 11px;
            font-weight: 500;
            color: var(--erj-ink-secondary);
            cursor: pointer;
            transition: all 0.15s ease;

            &:hover:not(:disabled) {
              background: var(--erj-surface-subtle);
              border-color: var(--erj-ink-subtle);
              color: var(--erj-ink-primary);
            }

            &:disabled {
              opacity: 0.5;
              cursor: not-allowed;
            }
          }
        }
      }

      .key-value-list {
        display: flex;
        flex-direction: column;
        gap: 6px;

        .kv-item {
          display: flex;
          flex-direction: column;
          gap: 2px;
          padding: 6px 8px;
          background: var(--erj-surface);
          border: 1px solid var(--erj-border);
          border-radius: 4px;

          .kv-key {
            font-size: 11px;
            font-weight: 600;
            color: var(--erj-ink-secondary);
          }

          .kv-val {
            font-size: 12px;
            color: var(--erj-ink-primary);
            word-break: break-all;
          }
        }
      }

      .empty-hint {
        font-size: 12px;
        color: var(--erj-ink-subtle);
        font-style: italic;
        padding: 6px 0;
      }
    }
  }

  .daily-tab {
    display: flex;
    flex-direction: column;
    gap: 12px;

    .daily-filter-bar {
      display: flex;
      flex-direction: column;
      gap: 8px;

      .daily-toolbar {
        display: flex;
        align-items: center;
        gap: 8px;

        .memory-search-input {
          flex: 1;
          border-radius: 6px;
          font-size: 12px;

          .search-prefix-icon {
            color: #94a3b8;
            font-size: 12px;
          }
        }

        .add-memory-toggle-btn {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          height: 26px;
          padding: 0 9px;
          background: var(--erj-surface-subtle);
          border: 1px solid var(--erj-border-strong);
          border-radius: 6px;
          font-size: 11px;
          font-weight: 500;
          color: var(--erj-ink-secondary);
          cursor: pointer;
          white-space: nowrap;
          flex-shrink: 0;
          transition: all 0.15s ease;

          &:hover,
          &.active {
            background: var(--erj-accent);
            border-color: var(--erj-accent);
            color: var(--erj-surface);
          }
        }
      }

      .create-memory-card {
        background: var(--erj-surface-subtle);
        border: 1px solid var(--erj-border-strong);
        border-radius: 6px;
        padding: 10px;
        display: flex;
        flex-direction: column;
        gap: 8px;

        .create-category-row {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }

        .create-memory-textarea {
          font-size: 12px;
          border-radius: 4px;
        }

        .create-memory-actions {
          display: flex;
          justify-content: flex-end;
          gap: 6px;

          .cancel-create-btn,
          .submit-create-btn {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            height: 26px;
            padding: 0 10px;
            border-radius: 4px;
            font-size: 11px;
            cursor: pointer;
            transition: all 0.15s ease;
          }

          .cancel-create-btn {
            background: var(--erj-surface);
            border: 1px solid var(--erj-border-strong);
            color: var(--erj-ink-secondary);

            &:hover:not(:disabled) {
              background: var(--erj-surface-subtle);
            }
          }

          .submit-create-btn {
            background: var(--erj-accent);
            border: 1px solid var(--erj-accent);
            color: var(--erj-surface);
            font-weight: 500;

            &:disabled {
              opacity: 0.55;
              cursor: not-allowed;
            }
          }
        }
      }

      .category-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }

      .filter-chip {
        padding: 3px 8px;
        background: var(--erj-surface-subtle);
        border: 1px solid var(--erj-border);
        border-radius: 4px;
        font-size: 11px;
        color: var(--erj-ink-secondary);
        cursor: pointer;
        transition: all 0.15s ease;

        &:hover {
          border-color: var(--erj-border-strong);
          color: var(--erj-ink-primary);
        }

        &.active {
          background: var(--erj-accent);
          border-color: var(--erj-accent);
          color: var(--erj-surface);
          font-weight: 500;
        }
      }
    }

    .empty-state {
      padding: 60px 10px;
      text-align: center;

      .empty-title {
        font-size: 14px;
        font-weight: 600;
        color: var(--erj-ink-secondary);
        margin-bottom: 4px;
      }

      .empty-desc {
        font-size: 12px;
        color: var(--erj-ink-subtle);
      }
    }

    .daily-list-body {
      display: flex;
      flex-direction: column;
      gap: 10px;

      .daily-memory-card {
        background: var(--erj-surface-subtle);
        border: 1px solid var(--erj-border);
        border-radius: 6px;
        padding: 10px 12px;
        display: flex;
        flex-direction: column;
        gap: 6px;
        transition: border-color 0.15s ease;

        &:hover {
          border-color: var(--erj-border-strong);
        }

        .card-top-row {
          display: flex;
          justify-content: space-between;
          align-items: center;

          .tag-group {
            display: flex;
            align-items: center;
            gap: 6px;

            .category-tag {
              font-size: 10px;
              font-weight: 600;
              color: var(--erj-ink-primary);
              background: var(--erj-border);
              padding: 1px 5px;
              border-radius: 3px;
            }

            .date-tag {
              font-size: 10px;
              color: var(--erj-ink-muted);
            }

            .archived-tag {
              font-size: 9px;
              color: var(--erj-mint-ink);
              background: var(--erj-mint-soft);
              padding: 0 4px;
              border-radius: 2px;
            }

            .relevance-tag {
              font-size: 10px;
              color: var(--erj-accent);
              background: var(--erj-accent-soft);
              border: 1px solid var(--erj-accent-border);
              padding: 1px 5px;
              border-radius: 3px;
              font-weight: 600;
            }
          }

          .forget-btn {
            background: transparent;
            border: none;
            color: var(--erj-ink-subtle);
            font-size: 12px;
            cursor: pointer;
            padding: 2px 4px;
            border-radius: 3px;
            transition: color 0.15s ease;

            &:hover {
              color: var(--erj-error);
            }
          }
        }

        .card-content-text {
          font-size: 12px;
          line-height: 1.5;
          color: var(--erj-ink-secondary);
          word-break: break-all;
        }
      }
    }
  }

  .font-mono {
    font-family: var(--erj-font-mono);
  }
}
</style>
