<template>
  <div v-if="deliveries.length > 0" class="ppt-delivery-stack">
    <div
      v-for="item in deliveries"
      :key="item.key"
      :class="['ppt-delivery-card', `is-${item.status}`]"
    >
      <div class="card-left">
        <div class="icon-badge">
          <FilePptOutlined v-if="item.status === 'success'" class="ppt-icon" />
          <ExclamationCircleOutlined v-else class="ppt-icon" />
        </div>

        <div class="card-meta">
          <div class="title-row">
            <span class="ppt-title" :title="item.title">{{ item.title }}</span>
            <span v-if="item.status === 'success' && item.version > 1" class="version-chip">
              v{{ item.version }}
            </span>
          </div>

          <div v-if="item.status === 'success'" class="telemetry-row">
            <span v-if="item.slideCount" class="mono-item">{{ item.slideCount }} 页</span>
            <span v-if="item.themeLabel" class="theme-chip">
              <i
                v-if="item.accentColor"
                class="theme-dot"
                :style="{ backgroundColor: item.accentColor }"
              />
              <span>{{ item.themeLabel }}</span>
            </span>
            <span v-if="item.visualCount && item.visualCount > 0" class="visual-chip">
              含 {{ item.visualCount }} 张定制配图
            </span>
            <span v-if="item.hasBrandLogo || item.brandName" class="brand-chip">
              {{ item.brandName ? `品牌 · ${item.brandName}` : '已印制品牌 Logo' }}
            </span>
            <span v-if="item.sizeBytes" class="mono-item">{{ formatFileSize(item.sizeBytes) }}</span>
            <span v-if="item.creditsCharged && item.creditsCharged > 0" class="credit-chip">
              消耗 {{ item.creditsCharged }} 积分
            </span>
            <span v-else-if="item.creditsCharged === 0" class="free-retheme-chip">
              {{ item.freeActionLabel || '免费换肤 · 0 积分' }}
            </span>
          </div>

          <div v-else class="error-row">
            <span class="error-desc">{{ item.errorMessage }}</span>
            <span v-if="item.creditsRefunded" class="refund-chip">
              {{ item.creditsRefunded }} 积分已全额退还
            </span>
          </div>
        </div>
      </div>

      <div v-if="item.status === 'success'" class="card-actions">
        <PresentationRethemePopover
          :item="item"
          :disabled="loadingPreviewKey === item.key"
          @rethemed="handleRethemed"
        />

        <button
          type="button"
          class="action-btn is-secondary"
          :disabled="loadingPreviewKey === item.key"
          title="单页配图精修（改词重绘 / 本地上传替换 / 移除配图）"
          data-testid="open-revisual-studio"
          @click="openVisualStudio(item)"
        >
          <PictureOutlined />
          <span>配图精修</span>
        </button>

        <button
          v-if="item.previewUrl"
          type="button"
          class="action-btn is-primary"
          :disabled="loadingPreviewKey === item.key"
          @click="handlePreview(item)"
        >
          <LoadingOutlined v-if="loadingPreviewKey === item.key" spin />
          <PlayCircleOutlined v-else />
          <span>在线放映</span>
        </button>

        <a
          v-if="item.downloadUrl"
          class="action-btn is-secondary"
          :href="resolveApiAssetUrl(item.downloadUrl)"
          :download="item.fileName || `${item.title}.pptx`"
        >
          <DownloadOutlined />
          <span>下载 .pptx</span>
        </a>
      </div>
    </div>

    <SlideVisualStudioDrawer
      v-model:open="studioOpen"
      :item="studioTargetItem"
      :initial-slide-index="studioInitialSlide"
      @updated="handleRevisualUpdated"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  DownloadOutlined,
  ExclamationCircleOutlined,
  FilePptOutlined,
  LoadingOutlined,
  PictureOutlined,
  PlayCircleOutlined,
} from '@ant-design/icons-vue'
import { message } from 'ant-design-vue'
import { getActivePinia } from 'pinia'
import { formatFileSize } from '@/hooks/useFileUpload'
import { resolveApiAssetUrl } from '@/utils/common'
import type { ToolCallItem } from '@/interface/chat'
import { useArtifactStore } from '../stores/useArtifactStore'
import PresentationRethemePopover from './Presentation/PresentationRethemePopover.vue'
import SlideVisualStudioDrawer from './Presentation/SlideVisualStudioDrawer.vue'
import {
  extractPresentationDeliveries,
  fetchPresentationPreviewHtml,
  type PresentationDeliveryItem,
} from '../utils/presentationPayload'

