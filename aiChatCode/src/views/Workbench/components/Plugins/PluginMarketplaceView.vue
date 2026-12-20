<template>
  <div class="market-root">
    <!-- 搜索与分类筛选条 -->
    <div class="search-bar-row">
      <label class="search-box">
        <Search :size="14.5" :stroke-width="1.6" class="search-icon" />
        <input
          v-model="pluginsStore.searchQuery"
          type="text"
          class="search-input"
          placeholder="搜索插件、MCP 服务、云端协同或治理能力..."
          aria-label="搜索插件"
        />
        <button
          v-if="pluginsStore.searchQuery"
          type="button"
          class="clear-btn"
          title="清空搜索"
          @click="pluginsStore.searchQuery = ''"
        >
          <X :size="13" :stroke-width="1.6" />
        </button>
      </label>

      <ErjPopover placement="bottom-end" :min-width="172">
        <template #trigger>
          <button
            type="button"
            :class="['filter-btn', { active: pluginsStore.categoryFilter !== 'all' }]"
            title="按分类筛选"
            aria-label="筛选插件分类"
          >
            <SlidersHorizontal :size="14.5" :stroke-width="1.55" />
          </button>
        </template>
        <div class="erj-pop-section-label">插件分类</div>
        <button
          v-for="opt in filterOptions"
          :key="opt.value"
          type="button"
          :class="['erj-pop-item', { 'is-active': pluginsStore.categoryFilter === opt.value }]"
          role="menuitem"
          @click="pluginsStore.categoryFilter = opt.value"
        >
          <span>{{ opt.label }}</span>
        </button>
      </ErjPopover>
    </div>

    <!-- 精选 Hero Banner（仅无关键词且全部分类时展示） -->
    <section
      v-if="!pluginsStore.searchQuery.trim() && pluginsStore.categoryFilter === 'all'"
      class="featured-banner"
      aria-label="精选插件"
    >
      <div class="hero-visual" aria-hidden="true">
        <div class="hero-ambient" />
        <div class="hero-tile-grid">
          <div class="floating-tile is-primary">
            <Presentation :size="24" :stroke-width="1.55" />
          </div>
          <div class="floating-tile">
            <Database :size="18" :stroke-width="1.5" />
          </div>
          <div class="floating-tile">
            <Brain :size="18" :stroke-width="1.5" />
          </div>
          <div class="floating-tile">
            <BookOpen :size="18" :stroke-width="1.5" />
          </div>
          <div class="floating-tile">
            <Sparkles :size="18" :stroke-width="1.5" />
          </div>
          <div class="floating-tile">
            <ShieldCheck :size="18" :stroke-width="1.5" />
          </div>
        </div>
      </div>

      <div class="hero-copy">
        <span class="hero-eyebrow">精选</span>
        <h2 class="hero-title">{{ featured.name }}</h2>
        <p class="hero-desc">{{ featured.description }}</p>
        <div class="hero-meta mono-num">
          <span class="meta-dot" aria-hidden="true" />
          <span>{{ featured.creditHint }}</span>
        </div>
        <div class="hero-actions">
          <button
            v-if="pluginsStore.isPluginEnabled(featured.id)"
            type="button"
            class="cta-primary"
            @click="emit('open-manage', 'ppt-studio')"
          >
            打开工作室
          </button>
          <button
            v-else
            type="button"
            class="cta-primary"
            @click="handleToggleFeatured(true)"
          >
            <Plus :size="14" :stroke-width="1.75" />
            <span>启用</span>
          </button>
          <button
            type="button"
            class="cta-ghost"
            @click="emit('open-detail', featured.id)"
          >
            详情
          </button>
        </div>
      </div>
    </section>

    <!-- 分类双列扁平货架 -->
    <div v-if="visibleShelves.length > 0" class="shelves-stack">
      <section
        v-for="(shelf, idx) in visibleShelves"
        :key="shelf.category"
        class="shelf-section"
        :style="{ animationDelay: `${idx * 40}ms` }"
      >
        <header class="shelf-head">
          <h3 class="shelf-title">{{ shelf.title }}</h3>
          <p class="shelf-sub">{{ shelf.subtitle }}</p>
        </header>

        <div class="shelf-grid">
          <article
            v-for="item in visibleItems(shelf)"
            :key="item.id"
            class="shelf-row"
            @click="handleRowClick(item)"
          >
            <PluginIconTile :icon="item.icon" size="md" />
            <div class="row-copy">
              <div class="row-name-line">
                <span class="row-name">{{ item.name }}</span>
                <span
                  v-if="pluginsStore.isPluginInstalled(item)"
                  class="installed-dot"
                  title="已启用 / 已添加"
                />
              </div>
              <p class="row-desc">{{ item.tagline }}</p>
            </div>

            <div class="row-action" @click.stop>
              <ErjPopover
                v-if="pluginsStore.isPluginInstalled(item)"
                placement="bottom-end"
                :min-width="156"
              >
                <template #trigger>
                  <button type="button" class="row-icon-btn" title="更多操作" aria-label="插件操作菜单">
                    <MoreVertical :size="15" :stroke-width="1.6" />
                  </button>
                </template>
                <button
                  type="button"
                  class="erj-pop-item"
                  role="menuitem"
                  @click="handleOpenPlugin(item)"
                >
                  <span>{{ item.id === 'erj-ppt' ? '打开 PPT 工作室' : '打开管理面板' }}</span>
                </button>
                <button
                  type="button"
                  class="erj-pop-item"
                  role="menuitem"
                  @click="emit('open-detail', item.id)"
                >
                  <span>查看详情</span>
                </button>
                <button
                  v-if="item.id === 'erj-ppt'"
                  type="button"
                  class="erj-pop-item"
                  role="menuitem"
                  @click="handleToggleFeatured(false)"
                >
                  <span>停用 PPT 插件</span>
                </button>
              </ErjPopover>

              <button
                v-else
                type="button"
                class="row-icon-btn"
                :disabled="pluginsStore.isPresetInstalling(item.id)"
                :title="item.mcpPreset ? `添加 ${item.name}` : `启用 ${item.name}`"
                @click="handleInstall(item)"
              >
                <Plus :size="16" :stroke-width="1.65" />
              </button>
            </div>
          </article>
        </div>

        <button
          v-if="shelf.items.length > SHELF_LIMIT"
          type="button"
          class="see-more-btn"
          @click="toggleExpand(shelf.category)"
        >
          {{
            expanded[shelf.category]
              ? '收起'
              : `+ 查看更多 ${shelf.items.length - SHELF_LIMIT} 项`
          }}
        </button>
      </section>
    </div>

    <div v-else class="empty-state">
      <Search :size="20" :stroke-width="1.5" class="empty-icon" />
      <p class="empty-title">未找到匹配的插件</p>
      <p class="empty-sub">尝试更换关键词，或重置分类筛选条件。</p>
      <button type="button" class="cta-ghost" @click="resetFilters">重置筛选</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive } from 'vue'
