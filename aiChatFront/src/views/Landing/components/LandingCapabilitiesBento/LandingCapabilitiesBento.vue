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
            <span class="ledger-balance">24,800 积分</span>
          </div>
          <div class="ledger-rows">
            <div class="ledger-row">
              <span>每日基础免费发放</span>
              <span class="ledger-delta positive">+10,000 积分</span>
            </div>
            <div class="ledger-row">
              <span>DeepSeek-R1 推理会话</span>
              <span class="ledger-delta">-184 积分</span>
            </div>
            <div class="ledger-row">
              <span>RAG 向量索引构建</span>
              <span class="ledger-delta">-42 积分</span>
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
              <ImageIcon :size="15" :stroke-width="1.5" aria-hidden="true" />
              灵感生图
            </span>
            <span class="modality-chip">
              <Video :size="15" :stroke-width="1.5" aria-hidden="true" />
              视频生成
            </span>
            <span class="modality-chip">
              <AudioWaveform :size="15" :stroke-width="1.5" aria-hidden="true" />
              语音合成
            </span>
          </div>
        </div>
        <div class="im-channels-grid">
          <span v-for="channel in IM_CHANNELS" :key="channel.key" class="channel-badge">
            <BrandIcon :name="channel.key" variant="color" :size="16" />
            <span>{{ channel.label }}</span>
          </span>
        </div>
      </article>
    </div>
  </section>
</template>

<script setup lang="ts">
import { AudioWaveform, Image as ImageIcon, Video } from 'lucide-vue-next'
import BrandIcon from '@/components/common/BrandIcon.vue'
import {
  DAG_NODES,
  IM_CHANNELS,
  MODEL_ENTRIES,
  TRACE_SPANS,
} from './LandingCapabilitiesBento'

defineOptions({
  name: 'LandingCapabilitiesBento',
})
</script>

<style scoped lang="scss" src="./LandingCapabilitiesBento.scss"></style>
