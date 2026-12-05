<template>
  <Teleport to="body">
    <Transition name="plugin-modal-fade">
      <div
        v-if="toolsStore.isPluginCenterOpen"
        class="plugin-center-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="plugin-center-title"
        @click.self="handleClose"
      >
        <div class="plugin-center-dialog">
          <!-- 顶部标题与遥测计数 -->
          <header class="center-header">
            <div class="header-copy">
              <h3 id="plugin-center-title" class="center-title">插件工具中心</h3>
              <p class="center-subtitle">
                自由组合计算、实时联网、表格分析与演示文稿生成能力，实时挂载至当前对话
              </p>
            </div>
            <div class="header-right">
              <span class="enabled-stat-pill">
                已启用 {{ toolsStore.enabledTools.length }} / {{ toolsStore.availableTools.length }}
              </span>
              <button
                type="button"
                class="close-icon-btn"
                aria-label="关闭插件工具中心"
                @click="handleClose"
              >
                <CloseOutlined />
              </button>
            </div>
          </header>

          <!-- 分段分类筛选与实时搜索控制带 -->
          <div class="center-toolbar">
            <div class="category-segmented" role="tablist" aria-label="插件分类筛选">
              <button
                v-for="tab in categoryTabs"
                :key="tab.key"
                type="button"
                role="tab"
                :aria-selected="activeCategory === tab.key"
                :data-category-tab="tab.key"
                :class="['segment-btn', { 'is-active': activeCategory === tab.key }]"
                @click="activeCategory = tab.key"
              >
                <span>{{ tab.label }}</span>
                <span class="segment-count">({{ tab.count }})</span>
              </button>
            </div>

            <div class="search-box">
              <SearchOutlined class="search-icon" />
              <input
                v-model="searchQuery"
                type="text"
                class="search-input"
                placeholder="搜索插件名称或能力..."
                aria-label="搜索插件名称或能力"
              />
              <button
                v-if="searchQuery"
                type="button"
                class="search-clear-btn"
                aria-label="清除搜索关键词"
                @click="searchQuery = ''"
              >
                <CloseCircleFilled />
              </button>
            </div>
          </div>

          <!-- 常用场景一键装配横条 -->
          <div class="center-scenario-wrap">
            <ToolScenarioStrip
              :enabled-tool-ids="toolsStore.enabledTools"
              show-reset
              @toggle-suite="handleToggleSuite"
              @reset-default="handleResetDefaults"
            />
          </div>

          <!-- 双列建筑卡片网格（彻底零横向溢出） -->
          <div class="center-grid-scroll">
            <div v-if="filteredTools.length > 0" class="plugins-bento-grid">
              <PluginToolCard
                v-for="tool in filteredTools"
                :key="tool.id"
                :tool="tool"
                :enabled="toolsStore.isToolEnabled(tool.id)"
                @toggle="toolsStore.toggleTool"
              />
            </div>

            <div v-else class="empty-filter-state">
              <p class="empty-title">未找到匹配的插件工具</p>
              <p class="empty-hint">尝试切换分类标签或使用其他关键词检索</p>
              <button
                type="button"
                class="empty-reset-btn"
                @click="resetFilters"
              >
                清除筛选条件
              </button>
            </div>
          </div>

          <!-- 底部批量操作与完成按钮 -->
          <footer class="center-footer">
            <div class="footer-left">
              <button
                type="button"
                class="batch-link-btn is-accent"
                @click="handleEnableAll"
              >
                全部启用
              </button>
              <button
                type="button"
                class="batch-link-btn is-danger"
                @click="handleDisableAll"
              >
                清空禁用
              </button>
            </div>

            <div class="footer-right">
              <span class="sync-hint">配置已自动实时同步至当前对话</span>
              <button
                type="button"
                class="done-primary-btn"
                @click="handleClose"
              >
                完成配置
              </button>
            </div>
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  CloseCircleFilled,
  CloseOutlined,
  SearchOutlined,
} from '@ant-design/icons-vue'
import { message } from 'ant-design-vue'
import { getActivePinia } from 'pinia'
import type { ToolMetadata } from '@/interface/tools'
import { DEFAULT_TOOLS, useToolsStore } from '@/stores/tools'
import PluginToolCard from './Tools/PluginToolCard.vue'
import ToolScenarioStrip from './Tools/ToolScenarioStrip.vue'
import {
  getToolCategoryLabel,
  sortToolsForDisplay,
  TOOL_CATEGORY_FILTER_ORDER,
  type ToolCategoryFilter,
  type ToolScenarioPreset,
} from './Tools/toolCatalogConfig'