import { message } from 'ant-design-vue'
import {
  BookOpen,
  Brain,
  Database,
  MoreVertical,
  Plus,
  Presentation,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-vue-next'
import ErjPopover from '@/components/ErjPopover.vue'
import {
  type PluginCatalogEntry,
  type PluginCategory,
  type PluginShelfGroup,
  usePluginsStore,
} from '@/stores/plugins'
import type { PluginManageTab } from '@/stores/workbenchLayout'
import PluginIconTile from './PluginIconTile.vue'

const emit = defineEmits<{
  'open-manage': [tab: PluginManageTab]
  'open-detail': [pluginId: string]
}>()

const pluginsStore = usePluginsStore()
const SHELF_LIMIT = 6
const expanded = reactive<Record<string, boolean>>({})

const filterOptions: Array<{ label: string; value: 'all' | PluginCategory }> = [
  { label: '全部分类', value: 'all' },
  { label: '创意与文档引擎', value: 'creative' },
  { label: '云端协同', value: 'cloud' },
  { label: 'MCP 生态连接', value: 'mcp' },
  { label: '工程治理与底座', value: 'governance' },
]

const featured = computed(() => pluginsStore.featuredPlugin)

const visibleShelves = computed(() => {
  const hideFeaturedInShelf =
    !pluginsStore.searchQuery.trim() && pluginsStore.categoryFilter === 'all'
  return pluginsStore.filteredShelves
    .map((shelf) => ({
      ...shelf,
      items: hideFeaturedInShelf
        ? shelf.items.filter((item) => item.id !== featured.value.id)
        : shelf.items,
    }))
    .filter((shelf) => shelf.items.length > 0)
})

const visibleItems = (shelf: PluginShelfGroup): PluginCatalogEntry[] => {
  if (expanded[shelf.category] || pluginsStore.searchQuery.trim()) return shelf.items
  return shelf.items.slice(0, SHELF_LIMIT)
}

const toggleExpand = (cat: PluginCategory) => {
  expanded[cat] = !expanded[cat]
}

const resetFilters = () => {
  pluginsStore.searchQuery = ''
  pluginsStore.categoryFilter = 'all'
}

const handleOpenPlugin = (item: PluginCatalogEntry) => {
  if (item.manageTab) {
    emit('open-manage', item.manageTab)
  } else {
    emit('open-detail', item.id)
  }
}

const handleRowClick = (item: PluginCatalogEntry) => {
  if (item.id === 'erj-ppt') {
    emit('open-manage', 'ppt-studio')
    return
  }
  if (pluginsStore.isPluginInstalled(item) && item.manageTab) {
    emit('open-manage', item.manageTab)
    return
  }
  emit('open-detail', item.id)
}

const handleToggleFeatured = async (enable: boolean) => {
  try {
    await pluginsStore.setPluginEnabled('erj-ppt', enable)
    message.success(enable ? '已启用 ERJ PPT 引擎' : '已停用 ERJ PPT 引擎（保留已有演示文稿）')
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '更新插件状态失败')
  }
}

