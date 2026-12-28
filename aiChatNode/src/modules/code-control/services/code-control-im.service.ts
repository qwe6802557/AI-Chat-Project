import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RedisService } from '../../../common/redis/redis.service';
import { ChannelManagerService } from '../../channel/channel-manager.service';
import type { UpdateImTargetDto } from '../dto/code-control.dto';
import type { CodeRemoteApproval } from '../entities/code-remote-approval.entity';
import type { CodeRemoteDevice } from '../entities/code-remote-device.entity';
import { CodeRemoteImTarget } from '../entities/code-remote-im-target.entity';
import type { CodeRemoteSession } from '../entities/code-remote-session.entity';
import {
  formatImApprovalPushMessage,
  formatImSessionTerminalPushMessage,
  formatImStatusDigestMessage,
  generatePairCode,
  parseCodeControlImCommand,
} from '../helpers/code-control-command.helper';
import {
  type RemoteImTargetView,
  formatAlreadyDecidedMessage,
  toImTargetView,
} from '../helpers/code-control-view.mapper';
import { CodeControlService } from './code-control.service';

const PAIR_CODE_TTL_SECONDS = 300;

/**
 * 负责 ERJ Code 远程控制面与 5 大 IM 渠道之间的配对授权、零积分指令路由及主动推送
 */
@Injectable()
export class CodeControlImService {
  private readonly logger = new Logger(CodeControlImService.name);

