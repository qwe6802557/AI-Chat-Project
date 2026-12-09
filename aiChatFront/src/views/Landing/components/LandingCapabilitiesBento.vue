<template>
  <section id="capabilities" class="capabilities-section">
    <div class="section-header">
      <h2 class="section-title">为高密度 AI 协同而生的技术底座</h2>
      <p class="section-subtitle">
        从多模型统一网关到可观测智能体编排，所有核心能力原生集成、免费开放。
      </p>
    </div>

    <div class="bento-grid">
      <article class="bento-card span-7">
        <div class="card-head">
          <h3 class="card-title">多模型动态调度与 OpenAI 兼容网关</h3>
          <p class="card-desc">
            统一聚合主流推理与通用大模型，支持按任务复杂度动态路由、流式输出与标准 SDK 无缝对接。
          </p>
        </div>
        <div class="model-matrix">
          <div v-for="item in MODEL_ENTRIES" :key="item.name" class="model-tile">
            <span class="model-name">{{ item.name }}</span>
            <span class="model-role">{{ item.role }}</span>
          </div>
        </div>
        <div class="card-telemetry-bar">
          <span class="mono-tag">POST /v1/chat/completions</span>
          <span class="status-pill">OpenAI 协议兼容</span>
        </div>
      </article>

      <article class="bento-card span-5">
        <div class="card-head">
          <h3 class="card-title">透明积分配额机制，免费开放无订阅墙</h3>
          <p class="card-desc">
            无付费分级或会员限制，注册即享每日基础积分，消耗明细实时可查。
          </p>
        </div>
        <div class="ledger-card">
          <div class="ledger-summary">
            <span class="ledger-label">当前可用配额</span>
            <span class="ledger-balance">24,800 PTS</span>
          </div>
          <div class="ledger-rows">
            <div class="ledger-row">
              <span>每日基础免费发放</span>
              <span class="ledger-delta positive">+10,000 PTS</span>
            </div>
            <div class="ledger-row">
              <span>DeepSeek-R1 推理会话</span>
              <span class="ledger-delta">-184 PTS</span>
            </div>
            <div class="ledger-row">
              <span>RAG 向量索引构建</span>
              <span class="ledger-delta">-42 PTS</span>
            </div>
          </div>
        </div>
        <div class="card-telemetry-bar">
          <span class="mono-tag">ledger_mode: open_access</span>
          <span class="status-pill mint">无订阅墙</span>
        </div>
      </article>

      <article id="knowledge" class="bento-card span-5">
        <div class="card-head">
          <h3 class="card-title">混合检索 RAG 知识库与三层记忆工坊</h3>
          <p class="card-desc">
            融合全文关键词与向量语义双路召回，搭配可编辑的三层长期记忆档案。
          </p>
        </div>
        <div class="rag-stack">
          <div class="rag-doc-row">
            <span class="doc-name">API_Gateway_Spec.md</span>
            <span class="doc-meta">已索引 · 128 chunks</span>
          </div>
          <div class="rag-doc-row">
            <span class="doc-name">企业安全合规白皮书.pdf</span>
            <span class="doc-meta">BM25 + Vector</span>
          </div>
          <div class="memory-layer-panel">
            <span class="memory-layer-title">三层记忆实时召回</span>
            <div class="memory-pills">
              <span class="layer-chip">会话短期上下文</span>
              <span class="layer-chip accent">用户偏好记忆 · TypeScript 优先</span>
              <span class="layer-chip">团队共享知识图谱</span>
            </div>
          </div>
        </div>
      </article>

      <article id="orchestration" class="bento-card span-7">
        <div class="card-head">
          <h3 class="card-title">可视化 DAG 智能体编排与全链路 Trace</h3>
          <p class="card-desc">
            通过有向无环图编排条件分支、知识检索与工具调用，实时观测每个节点的耗时与 Token 轨迹。
          </p>
        </div>
        <div class="dag-flow-strip" aria-label="DAG 编排节点链">
          <span v-for="(node, idx) in DAG_NODES" :key="node" class="dag-node-wrap">
            <span class="dag-node">{{ node }}</span>
            <span v-if="idx < DAG_NODES.length - 1" class="dag-arrow" aria-hidden="true">-&gt;</span>
          </span>
        </div>
        <div class="trace-panel">
          <div class="trace-head">
            <span class="mono-tag">trace_id: tr_9f8a21c</span>
            <span class="mono-tag">total: 1,180ms</span>
          </div>
          <div v-for="span in TRACE_SPANS" :key="span.name" class="trace-row">
            <span class="trace-name">{{ span.name }}</span>
            <span class="trace-bar-track">
              <span class="trace-bar-fill" :style="{ width: span.width }" />
            </span>
            <span class="trace-ms">{{ span.ms }}</span>
          </div>
        </div>
      </article>

      <article class="bento-card span-12 wide-card">
        <div class="wide-card-left">
          <h3 class="card-title">全模态创作与企业 IM 通道接入</h3>
          <p class="card-desc">
            原生支持多模态内容生成，并将智能体工作流一键分发至常用办公协同工具。
          </p>
          <div class="modality-row">
            <span class="modality-chip">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <circle cx="8.5" cy="9.5" r="1.5" />
                <path d="M21 15l-5-5L5 20" />
              </svg>
              灵感生图
            </span>
            <span class="modality-chip">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <path d="M10 9l5 3-5 3V9z" />
              </svg>
              视频生成
            </span>
            <span class="modality-chip">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
                <path d="M12 4v16M8 8v8M16 7v10M4 11v2M20 10v4" />
              </svg>
              语音合成
            </span>
          </div>
        </div>
        <div class="im-channels-grid">
          <span v-for="channel in IM_CHANNELS" :key="channel" class="channel-badge">
            <span class="channel-dot" aria-hidden="true" />
            <span>{{ channel }}</span>
          </span>
        </div>
      </article>
    </div>
  </section>
