<template>
  <Teleport to="body">
    <Transition name="erj-tools-fade">
      <div
        v-if="telemetryStore.open"
        :class="['usage-tools-layer', { 'is-expanded': telemetryStore.expanded }]"
        @click.self="telemetryStore.expanded && telemetryStore.closePanel()"
      >
        <section
          ref="cardRef"
          :class="['usage-tools-card', { 'is-expanded': telemetryStore.expanded }]"
          :style="cardPositionStyle"
          role="dialog"
          :aria-modal="telemetryStore.expanded"
          aria-label="工具观测"
        >
          <header class="tools-header">
            <div class="tools-brand">
              <SlidersHorizontal :size="14" :stroke-width="1.65" class="tools-brand-icon" />
              <span class="tools-brand-title">工具观测</span>
            </div>

            <nav class="tools-tab-strip" role="tablist" aria-label="工具观测视图">
              <button
                v-for="tab in TABS"
                :key="tab.key"
                type="button"
                role="tab"
                :aria-selected="telemetryStore.activeTab === tab.key"
                :class="['tools-tab-btn', { active: telemetryStore.activeTab === tab.key }]"
                @click="telemetryStore.setTab(tab.key)"
              >
                <span>{{ tab.label }}</span>
                <span
                  v-if="tab.key === 'errors' && telemetryStore.snapshot.summary.errorRequests > 0"
                  class="tools-tab-count mono-num"
                >
                  {{ telemetryStore.snapshot.summary.errorRequests }}
                </span>
              </button>
            </nav>

            <div class="tools-actions">
              <button
                type="button"
                class="tools-icon-btn"
                :title="telemetryStore.loading || telemetryStore.ledgerLoading ? '刷新中...' : '刷新数据'"
                aria-label="刷新数据"
                :disabled="telemetryStore.loading || telemetryStore.ledgerLoading"
                @click="handleRefresh"
              >
                <RefreshCw
                  :size="13.5"
                  :stroke-width="1.6"
                  :class="{ 'is-spinning': telemetryStore.loading || telemetryStore.ledgerLoading }"
                />
              </button>

              <button
                type="button"
                class="tools-icon-btn"
                :title="telemetryStore.expanded ? '还原浮层卡片' : '展开居中视图'"
                :aria-label="telemetryStore.expanded ? '还原浮层卡片' : '展开居中视图'"
                @click="telemetryStore.toggleExpanded()"
              >
                <Minimize2 v-if="telemetryStore.expanded" :size="13.5" :stroke-width="1.6" />
                <Maximize2 v-else :size="13.5" :stroke-width="1.6" />
              </button>

              <button
                type="button"
                class="tools-icon-btn"
                title="关闭 (Esc)"
                aria-label="关闭工具观测"
                @click="telemetryStore.closePanel()"
              >
                <X :size="14" :stroke-width="1.6" />
              </button>
            </div>
          </header>

          <div class="tools-body">
            <div v-if="telemetryStore.error" class="tools-error-banner" role="alert">
              <span>{{ telemetryStore.error }}</span>
              <button type="button" class="tools-retry-link" @click="telemetryStore.refreshSnapshot()">
                重试
              </button>
            </div>

            <TelemetryOverviewTab v-if="telemetryStore.activeTab === 'overview'" />
            <TelemetryRequestsTab v-else-if="telemetryStore.activeTab === 'requests'" />
            <TelemetryErrorsTab v-else-if="telemetryStore.activeTab === 'errors'" />
            <TelemetryCreditsTab v-else />
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { Maximize2, Minimize2, RefreshCw, SlidersHorizontal, X } from 'lucide-vue-next'
import { useTelemetryStore, type UsageToolsTabKey } from '@/stores/telemetry'
import TelemetryCreditsTab from './TelemetryCreditsTab.vue'
import TelemetryErrorsTab from './TelemetryErrorsTab.vue'
import TelemetryOverviewTab from './TelemetryOverviewTab.vue'
import TelemetryRequestsTab from './TelemetryRequestsTab.vue'

const props = defineProps<{
  anchorEl: HTMLElement | null
}>()

const TABS: Array<{ key: UsageToolsTabKey; label: string }> = [
  { key: 'overview', label: '概览' },
  { key: 'requests', label: '请求事件' },
  { key: 'errors', label: '错误事件' },
  { key: 'credits', label: '积分换算' },
]

const VIEWPORT_PADDING = 10
const POPOVER_GAP = 6

const telemetryStore = useTelemetryStore()
const cardRef = ref<HTMLElement | null>(null)
const anchorCoords = ref({ top: 44, right: 12 })

const cardPositionStyle = computed(() => {
  if (telemetryStore.expanded) return {}
  return {
    top: `${anchorCoords.value.top}px`,
    right: `${anchorCoords.value.right}px`,
  }
})

