<template>
  <section class="spotlight-grid" aria-label="精选推荐模型">
    <!-- 左卡：免费双引擎（右侧叠加原生 2K 双翼冰晶棱镜 + 青绿冰蓝折射柔光） -->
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
import { computed } from 'vue'
import { ArrowRight } from 'lucide-vue-next'
import modelsDualEngineSculpture from '@/assets/visuals/models-dual-engine.webp'
import type { BackendAiModel } from '@/interface/model'
import { formatCompactCreditTag, formatTokenLength, resolveDisplayShortName } from '../utils/modelPlazaFilter'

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
</script>

<style scoped lang="scss">
.spotlight-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
}

.spotlight-card {
  position: relative;
  min-height: 254px;
  padding: 22px 26px;
  box-sizing: border-box;
  background: #ffffff;
  border: 1px solid #dfe1e3;
  border-radius: 14px;
  box-shadow: 0 4px 16px rgba(15, 23, 42, 0.035);
  overflow: hidden;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;

  &:hover {
    border-color: #cbd5e1;
    box-shadow: 0 8px 24px -8px rgba(15, 23, 42, 0.08);
  }
}

.spotlight-free {
  border: 1px solid #dfe1e3;
  background: radial-gradient(62% 84% at 84% 22%, #e8effd 0%, #effbf7 46%, #ffffff 100%);
  box-shadow: 0 4px 16px rgba(15, 23, 42, 0.035);

  &:hover {
    border-color: #cbd5e1;
  }
}

.spotlight-free-layout {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  height: 100%;
}

.spotlight-copy {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  flex: 1;
}

.spotlight-eyebrow {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.015em;
  color: var(--erj-ink-muted);

  &.is-free-eyebrow {
    color: #1a6048;
  }
}

.spotlight-title {
  margin: 0;
  font-family: var(--erj-font-display);
  font-size: 23px;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.24;
  color: #0f172a;

  &.is-stack-title {
    font-size: 16.5px;
    line-height: 1.25;
  }
}

.spotlight-desc {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--erj-ink-muted);
}

.spotlight-chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.spotlight-pill-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 10px;
  border-radius: var(--erj-radius-full);
  border: 1px solid var(--erj-border);
  background: rgba(255, 255, 255, 0.9);
  color: var(--erj-ink-secondary);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  transition: border-color 0.15s ease, color 0.15s ease, background-color 0.15s ease;

  &.is-emerald {
    background: #ebf7f3;
    border-color: rgba(167, 243, 208, 0.85);
    color: #1a6048;
    font-weight: 600;

    .chip-meta {
      color: #059669;
    }
  }

  &:hover {
    border-color: var(--erj-accent-border);
    background: var(--erj-accent-soft);
    color: var(--erj-accent-hover);
  }
}

.chip-meta {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 10.5px;
  color: var(--erj-ink-subtle);
}

.spotlight-cta-row {
  margin-top: 6px;
}

.spotlight-sculpture-well {
  width: 184px;
  height: 184px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  overflow: hidden;
}

.spotlight-sculpture-img {
  width: 176px;
  height: 178px;
  object-fit: contain;
  display: block;
  filter: drop-shadow(0 12px 22px rgba(37, 99, 235, 0.09));
  transition: transform 0.35s var(--erj-ease-spring);
}

.spotlight-free:hover .spotlight-sculpture-img {
  transform: translateY(-3px) scale(1.02);
}

.spotlight-stack {
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  gap: 10px;
}

.stack-header-row {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
}

.stack-subtitle {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: #64748b;
}

.stack-rank-list {
  list-style: none;
  margin: 2px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
}

.stack-rank-item {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 41px;
  padding: 0 4px;
  box-sizing: border-box;
  border-bottom: 1px solid #f1f5f9;
  border-radius: 6px;
  cursor: pointer;
  transition: background-color 0.14s ease;

  &:last-child {
    border-bottom: none;
  }

  &:hover {
    background: #f8fafc;
  }
}

.stack-footer-row {
  margin-top: auto;
  padding-top: 4px;
  display: flex;
  align-items: center;
}

.rank-badge {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  background: #f1f5f9;
  color: var(--erj-ink-secondary);
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.rank-name {
  flex: 1;
  min-width: 0;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rank-meta {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11.5px;
  color: var(--erj-ink-muted);
  white-space: nowrap;
}

.stack-empty-hint {
  margin: 12px 0 0;
  font-size: 12.5px;
  color: var(--erj-ink-muted);
}

.btn-primary-cobalt {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 34px;
  padding: 0 16px;
  border-radius: 8px;
  border: 1px solid #2563eb;
  background: #2563eb;
  color: #ffffff;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  flex-shrink: 0;
  cursor: pointer;
  box-shadow: 0 2px 8px rgba(37, 99, 235, 0.22);
  transition: background-color 0.16s ease, box-shadow 0.16s ease, transform 0.14s ease;

  &:hover:not(:disabled) {
    background: linear-gradient(180deg, #1d4ed8 0%, #1e40af 100%);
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
  height: 30px;
  padding: 0 12px;
  border-radius: 7px;
  border: 1px solid #dfe3ea;
  background: #ffffff;
  color: #334155;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  flex-shrink: 0;
  cursor: pointer;
  transition: border-color 0.15s ease, color 0.15s ease, background-color 0.15s ease;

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
  .spotlight-free-layout {
    flex-direction: column;
    align-items: flex-start;
  }

  .spotlight-sculpture-well {
    display: none;
  }
}
</style>
