import type { AiModelPlazaMeta } from '../../types/model-plaza.types';

/**
 * 七牛云 OpenAI 兼容在役对话模型种子描述项
 */
export interface QiniuChatModelSeed {
  modelId: string;
  modelName: string;
  contextLength: number;
  maxOutput: number;
  creditCost: number;
  sortOrder: number;
  supportsVision: boolean;
  supportsReasoning: boolean;
  description: string;
  plazaMeta: AiModelPlazaMeta;
  /** 可选计费模式（未指定时默认走 flat_per_request 固定积分档） */
  billingMode?: 'flat_per_request' | 'token_usage_with_reserve';
  /** 按量计费常规区输入单价（积分 / 1k tokens） */
  inputPrice?: number;
  /** 按量计费常规区输出单价（积分 / 1k tokens） */
  outputPrice?: number;
  /** 首次同步入库时的默认启用状态（未指定默认 true；权限待开通模型设为 false） */
  defaultActive?: boolean;
}

/**
 * 七牛云侧已退役下线的旧模型标识（同步时自动下架）
 */
export const QINIU_RETIRED_MODEL_IDS: readonly string[] = [
  'deepseek/deepseek-v4-pro',
  'deepseek/deepseek-v4-flash-vision-exp',
  'moonshotai/kimi-k3-free',
];
