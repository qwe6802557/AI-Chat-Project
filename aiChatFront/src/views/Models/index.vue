<template>
  <div class="model-plaza-page">
    <div class="plaza-container">
      <!-- 单行清爽页头，对齐 #05 2K 母版 -->
      <header class="plaza-hero-header">
        <div class="hero-left">
          <h1 class="hero-title">模型广场</h1>
          <span class="hero-inline-meta">
            已上线 {{ models.length }} 个模型 · 全模态已启用 {{ enabledTotalCount }} 个（对话 {{ enabledChatModels.length }} 个）
          </span>
        </div>

        <div class="hero-controls">
          <div class="scope-segmented" role="tablist" aria-label="模型广场范围切换">
            <button
              type="button"
              role="tab"
              :aria-selected="scope === 'all'"
              :class="['scope-tab', { active: scope === 'all' }]"
              @click="switchScope('all')"
            >
              <span>全部广场模型</span>
              <span class="scope-count">{{ models.length }}</span>
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="scope === 'enabled'"
              :class="['scope-tab', { active: scope === 'enabled' }]"
              @click="switchScope('enabled')"
            >
              <span>我的已启用</span>
              <span class="scope-count">{{ enabledTotalCount }}</span>
            </button>
          </div>

          <button
            v-if="isAdmin"
            type="button"
            class="admin-manage-btn"
            @click="openAdminModelManage"
          >
            <SlidersHorizontal :size="14" :stroke-width="1.65" />
            <span>广场上架管理</span>
          </button>
        </div>
      </header>

      <!-- 2. 策展推荐焦点区（仅总览态无筛选时展示） -->
      <ModelSpotlightStrip
        v-if="scope === 'all' && !hasActiveFilters && models.length > 0"
        :models="models"
        :enabled-chat-models="enabledChatModels"
        @use="handleUseModel"
        @inspect="openDetailDrawer"
        @filter-free="handleFilterFree"
        @manage-enabled="handleManageEnabledOrder"
      />

      <!-- 3. 主工作区：左侧 232px 筛选栏 + 右侧列表/网格 -->
      <div class="plaza-workspace">
        <ModelFilterRail
          v-model:enabled-filter="enabledFilter"
          v-model:category="categoryFilter"
          v-model:capabilities="capabilityFilters"
          v-model:vendors="vendorFilters"
          :scope="scope"
          :total-count="models.length"
          :enabled-total-count="enabledTotalCount"
          :disabled-total-count="disabledTotalCount"
          :category-counts="categoryCounts"
          :vendor-counts="vendorCounts"
          :has-active-filters="hasActiveFilters"
          :saving="modelPreferencesStore.saving"
          @reset-filters="resetFilters"
          @reset-default-preferences="handleResetDefaultPreferences"
        />

        <section class="plaza-catalog-main">
          <!-- 搜索与高频快捷筛选胶囊行 -->
          <div class="catalog-toolbar">
            <div class="toolbar-search">
              <Search class="search-icon" :size="14" :stroke-width="1.65" />
              <input
                v-model="keyword"
                type="text"
                class="search-input"
                placeholder="搜索模型名称、厂商或能力标签..."
                aria-label="搜索模型广场"
              />
              <button
                v-if="keyword"
                type="button"
                class="search-clear"
                aria-label="清空搜索"
                @click="keyword = ''"
              >
                <X :size="13" :stroke-width="1.8" />
              </button>
            </div>

            <div class="toolbar-quick-pills" role="group" aria-label="快捷能力筛选">
              <button
                v-for="pill in QUICK_FILTER_PILLS"
                :key="pill.key"
                type="button"
                :class="['quick-filter-pill', { active: capabilityFilters.includes(pill.key) }]"
                @click="toggleQuickCapability(pill.key)"
              >
                {{ pill.label }}
              </button>
            </div>

            <div class="toolbar-right">
              <div class="sort-select-wrap">
                <select v-model="sortBy" class="sort-select" aria-label="排序方式">
                  <option value="personal_first">按推荐排序</option>
                  <option value="credit_asc">积分从低到高</option>
                  <option value="context_desc">上下文从长到短</option>
                </select>
                <ChevronDown class="sort-chevron" :size="13" :stroke-width="1.8" aria-hidden="true" />
              </div>

              <div class="view-mode-switch" role="group" aria-label="展示视图切换">
                <button
                  type="button"
                  :class="['view-btn', { active: viewMode === 'grid' }]"
                  title="画廊卡片视图"
                  @click="viewMode = 'grid'"
                >
                  <LayoutGrid :size="15" :stroke-width="1.65" />
                </button>
                <button
                  type="button"
                  :class="['view-btn', { active: viewMode === 'table' }]"
                  title="工程表格与排序视图"
                  @click="viewMode = 'table'"
                >
                  <List :size="15" :stroke-width="1.65" />
                </button>
              </div>
            </div>
          </div>

          <!-- 加载骨架 -->
          <div v-if="loading && models.length === 0" class="plaza-loading-grid">
            <div v-for="idx in 6" :key="idx" class="skeleton-card">
              <div class="sk-line sk-title" />
              <div class="sk-line sk-sub" />
              <div class="sk-line sk-body" />
              <div class="sk-line sk-footer" />
            </div>
          </div>

          <!-- 空态 -->
          <div v-else-if="filteredModels.length === 0" class="plaza-empty-state">
            <h3 class="empty-title">
              {{ scope === 'enabled' ? '当前筛选下没有已启用的模型' : '未找到匹配的模型' }}
            </h3>
            <p class="empty-desc">
              {{
                scope === 'enabled'
                  ? '你可以切换回“全部广场模型”开启任意模型，或一键恢复默认 7 款对话主力。'
                  : '尝试放宽能力标签或清空搜索关键词。'
              }}
            </p>
            <div class="empty-actions">
              <button
                v-if="hasActiveFilters"
                type="button"
                class="empty-btn-secondary"
                @click="resetFilters"
              >
                重置全部筛选
              </button>
              <button
                v-if="scope === 'enabled'"
                type="button"
                class="empty-btn-primary"
                @click="switchScope('all')"
              >
                浏览全部广场模型
              </button>
            </div>
          </div>

          <!-- 工程表格 / 我的已启用顺序视图 -->
          <ModelSpecTable
            v-else-if="viewMode === 'table'"
            :models="filteredModels"
            :order-mode="scope === 'enabled'"
            :enabled-chat-count="enabledChatModels.length"
            :compared-ids="compareModelIds"
            :toggling-model-id="togglingModelId"
            :saving="modelPreferencesStore.saving"
            :is-model-enabled="modelPreferencesStore.isModelEnabled"
            :get-order-index="modelPreferencesStore.getChatModelOrderIndex"
            @toggle="handleToggleModel"
            @use="handleUseModel"
            @inspect="openDetailDrawer"
            @toggle-compare="handleToggleCompare"
            @move-order="handleMoveChatOrder"
            @reset-default="handleResetDefaultPreferences"
          />

          <!-- 画廊卡片网格视图 -->
          <div v-else class="plaza-card-grid">
            <ModelGalleryCard
              v-for="model in filteredModels"
              :key="model.modelId"
              :model="model"
              :enabled="modelPreferencesStore.isModelEnabled(model)"
              :order-index="(model.category || 'chat') === 'chat' ? modelPreferencesStore.getChatModelOrderIndex(model.modelId) : -1"
              :compared="compareModelIds.includes(model.modelId)"
              :compare-full="compareModelIds.length >= 3"
              :toggling="togglingModelId === model.modelId"
              @toggle="handleToggleModel"
              @use="handleUseModel"
              @inspect="openDetailDrawer"
              @toggle-compare="handleToggleCompare"
            />
          </div>
        </section>
      </div>

      <!-- 合规页脚 -->
      <footer class="plaza-footer">
        <span>ERJ Chat · 开放免费的多模态 AI 模型协同工作台</span>
        <span class="footer-sep">·</span>
        <span>蜀ICP备2026054363号-1</span>
      </footer>
    </div>

    <!-- 底部悬浮对比条 -->
    <ModelCompareDock
      :models="comparedModels"
      @remove="removeCompareModel"
      @clear="compareModelIds = []"
      @open-compare="compareDrawerOpen = true"
    />

    <!-- 模型详情与接入抽屉 -->
    <ModelDetailDrawer
      :open="Boolean(activeDetailModel)"
      :model="activeDetailModel"
      :enabled="activeDetailModel ? modelPreferencesStore.isModelEnabled(activeDetailModel) : false"
      :order-index="
        activeDetailModel && (activeDetailModel.category || 'chat') === 'chat'
          ? modelPreferencesStore.getChatModelOrderIndex(activeDetailModel.modelId)
          : -1
      "
      :compared="activeDetailModel ? compareModelIds.includes(activeDetailModel.modelId) : false"
      :compare-full="compareModelIds.length >= 3"
      :toggling="Boolean(activeDetailModel && togglingModelId === activeDetailModel.modelId)"
      @close="activeDetailModel = null"
      @toggle="handleToggleModel"
      @use="handleUseModel"
      @toggle-compare="handleToggleCompare"
    />

    <!-- 多模型横向对比抽屉 -->
    <ModelCompareDrawer
      :open="compareDrawerOpen"
      :models="comparedModels"
      :is-model-enabled="modelPreferencesStore.isModelEnabled"
      @close="compareDrawerOpen = false"
      @remove="removeCompareModel"
      @toggle="handleToggleModel"
      @use="handleUseModel"
    />
  </div>