defineOptions({
  name: 'PresentationDeliveryCard',
})

const props = defineProps<{
  messageId: string
  toolCalls?: ToolCallItem[] | null
}>()

const loadingPreviewKey = ref<string | null>(null)
const rethemedOverrides = ref<Record<string, PresentationDeliveryItem>>({})
const studioOpen = ref(false)
const studioTargetKey = ref<string | null>(null)
const studioInitialSlide = ref<number | undefined>(undefined)

const deliveries = computed(() =>
  extractPresentationDeliveries(props.toolCalls).map(
    (item) => rethemedOverrides.value[item.key] || item,
  ),
)

const studioTargetItem = computed(() => {
  if (!studioTargetKey.value) return null
  return deliveries.value.find((item) => item.key === studioTargetKey.value) || null
})

const openVisualStudio = (item: PresentationDeliveryItem, slideIndex?: number) => {
  studioTargetKey.value = item.key
  studioInitialSlide.value = slideIndex
  studioOpen.value = true
}

// 监听 16:9 放映器 iframe 底部“精修此页配图”按钮发出的联动请求
const artifactStoreRef = getActivePinia() ? useArtifactStore() : null
if (artifactStoreRef) {
  watch(
    () => artifactStoreRef.pendingRevisualRequest,
    (req) => {
      if (!req) return
      const matched = deliveries.value.find(
        (d) =>
          d.status === 'success' &&
          (d.presentationId === req.presentationId ||
            (d.artifactId && d.artifactId === req.artifactId)),
      )
      if (!matched) return
      artifactStoreRef.consumePresentationRevisual()
      openVisualStudio(matched, req.slideIndex)
    },
  )
}

const handleRethemed = async (updated: PresentationDeliveryItem, msg: string) => {
  rethemedOverrides.value = {
    ...rethemedOverrides.value,
    [updated.key]: updated,
  }
  message.success(msg || '已免费切换演示文稿主题')
  await handlePreview(updated)
}

const handleRevisualUpdated = async (
  updated: PresentationDeliveryItem,
  msg: string,
  slideIndex: number,
) => {
  rethemedOverrides.value = {
    ...rethemedOverrides.value,
    [updated.key]: updated,
  }
  message.success(msg || '单页配图精修已完成')
  await handlePreview(updated, slideIndex)
}

const handlePreview = async (item: PresentationDeliveryItem, jumpToSlide?: number) => {
  if (!item.previewUrl || loadingPreviewKey.value === item.key) return
  loadingPreviewKey.value = item.key

  try {
    const html = await fetchPresentationPreviewHtml(item.previewUrl)
    if (getActivePinia()) {
      const artifactStore = useArtifactStore()
      artifactStore.registerOrUpdateArtifact({
        identifier: item.artifactId || item.presentationId,
        type: 'text/html',
        title: item.title,
        language: 'html',
        content: html,
        presentationId: item.presentationId,
        messageId: item.version > 1 ? `${props.messageId}:v${item.version}` : props.messageId,
        autoOpen: true,
      })
      if (typeof jumpToSlide === 'number') {
        artifactStore.requestPresentationSlideJump(jumpToSlide)
      }
    }
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : '加载演示稿预览失败')
  } finally {
    loadingPreviewKey.value = null
  }
}
</script>

<style scoped lang="scss">
.ppt-delivery-stack {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 10px;
  width: 100%;
}

