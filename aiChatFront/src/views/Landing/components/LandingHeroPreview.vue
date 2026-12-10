<template>
  <div class="hero-preview-shell" aria-label="ERJ Chat 工作台交互演示">
    <div class="preview-body">
      <aside class="preview-sidebar">
        <div class="sidebar-brand-bar">
          <img :src="brandLogoUrl" alt="" class="mini-brand-logo" />
          <span class="mini-brand-name">ERJ Chat</span>
        </div>

        <div class="session-stack">
          <button
            v-for="(session, idx) in PREVIEW_SESSIONS"
            :key="session.id"
            type="button"
            :class="['session-pill', { active: session.id === activeSession.id }]"
            @click="selectSession(session.id)"
          >
            <component :is="SESSION_ICONS[idx]" class="session-icon" :size="13" :stroke-width="1.5" aria-hidden="true" />
            <span class="session-title">{{ session.title }}</span>
          </button>
        </div>

        <div class="sidebar-ghost-lines" aria-hidden="true">
          <span class="ghost-bar w-72" />
          <span class="ghost-bar w-56" />
        </div>
      </aside>

      <div class="preview-main">
        <div class="preview-chrome">
          <span class="mini-tabs" aria-hidden="true">
            <span class="mini-tab is-active">聊天</span>
            <span class="mini-tab">图片</span>
            <span class="mini-tab">视频</span>
            <span class="mini-tab">语音</span>
            <span class="mini-tab">知识库</span>
            <span class="mini-tab">智能编排</span>
            <span class="mini-tab">模型广场</span>
          </span>

          <div class="mini-user-cluster">
            <span class="chrome-path">{{ activeSession.workspaceLabel }}</span>
            <span class="mini-credits">
              <i class="mini-credits-dot" />
              2,450 积分
            </span>
            <span class="mini-avatar" aria-hidden="true">L</span>
          </div>
        </div>

        <div class="preview-stage">
          <div class="user-prompt-row">
            <div class="user-prompt-bubble">{{ activeSession.prompt }}</div>
            <span class="user-mini-badge" aria-hidden="true">L</span>
          </div>

          <div class="assistant-turn">
            <img :src="brandLogoUrl" alt="" class="assistant-mini-logo" aria-hidden="true" />

            <div class="assistant-turn-body">
              <div class="reasoning-box">
                <button
                  type="button"
                  class="reasoning-toggle"
                  :aria-expanded="reasoningExpanded"
                  @click="reasoningExpanded = !reasoningExpanded"
                >
                  <span class="reasoning-label">
                    <span>思考过程 ({{ activeSession.reasoningMeta }})</span>
                    <ChevronDown :size="12" :stroke-width="1.6" :class="{ 'is-open': reasoningExpanded }" aria-hidden="true" />
                  </span>
                </button>
                <p v-if="reasoningExpanded" class="reasoning-content">
                  {{ activeSession.reasoningBody }}
                </p>
              </div>

              <div class="comparison-table-wrap">
                <table class="comparison-table">
                  <thead>
                    <tr>
                      <th>对比维度</th>
                      <th>{{ activeSession.colA }}</th>
                      <th>{{ activeSession.colB }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="row in activeSession.rows" :key="row.metric">
                      <td class="metric-col">{{ row.metric }}</td>
                      <td>{{ row.valA }}</td>
                      <td>{{ row.valB }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div class="preview-composer">
            <div class="composer-tools" aria-hidden="true">
              <Paperclip :size="13" :stroke-width="1.5" />
              <Globe :size="13" :stroke-width="1.5" />
              <Code2 :size="13" :stroke-width="1.5" />
              <Database :size="13" :stroke-width="1.5" />
            </div>
            <button type="button" class="composer-send-icon" aria-label="进入工作台" @click="$emit('enter-workspace')">
              <SendHorizontal :size="14" :stroke-width="1.6" />
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  ChevronDown,
  Code2,
  Database,
  Globe,
  MessageSquare,
  Paperclip,
  SendHorizontal,
  Sparkles,
  Workflow,
} from 'lucide-vue-next'
import brandLogoUrl from '@/assets/logo.png'

defineOptions({
  name: 'LandingHeroPreview',
})

defineEmits<{
  'enter-workspace': []
}>()

interface ComparisonRow {
  metric: string
  valA: string
  valB: string
}

interface HeroPreviewSession {
  id: string
  workspaceLabel: string
  title: string
  prompt: string
  reasoningMeta: string
  reasoningBody: string
  colA: string
  colB: string
  rows: ComparisonRow[]
}

const SESSION_ICONS = [MessageSquare, Sparkles, Workflow] as const

const PREVIEW_SESSIONS: HeroPreviewSession[] = [
  {
    id: 'session_04',
    workspaceLabel: 'erj-workspace / session_04',
    title: '架构模型评测',
    prompt: '帮我对比一下 DeepSeek-R1 和 GLM-5.4 的代码生成与推理能力',
    reasoningMeta: '3.2s',
    reasoningBody: '已交叉检索架构评测库 Arch_Spec_v2 与长程推理基准，提取四项核心工程指标。',
    colA: 'DeepSeek-R1',
    colB: 'GLM-5.4',
    rows: [
      { metric: '代码生成能力', valA: '极高 (92.4%)', valB: '顶级 (93.8%)' },
      { metric: '复杂推理准确率', valA: '88.5% (多轮推理)', valB: '89.2% (深度逻辑)' },
      { metric: '上下文窗口', valA: '128K Tokens', valB: '200K Tokens' },
      { metric: '中文理解优化', valA: '原生中文卓越', valB: '工程术语精准' },
    ],
  },
  {
    id: 'session_05',
    workspaceLabel: 'erj-workspace / session_05',
    title: '网关限流策略',
    prompt: '评估动态 OpenAI 兼容网关的限流阈值与积分预占事务边界',
    reasoningMeta: '1.1s',
    reasoningBody: '核验 ai_providers 加密配置与 CreditsService 行级锁，对比双层滑动窗口策略。',
    colA: '滑动窗口',
    colB: '令牌桶限流',
    rows: [
      { metric: '突发流量容忍', valA: '平滑受控', valB: '允许短时突发' },
      { metric: '积分事务边界', valA: '流前预占 / 完结核销', valB: '失败自动全额退还' },
      { metric: '首字延迟开销', valA: '< 8ms (Redis)', valB: '< 5ms (内存态)' },
      { metric: '多租户隔离', valA: '按用户 + 模型', valB: '按网关 Key 维度' },
    ],
  },
  {
    id: 'session_06',
    workspaceLabel: 'erj-workspace / session_06',
    title: 'DAG 节点观测',
    prompt: '梳理客服意图分类 DAG 中条件分支与 Trace 瀑布采样结构',
    reasoningMeta: '0.9s',
    reasoningBody: '读取 WorkflowModule 6 类节点定义与 AgentSpan 毫秒级采集字段。',
    colA: '条件路由节点',
    colB: 'RAG 检索节点',
    rows: [
      { metric: '执行定位', valA: '结构化变量分流', valB: 'BM25 + pgvector' },
      { metric: '平均耗时 P95', valA: '12 ms', valB: '18 ms 语义召回' },
      { metric: '可观测粒度', valA: '命中分支记录', valB: 'Top-K 切片溯源' },
      { metric: '失败处理策略', valA: 'Else 兜底路由', valB: '降级纯模型推理' },
    ],
  },
]

const activeSessionId = ref<string>(PREVIEW_SESSIONS[0]!.id)
const reasoningExpanded = ref(false)

const activeSession = computed<HeroPreviewSession>(() => {
  return PREVIEW_SESSIONS.find((item) => item.id === activeSessionId.value) ?? PREVIEW_SESSIONS[0]!
})

const selectSession = (sessionId: string) => {
  activeSessionId.value = sessionId
  reasoningExpanded.value = true
}
</script>

<style scoped lang="scss">
.hero-preview-shell {
  background: var(--erj-surface);
  border: 1px solid #e2e8f0;
  border-radius: 13px;
  overflow: hidden;
  box-shadow: 0 2px 10px -2px rgba(15, 23, 42, 0.05);
}

.preview-body {
  display: grid;
  grid-template-columns: 153px minmax(0, 1fr);
  min-height: 341px;
}

.preview-sidebar {
  display: flex;
  flex-direction: column;
  gap: 0;
  padding: 0 0 68px;
  border-right: 1px solid #eef2f7;
  background: #fbfcfe;
}

.sidebar-brand-bar {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 39px;
  padding: 0 14px;
  border-bottom: 1px solid #eef2f7;
  box-sizing: border-box;
}

.mini-brand-logo {
  width: 17px;
  height: 17px;
  border-radius: 4px;
  object-fit: contain;
  display: block;
}

.mini-brand-name {
  font-family: var(--erj-font-display);
  font-size: 12.5px;
  font-weight: 700;
  color: var(--erj-ink-primary);
}

.session-stack {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 10px 0;
}

.session-pill {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  padding: 6px 8px;
  text-align: left;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--erj-ink-muted);
  cursor: pointer;
  transition: background-color 0.18s ease, color 0.18s ease;

  &:hover {
    background: #f1f5f9;
    color: var(--erj-ink-primary);
  }

  &.active {
    background: #f1f5f9;
    color: var(--erj-ink-primary);
    font-weight: 600;
  }
}

