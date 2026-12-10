<template>
  <div class="hero-preview-shell" aria-label="ERJ Chat 工作台交互演示">
    <!-- 单行紧凑光学工作台顶栏：合并窗口状态与模式 Tab，省出纵向空间让底部三支柱同屏落版 -->
    <div class="preview-chrome">
      <div class="chrome-left">
        <span class="window-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span class="mini-brand">
          <img :src="brandLogoUrl" alt="" class="mini-brand-logo" />
          <span>ERJ Chat</span>
        </span>
        <span class="chrome-path">{{ activeSession.workspaceLabel }}</span>
      </div>

      <span class="mini-tabs" aria-hidden="true">
        <span class="mini-tab is-active">聊天</span>
        <span class="mini-tab">图片</span>
        <span class="mini-tab">视频</span>
        <span class="mini-tab">语音</span>
        <span class="mini-tab">知识库</span>
        <span class="mini-tab">编排</span>
      </span>

      <div class="mini-user-cluster">
        <div class="chrome-status" role="status">
          <span class="status-pulse" aria-hidden="true" />
          <span>2,450 积分</span>
        </div>
        <span class="mini-avatar" aria-hidden="true">L</span>
      </div>
    </div>

    <div class="preview-body">
      <aside class="preview-sidebar">
        <button type="button" class="mini-new-chat-btn" @click="$emit('enter-workspace')">
          <Plus :size="13" :stroke-width="1.75" aria-hidden="true" />
          <span>新建对话</span>
        </button>
        <div class="sidebar-caption">最近会话</div>
        <div class="session-stack">
          <button
            v-for="session in PREVIEW_SESSIONS"
            :key="session.id"
            type="button"
            :class="['session-pill', { active: session.id === activeSession.id }]"
            @click="selectSession(session.id)"
          >
            <span class="session-title">{{ session.title }}</span>
            <span class="session-model">{{ session.model }}</span>
          </button>
        </div>
        <div class="kb-mount-box">
          <span class="kb-mount-label">挂载知识库</span>
          <span class="kb-mount-tag">{{ activeSession.knowledgeTag }}</span>
        </div>
      </aside>

      <div class="preview-stage">
        <div class="user-prompt-bubble">
          {{ activeSession.prompt }}
        </div>

        <div class="reasoning-box">
          <button
            type="button"
            class="reasoning-toggle"
            :aria-expanded="reasoningExpanded"
            @click="reasoningExpanded = !reasoningExpanded"
          >
            <span class="reasoning-label">
              <Sparkles class="inline-icon" :size="14" :stroke-width="1.6" aria-hidden="true" />
              <span>深度思考 (DeepSeek / GLM)</span>
            </span>
            <span class="reasoning-meta">{{ activeSession.reasoningMeta }}</span>
          </button>
          <p v-if="reasoningExpanded" class="reasoning-content">
            {{ activeSession.reasoningBody }}
          </p>
        </div>

        <div class="assistant-answer">
          <p class="answer-text">
            {{ activeSession.answerBefore }}
            <span class="citation-pill" :title="activeSession.citations[0]">[1]</span>
            {{ activeSession.answerMiddle }}
            <span class="citation-pill" :title="activeSession.citations[1]">[2]</span>
            。
          </p>
          <div class="citations-row">
            <span v-for="(citation, idx) in activeSession.citations" :key="citation" class="source-chip">
              [{{ idx + 1 }}] {{ citation }}
            </span>
          </div>
        </div>

        <div class="preview-composer">
          <span class="composer-placeholder">输入指令，或使用 @ 调用知识库与 DAG 工作流...</span>
          <div class="composer-footer">
            <div class="composer-tags">
              <span class="meta-chip">{{ activeSession.model }}</span>
              <span class="meta-chip">混合检索</span>
            </div>
            <button type="button" class="composer-send-btn" @click="$emit('enter-workspace')">
              发送指令
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { Plus, Sparkles } from 'lucide-vue-next'
import brandLogoUrl from '@/assets/logo.png'

