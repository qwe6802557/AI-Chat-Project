<template>
  <transition name="queue-card-fade">
    <div v-if="queuedMessages.length > 0" class="queued-messages-wrapper">
      <div class="queued-card">
        <!-- 头部标题栏 -->
        <div class="card-header" @click="toggleCollapse">
          <div class="header-left">
            <span class="header-title">排队待发消息</span>
            <span class="count-badge">{{ queuedMessages.length }}</span>
            <span v-if="isPaused" class="header-subtitle paused-hint">
              已暂停自动发送 · 可手动点击发送
            </span>
            <span v-else class="header-subtitle">
              将在当前回答生成结束后自动发送
            </span>
          </div>

          <div class="header-right">
            <button
              v-if="isPaused"
              type="button"
              class="resume-btn"
              title="恢复队列自动发送"
              @click.stop="emit('resume-queue')"
            >
              继续自动发送
            </button>

            <button
              v-if="queuedMessages.length > 1"
              type="button"
              class="collapse-btn"
              :title="isCollapsed ? '展开所有排队项' : '收起排队项'"
              @click.stop="toggleCollapse"
            >
              <DownOutlined :class="['chevron-icon', { rotated: !isCollapsed }]" />
            </button>
          </div>
        </div>

        <!-- 队列列表项 -->
        <div class="card-body">
          <transition-group name="queue-item" tag="div" class="items-list">
            <div
              v-for="(item, index) in visibleItems"
              :key="item.id"
              class="queued-item-row"
            >
              <div class="item-content-col">
                <div class="item-text-line">
                  <span v-if="queuedMessages.length > 1" class="item-index-num">#{{ index + 1 }}</span>
                  <span class="prompt-text-preview" :title="item.prompt">{{ item.prompt }}</span>
                </div>

                <!-- 辅助配置胶囊 (附件/联网/知识库) -->
                <div v-if="hasItemMeta(item)" class="item-meta-chips">
                  <span v-if="getAttachmentCount(item) > 0" class="meta-chip">
                    <PaperClipOutlined class="chip-icon" />
                    {{ getAttachmentCount(item) }} 个附件
                  </span>
                  <span v-if="item.webSearch" class="meta-chip search-chip">
                    <GlobalOutlined class="chip-icon" />
                    联网搜索
                  </span>
                  <span v-if="item.knowledgeBaseIds && item.knowledgeBaseIds.length > 0" class="meta-chip kb-chip">
                    <DatabaseOutlined class="chip-icon" />
                    {{ item.knowledgeBaseIds.length }} 个知识库
                  </span>
                </div>
              </div>

              <!-- 右侧快捷操作区 -->
              <div class="item-actions-col">
                <a-tooltip title="立即发送 (打断当前响应并立即发出)">
                  <button
                    type="button"
                    class="action-icon-btn send-now-btn"
                    @click.stop="emit('send-now', item)"
                  >
                    <ArrowRightOutlined />
                  </button>
                </a-tooltip>

                <a-tooltip title="编辑回填 (撤出排队并回到输入框)">
                  <button
                    type="button"
                    class="action-icon-btn edit-btn"
                    @click.stop="emit('edit', item)"
                  >
                    <EditOutlined />
                  </button>
                </a-tooltip>

                <a-tooltip title="移除排队">
                  <button
                    type="button"
                    class="action-icon-btn delete-btn"
                    @click.stop="emit('remove', item)"
                  >
                    <DeleteOutlined />
                  </button>
                </a-tooltip>
              </div>
            </div>
          </transition-group>
        </div>
      </div>
    </div>
  </transition>
</template>

<script setup lang="ts">
import {
  ArrowRightOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  DownOutlined,
  EditOutlined,
  GlobalOutlined,
  PaperClipOutlined,
} from '@ant-design/icons-vue'
import type { QueuedMessage } from '@/interface/conversation'
import { useQueuedMessageCard, type QueuedMessageCardProps } from './QueuedMessageCard'

defineOptions({
  name: 'QueuedMessageCard',
})

const props = withDefaults(defineProps<QueuedMessageCardProps>(), {
  isGenerating: false,
  isPaused: false,
})

const emit = defineEmits<{
  'send-now': [item: QueuedMessage]
  edit: [item: QueuedMessage]
  remove: [item: QueuedMessage]
  'resume-queue': []
}>()

const { isCollapsed, toggleCollapse, visibleItems, getAttachmentCount, hasItemMeta } =
  useQueuedMessageCard(props)
</script>

<style scoped lang="scss" src="./QueuedMessageCard.scss"></style>
