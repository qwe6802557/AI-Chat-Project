<template>
  <div class="model-plaza-page">
    <div class="plaza-container">
      <!-- 单行清爽页头，对齐 #05 2K 母版 -->
      <header class="plaza-hero-header">
        <div class="hero-left">
          <h1 class="hero-title">模型广场</h1>
          <span class="hero-inline-meta">
            已上线 {{ models.length }} 个模型 · 我的对话已启用 {{ enabledChatModels.length }} 个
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
              <select v-model="sortBy" class="sort-select" aria-label="排序方式">
                <option value="personal_first">按推荐排序</option>
                <option value="credit_asc">积分从低到高</option>
                <option value="context_desc">上下文从长到短</option>
              </select>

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
                  ? '你可以切换回“全部广场模型”开启任意模型，或一键恢复默认 6 款对话主力。'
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
import { computed, onActivated, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import { LayoutGrid, List, Search, SlidersHorizontal, X } from 'lucide-vue-next'
import { getActiveModels } from '@/api/model'
import type { BackendAiModel } from '@/interface/model'
import { useAuthStore, useModelPreferencesStore } from '@/stores'
import ModelSpotlightStrip from './components/ModelSpotlightStrip.vue'
import ModelFilterRail from './components/ModelFilterRail.vue'
import ModelGalleryCard from './components/ModelGalleryCard.vue'
import ModelSpecTable from './components/ModelSpecTable.vue'
import ModelDetailDrawer from './components/ModelDetailDrawer.vue'
import ModelCompareDock from './components/ModelCompareDock.vue'
import ModelCompareDrawer from './components/ModelCompareDrawer.vue'
import {
  computeVendorCounts,
  filterAndSortPlazaModels,
  resolveDisplayShortName,
  resolveModelRouteMeta,
  type PlazaCapabilityKey,
  type PlazaCategoryFilter,
  type PlazaEnabledFilter,
  type PlazaScope,
  type PlazaSortMode,
} from './utils/modelPlazaFilter'

defineOptions({
  name: 'ModelPlazaPage',
})

const router = useRouter()
const authStore = useAuthStore()
const modelPreferencesStore = useModelPreferencesStore()

const models = ref<BackendAiModel[]>([])
const loading = ref(false)
const togglingModelId = ref<string | null>(null)

const scope = ref<PlazaScope>('all')
const enabledFilter = ref<PlazaEnabledFilter>('all')
const categoryFilter = ref<PlazaCategoryFilter>('all')
const capabilityFilters = ref<PlazaCapabilityKey[]>([])
const vendorFilters = ref<string[]>([])
const keyword = ref('')
const sortBy = ref<PlazaSortMode>('personal_first')
const viewMode = ref<'grid' | 'table'>('grid')

const activeDetailModel = ref<BackendAiModel | null>(null)
const compareModelIds = ref<string[]>([])
const compareDrawerOpen = ref(false)

const QUICK_FILTER_PILLS: ReadonlyArray<{ key: PlazaCapabilityKey; label: string }> = [
  { key: 'free', label: '免费专区' },
  { key: 'reasoning', label: '推理增强' },
  { key: 'long_context', label: '长文本' },
  { key: 'vision', label: '多模态' },
  { key: 'coding', label: '代码专用' },
]

const toggleQuickCapability = (key: PlazaCapabilityKey) => {
  if (capabilityFilters.value.includes(key)) {
    capabilityFilters.value = capabilityFilters.value.filter((item) => item !== key)
  } else {
    capabilityFilters.value = [...capabilityFilters.value, key]
  }
}

const isAdmin = computed(
  () =>
    authStore.isAdmin ||
    authStore.userProfile?.role === 'admin' ||
    authStore.getUserAccount().role === 'admin',
)

/**
 * 加载广场上架模型与当前用户个性化偏好
 */
const loadPlazaData = async (forcePrefs = false) => {
  loading.value = true
  try {
    const [modelsRes] = await Promise.all([
      getActiveModels({ includeProvider: true }),
      modelPreferencesStore.loadPreferences(forcePrefs),
    ])
    if (modelsRes?.code === 0 && Array.isArray(modelsRes.data)) {
      models.value = modelsRes.data
      // 若超管下架了正在查看或对比的模型，自动清理无效引用
      const activeSet = new Set(modelsRes.data.map((m) => m.modelId))
      compareModelIds.value = compareModelIds.value.filter((id) => activeSet.has(id))
      if (activeDetailModel.value && !activeSet.has(activeDetailModel.value.modelId)) {
        activeDetailModel.value = null
      }
    }
  } catch {
    message.error('加载模型广场失败，请稍后重试')
  } finally {
    loading.value = false
  }
}

const enabledChatModels = computed(() => {
  const byId = new Map(
    models.value
      .filter((m) => (m.category || 'chat') === 'chat')
      .map((m) => [m.modelId, m]),
  )
  return modelPreferencesStore.enabledChatModelIds
    .map((id) => byId.get(id))
    .filter((m): m is BackendAiModel => Boolean(m))
})

const enabledTotalCount = computed(
  () => models.value.filter((m) => modelPreferencesStore.isModelEnabled(m)).length,
)
const disabledTotalCount = computed(() => Math.max(0, models.value.length - enabledTotalCount.value))

const categoryCounts = computed<Record<PlazaCategoryFilter, number>>(() => {
  const counts: Record<PlazaCategoryFilter, number> = {
    all: models.value.length,
    chat: 0,
    image: 0,
    video: 0,
    voice: 0,
  }
  for (const model of models.value) {
    const cat = (model.category || 'chat') as Exclude<PlazaCategoryFilter, 'all'>
    if (cat in counts) {
      counts[cat] += 1
    }
  }
  return counts
})

const vendorCounts = computed(() => computeVendorCounts(models.value))

const hasActiveFilters = computed(
  () =>
    enabledFilter.value !== 'all' ||
    categoryFilter.value !== 'all' ||
    capabilityFilters.value.length > 0 ||
    vendorFilters.value.length > 0 ||
    keyword.value.trim().length > 0,
)

const filteredModels = computed(() =>
  filterAndSortPlazaModels(
    models.value,
    {
      scope: scope.value,
      enabledFilter: enabledFilter.value,
      category: categoryFilter.value,
      capabilities: capabilityFilters.value,
      vendors: vendorFilters.value,
      keyword: keyword.value,
      sortBy: sortBy.value,
    },
    {
      isModelEnabled: modelPreferencesStore.isModelEnabled,
      getChatModelOrderIndex: modelPreferencesStore.getChatModelOrderIndex,
    },
  ),
)

const comparedModels = computed(() =>
  compareModelIds.value
    .map((id) => models.value.find((m) => m.modelId === id))
    .filter((m): m is BackendAiModel => Boolean(m)),
)

const switchScope = (nextScope: PlazaScope) => {
  scope.value = nextScope
  if (nextScope === 'enabled') {
    enabledFilter.value = 'all'
    viewMode.value = 'table'
  } else {
    viewMode.value = 'grid'
  }
}

const handleFilterFree = () => {
  scope.value = 'all'
  capabilityFilters.value = ['free']
}

const handleManageEnabledOrder = () => {
  scope.value = 'enabled'
  categoryFilter.value = 'chat'
  viewMode.value = 'table'
}

const resetFilters = () => {
  enabledFilter.value = 'all'
  categoryFilter.value = 'all'
  capabilityFilters.value = []
  vendorFilters.value = []
  keyword.value = ''
}

const openDetailDrawer = (model: BackendAiModel) => {
  activeDetailModel.value = model
}

const openAdminModelManage = () => {
  window.dispatchEvent(new CustomEvent('aichat:open-model-manage'))
}

const handleToggleModel = async (model: BackendAiModel, nextEnabled: boolean) => {
  togglingModelId.value = model.modelId
  const shortName = resolveDisplayShortName(model)
  try {
    const ok = await modelPreferencesStore.toggleModelEnabled(model, nextEnabled)
    if (ok) {
      message.success(
        nextEnabled
          ? `已将 ${shortName} 加入我的工作台`
          : `已从我的工作台停用 ${shortName}`,
      )
    } else {
      message.error('保存模型偏好失败，请稍后重试')
    }
  } finally {
    togglingModelId.value = null
  }
}

const handleUseModel = async (model: BackendAiModel) => {
  const wasEnabled = modelPreferencesStore.isModelEnabled(model)
  if (!wasEnabled) {
    togglingModelId.value = model.modelId
    try {
      const ok = await modelPreferencesStore.ensureModelEnabled(model)
      if (!ok) {
        message.error('自动开启模型失败，请稍后重试')
        return
      }
      message.success(`已自动开启 ${resolveDisplayShortName(model)} 并进入工作台`)
    } finally {
      togglingModelId.value = null
    }
  }

  const routeMeta = resolveModelRouteMeta(model, true)
  activeDetailModel.value = null
  compareDrawerOpen.value = false
  await router.push({
    path: routeMeta.path,
    query: { model: model.modelId },
  })
}

const handleMoveChatOrder = async (modelId: string, direction: 'top' | 'up' | 'down') => {
  const ok = await modelPreferencesStore.moveChatModel(modelId, direction)
  if (!ok) {
    message.error('调整模型顺序失败，请稍后重试')
  }
}

const handleResetDefaultPreferences = async () => {
  const ok = await modelPreferencesStore.resetToDefault()
  if (ok) {
    message.success('已恢复默认 6 款有序对话模型')
  } else {
    message.error('恢复默认偏好失败，请稍后重试')
  }
}

const handleToggleCompare = (model: BackendAiModel) => {
  if (compareModelIds.value.includes(model.modelId)) {
    compareModelIds.value = compareModelIds.value.filter((id) => id !== model.modelId)
    return
  }
  if (compareModelIds.value.length >= 3) {
    message.info('每次最多支持 3 款模型同时横向对比')
    return
  }
  compareModelIds.value = [...compareModelIds.value, model.modelId]
}

const removeCompareModel = (modelId: string) => {
  compareModelIds.value = compareModelIds.value.filter((id) => id !== modelId)
  if (compareModelIds.value.length < 2) {
    compareDrawerOpen.value = false
  }
}

const handleGlobalModelsUpdated = () => {
  void loadPlazaData(false)
}

let skipFirstActivated = true

onMounted(() => {
  void loadPlazaData(false)
  window.addEventListener('aichat:models-updated', handleGlobalModelsUpdated)
})

onActivated(() => {
  if (skipFirstActivated) {
    skipFirstActivated = false
    return
  }
  void loadPlazaData(false)
})

onUnmounted(() => {
  window.removeEventListener('aichat:models-updated', handleGlobalModelsUpdated)
})
</script>

<style scoped lang="scss">
.model-plaza-page {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  background:
    radial-gradient(64% 38% at 50% 0%, rgba(212, 227, 247, 0.72) 0%, rgba(245, 247, 251, 0) 70%),
    #f5f7fb;
  color: var(--erj-ink-primary);
  font-family: var(--erj-font-body);
}

.plaza-container {
  max-width: 1196px;
  margin: 0 auto;
  padding: 26px 28px 92px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.plaza-hero-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.hero-left {
  display: flex;
  align-items: baseline;
  gap: 14px;
  flex-wrap: wrap;
}

.hero-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 26px;
  font-weight: 700;
  letter-spacing: 0.01em;
  line-height: 1.22;
  color: var(--erj-ink-primary);
}

.hero-inline-meta {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  color: var(--erj-ink-muted);
}

.hero-controls {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.scope-segmented {
  display: inline-flex;
  padding: 3px;
  gap: 3px;
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
  border-radius: 10px;
}

.scope-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 13px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--erj-ink-muted);
  cursor: pointer;
  transition: all 0.16s var(--erj-ease-spring);

  &.active {
    background: var(--erj-surface);
    border-color: rgba(220, 227, 236, 0.9);
    color: var(--erj-ink-primary);
    font-weight: 600;
    box-shadow: var(--erj-shadow-subtle), var(--erj-highlight-inset);
  }
}