const syncAnchorPosition = () => {
  if (telemetryStore.expanded || typeof window === 'undefined') return
  const anchor = props.anchorEl
  if (!anchor) {
    anchorCoords.value = { top: 44, right: VIEWPORT_PADDING }
    return
  }
  const rect = anchor.getBoundingClientRect()
  const right = Math.max(VIEWPORT_PADDING, Math.round(window.innerWidth - rect.right))
  const top = Math.max(VIEWPORT_PADDING, Math.round(rect.bottom + POPOVER_GAP))
  anchorCoords.value = { top, right }
}

const handleRefresh = () => {
  void telemetryStore.refreshAll()
}

const handlePointerDown = (e: PointerEvent) => {
  if (!telemetryStore.open || telemetryStore.expanded) return
  const target = e.target as Node | null
  if (!target) return
  if (cardRef.value?.contains(target)) return
  if (props.anchorEl?.contains(target)) return
  // 允许点击通过 Teleport 挂在 body 下的自定义下拉菜单而不收起主浮层
  if ((target as Element).closest?.('[data-telemetry-select-panel]')) return
  telemetryStore.closePanel()
}

const handleKeydown = (e: KeyboardEvent) => {
  if (!telemetryStore.open || e.key !== 'Escape') return
  if (e.defaultPrevented || document.querySelector('[data-telemetry-select-panel]')) return
  e.preventDefault()
  telemetryStore.closePanel()
}

const handleResize = () => {
  if (telemetryStore.open) syncAnchorPosition()
}

watch(
  () => [telemetryStore.open, telemetryStore.expanded] as const,
  async ([isOpen]) => {
    if (isOpen) {
      syncAnchorPosition()
      await nextTick()
      syncAnchorPosition()
      window.addEventListener('pointerdown', handlePointerDown, true)
      window.addEventListener('keydown', handleKeydown)
      window.addEventListener('resize', handleResize)
    } else {
      window.removeEventListener('pointerdown', handlePointerDown, true)
      window.removeEventListener('keydown', handleKeydown)
      window.removeEventListener('resize', handleResize)
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', handlePointerDown, true)
  window.removeEventListener('keydown', handleKeydown)
  window.removeEventListener('resize', handleResize)
})
</script>

<style>
.usage-tools-layer {
  position: fixed;
  inset: 0;
  z-index: 1180;
  pointer-events: none;
}

.usage-tools-layer.is-expanded {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px 16px;
  pointer-events: auto;
  background: rgba(15, 23, 42, 0.36);
}

:root[data-theme='dark'] .usage-tools-layer.is-expanded {
  background: rgba(0, 0, 0, 0.72);
}

.usage-tools-card {
  /* 统一图表低饱和 5 阶语义色阶（对齐参考图双主题平衡） */
  --erj-chart-1: #2563eb;
  --erj-chart-2: #ca8a04;
  --erj-chart-3: #059669;
  --erj-chart-4: #0284c7;
  --erj-chart-5: #64748b;
  position: fixed;
  pointer-events: auto;
  width: min(856px, calc(100vw - 20px));
  min-height: min(520px, calc(100vh - 60px));
  max-height: min(656px, calc(100vh - 50px));
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: var(--erj-radius-lg);
  border: 1px solid var(--erj-border-strong);
  background: var(--erj-bg-elevated);
  box-shadow:
    0 12px 36px -8px rgba(11, 18, 32, 0.18),
    0 2px 8px rgba(11, 18, 32, 0.08);
  color: var(--erj-ink-primary);
  transform-origin: top right;
}

:root[data-theme='dark'] .usage-tools-card {
  --erj-chart-1: #5588d8;
  --erj-chart-2: #c89c32;
  --erj-chart-3: #3da674;
  --erj-chart-4: #38a8d8;
  --erj-chart-5: #8b8a94;
  border-color: rgba(255, 255, 255, 0.11);
  background: #100f14;
  box-shadow: var(--erj-shadow-modal);
}

.usage-tools-card.is-expanded {
  position: relative;
  width: min(1080px, calc(100vw - 40px));
  height: min(740px, calc(100vh - 36px));
  max-height: min(740px, calc(100vh - 36px));
  transform-origin: center center;
}

.tools-header {
  min-height: 46px;
  padding: 6px 12px 6px 16px;
  border-bottom: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-chrome);
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
  user-select: none;
}

:root[data-theme='dark'] .tools-header {
  background: #141318;
  border-bottom-color: rgba(255, 255, 255, 0.075);
}

