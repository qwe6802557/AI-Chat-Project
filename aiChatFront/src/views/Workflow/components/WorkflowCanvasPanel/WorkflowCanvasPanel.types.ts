import { MarkerType, type Edge, type Node } from '@vue-flow/core'
import type {
  DagNodeData,
  DagNodeType,
  DagWorkflowGraph,
  DagWorkflowNode,
} from '@/api/workflow'

/** WorkflowCanvasPanel 组件入参 */
export interface WorkflowCanvasPanelProps {
  initialWorkflowId?: string
}

/** 右侧抽屉工作模式：节点属性配置或 SSE 调试控制台 */
export type WorkflowCanvasDrawerMode = 'config' | 'debug'

/** 调试运行收敛元信息 */
export interface WorkflowDebugMeta {
  durationMs: number
  totalTokens: number
  chargedCredits: number
}

/** 提取异常消息文本 */
export function getWorkflowErrorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback
}

/** 默认静态连线为银灰，选中、关联选中节点或调试流经时动态高亮为钴蓝 */
export function buildEdgeStyle(highlighted = false, animated = false) {
  const stroke = highlighted || animated ? '#2563EB' : '#94A3B8'
  return {
    type: 'default',
    animated,
    markerEnd: {
      type: MarkerType.ArrowClosed,
      color: stroke,
    },
    style: {
      stroke,
      strokeWidth: highlighted || animated ? 1.85 : 1.5,
    },
  }
}

/** 碰撞检测式网格排布，避免连续新增节点互相叠压遮挡 */
export function findNextNodePosition(nodes: Node[]): { x: number; y: number } {
  if (nodes.length === 0) return { x: 80, y: 160 }

  const CLEARANCE_X = 256
  const CLEARANCE_Y = 188
  const isOccupied = (cx: number, cy: number) =>
    nodes.some(
      (n) =>
        Math.abs(n.position.x - cx) < CLEARANCE_X &&
        Math.abs(n.position.y - cy) < CLEARANCE_Y,
    )

  const baseY = Math.round(nodes[0]?.position.y ?? 160)
  const minX = nodes.reduce((acc, n) => Math.min(acc, n.position.x), 80)

  for (let row = 0; row < 5; row++) {
    const cy = baseY + row * 204
    for (let col = 0; col < 6; col++) {
      const cx = minX + col * 276
      if (!isOccupied(cx, cy)) {
        return { x: cx, y: cy }
      }
    }
  }

  const maxX = nodes.reduce((acc, n) => Math.max(acc, n.position.x), 80)
  return { x: maxX + 276, y: baseY }
}

/** 根据节点类型构造初始节点数据与默认模板 */
export function createDefaultNodeData(type: DagNodeType, index: number): DagNodeData {
  const defaultLabels: Record<DagNodeType, string> = {
    start: '触发输入',
    agent: `分析智能体 ${index}`,
    rag: '知识库召回',
    tool: '插件工具',
    condition: '条件分支',
    end: '输出汇总',
  }

  const extraData: Partial<DagNodeData> = {}
  if (type === 'condition') {
    extraData.rules = [
      {
        id: 'branch_1',
        label: '规则分支',
        variable: 'start.input',
        operator: 'not_empty',
        value: '',
      },
    ]
  } else if (type === 'tool') {
    extraData.toolName = 'calculator'
    extraData.argsTemplate = { expression: '1+1' }
  } else if (type === 'agent') {
    extraData.promptTemplate = '{{start.input}}'
  }

  return { label: defaultLabels[type], ...extraData }
}

/** 将 VueFlow 节点数组序列化为后端 DAG 节点结构 */
export function serializeFlowNodes(nodes: Node[]): DagWorkflowNode[] {
  return nodes.map((n) => ({
    id: n.id,
    type: (n.type || 'agent') as DagNodeType,
    position: { x: Math.round(n.position.x), y: Math.round(n.position.y) },
    data: { ...(n.data || { label: '' }) },
  }))
}

/** 将当前画布节点与连线组装为草稿图谱入参 */
export function buildWorkflowGraphPayload(
  nodes: DagWorkflowNode[],
  edges: Edge[],
): DagWorkflowGraph {
  return {
    nodes,
    edges: edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle || null,
      targetHandle: e.targetHandle || null,
      label: typeof e.label === 'string' ? e.label : undefined,
    })),
  }
}