const handleInstall = async (item: PluginCatalogEntry) => {
  try {
    if (item.id === 'erj-ppt') {
      await pluginsStore.setPluginEnabled('erj-ppt', true)
      message.success('已启用 ERJ PPT 引擎')
      return
    }
    if (item.mcpPreset) {
      await pluginsStore.installMcpPreset(item)
      message.success(
        item.mcpPreset.envHints?.length
          ? `已添加 ${item.name}，请在 MCP 配置中补充 ${item.mcpPreset.envHints.join('、')}`
          : `已添加 MCP 服务 ${item.name}`,
      )
    }
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '添加插件失败')
  }
}
</script>

<style scoped>
.market-root {
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.search-bar-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.search-box {
  flex: 1;
  min-width: 0;
  height: 38px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-well);
  display: flex;
  align-items: center;
  gap: 8px;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.search-box:focus-within {
  border-color: var(--erj-accent-border);
  background: var(--erj-bg-elevated);
}

.search-icon {
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}

.search-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: var(--erj-ink-primary);
  font-size: 13px;
  outline: none;
}

.search-input::placeholder {
  color: var(--erj-ink-subtle);
}

.clear-btn {
  width: 22px;
  height: 22px;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.clear-btn:hover {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.filter-btn {
  width: 38px;
  height: 38px;
  border-radius: 999px;
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-well);
  color: var(--erj-ink-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.filter-btn:hover,
.filter-btn.active {
  background: var(--erj-bg-elevated);
  border-color: var(--erj-border-strong);
  color: var(--erj-ink-primary);
}

.featured-banner {
  border: 1px solid var(--erj-border-default);
  border-radius: var(--erj-radius-lg);
  background: var(--erj-bg-well);
  display: grid;
  grid-template-columns: minmax(0, 1.32fr) minmax(0, 1fr);
  overflow: hidden;
  min-height: 190px;
}

.hero-visual {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  border-right: 1px solid var(--erj-border-subtle);
  overflow: hidden;
}

.hero-ambient {
  position: absolute;
  inset: 0;
  background: radial-gradient(
    ellipse 72% 78% at 42% 48%,
    color-mix(in srgb, var(--erj-accent) 13%, transparent) 0%,
    transparent 74%
  );
  pointer-events: none;
}

.hero-tile-grid {
  position: relative;
  display: grid;
  grid-template-columns: repeat(3, 56px);
  gap: 14px;
  transform: rotate(-4deg);
}

.floating-tile {
  width: 56px;
  height: 56px;
  border-radius: 12px;
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-elevated);
  box-shadow: var(--erj-shadow-subtle);
  color: var(--erj-ink-secondary);
  display: flex;
  align-items: center;
  justify-content: center;
}

.floating-tile.is-primary {
  background: var(--erj-accent-soft);
  border-color: var(--erj-accent-border);
  color: var(--erj-link-ink);
  transform: translateY(-4px);
}

.hero-copy {
  padding: 28px 30px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 10px;
}

.hero-eyebrow {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--erj-ink-muted);
}

.hero-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 22px;
  font-weight: 600;
  letter-spacing: -0.025em;
  color: var(--erj-ink-primary);
}

