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
import {
  ArrowRightOutlined,
  ControlOutlined,
  DownOutlined,
  RightOutlined,
  SettingOutlined,
} from '@ant-design/icons-vue'
import ToolScenarioStrip from '../Tools/ToolScenarioStrip.vue'
import { useToolQuickCapsules, type ToolQuickCapsulesProps } from './ToolQuickCapsules'

defineOptions({
  name: 'ToolQuickCapsules',
})

const props = defineProps<ToolQuickCapsulesProps>()

const {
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
} = useToolQuickCapsules(props)
</script>

<style scoped lang="scss" src="./ToolQuickCapsules.scss"></style>