.scope-count {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-ink-muted);
}

.admin-manage-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 38px;
  padding: 0 14px;
  border-radius: 10px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  box-shadow: var(--erj-shadow-subtle), var(--erj-highlight-inset);
  color: var(--erj-ink-primary);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;

  &:hover {
    border-color: var(--erj-accent);
    color: var(--erj-accent);
    box-shadow: var(--erj-shadow-card);
  }
}

.plaza-workspace {
  display: flex;
  align-items: flex-start;
  gap: 20px;
}

.plaza-catalog-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.catalog-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 8px 10px;
  background: rgba(255, 255, 255, 0.78);
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  box-shadow: var(--erj-shadow-subtle), var(--erj-highlight-inset);
}

.toolbar-search {
  flex: 1;
  min-width: 240px;
  max-width: 440px;
  position: relative;
  display: flex;
  align-items: center;
}

.toolbar-quick-pills {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.quick-filter-pill {
  height: 34px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  box-shadow: var(--erj-shadow-subtle);
  transition: all 0.16s var(--erj-ease-spring);

  &:hover:not(.active) {
    border-color: var(--erj-border-strong);
    color: var(--erj-ink-primary);
  }

  &.active {
    border-color: var(--erj-accent);
    background: var(--erj-accent-soft);
    color: var(--erj-accent-hover);
    font-weight: 600;
  }
}

.search-icon {
  position: absolute;
  left: 12px;
  font-size: 13px;
  color: var(--erj-ink-subtle);
  pointer-events: none;
}

.search-input {
  width: 100%;
  height: 38px;
  padding: 0 32px 0 34px;
  border-radius: 10px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  box-shadow: var(--erj-shadow-subtle);
  font-size: 13px;
  color: var(--erj-ink-primary);
  outline: none;
  transition: border-color 0.16s ease, box-shadow 0.16s ease;

  &::placeholder {
    color: var(--erj-ink-subtle);
  }

  &:focus {
    border-color: var(--erj-accent);
    box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.1);
  }
}

