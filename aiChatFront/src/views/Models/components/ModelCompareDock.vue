<template>
  <transition name="dock-rise">
    <div v-if="models.length > 0" class="compare-dock" role="region" aria-label="模型对比栏">
      <div class="dock-left">
        <span class="dock-label">已选择 {{ models.length }} / 3 个模型进行对比</span>
        <div class="dock-chips">
          <span v-for="item in models" :key="item.modelId" class="dock-chip">
            <span class="dock-chip-name">{{ resolveDisplayShortName(item) }}</span>
            <button
              type="button"
              class="dock-chip-remove"
              :aria-label="`移除对比 ${resolveDisplayShortName(item)}`"
              @click="emit('remove', item.modelId)"
            >
              <X :size="12" :stroke-width="1.9" />
            </button>
          </span>
        </div>
      </div>

      <div class="dock-actions">
        <button type="button" class="dock-clear-btn" @click="emit('clear')">清空</button>
        <button
          type="button"
          class="dock-open-btn"
          :disabled="models.length < 2"
          @click="emit('open-compare')"
        >
          <span>开始参数对比</span>
          <ArrowRight :size="14" :stroke-width="1.8" />
        </button>
      </div>
    </div>
  </transition>
</template>

<script setup lang="ts">
import { ArrowRight, X } from 'lucide-vue-next'
import type { BackendAiModel } from '@/interface/model'
import { resolveDisplayShortName } from '../utils/modelPlazaFilter'

defineOptions({
  name: 'ModelCompareDock',
})

defineProps<{
  models: BackendAiModel[]
}>()

const emit = defineEmits<{
  remove: [modelId: string]
  clear: []
  'open-compare': []
}>()
</script>

<style scoped lang="scss">
.compare-dock {
  position: fixed;
  left: 50%;
  bottom: 20px;
  transform: translateX(-50%);
  z-index: 40;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  max-width: calc(100vw - 32px);
  min-height: 52px;
  padding: 9px 16px;
  background: var(--erj-surface);
  border: 1px solid #e0e2e6;
  border-radius: 14px;
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.1), var(--erj-highlight-inset);
}

.dock-left {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  min-width: 0;
}

.dock-label {
  font-family: var(--erj-font-mono);
  font-size: 11.5px;
  font-weight: 700;
  color: var(--erj-ink-primary);
  white-space: nowrap;
}

.dock-chips {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.dock-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  color: var(--erj-ink-primary);
  font-size: 12px;
  font-weight: 500;
}

.dock-chip-name {
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dock-chip-remove {
  display: inline-flex;
  align-items: center;
  border: none;
  background: transparent;
  color: var(--erj-accent);
  font-size: 10px;
  padding: 0;
  cursor: pointer;

  &:hover {
    color: var(--erj-ink-primary);
  }
}

.dock-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.dock-clear-btn {
  height: 32px;
  padding: 0 10px;
  border-radius: var(--erj-radius-sm);
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  color: var(--erj-ink-muted);
  font-size: 12px;
  cursor: pointer;

  &:hover {
    color: var(--erj-ink-primary);
    border-color: var(--erj-border-strong);
  }
}

.dock-open-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 15px;
  border-radius: var(--erj-radius-md);
  border: 1px solid var(--erj-accent);
  background: var(--erj-accent);
  color: #ffffff;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: var(--erj-shadow-cta);
  transition: background-color 0.18s var(--erj-ease-spring), box-shadow 0.18s var(--erj-ease-spring);

  &:hover:not(:disabled) {
    background: var(--erj-accent-hover);
    box-shadow: var(--erj-shadow-cta-hover);
  }

  &:disabled {
    opacity: 0.45;
    box-shadow: none;
    cursor: not-allowed;
  }
}

.dock-rise-enter-active,
.dock-rise-leave-active {
  transition: opacity 0.2s ease, transform 0.2s var(--erj-ease-spring);
}

.dock-rise-enter-from,
.dock-rise-leave-to {
  opacity: 0;
  transform: translate(-50%, 16px);
}
</style>
