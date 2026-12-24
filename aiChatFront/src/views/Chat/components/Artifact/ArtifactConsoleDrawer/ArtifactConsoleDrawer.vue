<template>
  <div class="artifact-console-drawer" :class="{ 'is-expanded': isExpanded }">
    <!-- 控制台底部常驻状态条 -->
    <div class="console-status-bar" @click="toggleExpanded">
      <div class="status-left">
        <CodeOutlined class="console-icon" />
        <span class="console-title">控制台</span>

        <!-- 错误计数 -->
        <span v-if="errorCount > 0" class="badge-pill error">
          <span class="dot"></span>
          {{ errorCount }} 错误
        </span>

        <!-- 警告计数 -->
        <span v-if="warnCount > 0" class="badge-pill warn">
          <span class="dot"></span>
          {{ warnCount }} 警告
        </span>

        <!-- 普通日志计数 -->
        <span v-if="logCount > 0" class="badge-pill log">
          {{ logCount }} 日志
        </span>

        <span v-if="entries.length === 0" class="badge-pill clean">
          正常
        </span>
      </div>

      <div class="status-right" @click.stop>
        <button
          v-if="entries.length > 0"
          type="button"
          class="btn-clear"
          title="清空控制台日志"
          @click="emit('clear')"
        >
          <ClearOutlined />
          <span>清空</span>
        </button>

        <button
          type="button"
          class="btn-toggle"
          :title="isExpanded ? '收起控制台' : '展开控制台'"
          @click="toggleExpanded"
        >
          <DownOutlined v-if="isExpanded" />
          <UpOutlined v-else />
        </button>
      </div>
    </div>

    <!-- 展开后的日志详细面板 -->
    <div v-if="isExpanded" class="console-panel-body">
      <!-- 过滤器工具条 -->
      <div class="filter-toolbar">
        <div class="filter-tabs">
          <button
            type="button"
            class="filter-btn"
            :class="{ active: activeFilter === 'all' }"
            @click="activeFilter = 'all'"
          >
            全部 ({{ entries.length }})
          </button>
          <button
            type="button"
            class="filter-btn"
            :class="{ active: activeFilter === 'error' }"
            @click="activeFilter = 'error'"
          >
            错误 ({{ errorCount }})
          </button>
          <button
            type="button"
            class="filter-btn"
            :class="{ active: activeFilter === 'warn' }"
            @click="activeFilter = 'warn'"
          >
            警告 ({{ warnCount }})
          </button>
          <button
            type="button"
            class="filter-btn"
            :class="{ active: activeFilter === 'log' }"
            @click="activeFilter = 'log'"
          >
            日志 ({{ logCount }})
          </button>
        </div>
      </div>

      <!-- 日志列表 -->
      <div ref="logContainerRef" class="log-entries-scroll">
        <template v-if="filteredEntries.length > 0">
          <div
            v-for="item in filteredEntries"
            :key="item.id"
            class="log-row"
            :class="`is-${item.level}`"
          >
            <span class="log-time">{{ formatTime(item.time) }}</span>
            <span class="log-level-tag" :class="item.level">{{ item.level.toUpperCase() }}</span>
            <pre class="log-message">{{ item.message }}</pre>
          </div>
        </template>
        <div v-else class="console-empty">
          <CheckCircleOutlined class="empty-icon" />
          <span>{{ entries.length === 0 ? '暂无控制台日志输出' : '当前筛选分类下无日志' }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  CheckCircleOutlined,
  ClearOutlined,
  CodeOutlined,
  DownOutlined,
  UpOutlined,
} from '@ant-design/icons-vue'
import {
  useArtifactConsoleDrawer,
  type ArtifactConsoleDrawerProps,
} from './ArtifactConsoleDrawer'

defineOptions({
  name: 'ArtifactConsoleDrawer',
})

const props = defineProps<ArtifactConsoleDrawerProps>()

const emit = defineEmits<{
  clear: []
}>()

const {
  isExpanded,
  activeFilter,
  logContainerRef,
  errorCount,
  warnCount,
  logCount,
  filteredEntries,
  toggleExpanded,
  formatTime,
} = useArtifactConsoleDrawer(props)
</script>

<style scoped lang="scss" src="./ArtifactConsoleDrawer.scss"></style>