.search-clear {
  position: absolute;
  right: 8px;
  border: none;
  background: transparent;
  color: var(--erj-ink-subtle);
  cursor: pointer;

  &:hover {
    color: var(--erj-ink-secondary);
  }
}

.toolbar-right {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.result-counter {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.sort-select {
  height: 38px;
  padding: 0 12px;
  border-radius: 10px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  box-shadow: var(--erj-shadow-subtle);
  color: var(--erj-ink-primary);
  font-size: 12.5px;
  outline: none;
  cursor: pointer;

  &:focus {
    border-color: var(--erj-accent);
  }
}

.view-mode-switch {
  display: inline-flex;
  padding: 3px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: 10px;
  box-shadow: var(--erj-shadow-subtle);
}

.view-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-muted);
  cursor: pointer;

  &.active {
    background: var(--erj-accent-soft);
    color: var(--erj-accent);
  }
}

.plaza-card-grid,
.plaza-loading-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 18px;
}

.skeleton-card {
  padding: 18px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: 14px;
  box-shadow: var(--erj-shadow-card), var(--erj-highlight-inset);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.sk-line {
  border-radius: 6px;
  background: var(--erj-surface-subtle);
  height: 14px;
}

.sk-title {
  width: 55%;
  height: 18px;
}

.sk-sub {
  width: 75%;
}

.sk-body {
  width: 100%;
  height: 34px;
}

.sk-footer {
  width: 100%;
  height: 24px;
  margin-top: 8px;
}

.plaza-empty-state {
  padding: 56px 24px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-xl);
  box-shadow: var(--erj-shadow-card), var(--erj-highlight-inset);
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.empty-title {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  color: var(--erj-ink-primary);
}

.empty-desc {
  margin: 0;
  font-size: 13px;
  color: var(--erj-ink-muted);
  max-width: 460px;
}

.empty-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 6px;
}

.empty-btn-secondary,
.empty-btn-primary {
  height: 34px;
  padding: 0 14px;
  border-radius: var(--erj-radius-md);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}

.empty-btn-secondary {
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);
}

.empty-btn-primary {
  border: 1px solid var(--erj-accent);
  background: var(--erj-accent);
  color: #ffffff;
}

.plaza-footer {
  margin-top: 12px;
  padding-top: 16px;
  border-top: 1px solid var(--erj-border);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: 12px;
  color: var(--erj-ink-subtle);
  flex-wrap: wrap;
}

.footer-sep {
  color: var(--erj-border-strong);
}

@media (max-width: 1024px) {
  .plaza-container {
    padding: 18px 16px 84px;
  }

  .plaza-workspace {
    flex-direction: column;
  }
}

@media (max-width: 640px) {
  .plaza-card-grid,
  .plaza-loading-grid {
    grid-template-columns: 1fr;
  }
}
</style>
