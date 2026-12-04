/**
 * 工具插件类型定义
 */
import type { PptStylePreference } from './presentation.types';

export type ToolRiskLevel = 'low' | 'medium' | 'high';

export interface ToolRiskEvaluation {
  level: ToolRiskLevel;
  requiresApproval: boolean;
  reason?: string;
}

export interface ToolMetadata {
  id: string;
  name: string;
  title: string;
  description: string;
  icon: string;
  category: 'system' | 'data' | 'utility' | 'network';
  supportsPresetMode: boolean;
  supportsFunctionCall: boolean;
  riskLevel?: ToolRiskLevel;
  parametersSchema: {
    type: 'object';
    properties: Record<string, any>;
    required?: string[];
  };
}

export interface ToolExecutionResult {
  status: 'success' | 'error';
  output: any;
  durationMs: number;
  error?: string;
  rawOutput?: string;
}

export interface ToolExecutionContext {
  userId?: string;
  sessionId?: string;
  userMessage?: string;
  attachmentIds?: string[];
  toolCallId?: string;
  /** 前端工具栏传入的 PPT 视觉风格偏好（用于透传 visualMode 等配置） */
  pptStyle?: PptStylePreference;
}

export interface IToolPlugin {
  readonly metadata: ToolMetadata;
  evaluateRisk?(args: Record<string, any>, context?: ToolExecutionContext): ToolRiskEvaluation;
  execute(args: Record<string, any>, context?: ToolExecutionContext): Promise<ToolExecutionResult>;
}

export interface ToolExecutionRecord {
  id: string;
  name: string;
  title: string;
  callType: 'user_preset' | 'model_function_call';
  args: Record<string, any>;
  result: ToolExecutionResult;
  riskEvaluation?: ToolRiskEvaluation;
  createdAt: string;
}