</template>

<script setup lang="ts">
defineOptions({
  name: 'LandingCapabilitiesBento',
})

const MODEL_ENTRIES = [
  { name: 'DeepSeek', role: '深度推理' },
  { name: 'GLM-5.4', role: '长程规划' },
  { name: 'Qwen', role: '代码与函数调用' },
  { name: 'Grok', role: '实时逻辑推演' },
  { name: 'Qiniu AI', role: '动态兼容通道' },
] as const

const DAG_NODES = ['输入解析', 'RAG 检索', 'DeepSeek 推理', '结构化输出'] as const

const TRACE_SPANS = [
  { name: 'rag.hybrid_search', ms: '210ms', width: '24%' },
  { name: 'llm.deepseek_r1', ms: '840ms', width: '72%' },
  { name: 'schema.validate', ms: '130ms', width: '16%' },
] as const

const IM_CHANNELS = ['企业微信', '飞书', '钉钉', 'QQ'] as const
</script>

<style scoped lang="scss">
.capabilities-section {
  display: flex;
  flex-direction: column;
  gap: 32px;
}

.section-header {
  max-width: 680px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.section-title {
  font-family: var(--erj-font-display);
  font-size: clamp(24px, 3vw, 32px);
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.25;
  color: var(--erj-ink-primary);
}

.section-subtitle {
  font-size: 15px;
  line-height: 1.6;
  color: var(--erj-ink-muted);
}

.bento-grid {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: 20px;
}

.bento-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 18px;
  padding: 26px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  border-radius: var(--erj-radius-xl);
  box-shadow: var(--erj-shadow-card), var(--erj-highlight-inset);
  transition:
    border-color 0.22s var(--erj-ease-spring),
    box-shadow 0.22s var(--erj-ease-spring),
    transform 0.22s var(--erj-ease-spring);

  &:hover {
    border-color: var(--erj-border-strong);
    box-shadow: var(--erj-shadow-card-hover), var(--erj-highlight-inset);
    transform: translateY(-2px);
  }
}

.span-7 {
  grid-column: span 7;
}

.span-5 {
  grid-column: span 5;
}

.span-12 {
  grid-column: span 12;
}

.card-head {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.card-title {
  font-family: var(--erj-font-display);
  font-size: 18px;
  font-weight: 600;
  letter-spacing: -0.01em;
  line-height: 1.35;
  color: var(--erj-ink-primary);
}

.card-desc {
  font-size: 14px;
  line-height: 1.6;
  color: var(--erj-ink-muted);
}

.model-matrix {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(136px, 1fr));
  gap: 10px;
}

.model-tile {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
  border-radius: var(--erj-radius-md);
  background: var(--erj-surface-code);
  border: 1px solid var(--erj-border);
}

.model-name {
  font-family: var(--erj-font-mono);
  font-size: 13px;
  font-weight: 500;
  color: var(--erj-ink-primary);
}

.model-role {
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.card-telemetry-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding-top: 12px;
  border-top: 1px solid var(--erj-surface-subtle);
}

.mono-tag {
  font-family: var(--erj-font-mono);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--erj-ink-muted);
}

