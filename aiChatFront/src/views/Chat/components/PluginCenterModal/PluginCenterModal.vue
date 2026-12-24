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
import {
  CloseCircleFilled,
  CloseOutlined,
  SearchOutlined,
} from '@ant-design/icons-vue'
import PluginToolCard from '../Tools/PluginToolCard.vue'
import ToolScenarioStrip from '../Tools/ToolScenarioStrip.vue'
import { usePluginCenterModal } from './PluginCenterModal'

defineOptions({
  name: 'PluginCenterModal',
})

const {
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
} = usePluginCenterModal()
</script>

<style scoped lang="scss" src="./PluginCenterModal.scss"></style>
