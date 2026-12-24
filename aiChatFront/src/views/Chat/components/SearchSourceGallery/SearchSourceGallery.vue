<template>
  <div v-if="shouldRender" :class="['search-source-gallery', { 'is-compact-strip': props.compact && !isSearching }]">
    <!-- 检索进行中状态 -->
    <div v-if="isSearching" class="searching-state">
      <div class="searching-indicator">
        <LoadingOutlined class="pulse-icon" spin />
        <span class="searching-text">正在检索相关参考来源与知识库...</span>
      </div>
      <div v-if="searchQuery" class="search-query-tag">
        <span class="query-prefix">关键词:</span>
        <span class="query-content">{{ searchQuery }}</span>
      </div>
    </div>

    <!-- 回复卡底部紧凑引用标签条（点击单条直达抽屉，可按需展开卡片画廊） -->
    <div v-else-if="props.compact && sources.length > 0" class="compact-sources-wrapper">
      <div class="compact-chips-row">
        <template v-for="(source, index) in sources" :key="source.id || index">
          <button
            v-if="source.isKnowledgeBase"
            type="button"
            :class="['compact-source-chip', { highlighted: (source.id ?? (index + 1)) === highlightedSourceId }]"
            :title="source.snippet || source.title"
            @click="handleOpenKbDrawer(source)"
          >
            <span class="chip-idx">[{{ source.id ?? (index + 1) }}]</span>
            <span class="chip-title">{{ source.title }}</span>
          </button>
          <a
            v-else
            :href="source.url"
            target="_blank"
            rel="noopener noreferrer"
            :class="['compact-source-chip', { highlighted: (source.id ?? (index + 1)) === highlightedSourceId }]"
            :title="source.snippet || source.title"
          >
            <span class="chip-idx">[{{ source.id ?? (index + 1) }}]</span>
            <span class="chip-title">{{ source.title }}</span>
          </a>
        </template>
        <button
          type="button"
          class="compact-expand-toggle"
          @click="isCompactExpanded = !isCompactExpanded"
        >
          {{ isCompactExpanded ? '收起预览' : `查看 ${sources.length} 处切片` }}
        </button>
      </div>

      <div v-if="isCompactExpanded" class="cards-scroll-container compact-expanded-cards">
        <template v-for="(source, index) in sources" :key="`exp-${source.id || index}`">
          <div
            v-if="source.isKnowledgeBase"
            :class="['source-card', 'kb-source-card', { highlighted: (source.id ?? (index + 1)) === highlightedSourceId }]"
            :title="source.snippet || source.title"
            @click="handleOpenKbDrawer(source)"
          >
            <div class="card-top-row">
              <div class="site-info">
                <DatabaseOutlined class="site-icon-kb" />
                <span class="site-domain">知识库切片</span>
              </div>
              <span class="source-index-badge">#{{ source.id ?? (index + 1) }}</span>
            </div>
            <div class="card-title">{{ source.title }}</div>
            <img
              v-if="source.visualAssetUrl && !failedVisualAssets.has(source.id ?? index)"
              :src="resolveApiAssetUrl(source.visualAssetUrl)"
              :alt="source.title"
              class="kb-card-thumb"
              loading="lazy"
              @error="markVisualAssetFailed(source.id ?? index)"
            />
            <div v-if="source.score" class="kb-score-pill">
              <span>置信度 {{ (source.score * 100).toFixed(0) }}%</span>
            </div>
          </div>
          <a
            v-else
            :href="source.url"
            target="_blank"
            rel="noopener noreferrer"
            :class="['source-card', { highlighted: (source.id ?? (index + 1)) === highlightedSourceId }]"
            :title="source.snippet || source.title"
          >
            <div class="card-top-row">
              <div class="site-info">
                <img
                  v-if="source.icon && !failedIcons.has(source.id ?? index)"
                  :src="source.icon"
                  alt=""
                  class="site-icon"
                  @error="markIconFailed(source.id ?? index)"
                />
                <GlobalOutlined v-else class="site-icon-fallback" />
                <span class="site-domain">{{ getDisplayDomain(source.url, source.sitename) }}</span>
              </div>
              <span class="source-index-badge">#{{ source.id ?? (index + 1) }}</span>
            </div>
            <div class="card-title">{{ source.title }}</div>
          </a>
        </template>
      </div>
    </div>

    <!-- 来源卡片展示 -->
    <div v-else-if="sources.length > 0" class="sources-container">
      <div class="sources-header">
        <div class="header-left">
          <DatabaseOutlined v-if="hasKnowledgeSources && !hasWebSources" class="header-icon" />
          <GlobalOutlined v-else class="header-icon" />
          <span class="header-title">{{ headerTitleText }}</span>
        </div>
      </div>

      <div class="cards-scroll-container">
        <template v-for="(source, index) in sources" :key="source.id || index">
          <!-- 知识库来源卡片 (点击抽屉预览切片) -->
          <div
            v-if="source.isKnowledgeBase"
            :class="['source-card', 'kb-source-card', { highlighted: (source.id ?? (index + 1)) === highlightedSourceId }]"
            :title="source.snippet || source.title"
            @click="handleOpenKbDrawer(source)"
          >
            <div class="card-top-row">
              <div class="site-info">
                <DatabaseOutlined class="site-icon-kb" />
                <span class="site-domain">知识库切片</span>
              </div>
              <span class="source-index-badge">#{{ source.id ?? (index + 1) }}</span>
            </div>
            <div class="card-title">{{ source.title }}</div>
            <img
              v-if="source.visualAssetUrl && !failedVisualAssets.has(source.id ?? index)"
              :src="resolveApiAssetUrl(source.visualAssetUrl)"
              :alt="source.title"
              class="kb-card-thumb"
              loading="lazy"
              @error="markVisualAssetFailed(source.id ?? index)"
            />
            <div v-if="source.score" class="kb-score-pill">
              <span>置信度 {{ (source.score * 100).toFixed(0) }}%</span>
            </div>
          </div>

          <!-- 普通网页来源卡片 (点击打开新标签) -->
          <a
            v-else
            :href="source.url"
            target="_blank"
            rel="noopener noreferrer"
            :class="['source-card', { highlighted: (source.id ?? (index + 1)) === highlightedSourceId }]"
            :title="source.snippet || source.title"
          >
            <div class="card-top-row">
              <div class="site-info">
                <img
                  v-if="source.icon && !failedIcons.has(source.id ?? index)"
                  :src="source.icon"
                  alt=""
                  class="site-icon"
                  @error="markIconFailed(source.id ?? index)"
                />
                <GlobalOutlined v-else class="site-icon-fallback" />
                <span class="site-domain">{{ getDisplayDomain(source.url, source.sitename) }}</span>
              </div>
              <span class="source-index-badge">#{{ source.id ?? (index + 1) }}</span>
            </div>
            <div class="card-title">{{ source.title }}</div>
          </a>
        </template>
      </div>
    </div>

    <!-- 知识库切片详情抽屉 -->
    <KnowledgeSourceDrawer
      v-model:open="drawerOpen"
      :source="selectedKbSource"
    />
  </div>
</template>

<script setup lang="ts">
import { DatabaseOutlined, GlobalOutlined, LoadingOutlined } from '@ant-design/icons-vue'
import type { SearchSource } from '@/interface/chat'
import KnowledgeSourceDrawer from '../KnowledgeSourceDrawer.vue'
import { useSearchSourceGallery, type SearchSourceGalleryProps } from './SearchSourceGallery'

defineOptions({
  name: 'SearchSourceGallery',
})

const props = withDefaults(defineProps<SearchSourceGalleryProps>(), {
  sources: () => [],
  searchStatus: undefined,
  searchQuery: '',
  compact: false,
})

const emit = defineEmits<{
  'open-source': [source: SearchSource]
}>()

const {
  isCompactExpanded,
  failedIcons,
  failedVisualAssets,
  drawerOpen,
  selectedKbSource,
  highlightedSourceId,
  markIconFailed,
  markVisualAssetFailed,
  handleOpenKbDrawer,
  isSearching,
  shouldRender,
  hasKnowledgeSources,
  hasWebSources,
  headerTitleText,
  getDisplayDomain,
  resolveApiAssetUrl,
} = useSearchSourceGallery(props, emit)
</script>

<style scoped lang="scss" src="./SearchSourceGallery.scss"></style>
