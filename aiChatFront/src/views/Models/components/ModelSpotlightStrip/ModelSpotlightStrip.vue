<template>
  <section class="spotlight-grid" aria-label="精选推荐模型">
    <!-- 左卡：免费双引擎 -->
    <article class="spotlight-card spotlight-free">
      <div class="spotlight-free-layout">
        <div class="spotlight-copy">
          <span class="spotlight-eyebrow is-free-eyebrow">免费旗舰双引擎</span>
          <h2 class="spotlight-title">Conatus Free &amp;<br />Nemotron 3 Ultra</h2>
          <div class="spotlight-chip-row">
            <button
              type="button"
              class="spotlight-pill-chip is-emerald"
              @click="emit('filter-free')"
            >
              <span>0 积分免费</span>
            </button>
            <button
              v-if="primaryFreeModel"
              type="button"
              class="spotlight-pill-chip is-emerald"
              @click="emit('inspect', primaryFreeModel)"
            >
              <span>{{ formatTokenLength(primaryFreeModel.contextLength) }} 上下文</span>
            </button>
          </div>
          <p class="spotlight-desc">
            企业级多模态与高吞吐长文本引擎，全功能免费调用
          </p>
          <div class="spotlight-cta-row">
            <button
              type="button"
              class="btn-primary-cobalt"
              :disabled="!primaryFreeModel"
              @click="primaryFreeModel && emit('use', primaryFreeModel)"
            >
              <span>开启并对话</span>
              <ArrowRight :size="14" :stroke-width="1.8" />
            </button>
          </div>
        </div>

        <div class="spotlight-sculpture-well" aria-hidden="true">
          <img
            :src="modelsDualEngineSculpture"
            alt=""
            class="spotlight-sculpture-img"
            width="455"
            height="460"
          />
        </div>
      </div>
    </article>

    <!-- 右卡：我的默认主力清单 -->
    <article class="spotlight-card spotlight-stack">
      <div class="stack-header-row">
        <h2 class="spotlight-title is-stack-title">我的默认主力清单</h2>
        <span class="stack-subtitle">已启用 {{ enabledChatCount }} 款对话主力</span>
      </div>

      <ol v-if="enabledPreviewModels.length > 0" class="stack-rank-list">
        <li
          v-for="(item, idx) in enabledPreviewModels"
          :key="item.modelId"
          class="stack-rank-item"
          @click="emit('inspect', item)"
        >
          <span class="rank-badge">{{ idx + 1 }}</span>
          <span class="rank-name">{{ resolveDisplayShortName(item) }}</span>
          <span class="rank-meta">
            {{ formatCompactCreditTag(item.creditCost, item.billingMode, item.plazaMeta) }}
            · {{ formatTokenLength(item.contextLength) }}
          </span>
        </li>
      </ol>
      <p v-else class="stack-empty-hint">
        点击下方开关启用常用模型，即可同步至对话工作台快捷列表
      </p>

      <div class="stack-footer-row">
        <button
          type="button"
          class="btn-status-ceramic"
          @click="emit('manage-enabled')"
        >
          调整对话顺序
        </button>
      </div>
    </article>
  </section>
</template>

<script setup lang="ts">
import { ArrowRight } from 'lucide-vue-next'
import modelsDualEngineSculpture from '@/assets/visuals/models-dual-engine.webp'
import type { BackendAiModel } from '@/interface/model'
import {
  useModelSpotlightStrip,
  type ModelSpotlightStripProps,
} from './ModelSpotlightStrip'

defineOptions({
  name: 'ModelSpotlightStrip',
})

const props = defineProps<ModelSpotlightStripProps>()

const emit = defineEmits<{
  use: [model: BackendAiModel]
  inspect: [model: BackendAiModel]
  'filter-free': []
  'manage-enabled': []
}>()

const {
  primaryFreeModel,
  enabledChatCount,
  enabledPreviewModels,
  formatCompactCreditTag,
  formatTokenLength,
  resolveDisplayShortName,
} = useModelSpotlightStrip(props)
</script>

<style scoped lang="scss" src="./ModelSpotlightStrip.scss"></style>
