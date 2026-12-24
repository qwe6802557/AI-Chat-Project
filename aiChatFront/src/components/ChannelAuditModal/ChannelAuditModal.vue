<template>
  <a-modal
    :open="open"
    :title="null"
    :footer="null"
    width="920px"
    centered
    destroy-on-close
    :body-style="{ padding: '0', height: '640px', overflow: 'hidden' }"
    wrap-class-name="channel-audit-modal-wrap"
    @cancel="handleClose"
  >
    <div class="audit-container">
      <!-- 模态框顶部自定义标头 -->
      <div class="modal-header-bar">
        <div class="header-left">
          <div class="header-icon-box" :class="instance.channelType">
            <svg viewBox="0 0 24 24" class="header-svg" fill="currentColor">
              <path
                d="M20 2H4c-1.1 0-1.99.9-1.99 2L2 22l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM6 9h12v2H6V9zm8 5H6v-2h8v2zm4-6H6V6h12v2z"
              />
            </svg>
          </div>
          <div class="header-titles">
            <div class="title-row">
              <span class="main-title">{{ instance.instanceName || instance.name }} - 对话审计与会话记忆</span>
              <span class="channel-pill" :class="instance.channelType">
                {{ formatChannelTypeName(instance.channelType) }}
              </span>
              <span v-if="instance.roleName" class="role-pill">
                角色: {{ instance.roleName }}
              </span>
            </div>
            <span class="sub-title">实时审计外部联系人对话消息流，透视 RAG 知识检索切片与积分扣除，支持手动重置上下文记忆</span>
          </div>
        </div>
        <div class="header-right">
          <div v-if="metrics" class="header-metrics-group">
            <div class="metric-chip">
              <span class="chip-label">24h请求</span>
              <span class="chip-val">{{ metrics.totalRequests }}</span>
            </div>
            <div class="metric-chip">
              <span class="chip-label">成功率</span>
              <span class="chip-val success">{{ metrics.successRate }}%</span>
            </div>
            <div class="metric-chip">
              <span class="chip-label">平均耗时</span>
              <span class="chip-val">{{ metrics.avgLatencyMs }}ms</span>
            </div>
          </div>
          <button class="custom-close-btn" @click="handleClose">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
              <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
            </svg>
          </button>
        </div>
      </div>

      <!-- 主体双栏区域 -->
      <div class="audit-body">
        <!-- 左侧 Master: 会话联系人列表 -->
        <aside class="sessions-sidebar">
          <div class="sidebar-search-box">
            <a-input
              v-model:value="searchKeyword"
              placeholder="搜索联系人 OpenID..."
              allow-clear
              size="small"
              class="search-input"
              @pressEnter="handleSearch"
              @change="handleSearchChange"
            >
              <template #prefix>
                <SearchOutlined style="color: #94a3b8" />
              </template>
            </a-input>
          </div>

          <div class="sessions-list-container custom-scrollbar">
            <div v-if="loadingSessions" class="loading-state">
              <a-spin tip="加载外部会话..." />
            </div>

            <div v-else-if="filteredSessions.length === 0" class="empty-sessions">
              <div class="empty-icon-wrap"><MessageOutlined /></div>
              <p class="empty-text">{{ searchKeyword ? '未搜到匹配的外部会话' : '暂无外部联系人会话数据' }}</p>
            </div>

            <div
              v-for="item in filteredSessions"
              v-else
              :key="item.fromId"
              class="session-item-card"
              :class="{ 'is-active': activeSession?.fromId === item.fromId }"
              @click="selectSession(item)"
            >
              <div class="session-avatar-dot" :class="instance.channelType">
                {{ (item.senderName || item.fromId).slice(0, 1).toUpperCase() }}
              </div>
              <div class="session-info">
                <div class="session-title-line">
                  <a-tooltip :title="'完整标识: ' + item.fromId" placement="topLeft">
                    <span class="session-openid">{{ formatOpenId(item.fromId) }}</span>
                  </a-tooltip>
                  <span class="session-time">{{ formatRelativeTime(item.lastMessageAt) }}</span>
                </div>
                <div class="session-preview">
                  <span v-if="item.lastSenderType === 'assistant'" class="reply-tag">AI:</span>
                  <span class="preview-text">{{ item.lastContent || '无消息记录' }}</span>
                </div>
                <div class="session-badges">
                  <span class="badge-pill msg-count">{{ item.totalMessages }} 条对话</span>
                  <span v-if="item.totalCredits > 0" class="badge-pill credit-cost">消耗 {{ item.totalCredits }} 积分</span>
                </div>
              </div>
            </div>
          </div>
        </aside>

        <!-- 右侧 Detail: 消息流水与记忆操作 -->
        <section class="messages-main">
          <!-- 顶部状态栏 -->
          <div v-if="activeSession" class="detail-header-bar">
            <div class="detail-user-meta">
              <div class="current-user-title">
                <span class="label">当前会话:</span>
                <a-tooltip :title="'复制完整OpenID: ' + activeSession.fromId">
                  <span class="openid-copy" @click="copyOpenId(activeSession.fromId)">
                    {{ activeSession.fromId }}
                  </span>
                </a-tooltip>
              </div>
              <div class="current-user-stat">
                共计 {{ activeSession.totalMessages }} 条交互，累计消耗 {{ activeSession.totalCredits }} 积分
              </div>
            </div>

            <div class="detail-actions">
              <a-popconfirm
                title="确定重置当前外部用户的会话记忆？"
                description="重置后将清除 Redis 上下文窗口，下一次外部用户提问将开启全新对话。历史记录仍会保留供审计。"
                ok-text="确认重置"
                cancel-text="取消"
                ok-type="danger"
                @confirm="handleClearMemory"
              >
                <a-button size="small" class="reset-memory-btn" :loading="clearingMemory">
                  <template #icon><ClearOutlined /></template>
                  重置上下文记忆
                </a-button>
              </a-popconfirm>

              <a-button size="small" class="refresh-btn" :loading="loadingMessages" @click="fetchMessages">
                <template #icon><ReloadOutlined /></template>
                刷新
              </a-button>
            </div>
          </div>

          <!-- 消息流水气泡区 -->
          <div ref="messageScrollContainer" class="messages-flow custom-scrollbar">
            <div v-if="loadingMessages && messages.length === 0" class="loading-state">
              <a-spin tip="正在调取对话审计流水..." />
            </div>

            <div v-else-if="!activeSession" class="no-selection-box">
              <div class="guide-art-icon"><InfoCircleOutlined /></div>
              <p class="guide-title">请在左侧选择一个外部联系人会话</p>
              <p class="guide-desc">可查看上下文问答、知识库切片引用与积分消耗明细</p>
            </div>

            <div v-else-if="messages.length === 0" class="empty-messages-box">
              <p class="empty-text">该会话暂未检索到对话记录</p>
            </div>

            <div v-else class="bubble-stream">
              <div
                v-for="msg in messages"
                :key="msg.id"
                class="bubble-row"
                :class="msg.senderType === 'assistant' ? 'assistant-row' : 'user-row'"
              >
                <!-- 助手头像/角色 -->
                <div v-if="msg.senderType === 'assistant'" class="avatar-tag assistant-avatar">
                  <RobotOutlined />
                </div>

                <div class="bubble-wrapper">
                  <!-- 顶部信息行 -->
                  <div class="bubble-meta">
                    <span class="sender-label">
                      {{ msg.senderType === 'assistant' ? (msg.roleName || msg.senderName || '智能助理') : '外部访客' }}
                    </span>
                    <span v-if="msg.modelId && msg.senderType === 'assistant'" class="model-pill">
                      {{ msg.modelId }}
                    </span>
                    <span v-if="msg.costCredits > 0" class="credit-pill">
                      -{{ msg.costCredits }} 积分
                    </span>
                    <span class="timestamp">{{ formatMessageTime(msg.createdAt) }}</span>
                  </div>

                  <!-- 消息气泡正文 -->
                  <div class="bubble-content" :class="msg.senderType">
                    <!-- ReAct 思考与工具链时间轴 (Stitch 风格折叠微标) -->
                    <div
                      v-if="msg.metadata?.trajectory && msg.metadata.trajectory.length > 0"
                      class="react-trajectory-box"
                    >
                      <div class="react-toggle-bar" @click="toggleTrajectoryExpanded(msg.id)">
                        <div class="react-title-col">
                          <span class="react-badge-pill">ReAct</span>
                          <span class="react-summary-text">
                            自主调用 {{ msg.metadata.trajectory.length }} 次工具
                          </span>
                        </div>
                        <div class="react-right-col">
                          <span class="react-steps-preview">
                            <span
                              v-for="(st, idx) in msg.metadata.trajectory"
                              :key="idx"
                              class="step-micro-tag"
                            >
                              {{ st.actionName }}
                            </span>
                          </span>
                          <span class="toggle-arrow" :class="{ 'is-open': expandedTrajectoryMsgIds.has(msg.id) }">▾</span>
                        </div>
                      </div>

                      <div v-if="expandedTrajectoryMsgIds.has(msg.id)" class="react-steps-list">
                        <div
                          v-for="(step, sIdx) in msg.metadata.trajectory"
                          :key="sIdx"
                          class="trajectory-step-card"
                          :class="step.status === 'success' ? 'is-success' : 'is-error'"
                        >
                          <div class="step-header">
                            <div class="step-num-name">
                              <span class="step-order">#{{ step.loopIndex }}</span>
                              <span class="step-fn-name">{{ step.actionName }}</span>
                            </div>
                            <div class="step-duration-badge">
                              {{ step.durationMs }}ms
                            </div>
                          </div>

                          <div v-if="step.thought" class="step-thought-row">
                            <span class="step-sub-label">思考:</span>
                            <span class="step-thought-text">{{ step.thought }}</span>
                          </div>

                          <div class="step-args-row">
                            <span class="step-sub-label">入参:</span>
                            <pre class="step-code-block">{{ formatJsonArgs(step.actionArgs) }}</pre>
                          </div>

                          <div class="step-obs-row">
                            <span class="step-sub-label">观测:</span>
                            <div class="step-obs-text">{{ step.observation }}</div>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div class="text-body">{{ msg.content }}</div>

                    <!-- RAG 命中知识库切片溯源折叠 -->
                    <div v-if="msg.ragSources && msg.ragSources.length > 0" class="rag-sources-box">
                      <div class="rag-toggle-bar" @click="toggleRagExpanded(msg.id)">
                        <span class="rag-indicator">
                          <BookOutlined class="rag-icon" /> 知识库参考 (命中 {{ msg.ragSources.length }} 条切片)
                        </span>
                        <span class="toggle-arrow" :class="{ 'is-open': expandedRagMsgIds.has(msg.id) }">▾</span>
                      </div>
                      <div v-if="expandedRagMsgIds.has(msg.id)" class="rag-chunks-list">
                        <div
                          v-for="(chunk, idx) in msg.ragSources"
                          :key="idx"
                          class="rag-chunk-card"
                        >
                          <div class="chunk-header">
                            <span class="chunk-doc">《{{ chunk.documentTitle }}》</span>
                            <span class="chunk-score">匹配度: {{ (chunk.score * 100).toFixed(0) }}%</span>
                          </div>
                          <div class="chunk-content-preview">{{ chunk.content }}</div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <!-- 访客头像 -->
                <div v-if="msg.senderType === 'user'" class="avatar-tag user-avatar">
                  <UserOutlined />
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  </a-modal>
</template>

