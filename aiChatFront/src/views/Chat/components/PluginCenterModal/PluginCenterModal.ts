import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { getActivePinia } from 'pinia'
import type { ToolMetadata } from '@/interface/tools'
import { DEFAULT_TOOLS, useToolsStore } from '@/stores/tools'
import {
  getToolCategoryLabel,
  sortToolsForDisplay,
  TOOL_CATEGORY_FILTER_ORDER,
  type ToolCategoryFilter,
  type ToolScenarioPreset,
} from '../Tools/toolCatalogConfig'

/** 插件工具中心依赖的 Store 最小接口（兼容无 Pinia 单测环境） */
type PluginCenterToolsStore = Pick<
  ReturnType<typeof useToolsStore>,
  | 'availableTools'
  | 'enabledTools'
  | 'isPluginCenterOpen'
  | 'isToolEnabled'
  | 'toggleTool'
  | 'toggleToolSuite'
  | 'resetToDefaultTools'
  | 'enableAllTools'
  | 'disableAllTools'
  | 'openPluginCenter'
  | 'closePluginCenter'
>

const createFallbackToolsStore = (): PluginCenterToolsStore => ({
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
})

/** 插件工具中心弹窗筛选、批量开关与键盘关闭逻辑 */
export function usePluginCenterModal() {
  const toolsStore: PluginCenterToolsStore = getActivePinia()
    ? useToolsStore()
    : createFallbackToolsStore()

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

  return {
    toolsStore,
    activeCategory,
    searchQuery,
    categoryTabs,
    filteredTools,
    resetFilters,
    handleToggleSuite,
    handleResetDefaults,
    handleEnableAll,
    handleDisableAll,
    handleClose,
  }
}