defineOptions({
  name: 'LandingHeroPreview',
})

defineEmits<{
  'enter-workspace': []
}>()

interface HeroPreviewSession {
  id: string
  workspaceLabel: string
  title: string
  model: string
  knowledgeTag: string
  prompt: string
  reasoningMeta: string
  reasoningBody: string
  answerBefore: string
  answerMiddle: string
  citations: [string, string]
}

const PREVIEW_SESSIONS: HeroPreviewSession[] = [
  {
    id: 'session_04',
    workspaceLabel: 'erj-workspace / session_04',
    title: 'Q4 架构评审 RAG 检索',
    model: 'DeepSeek-R1',
    knowledgeTag: 'Arch_Spec_v2',
    prompt: '结合架构文档，给出多模型网关的熔断降级方案与 RAG 检索延迟优化建议。',
    reasoningMeta: '1.4s · 312 tokens',
    reasoningBody:
      '正在交叉比对 Arch_Spec_v2 中的网关路由表与混合检索引擎配置：主通道超时阈值设定为 2400ms，触发后自动切换至备用推理节点；对向量召回与 BM25 精排采用并行 Pipeline，减少串行等待。',
    answerBefore: '建议采用两级自适应熔断架构：当主推理节点出现连续首字延迟异常时，网关自动将请求平滑路由至备用模型池',
    answerMiddle: '；同时在 RAG 召回阶段开启 BM25 与稠密向量的异步并发检索，将重排上下文控制在 Top-6 片段内',
    citations: ['Arch_Spec_v2.pdf · P14', 'RAG_Pipeline_Guide.md · §3.2'],
  },
  {
    id: 'session_05',
    workspaceLabel: 'erj-workspace / session_05',
    title: '网关限流策略推导',
    model: 'GLM-5.4',
    knowledgeTag: 'Gateway_Policy',
    prompt: '评估动态 OpenAI 兼容供应商接入后的令牌桶限流阈值与积分预占事务边界。',
    reasoningMeta: '1.1s · 248 tokens',
    reasoningBody:
      '核验 ai_providers 加密配置与 CreditsService 行级锁事务：请求前预占最低配额，SSE 结束帧到达后按实际 token 消耗精准核销，异常中断全额退还。',
    answerBefore: '推荐按租户与模型维度设置双层滑动窗口限流，并在流式建立前完成行级锁预占',
    answerMiddle: '；当上游网关触发 429 或断流时自动执行事务回滚，确保积分账本零差错',
    citations: ['Gateway_Policy.md · §2.1', 'Credits_Ledger_Spec.md · §4'],
  },
  {
    id: 'session_06',
    workspaceLabel: 'erj-workspace / session_06',
    title: 'DAG 客服编排节点调试',
    model: 'Qwen-2.5-Max',
    knowledgeTag: 'Workflow_Runbook',
    prompt: '梳理工单意图分类 DAG 中 condition 条件分支与 Trace 瀑布采样字段。',
    reasoningMeta: '0.9s · 196 tokens',
    reasoningBody:
      '检索 WorkflowModule 中 6 类核心节点定义：start -> rag -> condition -> agent -> tool -> end，每个节点写入 AgentSpan 起止毫秒时间戳。',
    answerBefore: '在 condition 节点中通过结构化变量表达式分流高优先级工单，避免无效 Agent 循环',
    answerMiddle: '；所有 Span 耗时与脱敏摘要自动汇聚至 Trace 瀑布中心，单链路定位控制在毫秒级',
    citations: ['Workflow_Runbook.md · §1.4', 'Trace_Schema_v1.json'],
  },
]

const activeSessionId = ref<string>(PREVIEW_SESSIONS[0]!.id)
const reasoningExpanded = ref(true)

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
  border: 1px solid var(--erj-border);
  border-radius: 14px;
  overflow: hidden;
  box-shadow: 0 2px 10px -2px rgba(15, 23, 42, 0.06);
}

