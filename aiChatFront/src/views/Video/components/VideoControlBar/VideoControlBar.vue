<template>
  <div class="video-control-bar-container">
    <div class="control-bar-card">
      <!-- 提示词输入与主要操作 -->
      <div class="input-row">
        <!-- 附带参考图预览胶囊 (如果用户上传或提供了参考图) -->
        <div v-if="referenceImageUrl" class="reference-image-chip">
          <img :src="resolveMediaUrl(referenceImageUrl)" alt="参考图" class="chip-thumb" />
          <span class="chip-label">参考图</span>
          <button
            type="button"
            class="chip-remove-btn"
            title="移除参考图"
            :disabled="props.loading"
            @click="handleRemoveImage"
          >
            <X :size="12" :stroke-width="1.9" />
          </button>
        </div>

        <textarea
          ref="textareaRef"
          v-model="promptText"
          class="prompt-textarea"
          placeholder="描述你想要生成的动态视频镜头..."
          :rows="2"
          :disabled="props.loading"
          @keydown.enter.exact.prevent="handleKeydown"
        />
      </div>

      <!-- 参数配置胶囊栏 -->
      <div class="params-row">
        <div class="params-left">
          <!-- 模型类型指示胶囊（自动根据是否有参考图切换 T2V / I2V） -->
          <div class="param-capsule model-capsule" :title="rawModelId">
            <Film class="param-capsule-icon" :size="13" :stroke-width="1.65" />
            <span class="model-name-text">{{ activeModelLabel }}</span>
            <span class="model-dot-sep" aria-hidden="true">·</span>
            <span class="model-badge-tag">{{ referenceImageUrl ? '图生视频' : '文生视频' }}</span>
          </div>

          <!-- 上传参考图按钮 -->
          <input
            ref="fileInputRef"
            type="file"
            accept="image/*"
            style="display: none;"
            @change="handleFileSelected"
          />

          <a-tooltip :title="referenceImageUrl ? '已设置参考图' : '上传参考图 (自动切换为图生视频)'">
            <button
              type="button"
              :class="['param-capsule', 'btn-capsule', { 'has-image': !!referenceImageUrl }]"
              :disabled="props.loading || uploadingImage"
              @click="triggerFileInput"
            >
              <Loader2 v-if="uploadingImage" class="param-capsule-icon is-spinning" :size="13" :stroke-width="1.8" />
              <ImagePlus v-else class="param-capsule-icon" :size="13" :stroke-width="1.65" />
              <span>{{ referenceImageUrl ? '更换参考图' : '添加参考图' }}</span>
            </button>
          </a-tooltip>

          <!-- 宽高比选择胶囊 -->
          <div class="param-capsule ratio-capsule">
            <a-select
              v-model:value="selectedAspectRatio"
              size="small"
              class="param-select ratio-select"
              :bordered="false"
              :dropdown-match-select-width="false"
              :dropdown-style="{ minWidth: '90px' }"
              :disabled="props.loading"
            >
              <a-select-option value="16:9">16:9 横屏</a-select-option>
              <a-select-option value="9:16">9:16 竖屏</a-select-option>
              <a-select-option value="1:1">1:1 方形</a-select-option>
            </a-select>
          </div>
        </div>

        <div class="params-right">
          <span class="credit-cost-text">单次 200 积分</span>
          <StudioSubmitButton
            shape="square"
            :active="canSubmit"
            :loading="props.loading"
            :supports-stop="false"
            :title="props.loading ? '视频生成中...' : (canSubmit ? '生成视频 (Enter)' : '请输入视频描述')"
            @click="handleSubmit"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Film, ImagePlus, Loader2, X } from 'lucide-vue-next'
import StudioSubmitButton from '@/components/common/StudioSubmitButton.vue'
import type { CreateVideoGenerationParams } from '@/interface/video'
import { useVideoControlBar, type VideoControlBarProps } from './VideoControlBar'

defineOptions({
  name: 'VideoControlBar',
})

const props = defineProps<VideoControlBarProps>()

const emit = defineEmits<{
  submit: [params: CreateVideoGenerationParams]
}>()

const {
  promptText,
  referenceImageUrl,
  selectedAspectRatio,
  uploadingImage,
  textareaRef,
  fileInputRef,
  canSubmit,
  rawModelId,
  activeModelLabel,
  resolveMediaUrl,
  triggerFileInput,
  handleFileSelected,
  handleRemoveImage,
  handleKeydown,
  handleSubmit,
  clearPrompt,
  setFormValues,
} = useVideoControlBar(props, emit)

defineExpose({
  clearPrompt,
  setFormValues,
  activeModelLabel,
})
</script>

<style scoped lang="scss" src="./VideoControlBar.scss"></style>