.hero-desc {
  margin: 0;
  font-size: 13px;
  line-height: 1.55;
  color: var(--erj-ink-secondary);
  max-width: 44ch;
}

.hero-meta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.meta-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--erj-accent);
  flex-shrink: 0;
}

.hero-actions {
  margin-top: 6px;
  display: flex;
  align-items: center;
  gap: 8px;
}

.cta-primary {
  height: 32px;
  padding: 0 14px;
  border: 1px solid var(--erj-cta-bg);
  border-radius: var(--erj-radius-sm);
  background: var(--erj-cta-bg);
  color: var(--erj-cta-ink);
  font-size: 12.5px;
  font-weight: 550;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  transition: background-color 0.12s ease, transform 0.12s ease;
}

.cta-primary:hover {
  background: var(--erj-cta-hover);
}

.cta-primary:active {
  transform: translateY(1px);
}

.cta-ghost {
  height: 32px;
  padding: 0 12px;
  border: 1px solid var(--erj-border-default);
  border-radius: var(--erj-radius-sm);
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.12s ease, color 0.12s ease, border-color 0.12s ease;
}

.cta-ghost:hover {
  background: var(--erj-bg-hover);
  border-color: var(--erj-border-strong);
  color: var(--erj-ink-primary);
}

@keyframes shelf-enter {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.shelves-stack {
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.shelf-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
  animation: shelf-enter 0.22s var(--erj-ease-spring) both;
}

.shelf-head {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.shelf-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.015em;
  color: var(--erj-ink-primary);
}

.shelf-sub {
  margin: 0;
  font-size: 12.5px;
  color: var(--erj-ink-muted);
}

.shelf-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 24px;
  row-gap: 4px;
}

.shelf-row {
  padding: 10px 8px;
  margin: 0 -8px;
  border-radius: var(--erj-radius-md);
  display: flex;
  align-items: center;
  gap: 12px;
  cursor: pointer;
  transition: background-color 0.12s ease;
}

.shelf-row:hover {
  background: var(--erj-bg-hover);
}

.row-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.row-name-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.row-name {
  font-size: 13.5px;
  font-weight: 550;
  color: var(--erj-ink-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.installed-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--erj-mint);
  flex-shrink: 0;
}

.row-desc {
  margin: 0;
  font-size: 12px;
  color: var(--erj-ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.row-action {
  flex-shrink: 0;
}

.row-icon-btn {
  width: 28px;
  height: 28px;
  border: none;
  border-radius: var(--erj-radius-sm);
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.12s ease, color 0.12s ease;
}

.row-icon-btn:hover:not(:disabled) {
  background: var(--erj-bg-active);
  color: var(--erj-ink-primary);
}

.row-icon-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.see-more-btn {
  align-self: flex-start;
  border: none;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 12.5px;
  cursor: pointer;
  padding: 2px 0;
}

.see-more-btn:hover {
  color: var(--erj-ink-primary);
}

.empty-state {
  padding: 56px 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  text-align: center;
}

.empty-icon {
  color: var(--erj-ink-subtle);
}

.empty-title {
  margin: 0;
  font-size: 14px;
  font-weight: 550;
  color: var(--erj-ink-primary);
}

.empty-sub {
  margin: 0 0 6px;
  font-size: 12.5px;
  color: var(--erj-ink-muted);
}

@media (max-width: 768px) {
  .featured-banner {
    grid-template-columns: 1fr;
  }

  .hero-visual {
    border-right: none;
    border-bottom: 1px solid var(--erj-border-subtle);
    padding: 20px;
  }

  .shelf-grid {
    grid-template-columns: 1fr;
  }
}

@media (prefers-reduced-motion: reduce) {
  .shelf-section {
    animation: none;
  }
}
</style>
