<template>
  <section class="spotlight-grid" aria-label="精选推荐模型">
    <!-- 左卡：免费双引擎（1.5px 钴蓝细框微光 + 右侧直出主钮） -->
    <article class="spotlight-card spotlight-free">
      <div class="spotlight-row-layout">
        <div class="spotlight-copy">
          <span class="spotlight-eyebrow">免费双引擎 · 0 积分默认启用</span>
          <h2 class="spotlight-title">Conatus Free &amp; Nemotron 3 Ultra</h2>
          <p class="spotlight-desc">
            企业级多模态基础大模型与高吞吐长文本引擎，支持全功能免费调用
          </p>
          <div class="spotlight-chip-row">
            <button
              v-for="item in freeFeaturedModels"
              :key="item.modelId"
              type="button"
              class="spotlight-pill-chip"
              @click="emit('inspect', item)"
            >
              <span>{{ resolveDisplayShortName(item) }}</span>
              <span class="chip-meta">{{ formatTokenLength(item.contextLength) }}</span>
            </button>
            <button type="button" class="spotlight-pill-chip" @click="emit('filter-free')">
              全部 0 积分模型
            </button>
          </div>
        </div>

        <button
          type="button"
          class="btn-primary-cobalt"
          :disabled="!primaryFreeModel"
          @click="primaryFreeModel && emit('use', primaryFreeModel)"
        >
          <span>开始免费聊天</span>
          <ArrowRightOutlined />
        </button>
      </div>
    </article>

    <!-- 右卡：我的默认主力组合 -->
    <article class="spotlight-card spotlight-stack">
      <div class="spotlight-row-layout">
        <div class="spotlight-copy">
          <span class="spotlight-eyebrow">我的默认主力组合</span>
          <h2 class="spotlight-title">{{ stackHeadline }}</h2>
          <p class="spotlight-desc">
            当前对话默认调用组合，覆盖文本、深度推理与知识检索（已启用 {{ enabledChatCount }} 款）
          </p>
          <div class="spotlight-chip-row">
            <button
              v-for="item in enabledPreviewModels"
              :key="item.modelId"
              type="button"
              class="spotlight-pill-chip"
              @click="emit('inspect', item)"
            >
              <span>{{ resolveDisplayShortName(item) }}</span>
              <span class="chip-meta">{{ item.creditCost ?? 10 }} 积分</span>
            </button>
            <span v-if="enabledPreviewModels.length === 0" class="stack-empty-hint">
              点击下方开关启用常用模型
            </span>
          </div>
        </div>

        <button
          type="button"
          class="btn-status-ceramic"
          @click="emit('manage-enabled')"
        >
          已设为对话主力
        </button>
      </div>
    </article>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { ArrowRightOutlined } from '@ant-design/icons-vue'
import type { BackendAiModel } from '@/interface/model'
import { formatTokenLength, resolveDisplayShortName } from '../utils/modelPlazaFilter'

defineOptions({
  name: 'ModelSpotlightStrip',
})

const props = defineProps<{
  models: BackendAiModel[]
  enabledChatModels: BackendAiModel[]
}>()

const emit = defineEmits<{
  use: [model: BackendAiModel]
  inspect: [model: BackendAiModel]
  'filter-free': []
  'manage-enabled': []
}>()

const freeFeaturedModels = computed(() => {
  const preferredIds = [
    'qiniu/conatus-free',
    'nvidia/nemotron-3-ultra-550b-a55b0-free',
  ]
  const matched = preferredIds
    .map((id) => props.models.find((m) => m.modelId === id))
    .filter((m): m is BackendAiModel => Boolean(m))
  if (matched.length > 0) return matched
  return props.models
    .filter((m) => (m.category || 'chat') === 'chat' && Number(m.creditCost ?? 10) === 0)
    .slice(0, 2)
})

const primaryFreeModel = computed(() => freeFeaturedModels.value[0] || props.enabledChatModels[0] || null)
const enabledChatCount = computed(() => props.enabledChatModels.length)
const enabledPreviewModels = computed(() => props.enabledChatModels.slice(0, 3))
const stackHeadline = computed(() => {
  if (enabledPreviewModels.value.length === 0) return '自定义对话主力栈'
  return enabledPreviewModels.value.map((m) => resolveDisplayShortName(m)).join(' · ')
})
</script>

<style scoped lang="scss">
.spotlight-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
}

.spotlight-card {
  padding: 20px 24px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: 14px;
  box-shadow: var(--erj-shadow-card), var(--erj-highlight-inset);
  transition: border-color 0.2s var(--erj-ease-spring), box-shadow 0.2s var(--erj-ease-spring);

  &:hover {
    border-color: var(--erj-border-strong);
    box-shadow: var(--erj-shadow-card-hover), var(--erj-highlight-inset);
  }
}

.spotlight-free {
  border: 1.5px solid #93c5fd;
  background: linear-gradient(135deg, #ffffff 0%, #f6faff 100%);
  box-shadow:
    0 2px 6px rgba(37, 99, 235, 0.05),
    0 12px 28px -10px rgba(37, 99, 235, 0.14),
    var(--erj-highlight-inset);

  &:hover {
    border-color: #60a5fa;
  }
}

.spotlight-row-layout {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
}

.spotlight-copy {
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
  flex: 1;
}

.spotlight-eyebrow {
  font-size: 12px;
  font-weight: 600;
  color: var(--erj-ink-secondary);
}

.spotlight-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 19px;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.28;
  color: var(--erj-ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.spotlight-desc {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--erj-ink-muted);
}

.spotlight-chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 4px;
}

.spotlight-pill-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 10px;
  border-radius: var(--erj-radius-full);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  transition: border-color 0.15s ease, color 0.15s ease, background-color 0.15s ease;

  &:hover {
    border-color: var(--erj-accent-border);
    background: var(--erj-accent-soft);
    color: var(--erj-accent-hover);
  }
}

.chip-meta {
  font-family: var(--erj-font-mono);
  font-size: 10.5px;
  color: var(--erj-ink-subtle);
}

.stack-empty-hint {
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.btn-primary-cobalt {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 38px;
  padding: 0 18px;
  border-radius: 9px;
  border: 1px solid var(--erj-accent);
  background: var(--erj-accent);
  color: #ffffff;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  flex-shrink: 0;
  cursor: pointer;
  box-shadow: var(--erj-shadow-cta);
  transition: background-color 0.18s var(--erj-ease-spring), box-shadow 0.18s var(--erj-ease-spring), transform 0.18s var(--erj-ease-spring);

  &:hover:not(:disabled) {
    background: var(--erj-accent-hover);
    border-color: var(--erj-accent-hover);
    box-shadow: var(--erj-shadow-cta-hover);
    transform: translateY(-1px);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.btn-status-ceramic {
  display: inline-flex;
  align-items: center;
  height: 34px;
  padding: 0 14px;
  border-radius: 8px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-secondary);
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
  flex-shrink: 0;
  cursor: pointer;
  transition: border-color 0.16s ease, color 0.16s ease, background-color 0.16s ease;

  &:hover {
    border-color: var(--erj-accent-border);
    background: var(--erj-accent-soft);
    color: var(--erj-accent-hover);
  }
}

@media (max-width: 1120px) {
  .spotlight-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 640px) {
  .spotlight-row-layout {
    flex-direction: column;
    align-items: flex-start;
  }
}
</style>
