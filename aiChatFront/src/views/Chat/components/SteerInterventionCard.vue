<template>
  <div v-if="steers && steers.length > 0" class="steer-interventions-container">
    <div
      v-for="(item, idx) in steers"
      :key="item.id || idx"
      class="steer-item"
    >
      <div class="steer-badge">
        <svg class="steer-icon" viewBox="0 0 16 16" fill="currentColor">
          <path d="M9.5 1.5L3 9h4.5L6.5 14.5 13 7H8.5L9.5 1.5z" />
        </svg>
        <span class="steer-step">Step {{ item.loopIndex }}</span>
      </div>
      <div class="steer-content">
        <span class="steer-label">即时干预:</span>
        <span class="steer-text">{{ item.message }}</span>
      </div>
      <div class="steer-time">
        {{ formatTime(item.timestamp) }}
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
interface SteerItem {
  id: string
  message: string
  loopIndex: number
  timestamp: number
}

defineProps<{
  steers?: SteerItem[]
}>()

const formatTime = (ts: number): string => {
  if (!ts) return ''
  const d = new Date(ts)
  const pad = (n: number) => n.toString().padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}
</script>

<style scoped>
.steer-interventions-container {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 6px 0 10px 0;
  width: 100%;
}

.steer-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
  border-left: 2px solid var(--erj-accent);
  border-radius: 6px;
  font-size: 12px;
  color: var(--erj-ink-secondary);
  transition: all 0.2s var(--erj-ease-spring);
}

.steer-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  background: var(--erj-accent-soft);
  color: var(--erj-accent);
  border: 1px solid var(--erj-accent-border);
  border-radius: 4px;
  font-size: 11px;
  font-weight: 500;
  flex-shrink: 0;
}

.steer-icon {
  width: 11px;
  height: 11px;
}

.steer-step {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
}

.steer-content {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
}

.steer-label {
  color: var(--erj-ink-muted);
  font-weight: 500;
  flex-shrink: 0;
}

.steer-text {
  color: var(--erj-ink-primary);
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.steer-time {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  color: var(--erj-ink-subtle);
  flex-shrink: 0;
}
</style>
