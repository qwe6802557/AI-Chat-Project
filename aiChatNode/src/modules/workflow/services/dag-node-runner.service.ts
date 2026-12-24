import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AgentRole } from '../../channel/entities/agent-role.entity';
import { AgentExecutorService } from '../../chat/services/agent-executor.service';
import {
  SwarmOrchestratorService,
  type SwarmTimelineEvent,
} from '../../chat/services/swarm-orchestrator.service';
import { HybridRagService } from '../../knowledge-base/services/hybrid-rag.service';
import { TraceContextService } from '../../observability/services/trace-context.service';
import { ToolRegistryService } from '../../tools/tools.registry.service';
import type { DagWorkflowNode } from '../entities/agent-workflow.entity';
import {
  evaluateConditionRule,
  resolveTemplateString,
} from '../utils/dag-validator.util';
import type {
  DagNodeExecutionContext,
  DagNodeOutcome,
  DagNodeScopeEntry,
} from './dag-workflow-executor.types';

/**
 * DAG 工作流 6 类节点原语执行器（start / rag / tool / condition / agent / end）
 */
@Injectable()
export class DagNodeRunnerService {
  constructor(
    private readonly agentExecutorService: AgentExecutorService,
    private readonly swarmOrchestratorService: SwarmOrchestratorService,
    private readonly toolRegistryService: ToolRegistryService,
    private readonly hybridRagService: HybridRagService,
    @InjectRepository(AgentRole)
    private readonly roleRepo: Repository<AgentRole>,
    @Optional()
    private readonly traceContext?: TraceContextService,
  ) {}

  /**
   * 按节点类型执行单个 DAG 节点并自动记录全链路 Trace Span
   */
  async executeSingleNode(
    node: DagWorkflowNode,
    ctx: DagNodeExecutionContext,
    scope: Record<string, DagNodeScopeEntry>,
    emitTimeline: (evt: SwarmTimelineEvent) => void,
  ): Promise<DagNodeOutcome> {
    const label = node.data?.label || node.type;
    const run = async (): Promise<DagNodeOutcome> => {
      switch (node.type) {
        case 'start':
          return {
            output: ctx.input,
            data: {
              input: ctx.input,
              ...(ctx.initialVariables || {}),
            },
          };
        case 'rag':
          return this.runRagNode(node, ctx, scope);
        case 'tool':
          return this.runToolNode(node, label, ctx, scope);
        case 'condition':
          return this.runConditionNode(node, scope);
        case 'agent':
          return this.runAgentNode(node, ctx, scope, emitTimeline);
        case 'end':
          return this.runEndNode(node, ctx, scope);
      }
    };

    const nodeInputSummary =
      node.type === 'start'
        ? ctx.input
        : node.data?.promptTemplate
          ? resolveTemplateString(node.data.promptTemplate, scope)
          : node.data?.queryTemplate
            ? resolveTemplateString(node.data.queryTemplate, scope)
            : ctx.input;

    if (typeof this.traceContext?.withSpan !== 'function') {
      return run();
    }

    return this.traceContext.withSpan(
      {
        spanType: 'dag_node',
        nodeId: node.id,
        name: `Node · ${label}`,
        modelId: node.data?.modelId ?? null,
        input: nodeInputSummary,
        metadata: { nodeType: node.type, nodeId: node.id },
      },
      async (recorder) => {
        const outcome = await run();
        if (outcome.modelId) {
          recorder?.setModelId(outcome.modelId);
        }
        if (outcome.usage) {
          recorder?.setUsage({
            promptTokens: outcome.usage.promptTokens,
            completionTokens: outcome.usage.completionTokens,
          });
        }
        recorder?.setOutput(outcome.output);
        return outcome;
      },
    );
  }