.tools-brand {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.tools-brand-icon {
  color: var(--erj-accent);
  flex-shrink: 0;
}

.tools-brand-title {
  font-family: var(--erj-font-display);
  font-size: 13px;
  font-weight: 600;
  letter-spacing: -0.012em;
  color: var(--erj-ink-primary);
  white-space: nowrap;
}

.tools-tab-strip {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2.5px;
  border-radius: var(--erj-radius-full);
  border: 1px solid var(--erj-border-subtle);
  background: var(--erj-bg-well);
}

.tools-tab-btn {
  height: 24px;
  padding: 0 11px;
  border: none;
  border-radius: var(--erj-radius-full);
  background: transparent;
  color: var(--erj-ink-muted);
  font-family: var(--erj-font-body);
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background-color 0.12s var(--erj-ease-fast),
    color 0.12s var(--erj-ease-fast),
    box-shadow 0.12s var(--erj-ease-fast);
}

.tools-tab-btn:hover {
  color: var(--erj-ink-primary);
}

.tools-tab-btn.active {
  background: var(--erj-bg-elevated);
  color: var(--erj-ink-primary);
  box-shadow:
    0 1px 2px rgba(11, 18, 32, 0.08),
    0 0 0 1px var(--erj-border-subtle);
}

:root[data-theme='dark'] .tools-tab-btn.active {
  background: var(--erj-bg-active);
  color: var(--erj-ink-primary);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.075);
}

.tools-tab-count {
  padding: 0 5px;
  min-width: 16px;
  height: 15px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-coral-soft);
  color: var(--erj-coral);
  font-size: 10px;
  font-weight: 600;
  line-height: 15px;
  text-align: center;
}

.tools-actions {
  justify-self: end;
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.tools-icon-btn {
  width: 26px;
  height: 26px;
  border: none;
  border-radius: var(--erj-radius-sm);
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.11s var(--erj-ease-fast), color 0.11s var(--erj-ease-fast);
}

.tools-icon-btn:hover:not(:disabled) {
  background: var(--erj-bg-hover);
  color: var(--erj-ink-primary);
}

.tools-icon-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

.tools-icon-btn .is-spinning {
  animation: erj-tools-spin 0.85s linear infinite;
}

@keyframes erj-tools-spin {
  to {
    transform: rotate(360deg);
  }
}

.tools-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-gutter: stable;
  scrollbar-width: thin;
  padding: 14px 16px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* 统一工具观测内所有表格与下拉滚动条为低干扰细滑块（无斜杠无衬线等宽数字辅助类） */
.usage-tools-card .mono-num {
  font-family: var(--erj-font-body);
  font-variant-numeric: tabular-nums;
}

.tools-body::-webkit-scrollbar,
.usage-tools-card ::-webkit-scrollbar,
.tsel-panel::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}

.tools-body::-webkit-scrollbar-track,
.usage-tools-card ::-webkit-scrollbar-track,
.tsel-panel::-webkit-scrollbar-track {
  background: transparent;
}

.tools-body::-webkit-scrollbar-thumb,
.usage-tools-card ::-webkit-scrollbar-thumb,
.tsel-panel::-webkit-scrollbar-thumb {
  background: rgba(15, 23, 42, 0.18);
  border-radius: 9999px;
}

.tools-body::-webkit-scrollbar-thumb:hover,
.usage-tools-card ::-webkit-scrollbar-thumb:hover,
.tsel-panel::-webkit-scrollbar-thumb:hover {
  background: rgba(15, 23, 42, 0.3);
}

:root[data-theme='dark'] .tools-body::-webkit-scrollbar-thumb,
:root[data-theme='dark'] .usage-tools-card ::-webkit-scrollbar-thumb,
:root[data-theme='dark'] .tsel-panel::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.14);
}

:root[data-theme='dark'] .tools-body::-webkit-scrollbar-thumb:hover,
:root[data-theme='dark'] .usage-tools-card ::-webkit-scrollbar-thumb:hover,
:root[data-theme='dark'] .tsel-panel::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.24);
}

.tools-error-banner {
  padding: 8px 10px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-coral-border);
  background: var(--erj-coral-soft);
  color: var(--erj-coral);
  font-size: 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.tools-retry-link {
  border: none;
  background: transparent;
  color: var(--erj-coral);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  text-decoration: underline;
}

/* 与 StageTopHeader 保持一致的柔和淡入缩放动效（仅 transform + opacity） */
.erj-tools-fade-enter-active {
  transition: opacity 0.16s var(--erj-ease-fast);
}

.erj-tools-fade-leave-active {
  transition: opacity 0.12s var(--erj-ease-fast);
}

.erj-tools-fade-enter-from,
.erj-tools-fade-leave-to {
  opacity: 0;
}

.erj-tools-fade-enter-active .usage-tools-card {
  transition: transform 0.16s var(--erj-ease-fast), opacity 0.16s var(--erj-ease-fast);
}

.erj-tools-fade-leave-active .usage-tools-card {
  transition: transform 0.12s var(--erj-ease-fast), opacity 0.12s var(--erj-ease-fast);
}

.erj-tools-fade-enter-from .usage-tools-card,
.erj-tools-fade-leave-to .usage-tools-card {
  opacity: 0;
  transform: translateY(-5px) scale(0.985);
}

@media (max-width: 680px) {
  .tools-header {
    grid-template-columns: auto 1fr;
    gap: 8px;
  }

  .tools-tab-strip {
    grid-column: 1 / -1;
    order: 3;
    justify-self: start;
    overflow-x: auto;
    max-width: 100%;
  }
}
</style>
