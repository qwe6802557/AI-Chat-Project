<template>
  <a-popover
    v-model:open="isOpen"
    trigger="click"
    placement="topLeft"
    overlay-class-name="kb-capsule-popover"
    :destroy-tooltip-on-hide="false"
    :overlay-inner-style="{
      padding: '0',
      width: '344px',
      borderRadius: '16px',
      overflow: 'hidden',
      border: '1px solid #e2e8f0',
      boxShadow: '0 20px 44px -14px rgba(15, 23, 42, 0.14)',
    }"
  >
    <template #content>
      <div class="kb-popover-shell">
        <div class="popover-header">
          <div class="header-left">
            <span class="header-title">知识库 · 混合 RAG</span>
            <LoadingOutlined
              v-if="isRefreshing"
              spin
              class="refresh-spinner"
              title="正在同步最新切片..."
            />
          </div>
          <span class="selected-counter">
            已挂载 {{ selectedIds.length }} / {{ activeBases.length }}
          </span>
        </div>

        <div v-if="activeBases.length > 4" class="kb-search-wrap">
          <CompactSearchInput
            v-model="searchQuery"
            placeholder="搜索知识库名称..."
            aria-label="搜索知识库"
          />
        </div>

        <!-- 仅在初始完全无数据且正在加载时展示 loading，有缓存时 0 延迟直接呈现 -->
        <div v-if="loading && activeBases.length === 0" class="dropdown-loading">
          <LoadingOutlined spin />
          <span>正在加载知识库...</span>
        </div>

        <div v-else-if="activeBases.length === 0" class="dropdown-empty">
          <p class="empty-copy">暂无可用知识库</p>
          <router-link to="/knowledge" class="create-btn" @click="isOpen = false">
            前往创建知识库 →
          </router-link>
        </div>

        <div v-else class="kb-options-list">
          <button
            v-for="kb in filteredBases"
            :key="kb.id"
            type="button"
            :data-kb-id="kb.id"
            :class="['kb-option-item', { selected: selectedIds.includes(kb.id) }]"
            @click="toggleSelect(kb.id)"
          >
            <span class="checkbox-box">
              <CheckOutlined v-if="selectedIds.includes(kb.id)" class="check-icon" />
            </span>
            <div class="kb-option-info">
              <span class="kb-option-name" :title="kb.name">{{ kb.name }}</span>
              <span class="kb-option-stats">
                {{ kb.documentCount }} 文档 · {{ kb.chunkCount }} 切片
              </span>
            </div>
          </button>

          <div v-if="filteredBases.length === 0" class="empty-search-row">
            <span>未找到匹配的知识库</span>
            <button type="button" class="clear-link" @click="searchQuery = ''">
              清除搜索
            </button>
          </div>
        </div>

        <div class="popover-footer">
          <button
            v-if="selectedIds.length > 0"
            type="button"
            class="footer-clear-btn"
            @click="clearSelected"
          >
            清空挂载
          </button>
          <span v-else class="footer-hint">支持多库联合混合检索</span>
          <router-link to="/knowledge" class="manage-link" @click="isOpen = false">
            <span>管理知识库</span>
            <ArrowRightOutlined class="link-arrow" />
          </router-link>
        </div>
      </div>
    </template>

    <a-tooltip :title="triggerTooltip" placement="top" :open="isOpen ? false : undefined">
      <button
        type="button"
        :class="['kb-capsule-btn', { active: selectedIds.length > 0, open: isOpen, disabled }]"
        :disabled="disabled"
        aria-label="知识库"
      >
        <DatabaseOutlined class="capsule-icon" />
        <span class="capsule-label">
          {{ selectedIds.length > 0 ? `知识库 (${selectedIds.length})` : '知识库' }}
        </span>
        <span v-if="selectedIds.length > 0" class="active-dot" />
      </button>
    </a-tooltip>
  </a-popover>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import {
  ArrowRightOutlined,
  CheckOutlined,
  DatabaseOutlined,
  LoadingOutlined,
} from '@ant-design/icons-vue'
import CompactSearchInput from '@/components/common/CompactSearchInput.vue'
import { useKnowledgeStore } from '@/stores'

defineOptions({
  name: 'KnowledgeBaseCapsule',
})

const props = withDefaults(
  defineProps<{
    selectedIds: string[]
    disabled?: boolean
  }>(),
  {
    selectedIds: () => [],
    disabled: false,
  },
)

const emit = defineEmits<{
  'update:selectedIds': [ids: string[]]
}>()

const isOpen = ref(false)
const searchQuery = ref('')
const knowledgeStore = useKnowledgeStore()
const { activeBases, loading, isRefreshing } = storeToRefs(knowledgeStore)

const filteredBases = computed(() => {
  const kw = searchQuery.value.trim().toLowerCase()
  if (!kw) return activeBases.value
  return activeBases.value.filter(
    (kb) =>
      kb.name.toLowerCase().includes(kw) ||
      (kb.description || '').toLowerCase().includes(kw),
  )
})