.session-icon {
  flex-shrink: 0;
  opacity: 0.78;
}

.session-title {
  font-size: 11.5px;
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sidebar-ghost-lines {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 10px 18px 0;
}

.ghost-bar {
  height: 5px;
  border-radius: 999px;
  background: #eef2f7;

  &.w-72 {
    width: 72%;
  }

  &.w-56 {
    width: 54%;
  }
}

.preview-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  background: var(--erj-surface);
}

.preview-chrome {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  height: 39px;
  padding: 0 16px;
  border-bottom: 1px solid #eef2f7;
  user-select: none;
}

.mini-tabs {
  display: inline-flex;
  align-items: center;
  gap: 20px;
  height: 100%;
}

.mini-tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  height: 100%;
  font-size: 11.5px;
  font-weight: 500;
  letter-spacing: 0.02em;
  color: var(--erj-ink-muted);
  white-space: nowrap;

  &.is-active {
    color: var(--erj-ink-primary);
    font-weight: 600;

    &::after {
      content: '';
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      height: 2px;
      border-radius: 2px 2px 0 0;
      background: var(--erj-accent);
    }
  }
}

.mini-user-cluster {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.chrome-path {
  display: none;
}

.mini-credits {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px;
  border-radius: 999px;
  background: #f8fafc;
  border: 1px solid #eef2f7;
  font-family: var(--erj-font-body);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.mini-credits-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--erj-mint-bright);
  display: inline-block;
}