.ppt-delivery-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  transition:
    border-color 0.18s ease,
    box-shadow 0.18s ease;

  &:hover {
    border-color: var(--erj-border-strong);
    box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04);
  }

  &.is-refunded,
  &.is-failed {
    border-color: #fecaca;
    background: var(--erj-coral-soft);

    .icon-badge {
      background: #fee2e2;
      color: var(--erj-error);
    }
  }
}

.card-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  flex: 1;
}

.icon-badge {
  width: 38px;
  height: 38px;
  border-radius: 9px;
  background: var(--erj-accent-soft);
  border: 1px solid var(--erj-accent-border);
  color: var(--erj-accent);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;

  .ppt-icon {
    font-size: 17px;
  }
}

.card-meta {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.ppt-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.version-chip {
  font-family: var(--erj-font-mono);
  font-size: 10.5px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--erj-accent-soft);
  color: #1d4ed8;
  border: 1px solid var(--erj-accent-border);
  flex-shrink: 0;
}

.telemetry-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 11.5px;
  color: var(--erj-ink-muted);
}

.mono-item {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex-shrink: 0;
}

.theme-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--erj-ink-secondary);
  white-space: nowrap;
  flex-shrink: 0;
}

.visual-chip {
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-accent, #2563eb);
  background: var(--erj-accent-soft, #eff6ff);
  border: 1px solid var(--erj-accent-border, #bfdbfe);
  border-radius: 5px;
  padding: 0 6px;
  white-space: nowrap;
  flex-shrink: 0;
}

.brand-chip {
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
  background: var(--erj-surface-subtle, #f1f5f9);
  border: 1px solid var(--erj-border, #cbd5e1);
  border-radius: 5px;
  padding: 0 6px;
  white-space: nowrap;
  flex-shrink: 0;
}

.free-retheme-chip {
  font-size: 11px;
  font-weight: 600;
  color: #047857;
  background: #ecfdf5;
  border: 1px solid #a7f3d0;
  border-radius: 5px;
  padding: 0 6px;
  white-space: nowrap;
}

.theme-dot {
  width: 7px;
  height: 7px;
  border-radius: 2px;
  display: inline-block;
  flex-shrink: 0;
}

.credit-chip {
  font-family: var(--erj-font-mono);
  font-size: 11px;
  padding: 1px 7px;
  border-radius: 5px;
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
  color: var(--erj-ink-secondary);
  white-space: nowrap;
  flex-shrink: 0;
}

.error-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 12px;
}

.error-desc {
  color: var(--erj-error);
}

.refund-chip {
  font-size: 11px;
  font-weight: 600;
  padding: 1px 8px;
  border-radius: 5px;
  background: var(--erj-mint-soft);
  color: var(--erj-mint-ink);
}

.card-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.action-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: var(--erj-radius-sm);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  text-decoration: none;
  white-space: nowrap;
  transition: all 0.16s var(--erj-ease-spring);

  &.is-primary {
    border: 1px solid var(--erj-accent);
    background: var(--erj-accent);
    color: var(--erj-surface);

    &:hover:not(:disabled) {
      background: #1d4ed8;
      border-color: #1d4ed8;
      transform: translateY(-1px);
    }

    &:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
  }

  &.is-secondary {
    border: 1px solid var(--erj-border);
    background: var(--erj-surface);
    color: var(--erj-ink-primary);

    &:hover {
      background: var(--erj-surface-subtle);
      border-color: var(--erj-border-strong);
      transform: translateY(-1px);
    }
  }
}

@container (max-width: 480px) {
  .ppt-delivery-card {
    flex-direction: column;
    align-items: flex-start;
  }

  .card-actions {
    width: 100%;
    justify-content: flex-end;
  }
}

@media (max-width: 640px) {
  .ppt-delivery-card {
    flex-direction: column;
    align-items: flex-start;
  }

  .card-actions {
    width: 100%;
    justify-content: flex-end;
  }
}
</style>