const triggerTooltip = computed(() => {
  if (props.disabled) return '当前不可配置知识库'
  if (props.selectedIds.length > 0) {
    return `已挂载 ${props.selectedIds.length} 个知识库 (点击管理混合 RAG 检索)`
  }
  return '选择知识库 (开启混合 RAG 检索)'
})

const toggleSelect = (id: string) => {
  const current = [...props.selectedIds]
  const idx = current.indexOf(id)
  if (idx >= 0) {
    current.splice(idx, 1)
  } else {
    current.push(id)
  }
  emit('update:selectedIds', current)
}

const clearSelected = () => {
  emit('update:selectedIds', [])
}

// 展开时仅进行静默后台校验（Silent Revalidate），绝不重置已有 DOM 导致抖动
watch(isOpen, (open) => {
  if (open) {
    searchQuery.value = ''
    knowledgeStore.fetchKnowledgeBases(false, true)
  }
})

onMounted(() => {
  knowledgeStore.fetchKnowledgeBases(false, true)
})
</script>

<style scoped lang="scss">
.kb-capsule-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border-radius: var(--erj-radius-sm, 6px);
  font-size: 12px;
  font-weight: 500;
  color: var(--erj-ink-secondary, #1e293b);
  background: var(--erj-surface, #ffffff);
  border: 1px solid var(--erj-border, #e2e8f0);
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
  flex-shrink: 0;
  transition: all 0.16s ease;

  &:hover:not(.disabled) {
    background: var(--erj-canvas, #f8fafc);
    color: var(--erj-ink-primary, #0f172a);
    border-color: #cbd5e1;
  }

  &.active {
    background: var(--erj-accent-soft, #eff6ff);
    border-color: #bfdbfe;
    color: #1d4ed8;
    font-weight: 600;

    .capsule-icon {
      color: var(--erj-accent, #2563eb);
    }
  }

  &.open {
    border-color: var(--erj-accent, #2563eb);
    box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.12);
  }

  &.disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .capsule-icon {
    font-size: 13px;
    color: var(--erj-ink-muted, #64748b);
  }

  .active-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--erj-accent, #2563eb);
  }
}

.kb-popover-shell {
  width: 344px;
  max-width: calc(100vw - 24px);
  background: var(--erj-surface, #ffffff);
  display: flex;
  flex-direction: column;
}

.popover-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding: 12px 14px 9px;
  border-bottom: 1px solid var(--erj-border, #e2e8f0);
}

.header-left {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.header-title {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--erj-ink-primary, #0f172a);
}

.refresh-spinner {
  font-size: 11px;
  color: var(--erj-accent, #2563eb);
}

.selected-counter {
  font-family: var(--erj-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-variant-numeric: tabular-nums;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--erj-accent, #2563eb);
  background: var(--erj-accent-soft, #eff6ff);
  border: 1px solid #dbeafe;
  padding: 1px 7px;
  border-radius: 999px;
  line-height: 16px;
}

.kb-search-wrap {
  padding: 8px 12px 2px;
}

.dropdown-loading,
.dropdown-empty {
  padding: 24px 16px;
  text-align: center;
  font-size: 12px;
  color: var(--erj-ink-muted, #64748b);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.empty-copy {
  margin: 0;
}

.create-btn {
  color: var(--erj-accent, #2563eb);
  font-size: 12px;
  font-weight: 600;
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
}

.kb-options-list {
  max-height: 264px;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 3px;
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

.kb-option-item {
  width: 100%;
  border: 1px solid transparent;
  background: transparent;
  text-align: left;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 9px;
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease;

  &:hover {
    background: #f8fafc;
  }

  &.selected {
    background: #eff6ff;
    border-color: #bfdbfe;

    .checkbox-box {
      background: var(--erj-accent, #2563eb);
      border-color: var(--erj-accent, #2563eb);
    }

    .kb-option-name {
      color: #1d4ed8;
    }
  }
}

.checkbox-box {
  width: 16px;
  height: 16px;
  border-radius: 4px;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  transition: all 0.14s ease;
}

.check-icon {
  color: #ffffff;
  font-size: 10px;
}

.kb-option-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.kb-option-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kb-option-stats {
  font-family: var(--erj-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11px;
  color: var(--erj-ink-muted, #64748b);
}

.empty-search-row {
  padding: 16px 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: 12px;
  color: var(--erj-ink-muted, #64748b);
}

.clear-link {
  border: none;
  background: transparent;
  padding: 0;
  color: var(--erj-accent, #2563eb);
  font-size: 12px;
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
}

.popover-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 14px;
  border-top: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-canvas, #f8fafc);
}

.footer-clear-btn {
  border: none;
  background: transparent;
  padding: 0;
  font-size: 11.5px;
  font-weight: 500;
  color: #dc2626;
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
}

.footer-hint {
  font-size: 11px;
  color: #94a3b8;
}

.manage-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--erj-accent, #2563eb);
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
}

.link-arrow {
  font-size: 10px;
}
</style>
