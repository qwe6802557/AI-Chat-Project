import {
  Inject,
  Injectable,
  Logger,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AiModelService } from '../../ai-provider/ai-model.service';
import { AgentExecutorService } from '../../chat/services/agent-executor.service';
import { SwarmOrchestratorService } from '../../chat/services/swarm-orchestrator.service';
import type { ChatMessage } from '../../chat/types/completion.types';
import { CreditsService } from '../../credits/credits.service';
import { CreditBusinessType } from '../../credits/types/credits.types';
import {
  HybridRagService,
  type RagSearchResult,
} from '../../knowledge-base/services/hybrid-rag.service';
import { TraceContextService } from '../../observability/services/trace-context.service';
import { WorkflowService } from '../../workflow/services/workflow.service';
import { CloudNotesIntegrationService } from '../../cloud-notes-integration/cloud-notes-integration.service';
import { CodeControlImService } from '../../code-control/services/code-control-im.service';
import { ChannelMetricsService } from '../channel-metrics.service';
import { AgentRole } from '../entities/agent-role.entity';
import { ChannelConfig } from '../entities/channel-config.entity';
import {
  ChannelMessage,
  type ChannelRagSourceItem,
} from '../entities/channel-message.entity';
import { ChannelSessionMemoryService } from './channel-session-memory.service';

/**
 * 外部通道入站消息处理管线：积分预检、RAG 召回、Workflow/Swarm/Agent 执行、审计归档与扣费
 */
@Injectable()
export class ChannelInboundPipelineService {
  private readonly logger = new Logger(ChannelInboundPipelineService.name);

  constructor(
    @InjectRepository(ChannelConfig)
    private readonly channelRepo: Repository<ChannelConfig>,
    @InjectRepository(AgentRole)
    private readonly roleRepo: Repository<AgentRole>,
    @InjectRepository(ChannelMessage)
    private readonly messageRepo: Repository<ChannelMessage>,
    private readonly aiModelService: AiModelService,
    private readonly creditsService: CreditsService,
    private readonly ragService: HybridRagService,
    private readonly channelMetricsService: ChannelMetricsService,
    private readonly agentExecutorService: AgentExecutorService,
    private readonly sessionMemoryService: ChannelSessionMemoryService,
    @Optional()
    private readonly swarmOrchestratorService?: SwarmOrchestratorService,
    @Optional()
    @Inject(forwardRef(() => WorkflowService))
    private readonly workflowService?: WorkflowService,
    @Optional()
    private readonly traceContext?: TraceContextService,
    @Optional()
    private readonly cloudNotesIntegrationService?: CloudNotesIntegrationService,
    @Optional()
    @Inject(forwardRef(() => CodeControlImService))
    private readonly codeControlImService?: CodeControlImService,
  ) {}

  private getErrorMessage(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
  }

  /**
   * 外部消息处理分发入口（附带可选全链路 Trace 包装）
   */
  async handleInboundMessage(
    instanceId: string,
    channelType: string,
    fromId: string,
    content: string,
    contextToken?: string,
  ): Promise<string | null> {
    void contextToken;
    const config = await this.channelRepo.findOne({
      where: { id: instanceId },
      relations: ['role'],
    });
    if (!config) return null;

    if (!this.traceContext) {
      return this.processInboundMessage(
        config,
        instanceId,
        channelType,
        fromId,
        content,
      );
    }

    return this.traceContext.runWithTrace(
      {
        userId: config.userId,
        source: 'channel',
        channelInstanceId: instanceId,
        roleId: config.roleId || null,
        workflowId: config.workflowId || null,
        title: `[${channelType}] ${content.slice(0, 60)}`,
      },
      async () =>
        this.processInboundMessage(
          config,
          instanceId,
          channelType,
          fromId,
          content,
        ),
    );
  }