.status-pill {
  padding: 3px 9px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-accent-soft);
  border: 1px solid var(--erj-accent-border);
  font-size: 11px;
  font-weight: 500;
  color: var(--erj-accent-hover);

  &.mint {
    background: var(--erj-mint-soft);
    border-color: #A7F3D0;
    color: var(--erj-mint-ink);
  }
}

.ledger-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px;
  border-radius: var(--erj-radius-md);
  background: var(--erj-surface-code);
  border: 1px solid var(--erj-border);
}

.ledger-summary {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--erj-border);
}

.ledger-label {
  font-size: 12px;
  color: var(--erj-ink-muted);
}

.ledger-balance {
  font-family: var(--erj-font-mono);
  font-size: 18px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--erj-ink-primary);
}

.ledger-rows {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ledger-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 12px;
  color: var(--erj-ink-secondary);
}

.ledger-delta {
  font-family: var(--erj-font-mono);
  font-variant-numeric: tabular-nums;
  color: var(--erj-ink-muted);

  &.positive {
    color: var(--erj-mint-ink);
    font-weight: 500;
  }
}

.rag-stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.rag-doc-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: var(--erj-radius-md);
  background: var(--erj-canvas);
  border: 1px solid var(--erj-border);
}

.doc-name {
  font-family: var(--erj-font-mono);
  font-size: 12px;
  color: var(--erj-ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.doc-meta {
  font-family: var(--erj-font-mono);
  font-size: 11px;
  color: var(--erj-ink-muted);
  white-space: nowrap;
}

.memory-layer-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-radius: var(--erj-radius-md);
  background: var(--erj-canvas);
  border: 1px solid var(--erj-border);
}

.memory-layer-title {
  font-size: 12px;
  font-weight: 500;
  color: var(--erj-ink-primary);
}

.memory-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.layer-chip {
  padding: 4px 8px;
  border-radius: var(--erj-radius-sm);
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  font-size: 11px;
  color: var(--erj-ink-secondary);

  &.accent {
    background: var(--erj-accent-soft);
    border-color: var(--erj-accent-border);
    color: var(--erj-accent-hover);
  }
}

.dag-flow-strip {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.dag-node-wrap {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.dag-node {
  padding: 6px 10px;
  border-radius: var(--erj-radius-md);
  background: var(--erj-canvas);
  border: 1px solid var(--erj-border);
  font-size: 12px;
  font-weight: 500;
  color: var(--erj-ink-primary);
}

.dag-arrow {
  font-family: var(--erj-font-mono);
  font-size: 12px;
  color: var(--erj-ink-subtle);
}

.trace-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  border-radius: var(--erj-radius-md);
  background: var(--erj-surface-code);
  border: 1px solid var(--erj-border);
}

.trace-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--erj-border);
}

.trace-row {
  display: grid;
  grid-template-columns: 148px minmax(0, 1fr) 54px;
  align-items: center;
  gap: 10px;
}

.trace-name {
  font-family: var(--erj-font-mono);
  font-size: 12px;
  color: var(--erj-ink-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.trace-bar-track {
  height: 7px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-surface-subtle);
  overflow: hidden;
}

.trace-bar-fill {
  display: block;
  height: 100%;
  border-radius: var(--erj-radius-full);
  background: var(--erj-accent);
}

.trace-ms {
  font-family: var(--erj-font-mono);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  text-align: right;
  color: var(--erj-ink-muted);
}

.wide-card {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
}

.wide-card-left {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-width: 600px;
}

.modality-row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 4px;
}

.modality-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: var(--erj-radius-md);
  background: var(--erj-canvas);
  border: 1px solid var(--erj-border);
  font-size: 13px;
  color: var(--erj-ink-primary);

  svg {
    width: 15px;
    height: 15px;
    color: var(--erj-accent);
  }
}

.im-channels-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(120px, 1fr));
  gap: 10px;
  flex-shrink: 0;
}

.channel-badge {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-radius: var(--erj-radius-md);
  background: var(--erj-canvas);
  border: 1px solid var(--erj-border);
  font-size: 13px;
  font-weight: 500;
  color: var(--erj-ink-primary);
}

.channel-dot {
  width: 7px;
  height: 7px;
  border-radius: var(--erj-radius-full);
  background: var(--erj-mint);
}

@media (max-width: 960px) {
  .span-7,
  .span-5,
  .span-12 {
    grid-column: span 12;
  }

  .wide-card {
    flex-direction: column;
    align-items: flex-start;
  }

  .im-channels-grid {
    width: 100%;
  }
}

@media (max-width: 768px) {
  .trace-row {
    grid-template-columns: 1fr;
    gap: 4px;
  }

  .trace-ms {
    text-align: left;
  }
}
</style>
