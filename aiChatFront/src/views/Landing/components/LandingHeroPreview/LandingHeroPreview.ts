import { computed, ref } from 'vue'

export interface ComparisonRow {
  metric: string
  valA: string
  valB: string
}

export interface HeroPreviewSession {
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

export const PREVIEW_SESSIONS: HeroPreviewSession[] = [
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

/**
 * 落地页 Hero 交互演示会话切换与思考折叠状态
 */
export function useLandingHeroPreview() {
  const activeSessionId = ref<string>(PREVIEW_SESSIONS[0]!.id)
  const reasoningExpanded = ref(false)

  const activeSession = computed<HeroPreviewSession>(
    () => PREVIEW_SESSIONS.find((item) => item.id === activeSessionId.value) ?? PREVIEW_SESSIONS[0]!,
  )

  const selectSession = (sessionId: string) => {
    activeSessionId.value = sessionId
    reasoningExpanded.value = true
  }

  return {
    activeSession,
    reasoningExpanded,
    selectSession,
  }
}
