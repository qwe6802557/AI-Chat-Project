import { computed, ref } from 'vue'
import { message } from 'ant-design-vue'
import { getActivePinia } from 'pinia'
import type { ToolMetadata } from '@/interface/tools'
import { DEFAULT_TOOLS, useToolsStore } from '@/stores/tools'
import {
  getToolDisplayProfile,
  getToolIconComponent,
  TOOL_POPOVER_ROW_GROUPS,
  TOOL_POPOVER_UTILITY_IDS,
  type ToolScenarioPreset,
} from '../Tools/toolCatalogConfig'

/** 快捷工具胶囊 Props */
export interface ToolQuickCapsulesProps {
  disabled?: boolean
}

/** 弹层工具分组视图项 */
export interface ToolQuickGroupRow {
  key: string
  label: string
  tools: ToolMetadata[]
}

/** 快捷工具胶囊依赖的 Store 最小接口（兼容无 Pinia 单测环境） */
type ToolQuickCapsulesStore = Pick<
  ReturnType<typeof useToolsStore>,
  | 'availableTools'
  | 'enabledTools'
  | 'isPluginCenterOpen'
  | 'isToolEnabled'
  | 'toggleTool'
  | 'toggleToolSuite'
  | 'resetToDefaultTools'
  | 'openPluginCenter'
  | 'closePluginCenter'
>

const createFallbackToolsStore = (): ToolQuickCapsulesStore => ({
  availableTools: DEFAULT_TOOLS,
  enabledTools: ['web_search_v2'],
  isPluginCenterOpen: false,
  isToolEnabled: (id: string) => id === 'web_search_v2',
  toggleTool: () => {},
  toggleToolSuite: () => true,
  resetToDefaultTools: () => {},
  openPluginCenter: () => {},
  closePluginCenter: () => {},
})

/** 快捷工具胶囊与弹层交互逻辑 */
export function useToolQuickCapsules(props: ToolQuickCapsulesProps) {
  const isOpen = ref(false)
  const toolsStore: ToolQuickCapsulesStore = getActivePinia()
    ? useToolsStore()
    : createFallbackToolsStore()

  const activeCount = computed(() => toolsStore.enabledTools?.length ?? 0)

  const toolsById = computed(() => {
    const map = new Map<string, ToolMetadata>()
    for (const item of toolsStore.availableTools || []) {
      map.set(item.id, item)
    }
    return map
  })

  const groupedRows = computed<ToolQuickGroupRow[]>(() => {
    const listedIds = new Set<string>()
    const groups = TOOL_POPOVER_ROW_GROUPS.map((group) => {
      const tools = group.toolIds
        .map((id) => {
          listedIds.add(id)
          return toolsById.value.get(id)
        })
        .filter((t): t is ToolMetadata => Boolean(t))
      return {
        key: group.key,
        label: group.label,
        tools,
      }
    })

    // 将未来后端动态扩展的未登记插件平滑追加到第一组尾部，防止漏显
    const utilitySet = new Set<string>(TOOL_POPOVER_UTILITY_IDS)
    const extraTools = (toolsStore.availableTools || []).filter(
      (t: ToolMetadata) => !listedIds.has(t.id) && !utilitySet.has(t.id),
    )
    if (extraTools.length > 0 && groups[0]) {
      groups[0].tools.push(...extraTools)
    }

    return groups.filter((g) => g.tools.length > 0)
  })

  const utilityTools = computed(() =>
    TOOL_POPOVER_UTILITY_IDS.map((id) => toolsById.value.get(id)).filter(
      (t): t is ToolMetadata => Boolean(t),
    ),
  )

  const triggerTooltip = computed(() => {
    if (props.disabled) return '当前不可配置工具'
    if (activeCount.value > 0) {
      return `工具与能力（已挂载 ${activeCount.value} / ${toolsStore.availableTools.length} 款智能插件）`
    }
    return '点击挂载工具与能力（PPT 生成、代码解释器、深度联网等）'
  })

  const handleRowClick = (toolId: string) => {
    if (props.disabled) return
    toolsStore.toggleTool(toolId)
  }

  const handleToggleSuite = (toolIds: readonly string[], preset: ToolScenarioPreset) => {
    if (props.disabled) return
    const enabled = toolsStore.toggleToolSuite(toolIds)
    message.success(
      enabled
        ? `已一键挂载「${preset.compactLabel}」`
        : `已取消「${preset.compactLabel}」组合`,
    )
  }

  const handleResetDefaults = () => {
    if (props.disabled) return
    toolsStore.resetToDefaultTools()
    message.success('已恢复默认推荐工具组合')
  }

  const handleOpenCenter = () => {
    isOpen.value = false
    toolsStore.openPluginCenter()
  }

  return {
    isOpen,
    toolsStore,
    activeCount,
    groupedRows,
    utilityTools,
    triggerTooltip,
    getToolDisplayProfile,
    getToolIconComponent,
    handleRowClick,
    handleToggleSuite,
    handleResetDefaults,
    handleOpenCenter,
  }
}
