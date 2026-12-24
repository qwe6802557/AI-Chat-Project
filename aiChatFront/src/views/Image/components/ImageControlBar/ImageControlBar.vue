<template>
  <div class="image-control-bar-container">
    <div class="control-bar-card">
      <div class="input-row">
        <textarea
          ref="textareaRef"
          v-model="promptText"
          class="prompt-textarea"
          placeholder="输入画面描述，描述构图、光影与材质细节..."
          :rows="2"
          :disabled="props.loading"
          @keydown.enter.prevent="handleKeydown"
        />
      </div>

      <div class="params-row">
        <div class="params-left">
          <!-- 模型选择 -->
          <div class="param-capsule model-select-wrapper">
            <Sparkles class="param-capsule-icon" :size="13" :stroke-width="1.65" />
            <a-select
              v-model:value="selectedModel"
              size="small"
              class="param-select model-select"
              :bordered="false"
              :dropdown-match-select-width="false"
              :dropdown-style="{ minWidth: '180px' }"
              :disabled="props.loading"
            >
              <a-select-option
                v-for="opt in modelOptions"
                :key="opt.value"
                :value="opt.value"
              >
                {{ opt.label }}
              </a-select-option>
            </a-select>
          </div>

          <span class="params-divider" aria-hidden="true" />

          <!-- 数量内联分段胶囊 -->
          <div class="count-segmented" role="group" aria-label="生图数量">
            <button
              v-for="countOpt in [1, 2, 3, 4]"
              :key="countOpt"
              type="button"
              class="count-pill-btn"
              :class="{ active: selectedCount === countOpt }"
              :disabled="props.loading"
              @click="selectedCount = countOpt"
            >
              {{ countOpt }}x
            </button>
          </div>

          <!-- 宽高比选择 -->
          <div class="param-capsule">
            <a-select
              v-model:value="selectedAspectRatio"
              size="small"
              class="param-select ratio-select"
              :bordered="false"
              :dropdown-match-select-width="false"
              :dropdown-style="{ minWidth: '80px' }"
              :disabled="props.loading"
            >
              <a-select-option value="1:1">1:1</a-select-option>
              <a-select-option value="16:9">16:9</a-select-option>
              <a-select-option value="9:16">9:16</a-select-option>
              <a-select-option value="2:3">2:3</a-select-option>
              <a-select-option value="3:2">3:2</a-select-option>
              <a-select-option value="4:3">4:3</a-select-option>
              <a-select-option value="3:4">3:4</a-select-option>
            </a-select>
          </div>

          <!-- 分辨率选择 -->
          <div class="param-capsule">
            <a-select
              v-model:value="selectedResolution"
              size="small"
              class="param-select resolution-select"
              :bordered="false"
              :dropdown-match-select-width="false"
              :dropdown-style="{ minWidth: '64px' }"
              :disabled="props.loading"
            >
              <a-select-option value="1k">1K</a-select-option>
              <a-select-option value="2k">2K</a-select-option>
            </a-select>
          </div>

          <!-- 质量选择 -->
          <div class="param-capsule">
            <a-select
              v-model:value="selectedQuality"
              size="small"
              class="param-select quality-select"
              :bordered="false"
              :dropdown-match-select-width="false"
              :dropdown-style="{ minWidth: '100px' }"
              :disabled="props.loading"
            >
              <a-select-option value="medium">画质 均衡</a-select-option>
              <a-select-option value="low">画质 快速</a-select-option>
            </a-select>
          </div>
        </div>

        <div class="params-right">
          <span v-if="isCostLoading" class="cost-skeleton-pill" aria-label="正在加载生图计费">
            加载计费中…
          </span>
          <span v-else class="cost-estimate">
            消耗 {{ estimatedCost }} 积分
          </span>
          <StudioSubmitButton
            shape="circle"
            :active="canSubmit"
            :loading="props.loading"
            :title="props.loading ? '停止生成' : (canSubmit ? '生成图片 (Enter)' : '请输入画面描述')"
            @click="handleButtonClick"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Sparkles } from 'lucide-vue-next'
import StudioSubmitButton from '@/components/common/StudioSubmitButton.vue'
import type { CreateImageGenerationParams } from '@/interface/image'
import { useImageControlBar, type ImageControlBarProps } from './ImageControlBar'

defineOptions({
  name: 'ImageControlBar',
})

const props = defineProps<ImageControlBarProps>()

const emit = defineEmits<{
  submit: [params: CreateImageGenerationParams]
  stop: []
  'cost-change': [unitCreditCost: number]
}>()

const {
  textareaRef,
  promptText,
  selectedModel,
  selectedCount,
  selectedAspectRatio,
  selectedResolution,
  selectedQuality,
  modelOptions,
  canSubmit,
  isCostLoading,
  estimatedCost,
  handleKeydown,
  handleButtonClick,
  setFormValues,
  clearPrompt,
} = useImageControlBar(props, emit)

defineExpose({
  setFormValues,
  clearPrompt,
})
</script>

<style scoped lang="scss" src="./ImageControlBar.scss"></style>
