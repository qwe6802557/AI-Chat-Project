<template>
  <section class="spotlight-grid" aria-label="精选推荐模型">
    <!-- 左侧 58%：零积分双引擎 -->
    <article class="spotlight-card spotlight-free">
      <div class="spotlight-free-layout">
        <div class="spotlight-free-main">
          <div class="spotlight-top-row">
            <span class="spotlight-eyebrow is-mint">FREE DUAL-ENGINE · 0 积分畅用</span>
            <span class="spotlight-metric">2 款零消耗主力已就绪</span>
          </div>

          <h2 class="spotlight-title">零积分长上下文与深度推理双引擎</h2>
          <p class="spotlight-desc">
            默认直接开启 1M 上下文旗舰 <strong>Conatus Free</strong> 与 550B 深度思考引擎
            <strong>Nemotron 3 Ultra</strong>，面向全员免费开放，不消耗每日积分。
          </p>

          <div class="spotlight-chip-row">
            <button
              v-for="item in freeFeaturedModels"
              :key="item.modelId"
              type="button"
              class="spotlight-model-chip"
              @click="emit('inspect', item)"
            >
              <span class="chip-dot" />
              <span class="chip-name">{{ resolveDisplayShortName(item) }}</span>
              <span class="chip-meta">{{ formatTokenLength(item.contextLength) }}</span>
            </button>
          </div>

          <div class="spotlight-actions">
            <button
              type="button"
              class="btn-primary-cobalt"
              :disabled="!primaryFreeModel"
              @click="primaryFreeModel && emit('use', primaryFreeModel)"
            >
              <span>使用 Conatus Free 对话</span>
              <ArrowRightOutlined />
            </button>
            <button
              type="button"
              class="btn-ghost-slate"
              @click="emit('filter-free')"
            >
              查看全部 0 积分模型
            </button>
          </div>
        </div>

        <div class="spotlight-visual-stage" aria-hidden="true">
          <div class="spotlight-visual-halo" />
          <img
            :src="modelsDualEngineSculpture"
            alt=""
            class="spotlight-sculpture-img"
            width="380"
            height="250"
          />
        </div>
      </div>
    </article>

    <!-- 右侧 42%：默认主力模型栈 -->
    <article class="spotlight-card spotlight-stack">
      <div class="spotlight-top-row">
        <span class="spotlight-eyebrow is-cobalt">MY CHAT STACK · 个性化对话清单</span>
        <span class="spotlight-count-pill">已启用 {{ enabledChatCount }} 款对话</span>
      </div>

      <h2 class="spotlight-title">我的常用对话主力栈</h2>
      <p class="spotlight-desc">
        你在模型广场开启并排序的对话模型，将实时同步为对话页顶部下拉框的简洁展示顺序。
      </p>

      <div class="stack-ordered-list">
        <button
          v-for="(item, idx) in enabledPreviewModels"
          :key="item.modelId"
          type="button"
          class="stack-item-pill"
          @click="emit('inspect', item)"
        >
          <span class="stack-rank">#{{ idx + 1 }}</span>
          <span class="stack-name">{{ resolveDisplayShortName(item) }}</span>
          <span class="stack-credit">{{ item.creditCost ?? 10 }} 积分</span>
        </button>
        <span v-if="enabledPreviewModels.length === 0" class="stack-empty-hint">
          当前未启用任何对话模型，点击下方卡片开关或恢复默认 6 款即可立即开启。
        </span>
      </div>

      <div class="spotlight-actions">
        <button
          type="button"
          class="btn-link-cobalt"
          @click="emit('manage-enabled')"
        >
          <span>管理我的启用顺序</span>
          <ArrowRightOutlined />
        </button>
      </div>
    </article>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { ArrowRightOutlined } from '@ant-design/icons-vue'
import modelsDualEngineSculpture from '@/assets/visuals/models-dual-engine.webp'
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
const enabledPreviewModels = computed(() => props.enabledChatModels.slice(0, 4))
</script>

<style scoped lang="scss">
.spotlight-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.38fr) minmax(0, 1fr);
  gap: 16px;
}

.spotlight-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 22px 24px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-xl);
  box-shadow: var(--erj-shadow-card), var(--erj-highlight-inset);
  transition: border-color 0.22s var(--erj-ease-spring), box-shadow 0.22s var(--erj-ease-spring);

  &:hover {
    border-color: var(--erj-border-strong);
    box-shadow: var(--erj-shadow-card-hover), var(--erj-highlight-inset);
  }
}

