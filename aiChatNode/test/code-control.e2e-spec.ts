import {
  ExecutionContext,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor';
import { RedisService } from '../src/common/redis/redis.service';
import { JwtAuthGuard } from '../src/modules/auth/guards/jwt-auth.guard';
import { ChannelManagerService } from '../src/modules/channel/channel-manager.service';
import { CodeControlController } from '../src/modules/code-control/code-control.controller';
import { CodeRemoteApproval } from '../src/modules/code-control/entities/code-remote-approval.entity';
import { CodeRemoteCommand } from '../src/modules/code-control/entities/code-remote-command.entity';
import { CodeRemoteDevice } from '../src/modules/code-control/entities/code-remote-device.entity';
import { CodeRemoteImTarget } from '../src/modules/code-control/entities/code-remote-im-target.entity';
import { CodeRemoteSession } from '../src/modules/code-control/entities/code-remote-session.entity';
import { CodeControlImService } from '../src/modules/code-control/services/code-control-im.service';
import { CodeControlStreamService } from '../src/modules/code-control/services/code-control-stream.service';
import { CodeControlService } from '../src/modules/code-control/services/code-control.service';

interface ApiEnvelope<T> {
  code: number;
  data: T;
  message: string;
}

describe('CodeControl HTTP + SSE round-trip (e2e)', () => {
  let app: INestApplication<App>;
  const testUserId = randomUUID();
  const devices = new Map<string, CodeRemoteDevice>();
  const sessions = new Map<string, CodeRemoteSession>();
  const approvals = new Map<string, CodeRemoteApproval>();
  const commands = new Map<string, CodeRemoteCommand>();
  const imTargets = new Map<string, CodeRemoteImTarget>();
  const redisKv = new Map<string, string>();
  const subscribers = new Map<string, Set<(msg: string) => void>>();
  let seq = 0;

  beforeAll(async () => {
    const mockRedis = {
      isReady: () => true,
      set: jest.fn((k: string, v: string) => {
        redisKv.set(k, v);
        return Promise.resolve('OK');
      }),
      get: jest.fn((k: string) => Promise.resolve(redisKv.get(k) ?? null)),
      del: jest.fn((k: string) => {
        redisKv.delete(k);
        return Promise.resolve(1);
      }),
      publish: jest.fn((channel: string, payload: string) => {
        const listeners = subscribers.get(channel);
        if (listeners) {
          for (const cb of listeners) cb(payload);
        }
        return Promise.resolve(listeners?.size ?? 0);
      }),
      createSubscriberClient: jest.fn(() => {
        const owned = new Map<string, (msg: string) => void>();
        return Promise.resolve({
          subscribe: (channel: string, cb: (msg: string) => void) => {
            if (!subscribers.has(channel)) {
              subscribers.set(channel, new Set());
            }
            subscribers.get(channel)!.add(cb);
            owned.set(channel, cb);
            return Promise.resolve();
          },
          unsubscribe: (channel: string) => {
            const cb = owned.get(channel);
            if (cb) {
              subscribers.get(channel)?.delete(cb);
              owned.delete(channel);
            }
            return Promise.resolve();
          },
          quit: () => Promise.resolve('OK'),
        });
      }),
    };

    const makeRepo = <T extends { id: string }>(store: Map<string, T>) => ({
      create: jest.fn((p: Partial<T>) => ({
        id: randomUUID(),
        createdAt: new Date(),
        updatedAt: new Date(),
        ...p,
      })),
      save: jest.fn((entity: T) => {
        const copy = {
          ...entity,
          id: entity.id || randomUUID(),
          updatedAt: new Date(),
        };
        store.set(copy.id, copy);
        return Promise.resolve(copy);
      }),
      find: jest.fn(({ where }: { where?: Record<string, unknown> }) =>
        Promise.resolve(
          Array.from(store.values()).filter((item) => {
            if (!where) return true;
            const rec = item as unknown as Record<string, unknown>;
            return Object.entries(where).every(([k, v]) => {
              if (v === undefined) return true;
              if (typeof v === 'object' && v !== null && '_type' in v) {
                const op = v as { _type: string; _value: unknown };
                if (op._type === 'in' && Array.isArray(op._value)) {
                  return op._value.includes(rec[k]);
                }
                if (op._type === 'moreThan') {
                  return Number(rec[k]) > Number(op._value);
                }
              }
              return rec[k] === v;
            });
          }),
        ),
      ),
      findOne: jest.fn(({ where }: { where: Record<string, unknown> }) => {
        const hit = Array.from(store.values()).find((item) => {
          const rec = item as unknown as Record<string, unknown>;
          return Object.entries(where).every(
            ([k, v]) => v === undefined || rec[k] === v,
          );
        });
        return Promise.resolve(hit ?? null);
      }),
      remove: jest.fn((entity: T) => {
        store.delete(entity.id);
        return Promise.resolve(entity);
      }),
      update: jest.fn((where: { id: string }, patch: Partial<T>) => {
        const existing = store.get(where.id);
        if (!existing) return Promise.resolve({ affected: 0 });
        store.set(where.id, { ...existing, ...patch });
        return Promise.resolve({ affected: 1 });
      }),
      createQueryBuilder: jest.fn(() => {
        let patchData: Partial<T> = {};
        let params: { id: string; userId: string; pending: string } | null =
          null;
        return {
          update: () => ({
            set: (data: Partial<T>) => {
              patchData = data;
              return {
                where: (
                  _c: string,
                  p: { id: string; userId: string; pending: string },
                ) => {
                  params = p;
                  return {
                    execute: () => {
                      if (!params) return Promise.resolve({ affected: 0 });
                      const row = store.get(params.id) as unknown as
                        | (T & { userId?: string; status?: string })
                        | undefined;
                      if (
                        !row ||
                        row.userId !== params.userId ||
                        row.status !== params.pending
                      ) {
                        return Promise.resolve({ affected: 0 });
                      }
                      store.set(row.id, { ...row, ...patchData });
                      return Promise.resolve({ affected: 1 });
                    },
                  };
                },
              };
            },
          }),
        };
      }),
    });

    const commandRepoBase = makeRepo(commands);
    const commandRepo = {
      ...commandRepoBase,
      create: jest.fn((p: Partial<CodeRemoteCommand>) => ({
        id: randomUUID(),
        seq: String(++seq),
        createdAt: new Date(),
        ackResult: null,
        ackedAt: null,
        ...p,
      })),
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [CodeControlController],
      providers: [
        CodeControlStreamService,
        CodeControlService,
        CodeControlImService,
        { provide: RedisService, useValue: mockRedis },
        {
          provide: getRepositoryToken(CodeRemoteDevice),
          useValue: makeRepo(devices),
        },
        {
          provide: getRepositoryToken(CodeRemoteSession),
          useValue: makeRepo(sessions),
        },
        {
          provide: getRepositoryToken(CodeRemoteApproval),
          useValue: makeRepo(approvals),
        },
        {
          provide: getRepositoryToken(CodeRemoteCommand),
          useValue: commandRepo,
        },
        {
          provide: getRepositoryToken(CodeRemoteImTarget),
          useValue: makeRepo(imTargets),
        },
        {
          provide: ChannelManagerService,
          useValue: {
            sendProactiveMessage: jest.fn(() => Promise.resolve(true)),
          },
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          const req = context
            .switchToHttp()
            .getRequest<{ user?: { id: string } }>();
          req.user = { id: testUserId };
          return true;
        },
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    app.useGlobalInterceptors(new TransformInterceptor());
    await app.init();
    await app.listen(0);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('completes heartbeat -> session sync -> approval -> mobile decide & steer -> desktop replay & ack', async () => {
    const httpServer = app.getHttpServer();

    const hbRes = await request(httpServer)
      .post('/code-control/desktop/heartbeat')
      .send({
        deviceKey: 'workstation-1',
        deviceName: 'WIN11-DEV',
        activeWorkspace: 'D:\\repo',
      })
      .expect(201);
    expect(
      (hbRes.body as ApiEnvelope<{ isOnline: boolean }>).data.isOnline,
    ).toBe(true);

    const sessionRes = await request(httpServer)
      .post('/code-control/desktop/sessions/sync')
      .send({
        deviceKey: 'workstation-1',
        remoteSessionId: 'local-sess-1',
        title: '接入远程审批',
        projectName: 'aiChatNode',
        mode: 'agent',
        status: 'running',
        currentStep: 3,
        summaryPayload: {
          changedFiles: [
            { path: 'src/app.module.ts', additions: 4, deletions: 0 },
          ],
          terminalTail: 'jest passed 85/85',
        },
      })
      .expect(201);
    const sessionId = (sessionRes.body as ApiEnvelope<{ id: string }>).data.id;

    // 增量仅上报 latestSummary，验证 ValidationPipe(transform: true) 下不会覆盖已有 changedFiles 与 terminalTail
    await request(httpServer)
      .post('/code-control/desktop/sessions/sync')
      .send({
        deviceKey: 'workstation-1',
        remoteSessionId: 'local-sess-1',
        title: '接入远程审批',
        projectName: 'aiChatNode',
        mode: 'agent',
        status: 'running',
        currentStep: 4,
        summaryPayload: {
          latestSummary: '已完成增量同步',
          totalTokens: 1850,
        },
      })
      .expect(201);

    const detailCheckRes = await request(httpServer)
      .get(`/code-control/sessions/${sessionId}`)
      .expect(200);
    const detailSession = (
      detailCheckRes.body as ApiEnvelope<{
        session: {
          summaryPayload: {
            latestSummary?: string;
            changedFiles?: Array<{ path: string }>;
            terminalTail?: string;
            totalTokens?: number;
          };
        };
      }>
    ).data.session;
    expect(detailSession.summaryPayload.latestSummary).toBe('已完成增量同步');
    expect(detailSession.summaryPayload.totalTokens).toBe(1850);
    expect(detailSession.summaryPayload.changedFiles).toHaveLength(1);
    expect(detailSession.summaryPayload.terminalTail).toBe('jest passed 85/85');

    const approvalRes = await request(httpServer)
      .post('/code-control/desktop/approvals')
      .send({
        deviceKey: 'workstation-1',
        remoteSessionId: 'local-sess-1',
        clientApprovalId: 'tool-appr-1',
        approvalType: 'tool',
        toolName: 'run_command',
        title: '运行数据库迁移',
        riskLevel: 'high',
        payload: { command: 'npm run migration:run' },
      })
      .expect(201);
    const approvalId = (approvalRes.body as ApiEnvelope<{ id: string }>).data
      .id;

    const overviewRes = await request(httpServer)
      .get('/code-control/overview')
      .expect(200);
    const overview = (
      overviewRes.body as ApiEnvelope<{
        pendingApprovals: Array<{ id: string }>;
        sessions: Array<{ id: string }>;
      }>
    ).data;
    expect(overview.pendingApprovals).toHaveLength(1);
    expect(overview.sessions).toHaveLength(1);

    const decideRes = await request(httpServer)
      .post(`/code-control/approvals/${approvalId}/decide`)
      .send({ decision: 'approved' })
      .expect(201);
    const approveCmd = (
      decideRes.body as ApiEnvelope<{ command: { id: string; seq: number } }>
    ).data.command;
    expect(approveCmd.seq).toBeGreaterThan(0);

    await request(httpServer)
      .post(`/code-control/sessions/${sessionId}/steer`)
      .send({ message: '完成后顺手检查 eslint' })
      .expect(201);

    const pairRes = await request(httpServer)
      .post('/code-control/im-targets/pair-code')
      .expect(201);
    expect(
      (pairRes.body as ApiEnvelope<{ pairCode: string }>).data.pairCode,
    ).toMatch(/^\d{6}$/);

    const ackRes = await request(httpServer)
      .post(`/code-control/desktop/commands/${approveCmd.id}/ack`)
      .send({ applied: true, message: '已在桌面端批准执行' })
      .expect(201);
    expect((ackRes.body as ApiEnvelope<{ status: string }>).data.status).toBe(
      'acked',
    );

    // 通过真实 SSE 端点验证 afterSeq=0 补发仍未确认的 steer 指令
    const serverUrl = await app.getUrl();
    const sseText = await new Promise<string>((resolve, reject) => {
      const ac = new AbortController();
      const timer = setTimeout(() => {
        ac.abort();
        reject(new Error('等待 SSE 指令补发超时'));
      }, 4000);

      void fetch(
        `${serverUrl}/code-control/desktop/commands/stream?deviceKey=workstation-1&afterSeq=0`,
        { signal: ac.signal },
      )
        .then(async (res) => {
          const reader = res.body?.getReader();
          if (!reader) {
            clearTimeout(timer);
            reject(new Error('响应流为空'));
            return;
          }
          const decoder = new TextDecoder();
          let buf = '';
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            if (buf.includes('steer_session')) {
              clearTimeout(timer);
              ac.abort();
              resolve(buf);
              return;
            }
          }
        })
        .catch((err: unknown) => {
          if (ac.signal.aborted) return;
          clearTimeout(timer);
          reject(err instanceof Error ? err : new Error(String(err)));
        });
    });

    expect(sseText).toContain('steer_session');
    expect(sseText).toContain('完成后顺手检查 eslint');
  });
});