  private async runRagNode(
    node: DagWorkflowNode,
    ctx: DagNodeExecutionContext,
    scope: Record<string, DagNodeScopeEntry>,
  ): Promise<DagNodeOutcome> {
    const kbIds = node.data?.knowledgeBaseIds || [];
    const query =
      resolveTemplateString(node.data?.queryTemplate, scope).trim() ||
      ctx.input;
    if (!kbIds.length) {
      return {
        output: '',
        data: { contextText: '', sources: [], hitCount: 0 },
      };
    }

    const results = await this.hybridRagService.search({
      userId: ctx.userId,
      query,
      knowledgeBaseIds: kbIds,
      limit: Math.min(10, Math.max(1, Number(node.data?.topK || 5))),
    });

    const contextText = results
      .map(
        (r, idx) =>
          `[${idx + 1}] 《${r.documentTitle}》(${(r.score * 100).toFixed(0)}%):\n${r.content}`,
      )
      .join('\n\n');

    return {
      output: contextText || '未检索到高相关知识切片',
      data: {
        contextText,
        sources: results,
        hitCount: results.length,
      },
    };
  }

  private async runToolNode(
    node: DagWorkflowNode,
    label: string,
    ctx: DagNodeExecutionContext,
    scope: Record<string, DagNodeScopeEntry>,
  ): Promise<DagNodeOutcome> {
    const toolName = node.data?.toolName || '';
    if (!toolName) {
      throw new Error(`工具节点 [${label}] 未选择内置插件`);
    }
    const resolvedArgs: Record<string, unknown> = {};
    for (const [k, rawTpl] of Object.entries(node.data?.argsTemplate || {})) {
      resolvedArgs[k] = resolveTemplateString(rawTpl, scope);
    }

    const execContext = {
      userId: ctx.userId,
      sessionId: ctx.sessionId || '',
      userMessage: ctx.input,
    };

    if (typeof this.toolRegistryService.evaluateToolRisk === 'function') {
      const risk = this.toolRegistryService.evaluateToolRisk(
        toolName,
        resolvedArgs,
        execContext,
      );
      if (risk.requiresApproval && !ctx.allowHighRiskTools) {
        const blockReason =
          risk.reason ||
          `高风险工具 [${toolName}] 需人工交互授权，已在自动化工作流中安全拦截`;
        if (this.traceContext) {
          await this.traceContext.recordInstantSpan({
            spanType: 'tool',
            name: `Risk Blocked · ${toolName}`,
            nodeId: node.id,
            status: 'failed',
            input: resolvedArgs,
            output: blockReason,
            metadata: {
              riskLevel: risk.level,
              requiresApproval: true,
              blockedByPolicy: true,
            },
          });
        }
        throw new Error(`工具节点 [${label}] 风控拦截: ${blockReason}`);
      }
    }

    const record = await this.toolRegistryService.executeTool(
      toolName,
      resolvedArgs,
      execContext,
    );

    if (record.result.status !== 'success') {
      throw new Error(record.result.error || `工具 [${toolName}] 执行失败`);
    }

    const outputStr =
      typeof record.result.output === 'string'
        ? record.result.output
        : JSON.stringify(record.result.output ?? '');

    return {
      output: outputStr,
      data: { rawOutput: record.result.output as unknown, toolName },
    };
  }

  private runConditionNode(
    node: DagWorkflowNode,
    scope: Record<string, DagNodeScopeEntry>,
  ): DagNodeOutcome {
    const rules = node.data?.rules || [];
    let matchedHandle = 'else';
    let matchedLabel = '默认分支 (Else)';

    for (const rule of rules) {
      if (evaluateConditionRule(rule, scope)) {
        matchedHandle = rule.id;
        matchedLabel = rule.label || rule.id;
        break;
      }
    }

    return {
      output: matchedLabel,
      data: { matchedHandle, matchedLabel },
      matchedHandle,
    };
  }

