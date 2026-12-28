import { BadRequestException, ConflictException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { RedisService } from '../../../common/redis/redis.service';
import type { ChannelManagerService } from '../../channel/channel-manager.service';
import type { CodeRemoteApproval } from '../entities/code-remote-approval.entity';
import type { CodeRemoteCommand } from '../entities/code-remote-command.entity';
import type { CodeRemoteDevice } from '../entities/code-remote-device.entity';
import type { CodeRemoteImTarget } from '../entities/code-remote-im-target.entity';
import type { CodeRemoteSession } from '../entities/code-remote-session.entity';
import { CodeControlImService } from './code-control-im.service';
import {
  DEVICE_ONLINE_WINDOW_MS,
  type CodeControlStreamService,
} from './code-control-stream.service';
import { CodeControlService } from './code-control.service';

describe('CodeControlService & CodeControlImService', () => {
  const userId = randomUUID();
  let devices: Map<string, CodeRemoteDevice>;
  let sessions: Map<string, CodeRemoteSession>;
  let approvals: Map<string, CodeRemoteApproval>;
  let commands: Map<string, CodeRemoteCommand>;
  let imTargets: Map<string, CodeRemoteImTarget>;
  let redisKv: Map<string, string>;
  let seqCounter: number;

  let service: CodeControlService;
  let imService: CodeControlImService;
  let streamMock: jest.Mocked<
    Pick<CodeControlStreamService, 'publishUserEvent' | 'publishDeviceCommand'>
  >;
  let channelMock: { sendProactiveMessage: jest.Mock };

  beforeEach(() => {
    devices = new Map();
    sessions = new Map();
    approvals = new Map();
    commands = new Map();
    imTargets = new Map();
    redisKv = new Map();
    seqCounter = 0;

    const deviceRepo = {
      create: jest.fn((p: Partial<CodeRemoteDevice>) => ({
        id: randomUUID(),
        createdAt: new Date(),
        updatedAt: new Date(),
        ...p,
      })),
      save: jest.fn((d: CodeRemoteDevice) => {
        const stored = {
          ...d,
          id: d.id || randomUUID(),
          updatedAt: new Date(),
        };
        devices.set(stored.id, stored);
        return Promise.resolve(stored);
      }),
      find: jest.fn(({ where }: { where: { userId: string } }) =>
        Promise.resolve(
          Array.from(devices.values()).filter((d) => d.userId === where.userId),
        ),
      ),
      findOne: jest.fn(
        ({
          where,
        }: {
          where: { id?: string; userId?: string; deviceKey?: string };
        }) => {
          const hit = Array.from(devices.values()).find((d) => {
            if (where.id && d.id !== where.id) return false;
            if (where.userId && d.userId !== where.userId) return false;
            if (where.deviceKey && d.deviceKey !== where.deviceKey)
              return false;
            return true;
          });
          return Promise.resolve(hit ?? null);
        },
      ),
    };

    const sessionRepo = {
      create: jest.fn((p: Partial<CodeRemoteSession>) => ({
        id: randomUUID(),
        createdAt: new Date(),
        updatedAt: new Date(),
        ...p,
      })),
      save: jest.fn((s: CodeRemoteSession) => {
        const stored = {
          ...s,
          id: s.id || randomUUID(),
          updatedAt: new Date(),
        };
        sessions.set(stored.id, stored);
        return Promise.resolve(stored);
      }),
      find: jest.fn(
        ({ where }: { where: { userId: string; status?: unknown } }) =>
          Promise.resolve(
            Array.from(sessions.values()).filter((s) => {
              if (s.userId !== where.userId) return false;
              if (
                where.status &&
                typeof where.status === 'object' &&
                '_value' in (where.status as Record<string, unknown>)
              ) {
                const allowed = (where.status as { _value: string[] })._value;
                return allowed.includes(s.status);
              }
              return true;
            }),
          ),
      ),
      findOne: jest.fn(
        ({
          where,
        }: {
          where: {
            id?: string;
            userId?: string;
            deviceId?: string;
            remoteSessionId?: string;
            shortCode?: string;
          };
        }) => {
          const hit = Array.from(sessions.values()).find((s) => {
            if (where.id && s.id !== where.id) return false;
            if (where.userId && s.userId !== where.userId) return false;
            if (where.deviceId && s.deviceId !== where.deviceId) return false;
            if (
              where.remoteSessionId &&
              s.remoteSessionId !== where.remoteSessionId
            )
              return false;
            if (where.shortCode && s.shortCode !== where.shortCode)
              return false;
            return true;
          });
          return Promise.resolve(hit ?? null);
        },
      ),
    };

    const approvalRepo = {
      create: jest.fn((p: Partial<CodeRemoteApproval>) => ({
        id: randomUUID(),
        createdAt: new Date(),
        updatedAt: new Date(),
        ...p,
      })),
      save: jest.fn((a: CodeRemoteApproval) => {
        const stored = {
          ...a,
          id: a.id || randomUUID(),
          updatedAt: new Date(),
        };
        approvals.set(stored.id, stored);
        return Promise.resolve(stored);
      }),
      update: jest.fn(
        (
          where: { id: string; status?: string },
          patch: Partial<CodeRemoteApproval>,
        ) => {
          const existing = approvals.get(where.id);
          if (!existing || (where.status && existing.status !== where.status)) {
            return Promise.resolve({ affected: 0 });
          }
          approvals.set(where.id, { ...existing, ...patch });
          return Promise.resolve({ affected: 1 });
        },
      ),
      find: jest.fn(
        ({
          where,
        }: {
          where: { userId: string; status?: string; sessionRecordId?: string };
        }) =>
          Promise.resolve(
            Array.from(approvals.values()).filter((a) => {
              if (a.userId !== where.userId) return false;
              if (where.status && a.status !== where.status) return false;
              if (
                where.sessionRecordId &&
                a.sessionRecordId !== where.sessionRecordId
              )
                return false;
              return true;
            }),
          ),
      ),
      findOne: jest.fn(
        ({
          where,
        }: {
          where: {
            id?: string;
            userId?: string;
            deviceId?: string;
            clientApprovalId?: string;
            shortCode?: string;
            status?: string;
          };
        }) => {
          const hit = Array.from(approvals.values()).find((a) => {
            if (where.id && a.id !== where.id) return false;
            if (where.userId && a.userId !== where.userId) return false;
            if (where.deviceId && a.deviceId !== where.deviceId) return false;
            if (
              where.clientApprovalId &&
              a.clientApprovalId !== where.clientApprovalId
            )
              return false;
            if (where.shortCode && a.shortCode !== where.shortCode)
              return false;
            if (where.status && a.status !== where.status) return false;
            return true;
          });
          return Promise.resolve(hit ?? null);
        },
      ),
      createQueryBuilder: jest.fn(() => {
        let patchData: Partial<CodeRemoteApproval> = {};
        let params: { id: string; userId: string; pending: string } | null =
          null;
        return {
          update: () => ({
            set: (data: Partial<CodeRemoteApproval>) => {
              patchData = data;
              return {
                where: (
                  _clause: string,
                  p: { id: string; userId: string; pending: string },
                ) => {
                  params = p;
                  return {
                    execute: () => {
                      if (!params) return Promise.resolve({ affected: 0 });
                      const row = approvals.get(params.id);
                      if (
                        !row ||
                        row.userId !== params.userId ||
                        row.status !== params.pending
                      ) {
                        return Promise.resolve({ affected: 0 });
                      }
                      approvals.set(row.id, { ...row, ...patchData });
                      return Promise.resolve({ affected: 1 });
                    },
                  };
                },
              };
            },
          }),
        };
      }),
    };

    const commandRepo = {
      create: jest.fn((p: Partial<CodeRemoteCommand>) => ({
        id: randomUUID(),
        seq: String(++seqCounter),
        createdAt: new Date(),
        ackResult: null,
        ackedAt: null,
        ...p,
      })),
      save: jest.fn((c: CodeRemoteCommand) => {
        const stored = { ...c, id: c.id || randomUUID() };
        commands.set(stored.id, stored);
        return Promise.resolve(stored);
      }),
      find: jest.fn(() =>
        Promise.resolve(
          Array.from(commands.values()).sort(
            (a, b) => Number(a.seq) - Number(b.seq),
          ),
        ),
      ),
      findOne: jest.fn(
        ({ where }: { where: { id: string; userId: string } }) => {
          const row = commands.get(where.id);
          return Promise.resolve(
            row && row.userId === where.userId ? row : null,
          );
        },
      ),
    };

    const imTargetRepo = {
      create: jest.fn((p: Partial<CodeRemoteImTarget>) => ({
        id: randomUUID(),
        lastNotifiedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...p,
      })),
      save: jest.fn((t: CodeRemoteImTarget) => {
        const stored = {
          ...t,
          id: t.id || randomUUID(),
          updatedAt: new Date(),
        };
        imTargets.set(stored.id, stored);
        return Promise.resolve(stored);
      }),
      find: jest.fn(
        ({ where }: { where: { userId: string; isEnabled?: boolean } }) =>
          Promise.resolve(
            Array.from(imTargets.values()).filter((t) => {
              if (t.userId !== where.userId) return false;
              if (
                where.isEnabled !== undefined &&
                t.isEnabled !== where.isEnabled
              )
                return false;
              return true;
            }),
          ),
      ),
      findOne: jest.fn(
        ({
          where,
        }: {
          where: {
            id?: string;
            userId?: string;
            instanceId?: string;
            targetFromId?: string;
            isEnabled?: boolean;
          };
        }) => {
          const hit = Array.from(imTargets.values()).find((t) => {
            if (where.id && t.id !== where.id) return false;
            if (where.userId && t.userId !== where.userId) return false;
            if (where.instanceId && t.instanceId !== where.instanceId)
              return false;
            if (where.targetFromId && t.targetFromId !== where.targetFromId)
              return false;
            if (
              where.isEnabled !== undefined &&
              t.isEnabled !== where.isEnabled
            )
              return false;
            return true;
          });
          return Promise.resolve(hit ?? null);
        },
      ),
      remove: jest.fn((t: CodeRemoteImTarget) => {
        imTargets.delete(t.id);
        return Promise.resolve(t);
      }),
      update: jest.fn(() => Promise.resolve({ affected: 1 })),
    };

    const redisMock = {
      set: jest.fn((key: string, val: string) => {
        redisKv.set(key, val);
        return Promise.resolve('OK');
      }),
      get: jest.fn((key: string) => Promise.resolve(redisKv.get(key) ?? null)),
      del: jest.fn((key: string) => {
        const existed = redisKv.delete(key);
        return Promise.resolve(existed ? 1 : 0);
      }),
    } as unknown as RedisService;

    streamMock = {
      publishUserEvent: jest.fn(() => Promise.resolve()),
      publishDeviceCommand: jest.fn(() => Promise.resolve()),
    };

    channelMock = {
      sendProactiveMessage: jest.fn(() => Promise.resolve(true)),
    };

    service = new CodeControlService(
      deviceRepo as never,
      sessionRepo as never,
      approvalRepo as never,
      commandRepo as never,
      streamMock as unknown as CodeControlStreamService,
    );

    imService = new CodeControlImService(
      imTargetRepo as never,
      redisMock,
      service,
      channelMock as unknown as ChannelManagerService,
    );

    Object.assign(service, { imService });
  });

  it('rejects steer command when workstation heartbeat expired beyond 65s', async () => {
    const dev = await service.upsertDesktopHeartbeat(userId, {
      deviceKey: 'pc-1',
      deviceName: 'DEV-PC',
    });
    const session = await service.syncRemoteSession(userId, {
      deviceKey: 'pc-1',
      remoteSessionId: 'sess-1',
      title: '修复构建',
      mode: 'agent',
      status: 'running',
    });

    const stale = devices.get(dev.id)!;
    stale.lastHeartbeatAt = new Date(
      Date.now() - DEVICE_ONLINE_WINDOW_MS - 5000,
    );
    devices.set(dev.id, stale);

    await expect(
      service.steerSession(userId, session.id, '改用单测', 'mobile'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('prevents duplicate concurrent approval between mobile and IM', async () => {
    await service.upsertDesktopHeartbeat(userId, {
      deviceKey: 'pc-1',
      deviceName: 'DEV-PC',
    });
    await service.syncRemoteSession(userId, {
      deviceKey: 'pc-1',
      remoteSessionId: 'sess-1',
      title: '数据库变更',
      mode: 'agent',
      status: 'running',
    });
    const approval = await service.createApprovalRequest(userId, {
      deviceKey: 'pc-1',
      remoteSessionId: 'sess-1',
      clientApprovalId: 'appr-1',
      approvalType: 'tool',
      toolName: 'run_command',
      title: '执行迁移',
      payload: { command: 'npm run migration:run' },
    });

    const res = await service.decideApproval(
      userId,
      approval.id,
      { decision: 'approved' },
      'mobile',
    );
    expect(res.approval.status).toBe('approved');
    expect(res.command.seq).toBe(1);
    expect(streamMock.publishDeviceCommand).toHaveBeenCalledTimes(1);

    await expect(
      service.decideApproval(
        userId,
        approval.shortCode,
        { decision: 'rejected' },
        'im',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('auto-cancels pending approvals when session finishes', async () => {
    await service.upsertDesktopHeartbeat(userId, {
      deviceKey: 'pc-1',
      deviceName: 'DEV-PC',
    });
    await service.syncRemoteSession(userId, {
      deviceKey: 'pc-1',
      remoteSessionId: 'sess-1',
      title: '跑测试',
      mode: 'agent',
      status: 'running',
    });
    const approval = await service.createApprovalRequest(userId, {
      deviceKey: 'pc-1',
      remoteSessionId: 'sess-1',
      clientApprovalId: 'appr-2',
      approvalType: 'plan',
      title: '上线方案',
      payload: { steps: ['构建', '发布'] },
    });

    await service.syncRemoteSession(userId, {
      deviceKey: 'pc-1',
      remoteSessionId: 'sess-1',
      title: '跑测试',
      mode: 'agent',
      status: 'done',
    });

    expect(approvals.get(approval.id)?.status).toBe('cancelled');
  });

  it('blocks unbound IM session, supports 6-digit pair code binding and avoids multi-approval guessing', async () => {
    await service.upsertDesktopHeartbeat(userId, {
      deviceKey: 'pc-1',
      deviceName: 'DEV-PC',
    });
    await service.syncRemoteSession(userId, {
      deviceKey: 'pc-1',
      remoteSessionId: 'sess-1',
      title: '重构鉴权',
      mode: 'agent',
      status: 'running',
    });
    await service.createApprovalRequest(userId, {
      deviceKey: 'pc-1',
      remoteSessionId: 'sess-1',
      clientApprovalId: 'a1',
      approvalType: 'tool',
      title: '操作一',
      payload: {},
    });
    const second = await service.createApprovalRequest(userId, {
      deviceKey: 'pc-1',
      remoteSessionId: 'sess-1',
      clientApprovalId: 'a2',
      approvalType: 'tool',
      title: '操作二',
      payload: {},
    });

    const blocked = await imService.tryHandleChannelCommand({
      userId,
      channelType: 'feishu',
      instanceId: 'inst-1',
      fromId: 'ou_attacker',
      content: '/ok',
    });
    expect(blocked).toContain('尚未授权');

    const { pairCode } = await imService.generatePairCode(userId);
    const bindReply = await imService.tryHandleChannelCommand({
      userId,
      channelType: 'feishu',
      instanceId: 'inst-1',
      instanceName: '研发飞书机器人',
      fromId: 'ou_owner',
      content: `/code bind ${pairCode}`,
    });
    expect(bindReply).toContain('已成功绑定');

    const reuseReply = await imService.tryHandleChannelCommand({
      userId,
      channelType: 'feishu',
      instanceId: 'inst-1',
      fromId: 'ou_other',
      content: `/code bind ${pairCode}`,
    });
    expect(reuseReply).toContain('无效或已过期');

    const ambiguousReply = await imService.tryHandleChannelCommand({
      userId,
      channelType: 'feishu',
      instanceId: 'inst-1',
      fromId: 'ou_owner',
      content: '/ok',
    });
    expect(ambiguousReply).toContain('带上短码');

    const approveReply = await imService.tryHandleChannelCommand({
      userId,
      channelType: 'feishu',
      instanceId: 'inst-1',
      fromId: 'ou_owner',
      content: `/ok #${second.shortCode}`,
    });
    expect(approveReply).toContain(`已批准 #${second.shortCode}`);
  });

  it('preserves existing summaryPayload fields when partial DTO carries undefined properties', async () => {
    await service.upsertDesktopHeartbeat(userId, {
      deviceKey: 'pc-1',
      deviceName: 'DEV-PC',
    });
    await service.syncRemoteSession(userId, {
      deviceKey: 'pc-1',
      remoteSessionId: 'sess-partial',
      title: '增量同步校验',
      mode: 'agent',
      status: 'running',
      summaryPayload: {
        changedFiles: [{ path: 'src/main.ts', additions: 9, deletions: 1 }],
        terminalTail: 'PASS initial',
        totalTokens: 1200,
      },
    });

    const updated = await service.syncRemoteSession(userId, {
      deviceKey: 'pc-1',
      remoteSessionId: 'sess-partial',
      title: '增量同步校验',
      mode: 'agent',
      status: 'running',
      summaryPayload: {
        latestSummary: '仅更新摘要与 Token',
        changedFiles: undefined,
        backgroundTasks: undefined,
        terminalTail: undefined,
        totalTokens: 2600,
      },
    });

    expect(updated.summaryPayload.latestSummary).toBe('仅更新摘要与 Token');
    expect(updated.summaryPayload.totalTokens).toBe(2600);
    expect(updated.summaryPayload.changedFiles).toEqual([
      { path: 'src/main.ts', additions: 9, deletions: 1 },
    ]);
    expect(updated.summaryPayload.terminalTail).toBe('PASS initial');
  });

  it('handles IM #shortCode steer and 4-letter English word disambiguation in /no', async () => {
    await service.upsertDesktopHeartbeat(userId, {
      deviceKey: 'pc-1',
      deviceName: 'DEV-PC',
    });
    const session = await service.syncRemoteSession(userId, {
      deviceKey: 'pc-1',
      remoteSessionId: 'sess-im-edge',
      title: '边界指令测试',
      mode: 'plan',
      status: 'running',
    });
    const planApproval = await service.createApprovalRequest(userId, {
      deviceKey: 'pc-1',
      remoteSessionId: 'sess-im-edge',
      clientApprovalId: 'plan-1',
      approvalType: 'plan',
      title: '重构任务蓝图',
      payload: { steps: ['补齐单测'] },
    });

    const { pairCode } = await imService.generatePairCode(userId);
    await imService.tryHandleChannelCommand({
      userId,
      channelType: 'weixin',
      instanceId: 'wx-1',
      fromId: 'wx_owner',
      content: `/code bind ${pairCode}`,
    });

    const steerReply = await imService.tryHandleChannelCommand({
      userId,
      channelType: 'weixin',
      instanceId: 'wx-1',
      fromId: 'wx_owner',
      content: `/steer #${session.shortCode} 改用方案B`,
    });
    expect(steerReply).toContain(`#${session.shortCode}`);
    const steerCmd = Array.from(commands.values()).find(
      (c) => c.commandType === 'steer_session',
    );
    expect(steerCmd?.payload).toEqual({ message: '改用方案B' });

    const reviseReply = await imService.tryHandleChannelCommand({
      userId,
      channelType: 'weixin',
      instanceId: 'wx-1',
      fromId: 'wx_owner',
      content: '/no jest 单测还没跑',
    });
    expect(reviseReply).toContain(`#${planApproval.shortCode}`);
    const reviseCmd = Array.from(commands.values()).find(
      (c) => c.commandType === 'revise_plan',
    );
    expect(reviseCmd?.payload.note).toBe('jest 单测还没跑');
  });

  it('emits reject_plan with idle session on outright plan rejection and keeps awaiting status while sibling approvals remain', async () => {
    await service.upsertDesktopHeartbeat(userId, {
      deviceKey: 'pc-1',
      deviceName: 'DEV-PC',
    });
    const planSession = await service.syncRemoteSession(userId, {
      deviceKey: 'pc-1',
      remoteSessionId: 'sess-plan-reject',
      title: '蓝图驳回测试',
      mode: 'plan',
      status: 'running',
    });
    const planAppr = await service.createApprovalRequest(userId, {
      deviceKey: 'pc-1',
      remoteSessionId: 'sess-plan-reject',
      clientApprovalId: 'plan-reject-1',
      approvalType: 'plan',
      title: '待驳回蓝图',
      payload: { steps: ['方案A'] },
    });

    const planRejectRes = await service.decideApproval(
      userId,
      planAppr.id,
      { decision: 'rejected' },
      'mobile',
    );
    expect(planRejectRes.command.commandType).toBe('reject_plan');
    expect(sessions.get(planSession.id)?.status).toBe('idle');

    const toolSession = await service.syncRemoteSession(userId, {
      deviceKey: 'pc-1',
      remoteSessionId: 'sess-multi-tool',
      title: '并行工具审批测试',
      mode: 'agent',
      status: 'running',
    });
    const apprA = await service.createApprovalRequest(userId, {
      deviceKey: 'pc-1',
      remoteSessionId: 'sess-multi-tool',
      clientApprovalId: 'tool-a',
      approvalType: 'tool',
      title: '命令A',
      payload: {},
    });
    const apprB = await service.createApprovalRequest(userId, {
      deviceKey: 'pc-1',
      remoteSessionId: 'sess-multi-tool',
      clientApprovalId: 'tool-b',
      approvalType: 'tool',
      title: '命令B',
      payload: {},
    });

    await service.decideApproval(
      userId,
      apprA.id,
      { decision: 'approved' },
      'mobile',
    );
    expect(sessions.get(toolSession.id)?.status).toBe('awaiting_tool_approval');

    await service.decideApproval(
      userId,
      apprB.id,
      { decision: 'approved' },
      'mobile',
    );
    expect(sessions.get(toolSession.id)?.status).toBe('running');
  });
});