defineOptions({
  name: 'PluginCenterModal',
})

const toolsStore = getActivePinia()
  ? useToolsStore()
  : ({
      availableTools: DEFAULT_TOOLS,
      enabledTools: ['web_search_v2'],
      isPluginCenterOpen: false,
      isToolEnabled: (id: string) => id === 'web_search_v2',
      toggleTool: () => {},
      toggleToolSuite: () => true,
      resetToDefaultTools: () => {},
      enableAllTools: () => {},
      disableAllTools: () => {},
      openPluginCenter: () => {},
      closePluginCenter: () => {},
    } as any)

const activeCategory = ref<ToolCategoryFilter>('all')
const searchQuery = ref('')

const orderedTools = computed<ToolMetadata[]>(() =>
  sortToolsForDisplay(toolsStore.availableTools || []),
)

const categoryTabs = computed(() => {
  const allTools = orderedTools.value
  return TOOL_CATEGORY_FILTER_ORDER.map((key) => ({
    key,
    label: getToolCategoryLabel(key),
    count:
      key === 'all'
        ? allTools.length
        : allTools.filter((item) => item.category === key).length,
  }))
})

const filteredTools = computed<ToolMetadata[]>(() => {
  const keyword = searchQuery.value.trim().toLowerCase()
  return orderedTools.value.filter((tool) => {
    if (activeCategory.value !== 'all' && tool.category !== activeCategory.value) {
      return false
    }
    if (!keyword) return true
    const catLabel = getToolCategoryLabel(tool.category).toLowerCase()
    return (
      tool.title.toLowerCase().includes(keyword) ||
      tool.description.toLowerCase().includes(keyword) ||
      tool.id.toLowerCase().includes(keyword) ||
      catLabel.includes(keyword)
    )
  })
})

const resetFilters = () => {
  activeCategory.value = 'all'
  searchQuery.value = ''
}

const handleToggleSuite = (toolIds: readonly string[], preset: ToolScenarioPreset) => {
  const enabled = toolsStore.toggleToolSuite(toolIds)
  message.success(
    enabled
      ? `已一键装配「${preset.modalLabel}」`
      : `已取消「${preset.modalLabel}」装配`,
  )
}

const handleResetDefaults = () => {
  toolsStore.resetToDefaultTools()
  message.success('已恢复默认推荐插件组合')
}

const handleEnableAll = () => {
  toolsStore.enableAllTools()
}

const handleDisableAll = () => {
  toolsStore.disableAllTools()
}

const handleClose = () => {
  toolsStore.closePluginCenter()
}

const handleKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape' && toolsStore.isPluginCenterOpen) {
    handleClose()
  }
}

watch(
  () => toolsStore.isPluginCenterOpen,
  (opened) => {
    if (opened) {
      resetFilters()
      window.addEventListener('keydown', handleKeydown)
    } else {
      window.removeEventListener('keydown', handleKeydown)
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown)
})
</script>

<style scoped lang="scss">
.plugin-center-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(15, 23, 42, 0.38);
  backdrop-filter: blur(4px);
}