.mini-avatar {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--erj-accent-soft);
  border: 1px solid var(--erj-accent-border);
  color: var(--erj-accent);
  font-size: 10.5px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.preview-stage {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 13px;
  padding: 18px 46px 13px 26px;
  background: var(--erj-surface);
}

.user-prompt-row {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.user-prompt-bubble {
  padding: 7px 14px;
  border-radius: 10px;
  background: #f1f5f9;
  font-size: 11.5px;
  line-height: 1.45;
  letter-spacing: 0.015em;
  color: var(--erj-ink-primary);
}

.user-mini-badge {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #e2e8f0;
  color: var(--erj-ink-secondary);
  font-size: 10px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.assistant-turn {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.assistant-mini-logo {
  width: 18px;
  height: 18px;
  margin-top: 3px;
  border-radius: 4px;
  object-fit: contain;
  flex-shrink: 0;
}

.assistant-turn-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.reasoning-box {
  align-self: flex-start;
  max-width: 100%;
}

.reasoning-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 10px;
  border-radius: 7px;
  border: 1px solid #e2e8f0;
  background: #f8fafc;
  color: var(--erj-ink-muted);
  font-size: 11px;
  cursor: pointer;
  transition: border-color 0.16s ease, color 0.16s ease;

  &:hover {
    border-color: var(--erj-border-strong);
    color: var(--erj-ink-primary);
  }
}

.reasoning-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;

  svg {
    transition: transform 0.18s ease;

    &.is-open {
      transform: rotate(180deg);
    }
  }
}

.reasoning-content {
  margin: 6px 0 0;
  padding: 6px 10px;
  border-radius: 7px;
  background: #f8fafc;
  border: 1px solid #eef2f7;
  font-size: 11px;
  line-height: 1.5;
  color: var(--erj-ink-muted);
}

.comparison-table-wrap {
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  overflow: hidden;
  background: var(--erj-surface);
}

.comparison-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 11px;
  letter-spacing: 0.015em;
  text-align: left;

  th {
    padding: 6px 12px;
    background: #f8fafc;
    color: var(--erj-ink-primary);
    font-weight: 600;
    border-bottom: 1px solid #e2e8f0;
  }

  td {
    padding: 5.5px 12px;
    color: var(--erj-ink-secondary);
    border-bottom: 1px solid #f1f5f9;
    font-variant-numeric: tabular-nums;
  }

  tbody tr:last-child td {
    border-bottom: none;
  }

  .metric-col {
    color: var(--erj-ink-primary);
    font-weight: 500;
  }
}

.preview-composer {
  margin-top: auto;
  height: 32px;
  padding: 0 10px 0 12px;
  border-radius: 8px;
  border: 1px solid #e2e8f0;
  background: var(--erj-surface);
  box-shadow: 0 2px 6px -2px rgba(15, 23, 42, 0.04);
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.composer-tools {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  color: var(--erj-ink-subtle);
}

.composer-send-icon {
  width: 26px;
  height: 26px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--erj-ink-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.16s ease, color 0.16s ease;

  &:hover {
    background: var(--erj-accent-soft);
    color: var(--erj-accent);
  }
}

@media (max-width: 768px) {
  .preview-body {
    grid-template-columns: 1fr;
  }

  .preview-sidebar {
    padding-bottom: 12px;
    border-right: none;
    border-bottom: 1px solid #eef2f7;
  }

  .preview-stage {
    padding: 12px 14px;
  }

  .mini-tabs {
    display: none;
  }
}
</style>
