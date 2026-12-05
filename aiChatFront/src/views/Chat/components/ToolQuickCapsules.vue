<template>
  <div class="tool-quick-capsules">
    <a-popover
      v-model:open="isOpen"
      trigger="click"
      placement="topLeft"
      overlay-class-name="tool-quick-popover"
      :overlay-inner-style="{
        padding: '0',
        width: '368px',
        borderRadius: '16px',
        overflow: 'hidden',
        border: '1px solid #e2e8f0',
        boxShadow: '0 20px 44px -14px rgba(15, 23, 42, 0.14)',
      }"
    >
      <template #content>
        <div class="tool-popover-shell">
          <!-- 顶部标题与遥测计数 -->
          <div class="popover-header">
            <div class="header-left">
              <span class="header-title">工具与能力</span>
              <span class="active-counter">
                {{ activeCount }} / {{ toolsStore.availableTools.length }} 已启用
              </span>
            </div>
            <div class="header-actions">
              <button
                type="button"
                class="header-ghost-btn"
                :disabled="disabled"
                title="恢复默认推荐工具组合"
                @click="handleResetDefaults"
              >
                重置
              </button>
              <button
                type="button"
                class="header-ghost-btn is-accent"
                :disabled="disabled"
                @click="handleOpenCenter"
              >
                <span>全部管理</span>
                <ArrowRightOutlined class="arrow-icon" />
              </button>
            </div>
          </div>

          <!-- 快捷场景一键组合条 -->
          <div class="popover-scenario-wrap">
            <ToolScenarioStrip
              :enabled-tool-ids="toolsStore.enabledTools"
              compact
              :disabled="disabled"
              @toggle-suite="handleToggleSuite"
            />
          </div>

          <!-- 分层无框通栏工具列表（一屏零滚动条展示全部 9 款真实插件） -->
          <div class="popover-groups-body">
            <div
              v-for="group in groupedRows"
              :key="group.key"
              class="tool-group-section"
            >
              <div class="group-heading">{{ group.label }}</div>
              <div class="group-rows">
                <div
                  v-for="tool in group.tools"
                  :key="tool.id"
                  :data-quick-tool="tool.id"
                  :class="['tool-row', { 'is-active': toolsStore.isToolEnabled(tool.id), disabled }]"
                  role="button"
                  tabindex="0"
                  @click="handleRowClick(tool.id)"
                  @keydown.enter.prevent="handleRowClick(tool.id)"
                >
                  <div class="row-icon-box">
                    <component :is="getToolIconComponent(tool.icon)" class="row-icon" />
                  </div>
                  <div class="row-copy">
                    <div class="row-title-line">
                      <span class="row-name">{{ tool.title }}</span>
                      <span
                        v-if="getToolDisplayProfile(tool).shortCostTag"
                        class="row-cost-tag"
                      >
                        {{ getToolDisplayProfile(tool).shortCostTag }}
                      </span>
                    </div>
                    <span class="row-desc">{{ getToolDisplayProfile(tool).shortDesc }}</span>
                  </div>
                  <div class="row-switch" @click.stop>
                    <a-switch
                      :checked="toolsStore.isToolEnabled(tool.id)"
                      size="small"
                      :disabled="disabled"
                      :aria-label="`切换 ${tool.title}`"
                      @change="() => handleRowClick(tool.id)"
                    />
                  </div>
                </div>
              </div>
            </div>

            <!-- 底部实用与系统：3 枚紧凑交互胶囊（免除纵向滚动条） -->
            <div v-if="utilityTools.length > 0" class="tool-group-section is-utility">
              <div class="group-heading">实用与系统</div>
              <div class="utility-pills-grid">
                <button
                  v-for="tool in utilityTools"
                  :key="tool.id"
                  type="button"
                  :data-quick-tool="tool.id"
                  :class="[
                    'utility-pill',
                    { 'is-active': toolsStore.isToolEnabled(tool.id) },
                  ]"
                  :disabled="disabled"
                  :title="tool.description"
                  @click="handleRowClick(tool.id)"
                >
                  <component :is="getToolIconComponent(tool.icon)" class="utility-icon" />
                  <span class="utility-name">{{ tool.title }}</span>
                  <i class="utility-dot" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          <!-- 底部直达插件工具中心 -->
          <div class="popover-footer">
            <button
              type="button"
              class="center-entry-btn"
              :disabled="disabled"
              @click="handleOpenCenter"
            >
              <span class="center-entry-left">
                <SettingOutlined class="entry-gear-icon" />
                <span>打开插件工具中心（查看详情与分类筛选）</span>
              </span>
              <RightOutlined class="entry-chevron" />
            </button>
          </div>
        </div>
      </template>

      <!-- 命令栏常驻触发胶囊 -->
      <a-tooltip :title="triggerTooltip" placement="top" :open="isOpen ? false : undefined">
        <button
          type="button"
          :class="[
            'tool-capsule-trigger',
            { active: activeCount > 0, open: isOpen, disabled },
          ]"
          :disabled="disabled"
          aria-label="扩展工具"
        >
          <ControlOutlined class="trigger-icon" />
          <span class="trigger-label">工具</span>
          <span v-if="activeCount > 0" class="active-count-inline">· {{ activeCount }}</span>
          <DownOutlined :class="['arrow-down', { rotated: isOpen }]" />
        </button>
      </a-tooltip>
    </a-popover>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  ArrowRightOutlined,
  ControlOutlined,
  DownOutlined,
  RightOutlined,
  SettingOutlined,
} from '@ant-design/icons-vue'
import { message } from 'ant-design-vue'
import { getActivePinia } from 'pinia'
import type { ToolMetadata } from '@/interface/tools'
import { DEFAULT_TOOLS, useToolsStore } from '@/stores/tools'
import ToolScenarioStrip from './Tools/ToolScenarioStrip.vue'
import {
  getToolDisplayProfile,
  getToolIconComponent,
  TOOL_POPOVER_ROW_GROUPS,
  TOOL_POPOVER_UTILITY_IDS,
  type ToolScenarioPreset,
} from './Tools/toolCatalogConfig'