.plugin-center-dialog {
  width: min(820px, calc(100vw - 32px));
  max-height: min(890px, calc(100vh - 36px));
  display: flex;
  flex-direction: column;
  background: var(--erj-surface, #ffffff);
  border: 1px solid var(--erj-border, #e2e8f0);
  border-radius: 16px;
  box-shadow: 0 24px 64px -18px rgba(15, 23, 42, 0.22);
  overflow: hidden;
  color: var(--erj-ink-primary, #0f172a);
}

.center-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 22px 13px;
  border-bottom: 1px solid var(--erj-border, #e2e8f0);
  flex-shrink: 0;
}

.header-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.center-title {
  margin: 0;
  font-size: 17px;
  font-weight: 700;
  color: var(--erj-ink-primary, #0f172a);
  letter-spacing: -0.015em;
}

.center-subtitle {
  margin: 0;
  font-size: 12px;
  color: var(--erj-ink-muted, #64748b);
  line-height: 1.45;
}

.header-right {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.enabled-stat-pill {
  font-family: var(--erj-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-variant-numeric: tabular-nums;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--erj-accent, #2563eb);
  background: var(--erj-accent-soft, #eff6ff);
  border: 1px solid #bfdbfe;
  padding: 3px 10px;
  border-radius: 999px;
  white-space: nowrap;
}

.close-icon-btn {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--erj-ink-muted, #64748b);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;

  &:hover {
    background: var(--erj-surface-subtle, #f1f5f9);
    color: var(--erj-ink-primary, #0f172a);
  }
}

.center-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 22px 10px;
  flex-shrink: 0;
  flex-wrap: wrap;
}

.category-segmented {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 9px;
  background: var(--erj-surface-subtle, #f1f5f9);
  border: 1px solid #e2e8f0;
  max-width: 100%;
  overflow-x: auto;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
}

.segment-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 26px;
  padding: 0 9px;
  border-radius: 7px;
  border: none;
  background: transparent;
  color: var(--erj-ink-muted, #64748b);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;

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

.segment-count {
  font-size: 11px;
  opacity: 0.78;
}

.search-box {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: 218px;
  height: 32px;
  border-radius: 8px;
  background: var(--erj-canvas, #f8fafc);
  border: 1px solid var(--erj-border, #e2e8f0);
  padding: 0 9px;
  gap: 6px;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;

  &:focus-within {
    border-color: var(--erj-accent, #2563eb);
    background: #ffffff;
    box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.1);
  }
}

.search-icon {
  font-size: 12.5px;
  color: #94a3b8;
  flex-shrink: 0;
}

.search-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  outline: none;
  font-size: 12px;
  color: var(--erj-ink-primary, #0f172a);

  &::placeholder {
    color: #94a3b8;
  }
}

.search-clear-btn {
  border: none;
  background: transparent;
  padding: 0;
  color: #94a3b8;
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  cursor: pointer;

  &:hover {
    color: #475569;
  }
}

.center-scenario-wrap {
  padding: 0 22px 11px;
  flex-shrink: 0;
}

.center-grid-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 0 22px 14px;
  scrollbar-width: thin;
  scrollbar-color: #cbd5e1 transparent;
}

.plugins-bento-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px;
}

.empty-filter-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 44px 16px;
  border-radius: 12px;
  border: 1px dashed #cbd5e1;
  background: #f8fafc;
  text-align: center;
}

.empty-title {
  margin: 0 0 4px;
  font-size: 13.5px;
  font-weight: 600;
  color: #334155;
}

.empty-hint {
  margin: 0 0 12px;
  font-size: 12px;
  color: #64748b;
}

.empty-reset-btn {
  height: 30px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  color: #1e293b;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;

  &:hover {
    border-color: var(--erj-accent, #2563eb);
    color: var(--erj-accent, #2563eb);
  }
}

.center-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 22px;
  border-top: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  flex-shrink: 0;
}

.footer-left,
.footer-right {
  display: inline-flex;
  align-items: center;
  gap: 12px;
}

.batch-link-btn {
  border: none;
  background: transparent;
  padding: 3px 6px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;

  &.is-accent {
    color: var(--erj-accent, #2563eb);

    &:hover {
      background: var(--erj-accent-soft, #eff6ff);
    }
  }

  &.is-danger {
    color: #dc2626;

    &:hover {
      background: #fef2f2;
    }
  }
}

.sync-hint {
  font-size: 11.5px;
  color: #94a3b8;
}

.done-primary-btn {
  height: 32px;
  padding: 0 16px;
  border-radius: 8px;
  border: 1px solid var(--erj-accent, #2563eb);
  background: var(--erj-accent, #2563eb);
  color: #ffffff;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.14s ease;

  &:hover {
    background: #1d4ed8;
  }
}

.plugin-modal-fade-enter-active,
.plugin-modal-fade-leave-active {
  transition: opacity 0.16s ease;
}

.plugin-modal-fade-enter-from,
.plugin-modal-fade-leave-to {
  opacity: 0;
}

@media (max-width: 720px) {
  .plugins-bento-grid {
    grid-template-columns: 1fr;
  }

  .search-box {
    width: 100%;
  }

  .sync-hint {
    display: none;
  }
}
</style>