<script setup lang="ts">
import {
  BookOutlined,
  ClearOutlined,
  InfoCircleOutlined,
  MessageOutlined,
  ReloadOutlined,
  RobotOutlined,
  SearchOutlined,
  UserOutlined,
} from '@ant-design/icons-vue'
import {
  formatChannelTypeName,
  formatJsonArgs,
  formatMessageTime,
  formatOpenId,
  formatRelativeTime,
  type ChannelAuditModalProps,
} from './ChannelAuditModal.types'
import { useChannelAuditModal } from './ChannelAuditModal'

defineOptions({
  name: 'ChannelAuditModal',
})

const props = defineProps<ChannelAuditModalProps>()

const emit = defineEmits<{
  (e: 'update:open', val: boolean): void
}>()

const {
  searchKeyword,
  activeSession,
  messages,
  loadingSessions,
  loadingMessages,
  clearingMemory,
  metrics,
  messageScrollContainer,
  expandedRagMsgIds,
  expandedTrajectoryMsgIds,
  filteredSessions,
  copyOpenId,
  toggleRagExpanded,
  toggleTrajectoryExpanded,
  fetchMessages,
  selectSession,
  handleClose,
  handleClearMemory,
  handleSearch,
  handleSearchChange,
} = useChannelAuditModal(props, {
  onUpdateOpen: (val) => emit('update:open', val),
})
</script>

<style scoped lang="scss" src="./ChannelAuditModal.scss"></style>