.preview-chrome {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 14px;
  height: 38px;
  background: var(--erj-surface);
  border-bottom: 1px solid var(--erj-border);
}

.chrome-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.window-dots {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;

  i {
    width: 9px;
    height: 9px;
    border-radius: var(--erj-radius-full);
    background: var(--erj-border-strong);
    display: block;

    &:nth-child(1) {
      background: #f87171;
    }

    &:nth-child(2) {
      background: #fbbf24;
    }

    &:nth-child(3) {
      background: #34d399;
    }
  }
}

.chrome-path {
  padding: 3px 12px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-surface-subtle);
  border: 1px solid var(--erj-border);
  font-family: var(--erj-font-mono);
  font-size: 11.5px;
  color: var(--erj-ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.chrome-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 10px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-mint-soft);
  color: var(--erj-mint-ink);
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
  flex-shrink: 0;
}

.status-pulse {
  width: 6px;
  height: 6px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-mint);
  animation: mint-pulse 2.2s ease-in-out infinite;
}

@keyframes mint-pulse {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.45;
    transform: scale(0.82);
  }
}

.preview-workbench-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 18px;
  background: var(--erj-surface);
  border-bottom: 1px solid var(--erj-border);
  user-select: none;
}

.mini-brand {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-family: var(--erj-font-display);
  font-size: 13px;
  font-weight: 700;
  color: var(--erj-ink-primary);
  flex-shrink: 0;
}

.mini-brand-logo {
  width: 18px;
  height: 18px;
  border-radius: 4px;
  object-fit: contain;
  display: block;
  flex-shrink: 0;
}

.mini-tabs {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  height: 100%;
  padding: 0;
  background: transparent;
}