</template>

<script setup lang="ts">
import { ChevronDown, LayoutGrid, List, Search, SlidersHorizontal, X } from 'lucide-vue-next'
import ModelSpotlightStrip from './components/ModelSpotlightStrip.vue'
import ModelFilterRail from './components/ModelFilterRail.vue'
import ModelGalleryCard from './components/ModelGalleryCard.vue'
import ModelSpecTable from './components/ModelSpecTable.vue'
import ModelDetailDrawer from './components/ModelDetailDrawer.vue'
import ModelCompareDock from './components/ModelCompareDock.vue'
import ModelCompareDrawer from './components/ModelCompareDrawer.vue'
import { PLAZA_QUICK_FILTER_PILLS as QUICK_FILTER_PILLS } from './Models.types'
import { useModelPlazaPage } from './Models'

defineOptions({
  name: 'ModelPlazaPage',
})

const {
  modelPreferencesStore,
  models,
  loading,
  togglingModelId,
  scope,
  enabledFilter,
  categoryFilter,
  capabilityFilters,
  vendorFilters,
  keyword,
  sortBy,
  viewMode,
  activeDetailModel,
  compareModelIds,
  compareDrawerOpen,
  isAdmin,
  enabledChatModels,
  enabledTotalCount,
  disabledTotalCount,
  categoryCounts,
  vendorCounts,
  hasActiveFilters,
  filteredModels,
  comparedModels,
  toggleQuickCapability,
  switchScope,
  handleFilterFree,
  handleManageEnabledOrder,
  resetFilters,
  openDetailDrawer,
  openAdminModelManage,
  handleToggleModel,
  handleUseModel,
  handleMoveChatOrder,
  handleResetDefaultPreferences,
  handleToggleCompare,
  removeCompareModel,
} = useModelPlazaPage()
</script>

<style scoped lang="scss" src="./Models.scss"></style>
