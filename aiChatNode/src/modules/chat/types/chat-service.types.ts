import type { AiModelTieredPricingRule } from '../../ai-provider/types/model-plaza.types';
import type {
  ChatCreditChargeSummary,
  UserCreditsSnapshot,
} from '../../credits/types/credits.types';
import type { SearchSource } from '../../web-search/types/web-search.types';
import type { ChatMessage as ChatRecord } from '../entities/chat.entity';
import type { ExtractedAssistantReasoning } from '../utils/assistant-content.util';

/** 会话消息附件 DTO */
export interface SessionMessageAttachmentDto {
  id: string;
  url: string;
  name: string;
  type: string;
  sizeBytes: number;
  width?: number | null;
  height?: number | null;
  category?: 'image' | 'pdf' | 'document';
  charCount?: number | null;
  extractedText?: string | null;
}

/** 分页会话消息返回结构 */
export type SessionMessageDto = Pick<
  ChatRecord,
  | 'id'
  | 'userId'
  | 'sessionId'
  | 'userMessage'
  | 'aiMessage'
  | 'model'
  | 'usage'
  | 'reasoning'
  | 'sources'
  | 'toolCalls'
  | 'traceId'
  | 'agentTimeline'
  | 'createdAt'
  | 'updatedAt'
> & {
  attachments: SessionMessageAttachmentDto[];
  charge?: ChatCreditChargeSummary | null;
  sources?: SearchSource[] | null;
};

/** 聊天消息事务落库结果 */
export interface PersistedChatMessageResult {
  savedMessage: ChatRecord;
  sessionId: string;
  charge: ChatCreditChargeSummary;
  creditsSnapshot: UserCreditsSnapshot;
}

/** 规范化后的助手正文与推理内容 */
export interface FinalizedAssistantPayload {
  content: string;
  reasoning: ExtractedAssistantReasoning | null;
}

import type { AgentRole } from '../../channel/entities/agent-role.entity';
import type { WebSearchResult } from '../../web-search/types/web-search.types';
import type { ChatMessage } from './completion.types';

/** 经过模型元数据与视觉能力归一化后的计费配置 */
export interface ResolvedChatModelConfig {
  modelId: string;
  billingMode: string;
  reserveCredits: number;
  inputPrice: number;
  outputPrice: number;
  maxOutput: number;
  providerName?: string | null;
  supportsVision: boolean;
  pricingRule?: AiModelTieredPricingRule | null;
}

/** 对话回合准备阶段产物（同步与流式共用） */
export interface PreparedConversationTurn {
  userId: string;
  sessionId?: string;
  effectiveWorkflowId: string | null;
  selectedRole: AgentRole | null;
  effectiveKnowledgeBaseIds: string[];
  clientRequestId: string;
  attachmentIds: string[];
  messages: ChatMessage[];
  openAiTools: Array<{
    type: 'function';
    function: { name: string; description: string; parameters: unknown };
  }>;
  isDataPptActive: boolean;
  searchResult: WebSearchResult | null;
  chargeModel: ResolvedChatModelConfig;
  reserveCredits: number;
}