  private async runAgentNode(
    node: DagWorkflowNode,
    ctx: DagNodeExecutionContext,
    scope: Record<string, DagNodeScopeEntry>,
    emitTimeline: (evt: SwarmTimelineEvent) => void,
  ): Promise<DagNodeOutcome> {
    const promptText =
      resolveTemplateString(node.data?.promptTemplate, scope).trim() ||
      ctx.input;

    let role: AgentRole | null = null;
    if (node.data?.roleId) {
      role = await this.roleRepo.findOne({
        where: { id: node.data.roleId, userId: ctx.userId },
      });
    }

    const effectiveModelId =
      node.data?.modelId || role?.boundModelId || ctx.fallbackModelId;

    if (role?.isTeam && role.teamConfig?.subAgentRoleIds?.length) {
      const subRoles = await this.roleRepo.find({
        where: {
          id: In(role.teamConfig.subAgentRoleIds),
          userId: ctx.userId,
        },
      });

      if (subRoles.length > 0) {
        const swarmRes = await this.swarmOrchestratorService.execute({
          teamRole: role,
          subAgentRoles: subRoles,
          userMessage: promptText,
          messages: [{ role: 'user', content: promptText }],
          defaultModelId: effectiveModelId,
          context: {
            userId: ctx.userId,
            sessionId: ctx.sessionId,
            userMessage: promptText,
          },
          onTimelineEvent: emitTimeline,
        });

        return {
          output: swarmRes.content,
          data: {
            roleName: role.name,
            strategy: role.teamConfig.routerStrategy || 'supervisor',
          },
          modelId: effectiveModelId,
          usage: swarmRes.usage,
        };
      }
    }

    // 若节点或关联角色附带知识库，则自动前置检索注入上下文
    const kbIds = node.data?.knowledgeBaseIds?.length
      ? node.data.knowledgeBaseIds
      : role?.knowledgeBaseIds || [];
    let ragSupplement = '';
    if (kbIds.length > 0) {
      const hits = await this.hybridRagService.search({
        userId: ctx.userId,
        query: promptText,
        knowledgeBaseIds: kbIds,
        limit: 4,
      });
      if (hits.length > 0) {
        ragSupplement = hits
          .map((h, i) => `[${i + 1}] 《${h.documentTitle}》: ${h.content}`)
          .join('\n\n');
      }
    }

    const basePrompt = node.data?.systemPrompt || role?.systemPrompt || '';
    const systemInstruction = ragSupplement
      ? `${basePrompt ? `${basePrompt}\n\n` : ''}【参考知识库】：\n${ragSupplement}`
      : basePrompt || undefined;

    const enabledTools = node.data?.enabledTools?.length
      ? node.data.enabledTools
      : role?.enabledTools || [];

    const agentResult = await this.agentExecutorService.execute({
      modelId: effectiveModelId,
      systemInstruction,
      messages: [{ role: 'user', content: promptText }],
      enabledTools,
      maxLoops: Math.min(5, Math.max(1, Number(node.data?.maxLoops || 3))),
      timeoutMs: 30000,
      context: {
        userId: ctx.userId,
        sessionId: ctx.sessionId,
        userMessage: promptText,
      },
    });

    return {
      output: agentResult.content,
      data: { trajectory: agentResult.trajectory },
      modelId: effectiveModelId,
      usage: agentResult.totalUsage,
    };
  }

  private runEndNode(
    node: DagWorkflowNode,
    ctx: DagNodeExecutionContext,
    scope: Record<string, DagNodeScopeEntry>,
  ): DagNodeOutcome {
    const tpl = node.data?.responseTemplate?.trim();
    if (tpl) {
      const resolved = resolveTemplateString(tpl, scope).trim();
      return {
        output: resolved,
        data: { assembled: true },
      };
    }

    // 未配置显式模板时，自动选取最近完成的非 start 上游产出
    let fallbackOutput = '';
    for (const key of Object.keys(scope).reverse()) {
      if (key !== 'start' && key !== node.id && scope[key]?.output) {
        fallbackOutput = String(scope[key].output);
        break;
      }
    }
    return {
      output: fallbackOutput || ctx.input,
      data: { assembled: false },
    };
  }
}