defineOptions({
  name: 'ToolQuickCapsules',
})

const props = defineProps<{
  disabled?: boolean
}>()

const isOpen = ref(false)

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
      openPluginCenter: () => {},
      closePluginCenter: () => {},
    } as any)

const activeCount = computed(() => toolsStore.enabledTools?.length ?? 0)

const toolsById = computed(() => {
  const map = new Map<string, ToolMetadata>()
  for (const item of toolsStore.availableTools || []) {
    map.set(item.id, item)
  }
  return map
})

const groupedRows = computed(() => {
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
</script>

<style scoped lang="scss">
.tool-quick-capsules {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
}

.tool-capsule-trigger {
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

    .trigger-icon {
      color: var(--erj-accent, #2563eb);
    }
  }

  &.open {
    border-color: var(--erj-accent, #2563eb);
    box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.12);
  }

  &.disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .trigger-icon {
    font-size: 13px;
    color: var(--erj-ink-muted, #64748b);
  }

  .trigger-label {
    line-height: 1;
  }

  .active-count-inline {
    font-family: var(--erj-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
    font-variant-numeric: tabular-nums;
    font-size: 11.5px;
    font-weight: 600;
    line-height: 1;
  }

  .arrow-down {
    font-size: 9.5px;
    color: currentColor;
    opacity: 0.65;
    transition: transform 0.18s ease;

    &.rotated {
      transform: rotate(180deg);
    }
  }
}

.tool-popover-shell {
  width: 368px;
  background: var(--erj-surface, #ffffff);
  display: flex;
  flex-direction: column;
}

.popover-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px 9px;
}

.header-left {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.header-title {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--erj-ink-primary, #0f172a);
}

.active-counter {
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

.header-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.header-ghost-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  border: none;
  background: transparent;
  padding: 2px 5px;
  border-radius: 6px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--erj-ink-muted, #64748b);
  cursor: pointer;
  transition: color 0.14s ease, background-color 0.14s ease;

  &:hover:not(:disabled) {
    color: var(--erj-ink-primary, #0f172a);
    background: var(--erj-surface-subtle, #f1f5f9);
  }

  &.is-accent {
    color: var(--erj-accent, #2563eb);
    font-weight: 600;

    &:hover:not(:disabled) {
      background: var(--erj-accent-soft, #eff6ff);
    }
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.arrow-icon {
  font-size: 10px;
}

.popover-scenario-wrap {
  padding: 0 12px 8px;
}

.popover-groups-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 2px 8px 10px;
  max-height: calc(100vh - 220px);
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: #e2e8f0 transparent;
}

.tool-group-section {
  display: flex;
  flex-direction: column;
  gap: 2px;

  &.is-utility {
    padding: 4px 6px 0;
    gap: 6px;
  }
}

.group-heading {
  font-size: 10.5px;
  font-weight: 600;
  color: #94a3b8;
  letter-spacing: 0.03em;
  padding: 2px 6px;
}

.tool-group-section.is-utility .group-heading {
  padding: 0;
}

.group-rows {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.tool-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 8px;
  border-radius: 9px;
  cursor: pointer;
  user-select: none;
  transition: background-color 0.14s ease;

  &:hover:not(.disabled) {
    background: #f8fafc;
  }

  &.is-active {
    background: #f8fbff;

    &:hover:not(.disabled) {
      background: #eff6ff;
    }

    .row-icon-box {
      background: #eff6ff;
      color: var(--erj-accent, #2563eb);
    }
  }

  &.disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
}

.row-icon-box {
  width: 28px;
  height: 28px;
  border-radius: 7px;
  background: var(--erj-surface-subtle, #f1f5f9);
  color: #64748b;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.row-icon {
  font-size: 13.5px;
}

.row-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.row-title-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.row-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
  line-height: 1.3;
}

.row-cost-tag {
  font-family: var(--erj-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 10px;
  font-weight: 600;
  color: #475569;
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
  padding: 0 5px;
  border-radius: 4px;
  line-height: 15px;
  white-space: nowrap;
}

.row-desc {
  font-size: 11px;
  color: var(--erj-ink-muted, #64748b);
  line-height: 1.35;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.row-switch {
  flex-shrink: 0;
}

.utility-pills-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.utility-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 30px;
  padding: 0 8px;
  border-radius: 8px;
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  color: var(--erj-ink-secondary, #1e293b);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease;

  &:hover:not(:disabled) {
    border-color: #cbd5e1;
    background: #f8fafc;
  }

  &.is-active {
    border-color: #93c5fd;
    background: var(--erj-accent-soft, #eff6ff);
    color: #1d4ed8;
    font-weight: 600;

    .utility-icon {
      color: var(--erj-accent, #2563eb);
    }

    .utility-dot {
      background: var(--erj-accent, #2563eb);
    }
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.utility-icon {
  font-size: 12px;
  color: #64748b;
  flex-shrink: 0;
}

.utility-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.utility-dot {
  width: 5px;
  height: 5px;
  border-radius: 999px;
  background: #cbd5e1;
  flex-shrink: 0;
}

.popover-footer {
  border-top: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-canvas, #f8fafc);
}

.center-entry-btn {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 14px;
  border: none;
  background: transparent;
  color: #334155;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;

  &:hover:not(:disabled) {
    background: #eff6ff;
    color: var(--erj-accent, #2563eb);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.center-entry-left {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.entry-gear-icon {
  font-size: 13px;
  color: #64748b;
}

.center-entry-btn:hover:not(:disabled) .entry-gear-icon {
  color: var(--erj-accent, #2563eb);
}

.entry-chevron {
  font-size: 10.5px;
  color: #94a3b8;
  flex-shrink: 0;
}
</style>
