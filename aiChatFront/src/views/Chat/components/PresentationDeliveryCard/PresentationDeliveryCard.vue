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

          <PresentationTelemetryBadges v-if="item.status === 'success'" :item="item" />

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
          title="0 积分在线微调标题、要点、演讲词与页面排序"
          data-testid="open-content-editor"
          @click="openContentEditor(item)"
        >
          <EditOutlined />
          <span>微调文案</span>
        </button>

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

    <SlideContentEditorDrawer
      v-model:open="editorOpen"
      :item="editorTargetItem"
      :initial-slide-index="editorInitialSlide"
      @updated="handleContentEdited"
    />
  </div>
</template>

<script setup lang="ts">
import {
  DownloadOutlined,
  EditOutlined,
  ExclamationCircleOutlined,
  FilePptOutlined,
  LoadingOutlined,
  PictureOutlined,
  PlayCircleOutlined,
} from '@ant-design/icons-vue'
import PresentationRethemePopover from '../Presentation/PresentationRethemePopover.vue'
import PresentationTelemetryBadges from '../Presentation/PresentationTelemetryBadges.vue'
import SlideContentEditorDrawer from '../Presentation/SlideContentEditorDrawer'
import SlideVisualStudioDrawer from '../Presentation/SlideVisualStudioDrawer'
import {
  usePresentationDeliveryCard,
  type PresentationDeliveryCardProps,
} from './PresentationDeliveryCard'

defineOptions({
  name: 'PresentationDeliveryCard',
})

const props = defineProps<PresentationDeliveryCardProps>()

const {
  loadingPreviewKey,
  studioOpen,
  studioInitialSlide,
  editorOpen,
  editorInitialSlide,
  deliveries,
  studioTargetItem,
  editorTargetItem,
  openVisualStudio,
  openContentEditor,
  handleRethemed,
  handleRevisualUpdated,
  handleContentEdited,
  handlePreview,
  resolveApiAssetUrl,
} = usePresentationDeliveryCard(props)
</script>

<style scoped lang="scss" src="./PresentationDeliveryCard.scss"></style>