  private async processInboundMessage(
    config: ChannelConfig,
    instanceId: string,
    channelType: string,
    fromId: string,
    content: string,
  ): Promise<string | null> {
    const userId = config.userId;

    // 优先识别 /memo、/速记、/note、/笔记 云笔记速记指令（直通云笔记，零积分消耗）
    if (this.cloudNotesIntegrationService) {
      const commandReply =
        await this.cloudNotesIntegrationService.tryHandleChannelCommand({
          userId,
          channelType,
          instanceId,
          fromId,
          content,
        });
      if (commandReply !== null) {
        return commandReply;
      }
    }

    // 拦截 ERJ Code 远程控制与审批指令（零积分消耗，未配对会话直接提示授权步骤）
    if (this.codeControlImService) {
      const codeReply = await this.codeControlImService.tryHandleChannelCommand(
        {
          userId,
          channelType,
          instanceId,
          instanceName: config.instanceName || config.name,
          fromId,
          content,
        },
      );
      if (codeReply !== null) {
        return codeReply;
      }
    }

    let targetModelId: string =
      config.role?.boundModelId || config.boundModelId || '';
    if (!targetModelId) {
      const allModels = await this.aiModelService.findAll(true);
      const defaultModel =
        allModels.find((m) => m.isDefault && m.isActive) ||
        allModels.find((m) => m.isActive);
      targetModelId =
        defaultModel?.modelId || 'deepseek/deepseek-v4.1-flash-1214';
    }

    const effectivePrompt =
      config.role?.systemPrompt || config.systemPrompt || null;
    const roleTag = config.role ? `[角色:${config.role.name}]` : '[默认人设]';
    const startTime = Date.now();

    this.logger.log(
      `[通道入站] 用户[${userId}] 实例[${config.instanceName || config.name}] ${roleTag} 来源[${fromId}] 消息="${content}" 目标模型[${targetModelId}]`,
    );

    // 积分余额校验：通道所有者可用积分不足时阻断并友好回复
    const model = await this.aiModelService.findByModelId(targetModelId);
    const costCredits = Math.max(1, model?.creditCost || 1);
    const snapshot = await this.creditsService.getSnapshotForUser(userId);

    if (!snapshot || snapshot.remaining < costCredits) {
      this.logger.warn(
        `用户[${userId}]智能助理[${config.instanceName || channelType}]可用积分不足 (剩余: ${snapshot?.remaining || 0}, 所需: ${costCredits})`,
      );
      return '可用积分已耗尽, 请联系管理员';
    }

    // 检索挂载的专属知识库 (Agent RAG)
    let ragPrompt = '';
    let ragSources: ChannelRagSourceItem[] | null = null;
    const kbIds = config.role?.knowledgeBaseIds;
    if (kbIds && kbIds.length > 0) {
      try {
        const ragResults = await this.ragService.search({
          userId,
          query: content,
          knowledgeBaseIds: kbIds,
          limit: 5,
        });
        if (ragResults && ragResults.length > 0) {
          ragPrompt = this.buildRagContextPrompt(ragResults);
          ragSources = ragResults.map((r) => ({
            documentTitle: r.documentTitle,
            score: r.score,
            content: r.content,
            chunkIndex: r.chunkIndex,
          }));
          this.logger.log(
            `[通道RAG] 角色[${config.role?.name}] 命中知识库切片 ${ragResults.length} 条`,
          );
        }
      } catch (err: unknown) {
        this.logger.warn(
          `[通道RAG] 检索知识库失败: ${this.getErrorMessage(err)}`,
        );
      }
    }

    // 持久化记录外部用户入站消息
    await this.messageRepo
      .save(
        this.messageRepo.create({
          userId,
          instanceId,
          channelType,
          fromId,
          senderName: null,
          roleId: config.roleId || null,
          roleName: config.role?.name || null,
          modelId: targetModelId,
          senderType: 'user',
          content,
          costCredits: 0,
          ragSources: null,
        }),
      )
      .catch((err: unknown) =>
        this.logger.warn(`归档外部用户消息异常: ${this.getErrorMessage(err)}`),
      );

    // 加载双层会话记忆窗口并组装上下文
    const history = await this.sessionMemoryService.loadSessionMemory(
      userId,
      instanceId,
      fromId,
    );

    const messages: ChatMessage[] = [];
    let systemInstruction = effectivePrompt || '';
    if (ragPrompt) {
      systemInstruction = systemInstruction
        ? `${systemInstruction}\n\n${ragPrompt}`
        : ragPrompt;
    }
    if (systemInstruction) {
      messages.push({ role: 'system', content: systemInstruction });
    }

    messages.push(...history.slice(-6));
    messages.push({ role: 'user', content });

    try {
      const { answer, trajectoryMeta } = await this.executeReplyPipeline(
        config,
        userId,
        instanceId,
        content,
        targetModelId,
        messages,
      );

      await this.messageRepo
        .save(
          this.messageRepo.create({
            userId,
            instanceId,
            channelType,
            fromId,
            senderName:
              config.role?.name || config.instanceName || 'AI智能助理',
            roleId: config.roleId || null,
            roleName: config.role?.name || null,
            modelId: targetModelId,
            senderType: 'assistant',
            content: answer,
            costCredits,
            ragSources,
            metadata: trajectoryMeta,
          }),
        )
        .catch((err: unknown) =>
          this.logger.warn(
            `归档助理回复消息异常: ${this.getErrorMessage(err)}`,
          ),
        );

      // 维护更新 Redis 滑动记忆窗口（包含最新问答）
      history.push({ role: 'user', content });
      history.push({ role: 'assistant', content: answer });
      await this.sessionMemoryService.saveSessionMemory(
        userId,
        instanceId,
        fromId,
        history,
      );

      // 对话完成，扣除通道所有者积分
      await this.creditsService
        .deductDirectCredits({
          userId,
          amount: costCredits,
          businessType: CreditBusinessType.CHAT_MESSAGE,
          modelId: targetModelId,
          remark: `智能助理[${config.instanceName || channelType}]对话消耗`,
        })
        .catch((err: unknown) => {
          this.logger.error(
            `扣除用户[${userId}]智能助理积分异常: ${this.getErrorMessage(err)}`,
          );
        });

      const latencyMs = Date.now() - startTime;
      await this.channelMetricsService.recordSuccess(instanceId, latencyMs);
      return answer;
    } catch (err: unknown) {
      await this.channelMetricsService.recordError(instanceId);
      this.logger.error(
        `[通道分发] 处理用户[${userId}]实例[${instanceId}]消息失败: ${this.getErrorMessage(err)}`,
      );
      return '抱歉，当前助理处理消息遇到了临时问题，请稍后重试。';
    }
  }