.spotlight-free {
  border-color: var(--erj-accent-border);
  background: linear-gradient(135deg, #ffffff 0%, #f4f8ff 100%);
  overflow: hidden;

  &:hover {
    border-color: #93c5fd;

    .spotlight-sculpture-img {
      transform: translateY(-3px) scale(1.02);
    }
  }
}

.spotlight-free-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 176px;
  align-items: center;
  gap: 18px;
  height: 100%;
}

.spotlight-free-main {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
  min-width: 0;
}

.spotlight-visual-stage {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  padding: 6px 0;
  user-select: none;
}

.spotlight-visual-halo {
  position: absolute;
  width: 170px;
  height: 120px;
  border-radius: 9999px;
  background: radial-gradient(
    ellipse at center,
    rgba(37, 99, 235, 0.14) 0%,
    rgba(5, 150, 105, 0.06) 45%,
    rgba(255, 255, 255, 0) 74%
  );
  filter: blur(10px);
}

.spotlight-sculpture-img {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 176px;
  height: auto;
  display: block;
  filter: drop-shadow(0 14px 20px rgba(11, 18, 32, 0.11));
  transition: transform 0.4s var(--erj-ease-spring);
}

.spotlight-top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.spotlight-eyebrow {
  font-family: var(--erj-font-mono);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
  padding: 2px 8px;
  border-radius: 4px;

  &.is-mint {
    color: var(--erj-mint-ink);
    background: var(--erj-mint-soft);
    border: 1px solid #a7f3d0;
  }

  &.is-cobalt {
    color: var(--erj-accent);
    background: var(--erj-accent-soft);
    border: 1px solid var(--erj-accent-border);
  }
}

.spotlight-metric,
.spotlight-count-pill {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.spotlight-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.3;
  color: var(--erj-ink-primary);
}

.spotlight-desc {
  margin: 0;
  font-size: 13px;
  line-height: 1.55;
  color: var(--erj-ink-muted);

  strong {
    color: var(--erj-ink-primary);
    font-weight: 600;
  }
}

.spotlight-chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.spotlight-model-chip {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 30px;
  padding: 0 10px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-md);
  color: var(--erj-ink-primary);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.16s ease, background-color 0.16s ease;

  &:hover {
    border-color: var(--erj-accent);
    background: var(--erj-accent-soft);
  }
}

.chip-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--erj-mint);
}

.chip-meta {
  font-family: var(--erj-font-mono);
  font-size: 11px;
  font-weight: 500;
  color: var(--erj-ink-muted);
}

.stack-ordered-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.stack-item-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 9px;
  background: var(--erj-canvas);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-sm);
  font-size: 12px;
  color: var(--erj-ink-primary);
  cursor: pointer;
  transition: border-color 0.15s ease, color 0.15s ease;

  &:hover {
    border-color: var(--erj-accent);
    color: var(--erj-accent);
  }
}

.stack-rank {
  font-family: var(--erj-font-mono);
  font-size: 10.5px;
  font-weight: 700;
  color: var(--erj-accent);
}

.stack-name {
  font-weight: 600;
}

.stack-credit {
  font-family: var(--erj-font-mono);
  font-size: 10.5px;
  color: var(--erj-ink-muted);
}

.stack-empty-hint {
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.spotlight-actions {
  margin-top: auto;
  padding-top: 4px;
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.btn-primary-cobalt {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 36px;
  padding: 0 15px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-accent);
  background: var(--erj-accent);
  color: #ffffff;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: var(--erj-shadow-cta);
  transition: background-color 0.18s var(--erj-ease-spring), border-color 0.18s var(--erj-ease-spring), box-shadow 0.18s var(--erj-ease-spring), transform 0.18s var(--erj-ease-spring);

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

.btn-ghost-slate {
  display: inline-flex;
  align-items: center;
  height: 34px;
  padding: 0 12px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-secondary);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: border-color 0.16s ease, color 0.16s ease;

  &:hover {
    border-color: var(--erj-border-strong);
    color: var(--erj-ink-primary);
  }
}

.btn-link-cobalt {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--erj-accent);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;

  &:hover {
    color: var(--erj-accent-hover);
  }
}

@media (max-width: 1024px) {
  .spotlight-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 680px) {
  .spotlight-free-layout {
    grid-template-columns: 1fr;
  }

  .spotlight-visual-stage {
    order: -1;
    padding: 0;
  }

  .spotlight-sculpture-img {
    max-width: 150px;
  }
}
</style>
