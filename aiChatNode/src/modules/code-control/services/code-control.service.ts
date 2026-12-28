import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThan, Repository } from 'typeorm';
import type {
  AckRemoteCommandDto,
  CreateRemoteApprovalDto,
  DecideRemoteApprovalDto,
  DesktopHeartbeatDto,
  SyncRemoteSessionDto,
} from '../dto/code-control.dto';
import {
  CodeRemoteApproval,
  type RemoteApprovalStatus,
  type RemoteDecisionSource,
} from '../entities/code-remote-approval.entity';
import {
  CodeRemoteCommand,
  type RemoteCommandType,
} from '../entities/code-remote-command.entity';
import { CodeRemoteDevice } from '../entities/code-remote-device.entity';
import {
  CodeRemoteSession,
  type RemoteSessionStatus,
} from '../entities/code-remote-session.entity';
import { generateShortCode } from '../helpers/code-control-command.helper';
import {
  type RemoteApprovalView,
  type RemoteDeviceView,
  type RemoteSessionView,
  formatAlreadyDecidedMessage,
  toApprovalView,
  toCommandView,
  toDeviceView,
  toSessionView,
} from '../helpers/code-control-view.mapper';
import { CodeControlImService } from './code-control-im.service';
import {
  CodeControlStreamService,
  type CodeRemoteCommandView,
  computeDeviceOnline,
} from './code-control-stream.service';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ACTIVE_SESSION_STATUSES: RemoteSessionStatus[] = [
  'running',
  'awaiting_tool_approval',
  'awaiting_plan_approval',
];

const TERMINAL_SESSION_STATUSES = new Set<RemoteSessionStatus>([
  'done',
  'stopped',
  'error',
]);

