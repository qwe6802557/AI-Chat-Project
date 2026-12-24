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
import {
  ArrowRightOutlined,
  CheckOutlined,
  DatabaseOutlined,
  LoadingOutlined,
} from '@ant-design/icons-vue'
import CompactSearchInput from '@/components/common/CompactSearchInput.vue'
import {
  useKnowledgeBaseCapsule,
  type KnowledgeBaseCapsuleProps,
} from './KnowledgeBaseCapsule'

defineOptions({
  name: 'KnowledgeBaseCapsule',
})

const props = withDefaults(defineProps<KnowledgeBaseCapsuleProps>(), {
  selectedIds: () => [],
  disabled: false,
})

const emit = defineEmits<{
  'update:selectedIds': [ids: string[]]
}>()

const {
  isOpen,
  searchQuery,
  activeBases,
  loading,
  isRefreshing,
  filteredBases,
  triggerTooltip,
  toggleSelect,
  clearSelected,
} = useKnowledgeBaseCapsule(props, emit)
</script>

<style scoped lang="scss" src="./KnowledgeBaseCapsule.scss"></style>
