/**
 * DAG 编排工作台 6 类核心节点统一语义元数据
 * 统一服务于左侧节点组件库、中央硬件节点卡与右侧拓扑检查器，避免多处色值分裂
 */
import type { Component } from 'vue'
import { Bot, CircleStop, Database, GitBranch, Wrench, Zap } from 'lucide-vue-next'
import type { DagNodeType } from '@/api/workflow'

export interface WorkflowNodeMeta {
  type: DagNodeType
  code: string
  label: string
  shortLabel: string
  defaultLabel: string
  hint: string
  accent: string
  deepInk: string
  tintBg: string
  tintBorder: string
  badgeGrad: string
  icon: Component
}

export const WORKFLOW_NODE_META: Record<DagNodeType, WorkflowNodeMeta> = {
  start: {
    type: 'start',
    code: 'START',
    label: '开始 Start',
    shortLabel: '开始触发',
    defaultLabel: '触发输入',
    hint: '唯一触发入口',
    accent: '#3B82F6',
    deepInk: '#1D4ED8',
    tintBg: '#F0F7FF',
    tintBorder: '#BFDBFE',
    badgeGrad: 'linear-gradient(180deg, #EFF6FF 0%, #DBEAFE 100%)',
    icon: Zap,
  },
  rag: {
    type: 'rag',
    code: 'RAG',
    label: '知识检索 RAG',
    shortLabel: '知识库检索',
    defaultLabel: '知识检索',
    hint: '混合双路召回',
    accent: '#10B981',
    deepInk: '#047857',
    tintBg: '#ECFDF5',
    tintBorder: '#A7F3D0',
    badgeGrad: 'linear-gradient(180deg, #ECFDF5 0%, #D1FAE5 100%)',
    icon: Database,
  },
  condition: {
    type: 'condition',
    code: 'BRANCH',
    label: '条件分支 Condition',
    shortLabel: '条件路由',
    defaultLabel: '条件路由',
    hint: '多路规则分支',
    accent: '#F59E0B',
    deepInk: '#B45309',
    tintBg: '#FFFBEB',
    tintBorder: '#FDE68A',
    badgeGrad: 'linear-gradient(180deg, #FFFBEB 0%, #FEF3C7 100%)',
    icon: GitBranch,
  },
  agent: {
    type: 'agent',
    code: 'AGENT',
    label: '智能体 Agent',
    shortLabel: '智能体推理',
    defaultLabel: '智能体节点',
    hint: '模型/角色/Swarm',
    accent: '#4F46E5',
    deepInk: '#3730A3',
    tintBg: '#EEF2FF',
    tintBorder: '#C7D2FE',
    badgeGrad: 'linear-gradient(180deg, #EEF2FF 0%, #E0E7FF 100%)',
    icon: Bot,
  },
  tool: {
    type: 'tool',
    code: 'TOOL',
    label: '工具调用 Tool',
    shortLabel: '插件工具',
    defaultLabel: '内置工具',
    hint: '确定性插件',
    accent: '#06B6D4',
    deepInk: '#0E7490',
    tintBg: '#ECFEFF',
    tintBorder: '#A5F3FC',
    badgeGrad: 'linear-gradient(180deg, #ECFEFF 0%, #CFFAFE 100%)',
    icon: Wrench,
  },
  end: {
    type: 'end',
    code: 'END',
    label: '结束 End',
    shortLabel: '汇聚输出',
    defaultLabel: '输出汇聚',
    hint: '结果收敛输出',
    accent: '#E11D48',
    deepInk: '#BE123C',
    tintBg: '#FFF1F2',
    tintBorder: '#FECDD3',
    badgeGrad: 'linear-gradient(180deg, #FFF1F2 0%, #FFE4E6 100%)',
    icon: CircleStop,
  },
}

export const WORKFLOW_PALETTE_LIST: WorkflowNodeMeta[] = [
  WORKFLOW_NODE_META.start,
  WORKFLOW_NODE_META.rag,
  WORKFLOW_NODE_META.condition,
  WORKFLOW_NODE_META.agent,
  WORKFLOW_NODE_META.tool,
  WORKFLOW_NODE_META.end,
]