// 过滤 class-transformer 实例化可选属性产生的 undefined，避免增量同步抹除历史变更与终端日志
function stripUndefinedEntries<T extends object>(input?: T): Partial<T> {
  if (!input) return {};
  const cleaned: Partial<T> = {};
  for (const [key, value] of Object.entries(input) as Array<
    [keyof T, T[keyof T]]
  >) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

@Injectable()
export class CodeControlService {
  constructor(
    @InjectRepository(CodeRemoteDevice)
    private readonly deviceRepo: Repository<CodeRemoteDevice>,
    @InjectRepository(CodeRemoteSession)
    private readonly sessionRepo: Repository<CodeRemoteSession>,
    @InjectRepository(CodeRemoteApproval)
    private readonly approvalRepo: Repository<CodeRemoteApproval>,
    @InjectRepository(CodeRemoteCommand)
    private readonly commandRepo: Repository<CodeRemoteCommand>,
    private readonly streamService: CodeControlStreamService,
    @Optional()
    @Inject(forwardRef(() => CodeControlImService))
    private readonly imService?: CodeControlImService,
  ) {}

  async upsertDesktopHeartbeat(
    userId: string,
    dto: DesktopHeartbeatDto,
  ): Promise<RemoteDeviceView> {
    const now = new Date();
    let device = await this.deviceRepo.findOne({
      where: { userId, deviceKey: dto.deviceKey.trim() },
    });

    if (!device) {
      device = this.deviceRepo.create({
        userId,
        deviceKey: dto.deviceKey.trim(),
        deviceName: dto.deviceName.trim(),
        platform: dto.platform?.trim() || 'win32',
        appVersion: dto.appVersion?.trim() || '0.3.4',
        activeWorkspace: dto.activeWorkspace?.trim() || null,
        isOnline: true,
        imNotifyEnabled: dto.imNotifyEnabled ?? true,
        lastHeartbeatAt: now,
      });
    } else {
      device.deviceName = dto.deviceName.trim();
      if (dto.platform) device.platform = dto.platform.trim();
      if (dto.appVersion) device.appVersion = dto.appVersion.trim();
      if (dto.activeWorkspace !== undefined) {
        device.activeWorkspace = dto.activeWorkspace?.trim() || null;
      }
      if (dto.imNotifyEnabled !== undefined) {
        device.imNotifyEnabled = dto.imNotifyEnabled;
      }
      device.isOnline = true;
      device.lastHeartbeatAt = now;
    }

    const saved = await this.deviceRepo.save(device);
    const view = toDeviceView(saved);
    await this.streamService.publishUserEvent(userId, 'device_updated', view);
    return view;
  }

  async syncRemoteSession(
    userId: string,
    dto: SyncRemoteSessionDto,
  ): Promise<RemoteSessionView> {
    const device = await this.requireDeviceByKey(userId, dto.deviceKey);
    const now = new Date();
    device.lastHeartbeatAt = now;
    device.isOnline = true;
    await this.deviceRepo.save(device);

    let session = await this.sessionRepo.findOne({
      where: {
        deviceId: device.id,
        remoteSessionId: dto.remoteSessionId.trim(),
      },
    });
    const prevStatus = session?.status ?? null;
    const isTerminal = TERMINAL_SESSION_STATUSES.has(dto.status);

    if (!session) {
      const shortCode = await this.allocateSessionShortCode(userId);
      session = this.sessionRepo.create({
        userId,
        deviceId: device.id,
        remoteSessionId: dto.remoteSessionId.trim(),
        shortCode,
        title: dto.title.trim(),
        workspaceRoot: dto.workspaceRoot?.trim() || '',
        projectName: dto.projectName?.trim() || '',
        isSshRemote: Boolean(dto.isSshRemote),
        mode: dto.mode,
        modelId: dto.modelId?.trim() || '',
        status: dto.status,
        currentStep: dto.currentStep ?? 0,
        summaryPayload: stripUndefinedEntries(dto.summaryPayload),
        lastError: dto.lastError?.trim() || null,
        startedAt: dto.status === 'idle' ? null : now,
        finishedAt: isTerminal ? now : null,
      });
    } else {
      session.title = dto.title.trim();
      if (dto.workspaceRoot !== undefined) {
        session.workspaceRoot = dto.workspaceRoot.trim();
      }
      if (dto.projectName !== undefined) {
        session.projectName = dto.projectName.trim();
      }
      if (dto.isSshRemote !== undefined) {
        session.isSshRemote = dto.isSshRemote;
      }
      session.mode = dto.mode;
      if (dto.modelId !== undefined) session.modelId = dto.modelId.trim();
      session.status = dto.status;
      if (dto.currentStep !== undefined) session.currentStep = dto.currentStep;
      if (dto.summaryPayload) {
        session.summaryPayload = {
          ...session.summaryPayload,
          ...stripUndefinedEntries(dto.summaryPayload),
        };
      }
      if (dto.lastError !== undefined) {
        session.lastError = dto.lastError?.trim() || null;
      }
      if (!session.startedAt && dto.status === 'running') {
        session.startedAt = now;
      }
      if (isTerminal) {
        session.finishedAt = now;
      } else if (dto.status === 'running') {
        session.finishedAt = null;
      }
    }

    const saved = await this.sessionRepo.save(session);
    const view = toSessionView(saved, device);
    await this.streamService.publishUserEvent(userId, 'session_updated', view);

    if (isTerminal) {
      await this.cancelPendingApprovalsForSession(userId, saved, device);
      const transitionedFromActive =
        prevStatus !== null && !TERMINAL_SESSION_STATUSES.has(prevStatus);
      if (
        transitionedFromActive &&
        (dto.status === 'done' || dto.status === 'error') &&
        this.imService
      ) {
        void this.imService.notifySessionTerminal(userId, device, saved);
      }
    }

    return view;
  }

  async createApprovalRequest(
    userId: string,
    dto: CreateRemoteApprovalDto,
  ): Promise<RemoteApprovalView> {
    const device = await this.requireDeviceByKey(userId, dto.deviceKey);
    const session = await this.sessionRepo.findOne({
      where: {
        deviceId: device.id,
        remoteSessionId: dto.remoteSessionId.trim(),
      },
    });
    if (!session) {
      throw new NotFoundException('关联的远程编码会话不存在，请先同步会话状态');
    }

    const existing = await this.approvalRepo.findOne({
      where: {
        deviceId: device.id,
        clientApprovalId: dto.clientApprovalId.trim(),
      },
    });
    if (existing) {
      return toApprovalView(existing, session, device);
    }

    const shortCode = await this.allocateApprovalShortCode(userId);
    const ttlSeconds = dto.ttlSeconds ?? 1800;
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

    const approval = this.approvalRepo.create({
      userId,
      deviceId: device.id,
      sessionRecordId: session.id,
      remoteSessionId: session.remoteSessionId,
      clientApprovalId: dto.clientApprovalId.trim(),
      shortCode,
      approvalType: dto.approvalType,
      toolName: dto.toolName?.trim() || null,
      title: dto.title.trim(),
      riskLevel: dto.riskLevel ?? 'high',
      riskReason: dto.riskReason?.trim() || null,
      payload: dto.payload ?? {},
      status: 'pending',
      decidedBySource: null,
      decisionNote: null,
      decidedAt: null,
      expiresAt,
    });

    const saved = await this.approvalRepo.save(approval);
    session.status =
      dto.approvalType === 'plan'
        ? 'awaiting_plan_approval'
        : 'awaiting_tool_approval';
    const updatedSession = await this.sessionRepo.save(session);

    const approvalView = toApprovalView(saved, updatedSession, device);
    await this.streamService.publishUserEvent(
      userId,
      'approval_updated',
      approvalView,
    );
    await this.streamService.publishUserEvent(
      userId,
      'session_updated',
      toSessionView(updatedSession, device),
    );

    if (this.imService) {
      void this.imService.notifyPendingApproval(
        userId,
        device,
        updatedSession,
        saved,
      );
    }

    return approvalView;
  }

  /**
   * 原子条件更新审批状态，防止移动端与 IM 渠道并发抢批导致桌面端重复执行
   */
  async decideApproval(
    userId: string,
    idOrShortCode: string,
    dto: DecideRemoteApprovalDto,
    source: Exclude<RemoteDecisionSource, 'desktop'>,
  ): Promise<{ approval: RemoteApprovalView; command: CodeRemoteCommandView }> {
    const approval = await this.findApprovalByIdOrCode(userId, idOrShortCode);
    if (!approval) {
      throw new NotFoundException('审批请求不存在或无权操作');
    }

    const now = new Date();
    if (approval.status !== 'pending') {
      throw new ConflictException(formatAlreadyDecidedMessage(approval));
    }

    if (approval.expiresAt.getTime() < now.getTime()) {
      await this.approvalRepo.update(
        { id: approval.id, status: 'pending' },
        { status: 'expired' },
      );
      throw new BadRequestException('该审批请求已过期，请回到桌面端重新确认');
    }

    if (
      dto.decision === 'revise_requested' &&
      approval.approvalType !== 'plan'
    ) {
      throw new BadRequestException('仅 Plan 架构蓝图审批支持提交修订意见');
    }

    const device = await this.deviceRepo.findOne({
      where: { id: approval.deviceId, userId },
    });
    if (!device || !computeDeviceOnline(device, now.getTime())) {
      throw new BadRequestException('目标桌面工作站当前离线，无法下发审批指令');
    }

    const nextStatus: RemoteApprovalStatus = dto.decision;
    const trimmedNote = dto.note?.trim() || null;

    const updateRes = await this.approvalRepo
      .createQueryBuilder()
      .update(CodeRemoteApproval)
      .set({
        status: nextStatus,
        decidedBySource: source,
        decisionNote: trimmedNote,
        decidedAt: now,
      })
      .where('id = :id AND "userId" = :userId AND status = :pending', {
        id: approval.id,
        userId,
        pending: 'pending',
      })
      .execute();

    if (!updateRes.affected) {
      const latest = await this.approvalRepo.findOne({
        where: { id: approval.id, userId },
      });
      if (latest) {
        throw new ConflictException(formatAlreadyDecidedMessage(latest));
      }
      throw new ConflictException('该审批请求已被其他终端处理');
    }

    approval.status = nextStatus;
    approval.decidedBySource = source;
    approval.decisionNote = trimmedNote;
    approval.decidedAt = now;

    const commandType: RemoteCommandType =
      approval.approvalType === 'plan'
        ? nextStatus === 'approved'
          ? 'approve_plan'
          : nextStatus === 'revise_requested'
            ? 'revise_plan'
            : 'reject_plan'
        : 'decide_approval';

    const command = await this.enqueueCommand({
      userId,
      deviceId: device.id,
      remoteSessionId: approval.remoteSessionId,
      commandType,
      source,
      payload: {
        approvalId: approval.clientApprovalId,
        controlApprovalId: approval.id,
        decision: nextStatus === 'revise_requested' ? 'revise' : nextStatus,
        note: trimmedNote,
        ...(dto.executorModelId
          ? { executorModelId: dto.executorModelId.trim() }
          : {}),
        ...(dto.trustReadonlyCommands !== undefined
          ? { trustReadonlyCommands: dto.trustReadonlyCommands }
          : {}),
      },
    });

    const session = await this.sessionRepo.findOne({
      where: { id: approval.sessionRecordId },
    });
    if (session && !TERMINAL_SESSION_STATUSES.has(session.status)) {
      const remainingPending = await this.approvalRepo.find({
        where: {
          userId,
          sessionRecordId: session.id,
          status: 'pending',
        },
        order: { createdAt: 'ASC' },
      });
      const computedStatus: RemoteSessionStatus =
        remainingPending.length > 0
          ? remainingPending.some((item) => item.approvalType === 'plan')
            ? 'awaiting_plan_approval'
            : 'awaiting_tool_approval'
          : approval.approvalType === 'plan' && nextStatus === 'rejected'
            ? 'idle'
            : 'running';

      if (session.status !== computedStatus) {
        session.status = computedStatus;
        const savedSession = await this.sessionRepo.save(session);
        await this.streamService.publishUserEvent(
          userId,
          'session_updated',
          toSessionView(savedSession, device),
        );
      }
    }

    const approvalView = toApprovalView(approval, session ?? undefined, device);
    await this.streamService.publishUserEvent(
      userId,
      'approval_updated',
      approvalView,
    );

    return { approval: approvalView, command };
  }

  async steerSession(
    userId: string,
    sessionIdOrCode: string,
    message: string,
    source: 'mobile' | 'im',
  ): Promise<CodeRemoteCommandView> {
    const trimmed = message.trim();
    if (!trimmed) {
      throw new BadRequestException('干预指令内容不能为空');
    }
    const { session, device } = await this.requireActiveOnlineSession(
      userId,
      sessionIdOrCode,
    );

    return this.enqueueCommand({
      userId,
      deviceId: device.id,
      remoteSessionId: session.remoteSessionId,
      commandType: 'steer_session',
      source,
      payload: { message: trimmed },
    });
  }

  async stopSession(
    userId: string,
    sessionIdOrCode: string,
    source: 'mobile' | 'im',
  ): Promise<CodeRemoteCommandView> {
    const { session, device } = await this.requireActiveOnlineSession(
      userId,
      sessionIdOrCode,
    );

    return this.enqueueCommand({
      userId,
      deviceId: device.id,
      remoteSessionId: session.remoteSessionId,
      commandType: 'stop_session',
      source,
      payload: {},
    });
  }

  async listPendingCommandsAfterSeq(
    userId: string,
    deviceId: string,
    afterSeq: number,
  ): Promise<CodeRemoteCommandView[]> {
    const safeAfter = Number.isFinite(afterSeq) && afterSeq >= 0 ? afterSeq : 0;
    const rows = await this.commandRepo.find({
      where: {
        userId,
        deviceId,
        status: 'queued',
        seq: MoreThan(String(safeAfter)),
      },
      order: { seq: 'ASC' },
      take: 100,
    });
    return rows.map((row) => toCommandView(row));
  }

  async ackCommand(
    userId: string,
    commandId: string,
    dto: AckRemoteCommandDto,
  ): Promise<{ id: string; seq: number; status: string }> {
    if (!UUID_REGEX.test(commandId)) {
      throw new BadRequestException('指令标识格式无效');
    }
    const command = await this.commandRepo.findOne({
      where: { id: commandId, userId },
    });
    if (!command) {
      throw new NotFoundException('下行控制指令不存在');
    }
    command.status = 'acked';
    command.ackedAt = new Date();
    command.ackResult = {
      applied: dto.applied,
      message: dto.message?.trim() || null,
    };
    const saved = await this.commandRepo.save(command);

    await this.streamService.publishUserEvent(userId, 'command_acked', {
      id: saved.id,
      seq: Number(saved.seq),
      remoteSessionId: saved.remoteSessionId,
      commandType: saved.commandType,
      ackResult: saved.ackResult,
    });

    return { id: saved.id, seq: Number(saved.seq), status: saved.status };
  }

  async requireDeviceByKey(
    userId: string,
    deviceKey: string,
  ): Promise<CodeRemoteDevice> {
    const device = await this.deviceRepo.findOne({
      where: { userId, deviceKey: deviceKey.trim() },
    });
    if (!device) {
      throw new NotFoundException('桌面工作站尚未注册心跳，请先上报设备心跳');
    }
    return device;
  }

  async getOverview(userId: string) {
    const [devices, sessions, approvals, imTargets] = await Promise.all([
      this.deviceRepo.find({
        where: { userId },
        order: { lastHeartbeatAt: 'DESC' },
      }),
      this.sessionRepo.find({
        where: { userId },
        order: { updatedAt: 'DESC' },
        take: 40,
      }),
      this.approvalRepo.find({
        where: { userId, status: 'pending' },
        order: { createdAt: 'ASC' },
      }),
      this.imService
        ? this.imService.listImTargets(userId)
        : Promise.resolve([]),
    ]);

    const deviceMap = new Map(devices.map((d) => [d.id, d]));
    const sessionMap = new Map(sessions.map((s) => [s.id, s]));

    return {
      devices: devices.map((d) => toDeviceView(d)),
      sessions: sessions.map((s) =>
        toSessionView(s, deviceMap.get(s.deviceId)),
      ),
      pendingApprovals: approvals.map((a) =>
        toApprovalView(
          a,
          sessionMap.get(a.sessionRecordId),
          deviceMap.get(a.deviceId),
        ),
      ),
      imTargets,
    };
  }

  async getSessionDetail(userId: string, sessionId: string) {
    const session = await this.findSessionByIdOrCode(userId, sessionId);
    if (!session) {
      throw new NotFoundException('远程编码会话不存在');
    }
    const [device, approvals, commands] = await Promise.all([
      this.deviceRepo.findOne({ where: { id: session.deviceId, userId } }),
      this.approvalRepo.find({
        where: { userId, sessionRecordId: session.id },
        order: { createdAt: 'DESC' },
        take: 20,
      }),
      this.commandRepo.find({
        where: {
          userId,
          deviceId: session.deviceId,
          remoteSessionId: session.remoteSessionId,
        },
        order: { seq: 'DESC' },
        take: 20,
      }),
    ]);

    return {
      session: toSessionView(session, device ?? undefined),
      approvals: approvals.map((a) =>
        toApprovalView(a, session, device ?? undefined),
      ),
      recentCommands: commands.map((c) => toCommandView(c)),
    };
  }

  async listActiveSessions(userId: string): Promise<CodeRemoteSession[]> {
    return this.sessionRepo.find({
      where: { userId, status: In(ACTIVE_SESSION_STATUSES) },
      order: { updatedAt: 'DESC' },
    });
  }

  async listPendingApprovals(userId: string): Promise<CodeRemoteApproval[]> {
    return this.approvalRepo.find({
      where: { userId, status: 'pending' },
      order: { createdAt: 'ASC' },
    });
  }

  async findRecentApprovalByShortCode(
    userId: string,
    shortCode: string,
  ): Promise<CodeRemoteApproval | null> {
    const normalized = shortCode.trim().replace(/^#/, '').toUpperCase();
    if (!normalized) return null;
    return this.approvalRepo.findOne({
      where: { userId, shortCode: normalized },
      order: { updatedAt: 'DESC' },
    });
  }

  async listOnlineDevices(userId: string): Promise<CodeRemoteDevice[]> {
    const all = await this.deviceRepo.find({
      where: { userId },
      order: { lastHeartbeatAt: 'DESC' },
    });
    const nowMs = Date.now();
    return all.filter((d) => computeDeviceOnline(d, nowMs));
  }

  private async enqueueCommand(params: {
    userId: string;
    deviceId: string;
    remoteSessionId: string;
    commandType: RemoteCommandType;
    source: 'mobile' | 'im';
    payload: Record<string, unknown>;
  }): Promise<CodeRemoteCommandView> {
    const saved = await this.commandRepo.save(
      this.commandRepo.create({
        userId: params.userId,
        deviceId: params.deviceId,
        remoteSessionId: params.remoteSessionId,
        commandType: params.commandType,
        source: params.source,
        payload: params.payload,
        status: 'queued',
      }),
    );
    const view = toCommandView(saved);
    await this.streamService.publishDeviceCommand(params.deviceId, view);
    return view;
  }

  private async cancelPendingApprovalsForSession(
    userId: string,
    session: CodeRemoteSession,
    device: CodeRemoteDevice,
  ): Promise<void> {
    const pending = await this.approvalRepo.find({
      where: { userId, sessionRecordId: session.id, status: 'pending' },
    });
    if (pending.length === 0) return;

    for (const item of pending) {
      item.status = 'cancelled';
      item.decidedBySource = 'desktop';
      item.decidedAt = new Date();
      await this.approvalRepo.save(item);
      await this.streamService.publishUserEvent(
        userId,
        'approval_updated',
        toApprovalView(item, session, device),
      );
    }
  }

  private async requireActiveOnlineSession(
    userId: string,
    sessionIdOrCode: string,
  ): Promise<{ session: CodeRemoteSession; device: CodeRemoteDevice }> {
    const session = await this.findSessionByIdOrCode(userId, sessionIdOrCode);
    if (!session) {
      throw new NotFoundException('目标远程编码会话不存在');
    }
    if (!ACTIVE_SESSION_STATUSES.includes(session.status)) {
      throw new BadRequestException('该编码会话当前已结束，无法下发实时指令');
    }
    const device = await this.deviceRepo.findOne({
      where: { id: session.deviceId, userId },
    });
    if (!device || !computeDeviceOnline(device)) {
      throw new BadRequestException('目标桌面工作站当前离线，无法下发实时指令');
    }
    return { session, device };
  }

  private async findApprovalByIdOrCode(
    userId: string,
    idOrCode: string,
  ): Promise<CodeRemoteApproval | null> {
    const trimmed = idOrCode.trim();
    if (UUID_REGEX.test(trimmed)) {
      return this.approvalRepo.findOne({ where: { id: trimmed, userId } });
    }
    const normalizedCode = trimmed.replace(/^#/, '').toUpperCase();
    const pendingMatch = await this.approvalRepo.findOne({
      where: { userId, shortCode: normalizedCode, status: 'pending' },
    });
    if (pendingMatch) {
      return pendingMatch;
    }
    // 已裁决的短码继续返回最近记录，便于给出明确的并发冲突来源提示
    return this.approvalRepo.findOne({
      where: { userId, shortCode: normalizedCode },
      order: { updatedAt: 'DESC' },
    });
  }

  private async findSessionByIdOrCode(
    userId: string,
    idOrCode: string,
  ): Promise<CodeRemoteSession | null> {
    const trimmed = idOrCode.trim();
    if (UUID_REGEX.test(trimmed)) {
      return this.sessionRepo.findOne({ where: { id: trimmed, userId } });
    }
    return this.sessionRepo.findOne({
      where: { userId, shortCode: trimmed.replace(/^#/, '').toUpperCase() },
      order: { updatedAt: 'DESC' },
    });
  }

  private async allocateApprovalShortCode(userId: string): Promise<string> {
    const pending = await this.approvalRepo.find({
      where: { userId, status: 'pending' },
      select: ['shortCode'],
    });
    const used = new Set(pending.map((p) => p.shortCode));
    for (let i = 0; i < 20; i++) {
      const candidate = generateShortCode(4);
      if (!used.has(candidate)) return candidate;
    }
    return generateShortCode(6);
  }

  private async allocateSessionShortCode(userId: string): Promise<string> {
    const active = await this.sessionRepo.find({
      where: { userId, status: In(ACTIVE_SESSION_STATUSES) },
      select: ['shortCode'],
    });
    const used = new Set(active.map((s) => s.shortCode));
    for (let i = 0; i < 20; i++) {
      const candidate = generateShortCode(4);
      if (!used.has(candidate)) return candidate;
    }
    return generateShortCode(6);
  }
}