  constructor(
    @InjectRepository(CodeRemoteImTarget)
    private readonly imTargetRepo: Repository<CodeRemoteImTarget>,
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => CodeControlService))
    private readonly codeControlService: CodeControlService,
    @Inject(forwardRef(() => ChannelManagerService))
    private readonly channelManagerService: ChannelManagerService,
  ) {}

  async generatePairCode(userId: string): Promise<{
    pairCode: string;
    expiresInSeconds: number;
    bindCommand: string;
  }> {
    const pairCode = generatePairCode();
    const key = this.pairKey(pairCode);
    await this.redisService.set(
      key,
      JSON.stringify({ userId, createdAt: Date.now() }),
      { EX: PAIR_CODE_TTL_SECONDS },
    );
    return {
      pairCode,
      expiresInSeconds: PAIR_CODE_TTL_SECONDS,
      bindCommand: `/code bind ${pairCode}`,
    };
  }

  async listImTargets(userId: string): Promise<RemoteImTargetView[]> {
    const rows = await this.imTargetRepo.find({
      where: { userId },
      order: { createdAt: 'DESC' },
    });
    return rows.map((row) => toImTargetView(row));
  }

  async updateImTarget(
    userId: string,
    id: string,
    dto: UpdateImTargetDto,
  ): Promise<RemoteImTargetView> {
    const target = await this.imTargetRepo.findOne({ where: { id, userId } });
    if (!target) {
      throw new NotFoundException('IM 通知目标不存在');
    }
    if (dto.isEnabled !== undefined) target.isEnabled = dto.isEnabled;
    if (dto.notifyOnComplete !== undefined) {
      target.notifyOnComplete = dto.notifyOnComplete;
    }
    if (dto.label !== undefined) target.label = dto.label.trim() || null;
    const saved = await this.imTargetRepo.save(target);
    return toImTargetView(saved);
  }

  async deleteImTarget(
    userId: string,
    id: string,
  ): Promise<{ deleted: boolean }> {
    const target = await this.imTargetRepo.findOne({ where: { id, userId } });
    if (!target) {
      throw new NotFoundException('IM 通知目标不存在');
    }
    await this.imTargetRepo.remove(target);
    return { deleted: true };
  }

  /**
   * 拦截 IM 渠道的 /code、/ok、/no、/steer、/stop 零积分控制指令
   */
  async tryHandleChannelCommand(params: {
    userId: string;
    channelType: string;
    instanceId: string;
    instanceName?: string | null;
    fromId: string;
    content: string;
  }): Promise<string | null> {
    const parsed = parseCodeControlImCommand(params.content);
    if (!parsed) {
      return null;
    }

    if (parsed.kind === 'bind') {
      return this.handleBindCommand(params, parsed.pairCode);
    }

    const bound = await this.imTargetRepo.findOne({
      where: {
        userId: params.userId,
        instanceId: params.instanceId,
        targetFromId: params.fromId,
        isEnabled: true,
      },
    });
    if (!bound) {
      return '当前会话尚未授权接入 ERJ Code 远程控制面，请先在移动端生成 6 位配对码并发送 /code bind <配对码> 完成绑定。';
    }

    if (parsed.kind === 'unbind') {
      await this.imTargetRepo.remove(bound);
      return '已解除当前会话的 ERJ Code 远程审批绑定，后续将不再推送通知或响应控制指令。';
    }

    if (parsed.kind === 'status') {
      return this.handleStatusCommand(params.userId);
    }

    if (parsed.kind === 'approve') {
      return this.handleApproveCommand(params.userId, parsed.shortCode);
    }

    if (parsed.kind === 'reject') {
      return this.handleRejectCommand(params.userId, {
        shortCode: parsed.shortCode,
        explicitShortCode: parsed.explicitShortCode,
        note: parsed.note,
        rawTail: parsed.rawTail,
      });
    }

    if (parsed.kind === 'steer') {
      return this.handleSteerCommand(params.userId, {
        targetCode: parsed.targetCode,
        explicitTargetCode: parsed.explicitTargetCode,
        restMessage: parsed.restMessage,
        rawTail: parsed.rawTail,
      });
    }

    return this.handleStopCommand(params.userId, parsed.targetCode);
  }

  async notifyPendingApproval(
    userId: string,
    device: CodeRemoteDevice,
    session: CodeRemoteSession,
    approval: CodeRemoteApproval,
  ): Promise<void> {
    if (!device.imNotifyEnabled) return;
    const targets = await this.imTargetRepo.find({
      where: { userId, isEnabled: true },
    });
    if (targets.length === 0) return;

    const text = formatImApprovalPushMessage({ device, session, approval });
    await this.dispatchToTargets(userId, targets, text);
  }

  async notifySessionTerminal(
    userId: string,
    device: CodeRemoteDevice,
    session: CodeRemoteSession,
  ): Promise<void> {
    if (!device.imNotifyEnabled) return;
    const targets = await this.imTargetRepo.find({
      where: { userId, isEnabled: true, notifyOnComplete: true },
    });
    if (targets.length === 0) return;

    const text = formatImSessionTerminalPushMessage({ device, session });
    await this.dispatchToTargets(userId, targets, text);
  }

  private async handleBindCommand(
    params: {
      userId: string;
      channelType: string;
      instanceId: string;
      instanceName?: string | null;
      fromId: string;
    },
    pairCode: string,
  ): Promise<string> {
    const key = this.pairKey(pairCode);
    const raw = await this.redisService.get(key);
    if (!raw) {
      return '配对码无效或已过期，请在移动端重新生成 6 位配对码。';
    }

    let parsedPayload: { userId?: string } | null = null;
    try {
      parsedPayload = JSON.parse(raw) as { userId?: string };
    } catch {
      parsedPayload = null;
    }

    if (!parsedPayload?.userId || parsedPayload.userId !== params.userId) {
      return '配对码与当前机器人所属账号不匹配，已拒绝绑定。';
    }

    await this.redisService.del(key);

    let target = await this.imTargetRepo.findOne({
      where: { instanceId: params.instanceId, targetFromId: params.fromId },
    });
    const label = params.instanceName
      ? `${params.instanceName} (${params.channelType})`
      : params.channelType;

    if (!target) {
      target = this.imTargetRepo.create({
        userId: params.userId,
        instanceId: params.instanceId,
        channelType: params.channelType,
        targetFromId: params.fromId,
        label,
        isEnabled: true,
        notifyOnComplete: true,
      });
    } else {
      target.userId = params.userId;
      target.channelType = params.channelType;
      target.label = label;
      target.isEnabled = true;
    }
    await this.imTargetRepo.save(target);

    return '已成功绑定 ERJ Code 远程审批控制面。发送 /code 查看在线任务，收到待审批卡片后回复 /ok <短码> 或 /no <短码> [原因] 即可处理。';
  }

  private async handleStatusCommand(userId: string): Promise<string> {
    const [onlineDevices, activeSessions, pendingApprovals] = await Promise.all(
      [
        this.codeControlService.listOnlineDevices(userId),
        this.codeControlService.listActiveSessions(userId),
        this.codeControlService.listPendingApprovals(userId),
      ],
    );
    return formatImStatusDigestMessage({
      onlineDevices,
      activeSessions,
      pendingApprovals,
    });
  }

  private async handleApproveCommand(
    userId: string,
    shortCode?: string,
  ): Promise<string> {
    const target = await this.resolveSingleApproval(userId, shortCode);
    if (typeof target === 'string') return target;

    try {
      const { approval } = await this.codeControlService.decideApproval(
        userId,
        target.id,
        { decision: 'approved' },
        'im',
      );
      return `已批准 #${approval.shortCode}（${approval.title}），指令已下发至桌面工作站 ${approval.deviceName}。`;
    } catch (error: unknown) {
      return `批准失败：${(error as Error).message}`;
    }
  }

  private async handleRejectCommand(
    userId: string,
    options: {
      shortCode?: string;
      explicitShortCode?: boolean;
      note?: string;
      rawTail?: string;
    },
  ): Promise<string> {
    const pending = await this.codeControlService.listPendingApprovals(userId);
    if (pending.length === 0) {
      return '当前没有待处理的审批请求。';
    }

    let target: CodeRemoteApproval | undefined;
    let effectiveNote = options.note;

    if (options.shortCode) {
      const normalized = options.shortCode.toUpperCase();
      target = pending.find((a) => a.shortCode.toUpperCase() === normalized);
      if (!target) {
        const historical =
          await this.codeControlService.findRecentApprovalByShortCode(
            userId,
            normalized,
          );
        // 首词未带 # 且不属于任何历史短码时（如 /no jest 单测未跑），回退将整段文本作为单条待批附言
        if (
          !historical &&
          !options.explicitShortCode &&
          Boolean(options.note) &&
          pending.length === 1
        ) {
          target = pending[0];
          effectiveNote = options.rawTail;
        } else if (historical && historical.status !== 'pending') {
          return formatAlreadyDecidedMessage(historical);
        } else {
          return `未找到短码为 #${normalized} 的待审批项，当前待办：${pending.map((a) => `#${a.shortCode}`).join('、')}。`;
        }
      }
    } else if (pending.length > 1) {
      return `当前有 ${pending.length} 项待审批，请带上短码明确操作：\n${pending.map((a) => `- #${a.shortCode} ${a.title}`).join('\n')}`;
    } else {
      target = pending[0];
    }

    const decision =
      target.approvalType === 'plan' && effectiveNote
        ? 'revise_requested'
        : 'rejected';

    try {
      const { approval } = await this.codeControlService.decideApproval(
        userId,
        target.id,
        { decision, note: effectiveNote },
        'im',
      );
      return decision === 'revise_requested'
        ? `已将修订意见下发给蓝图 #${approval.shortCode}（${approval.title}）。`
        : `已拒绝 #${approval.shortCode}（${approval.title}），桌面端将拦截该操作。`;
    } catch (error: unknown) {
      return `处理失败：${(error as Error).message}`;
    }
  }

  private async handleSteerCommand(
    userId: string,
    options: {
      targetCode?: string;
      explicitTargetCode?: boolean;
      restMessage?: string;
      rawTail: string;
    },
  ): Promise<string> {
    const active = await this.codeControlService.listActiveSessions(userId);
    if (active.length === 0) {
      return '当前没有运行中的编码会话可供干预。';
    }

    let targetSession: CodeRemoteSession | undefined;
    let message = options.rawTail;
    if (options.targetCode) {
      const normalized = options.targetCode.toUpperCase();
      const hit = active.find((s) => s.shortCode.toUpperCase() === normalized);
      if (hit) {
        targetSession = hit;
        message = (options.restMessage ?? '').trim();
      } else if (options.explicitTargetCode) {
        return `未找到短码为 #${normalized} 的运行中任务，请发送 /code 查看列表。`;
      }
    }

    if (!targetSession) {
      if (active.length > 1) {
        return `当前有 ${active.length} 个活跃任务，请指定短码后重试：\n${active.map((s) => `- /steer ${s.shortCode} <内容> (${s.title})`).join('\n')}`;
      }
      targetSession = active[0];
    }

    if (!message) {
      return '请在 /steer 后补充具体引导指令内容。';
    }

    try {
      await this.codeControlService.steerSession(
        userId,
        targetSession.id,
        message,
        'im',
      );
      return `已向任务 #${targetSession.shortCode}（${targetSession.title}）注入引导指令。`;
    } catch (error: unknown) {
      return `干预下发失败：${(error as Error).message}`;
    }
  }

  private async handleStopCommand(
    userId: string,
    targetCode?: string,
  ): Promise<string> {
    const active = await this.codeControlService.listActiveSessions(userId);
    if (active.length === 0) {
      return '当前没有运行中的编码会话。';
    }

    let targetSession: CodeRemoteSession | undefined;
    if (targetCode) {
      targetSession = active.find(
        (s) => s.shortCode.toUpperCase() === targetCode.toUpperCase(),
      );
      if (!targetSession) {
        return `未找到短码为 #${targetCode} 的运行中任务，请发送 /code 查看列表。`;
      }
    } else if (active.length > 1) {
      return `当前有 ${active.length} 个活跃任务，请指定短码：\n${active.map((s) => `- /stop ${s.shortCode} (${s.title})`).join('\n')}`;
    } else {
      targetSession = active[0];
    }

    try {
      await this.codeControlService.stopSession(userId, targetSession.id, 'im');
      return `已向任务 #${targetSession.shortCode}（${targetSession.title}）下发中止指令。`;
    } catch (error: unknown) {
      return `中止下发失败：${(error as Error).message}`;
    }
  }

  private async resolveSingleApproval(
    userId: string,
    shortCode?: string,
  ): Promise<CodeRemoteApproval | string> {
    const pending = await this.codeControlService.listPendingApprovals(userId);
    if (pending.length === 0) {
      return '当前没有待处理的审批请求。';
    }

    if (shortCode) {
      const normalized = shortCode.toUpperCase();
      const matched = pending.find(
        (a) => a.shortCode.toUpperCase() === normalized,
      );
      if (!matched) {
        const historical =
          await this.codeControlService.findRecentApprovalByShortCode(
            userId,
            normalized,
          );
        if (historical && historical.status !== 'pending') {
          return formatAlreadyDecidedMessage(historical);
        }
        return `未找到短码为 #${normalized} 的待审批项，当前待办：${pending.map((a) => `#${a.shortCode}`).join('、')}。`;
      }
      return matched;
    }

    if (pending.length > 1) {
      return `当前有 ${pending.length} 项待审批，请带上短码明确操作：\n${pending.map((a) => `- #${a.shortCode} ${a.title}`).join('\n')}`;
    }

    return pending[0];
  }

  private async dispatchToTargets(
    userId: string,
    targets: CodeRemoteImTarget[],
    content: string,
  ): Promise<void> {
    const results = await Promise.allSettled(
      targets.map(async (target) => {
        const sent = await this.channelManagerService.sendProactiveMessage({
          userId,
          instanceId: target.instanceId,
          targetFromId: target.targetFromId,
          content,
        });
        if (sent) {
          target.lastNotifiedAt = new Date();
          await this.imTargetRepo
            .update(
              { id: target.id },
              { lastNotifiedAt: target.lastNotifiedAt },
            )
            .catch(() => undefined);
        }
      }),
    );

    const rejected = results.filter((r) => r.status === 'rejected');
    if (rejected.length > 0) {
      this.logger.warn(`IM 控制面主动通知存在 ${rejected.length} 条发送异常`);
    }
  }

  private pairKey(pairCode: string): string {
    return `code-control:pair:${pairCode}`;
  }
}