.mini-tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  height: 100%;
  padding: 0 2px;
  font-size: 11px;
  font-weight: 500;
  color: var(--erj-ink-muted);
  white-space: nowrap;

  &.is-active {
    color: var(--erj-accent);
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

.mini-credits {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  font-family: var(--erj-font-mono);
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
  font-size: 11px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.mini-new-chat-btn {
  width: 100%;
  height: 32px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border: 1px solid var(--erj-border);
  border-radius: 8px;
  background: var(--erj-surface);
  color: var(--erj-ink-primary);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: var(--erj-shadow-ceramic-btn);
  transition: border-color 0.18s ease, color 0.18s ease, box-shadow 0.18s ease;

  &:hover {
    border-color: var(--erj-accent-border);
    color: var(--erj-accent);
    box-shadow: var(--erj-shadow-ceramic-btn-hover);
  }
}

.preview-body {
  display: grid;
  grid-template-columns: 184px minmax(0, 1fr);
}

.preview-sidebar {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 11px 10px;
  border-right: 1px solid var(--erj-border);
  background: var(--erj-surface);
}

.sidebar-caption {
  font-size: 11px;
  font-weight: 600;
  color: var(--erj-ink-subtle);
  padding: 0 6px;
}

.session-stack {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.session-pill {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  width: 100%;
  padding: 6px 8px;
  text-align: left;
  border-radius: var(--erj-radius-md);
  border: 1px solid transparent;
  background: transparent;
  cursor: pointer;
  transition: background-color 0.2s var(--erj-ease-spring), border-color 0.2s var(--erj-ease-spring);

  &:hover {
    background: var(--erj-surface);
    border-color: var(--erj-border);
  }

  &.active {
    background: var(--erj-accent-soft);
    border-color: var(--erj-accent-border);

    .session-title {
      color: var(--erj-accent-hover);
      font-weight: 500;
    }
  }
}

.session-title {
  font-size: 12px;
  line-height: 1.35;
  color: var(--erj-ink-secondary);
}

.session-model {
  font-family: var(--erj-font-mono);
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.kb-mount-box {
  margin-top: auto;
  padding-top: 10px;
  border-top: 1px solid var(--erj-border);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.kb-mount-label {
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.kb-mount-tag {
  display: inline-flex;
  align-self: flex-start;
  padding: 3px 8px;
  border-radius: var(--erj-radius-sm);
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  font-family: var(--erj-font-mono);
  font-size: 11px;
  color: var(--erj-ink-primary);
}

.preview-stage {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 13px 16px;
  background: var(--erj-canvas);
}

.user-prompt-bubble {
  align-self: flex-end;
  max-width: 88%;
  padding: 7px 12px;
  border-radius: 14px 4px 14px 14px;
  background: #edf3fd;
  border: 1px solid #d3e2fa;
  box-shadow: var(--erj-shadow-subtle);
  font-size: 12px;
  line-height: 1.48;
  color: var(--erj-ink-primary);
}

.reasoning-box {
  border: 1px solid var(--erj-border);
  border-radius: 9px;
  background: var(--erj-surface-code);
  overflow: hidden;
}

.reasoning-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  background: transparent;
  border: none;
  cursor: pointer;
  text-align: left;
  min-height: 30px;
}

.reasoning-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--erj-ink-primary);
}

.inline-icon {
  width: 13px;
  height: 13px;
  color: var(--erj-accent);
  flex-shrink: 0;
}

.reasoning-meta {
  font-family: var(--erj-font-mono);
  font-size: 10.5px;
  color: var(--erj-ink-muted);
  white-space: nowrap;
}

.reasoning-content {
  margin: 0;
  padding: 0 10px 8px;
  font-size: 11.5px;
  line-height: 1.48;
  color: var(--erj-ink-muted);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.assistant-answer {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 11px 14px;
  border-radius: 12px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  box-shadow: var(--erj-shadow-card), var(--erj-highlight-inset);
}

.answer-text {
  margin: 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--erj-ink-secondary);
}

.citation-pill {
  display: inline-flex;
  align-items: center;
  padding: 0 5px;
  margin: 0 2px;
  border-radius: 4px;
  background: var(--erj-accent-soft);
  color: var(--erj-accent-hover);
  font-family: var(--erj-font-mono);
  font-size: 11px;
  font-weight: 500;
}

.citations-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.source-chip {
  padding: 3px 8px;
  border-radius: var(--erj-radius-sm);
  background: var(--erj-canvas);
  border: 1px solid var(--erj-border);
  font-family: var(--erj-font-mono);
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.preview-composer {
  margin-top: 0;
  padding: 8px 12px;
  border-radius: 11px;
  border: 1px solid var(--erj-border);
  background: var(--erj-surface);
  box-shadow: var(--erj-shadow-card), var(--erj-highlight-inset);
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.composer-placeholder {
  font-size: 12px;
  color: var(--erj-ink-subtle);
}

.composer-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.composer-tags {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.meta-chip {
  padding: 3px 8px;
  border-radius: var(--erj-radius-sm);
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  font-family: var(--erj-font-mono);
  font-size: 11px;
  color: var(--erj-ink-secondary);
}

.composer-send-btn {
  padding: 6px 14px;
  border-radius: var(--erj-radius-md);
  border: none;
  background: var(--erj-accent);
  color: var(--erj-surface);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  box-shadow: var(--erj-shadow-cta);
  transition: background-color 0.2s var(--erj-ease-spring), box-shadow 0.2s var(--erj-ease-spring);

  &:hover {
    background: var(--erj-accent-hover);
    box-shadow: var(--erj-shadow-cta-hover);
  }
}

@media (max-width: 768px) {
  .preview-workbench-bar {
    display: none;
  }

  .preview-body {
    grid-template-columns: 1fr;
  }

  .preview-sidebar {
    border-right: none;
    border-bottom: 1px solid var(--erj-border);
  }
}
</style>