  private async executeReplyPipeline(
    config: ChannelConfig,
    userId: string,
    instanceId: string,
    content: string,
    targetModelId: string,
    messages: ChatMessage[],
  ): Promise<{
    answer: string;
    trajectoryMeta: Record<string, unknown> | null;
  }> {
    const enabledTools = Array.isArray(config.role?.enabledTools)
      ? config.role.enabledTools
      : [];

    let answer = '';
    let trajectoryMeta: Record<string, unknown> | null = null;

    if (config.workflowId && this.workflowService) {
      const wfResult = await this.workflowService.executePublishedWorkflow({
        userId,
        workflowId: config.workflowId,
        input: content,
        sessionId: instanceId,
        defaultModelId: targetModelId,
      });
      if (wfResult.status !== 'completed') {
        throw new Error(wfResult.error || '工作流执行未完成');
      }
      answer = wfResult.content || '';
      if (wfResult.timeline.length > 0) {
        trajectoryMeta = { agentTimeline: wfResult.timeline };
      }
    } else if (
      config.role?.isTeam &&
      config.role.teamConfig?.subAgentRoleIds?.length &&
      this.swarmOrchestratorService
    ) {
      const subRoles = await this.roleRepo.find({
        where: {
          id: In(config.role.teamConfig.subAgentRoleIds),
          userId,
        },
      });
      if (subRoles.length > 0) {
        const swarmResult = await this.swarmOrchestratorService.execute({
          teamRole: config.role,
          subAgentRoles: subRoles,
          userMessage: content,
          messages,
          defaultModelId: targetModelId,
          context: {
            userId,
            sessionId: instanceId,
            userMessage: content,
          },
        });
        answer = swarmResult.content || '';
        if (swarmResult.timeline.length > 0) {
          trajectoryMeta = { agentTimeline: swarmResult.timeline };
        }
      }
    }

    if (!answer && !trajectoryMeta) {
      const agentResult = await this.agentExecutorService.execute({
        modelId: targetModelId,
        messages,
        enabledTools,
        maxLoops: 3,
        timeoutMs: 12000,
        context: {
          userId,
          sessionId: instanceId,
          userMessage: content,
        },
      });
      answer = agentResult.content || '';
      if (agentResult.trajectory.length > 0) {
        trajectoryMeta = { trajectory: agentResult.trajectory };
      }
    }

    return { answer, trajectoryMeta };
  }

  /**
   * 构造通道专属 RAG 上下文与防幻觉指令
   */
  private buildRagContextPrompt(results: RagSearchResult[]): string {
    const docChunks = results
      .map(
        (r, i) =>
          `[${i + 1}] 《${r.documentTitle}》（匹配度 ${(r.score * 100).toFixed(0)}%）:\n${r.content}`,
      )
      .join('\n\n');

    return `【关联知识库资料】：
以下是从您关联的知识库中检索出的真实参考切片：
${docChunks}

【回答指引】：
1. 优先依据上述知识库资料回答问题，并在引用的论断或信息末尾使用引用角标标注来源，如 [1] 或 [2]；
2. 若参考资料未包含回答所需的内容，请明确指出“在当前知识库中未检索到相关内容”，切勿编造虚假信息。`;
  }
}
