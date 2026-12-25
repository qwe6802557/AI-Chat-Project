import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as http from 'node:http';
import type { Repository } from 'typeorm';
import { CloudNotesIntegrationService } from './cloud-notes-integration.service';
import type { UserCloudNotesBinding } from './entities/user-cloud-notes-binding.entity';
import {
  normalizeAndValidateCloudNotesBaseUrl,
  resolveCloudNotesApiBase,
} from './helpers/cloud-notes-client.helper';
import { parseChannelCloudNotesCommand } from './helpers/cloud-notes-command.helper';

describe('CloudNotesIntegrationService & Helpers', () => {
  it('URL 校验生产态拦截内网私有地址，并支持同机公网域名映射回环直连', () => {
    expect(() =>
      normalizeAndValidateCloudNotesBaseUrl('http://127.0.0.1:3001', false),
    ).toThrow(BadRequestException);
    expect(() =>
      normalizeAndValidateCloudNotesBaseUrl('http://192.168.1.20:3001', false),
    ).toThrow(BadRequestException);

    expect(
      normalizeAndValidateCloudNotesBaseUrl(
        'https://notes.yanggenbwebsite.site/api/',
        false,
      ),
    ).toBe('https://notes.yanggenbwebsite.site');

    expect(
      resolveCloudNotesApiBase('https://notes.yanggenbwebsite.site', {
        publicDomain: 'https://notes.yanggenbwebsite.site',
        internalUrl: 'http://127.0.0.1:3001',
      }),
    ).toBe('http://127.0.0.1:3001');
  });

  it('正确解析 5 大 IM 渠道 /memo、/memo-temp、/速记、/note 指令，非指令透传返回 null', () => {
    expect(parseChannelCloudNotesCommand('普通聊天问题')).toBeNull();
    expect(parseChannelCloudNotesCommand('/memo')).toBeNull();

    expect(parseChannelCloudNotesCommand('/memo 明天评审接口契约')).toEqual({
      target: 'quick_memo',
      content: '明天评审接口契约',
    });

    expect(parseChannelCloudNotesCommand('/memo-temp 临时验证码 8842')).toEqual(
      {
        target: 'quick_memo',
        content: '临时验证码 8842',
        storageTypeOverride: 'temp',
      },
    );

    expect(
      parseChannelCloudNotesCommand(
        '/note # 阶段一复盘\n完成了 PAT 与网关打通',
      ),
    ).toEqual({
      target: 'note',
      title: '阶段一复盘',
      content: '完成了 PAT 与网关打通',
    });
  });

  it('完成绑定验真、一键推送随心记（默认 permanent）与 IM /memo 指令拦截', async () => {
    const receivedRequests: Array<{
      method?: string;
      url?: string;
      auth?: string;
      body?: Record<string, unknown>;
    }> = [];

    const server = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk;
      });
      req.on('end', () => {
        const body = raw
          ? (JSON.parse(raw) as Record<string, unknown>)
          : undefined;
        receivedRequests.push({
          method: req.method,
          url: req.url,
          auth: req.headers.authorization,
          body,
        });

        if (req.url === '/api/notes/target-destinations') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              code: 200,
              data: {
                destinations: [
                  { id: 'nb-default', name: '默认笔记本', isDefault: true },
                ],
              },
            }),
          );
          return;
        }
        if (req.url === '/api/quick-notes/text') {
          res.writeHead(201, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              code: 200,
              data: {
                _id: 'memo-001',
                storageType: body?.storageType || 'permanent',
              },
            }),
          );
          return;
        }
        res.writeHead(404);
        res.end();
      });
    });

    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const port = (server.address() as { port: number }).port;

    try {
      let stored: UserCloudNotesBinding | null = null;
      const bindingRepo = {
        findOne: jest.fn(() => Promise.resolve(stored)),
        create: jest.fn((data: Partial<UserCloudNotesBinding>) => ({
          id: 'bind-1',
          ...data,
        })),
        save: jest.fn((entity: UserCloudNotesBinding) => {
          stored = entity;
          return Promise.resolve(entity);
        }),
        update: jest.fn(() => Promise.resolve({ affected: 1 })),
        delete: jest.fn(() => {
          stored = null;
          return Promise.resolve({ affected: 1 });
        }),
      } as unknown as Repository<UserCloudNotesBinding>;

      const configService = {
        get: jest.fn((key: string) => {
          if (key === 'NODE_ENV') return 'development';
          if (key === 'CLOUD_NOTES_PUBLIC_DOMAIN') {
            return 'https://notes.yanggenbwebsite.site';
          }
          return '';
        }),
      } as unknown as ConfigService;

      const service = new CloudNotesIntegrationService(
        bindingRepo,
        configService,
      );

      const rawPat = `cn_pat_${'b'.repeat(48)}`;
      const bindRes = await service.upsertBinding('user-1', {
        baseUrl: `http://127.0.0.1:${port}`,
        patToken: rawPat,
      });

      expect(bindRes.bound).toBe(true);
      expect(bindRes.binding.defaultStorageType).toBe('permanent');
      expect(bindRes.binding.defaultNotebookId).toBe('nb-default');
      expect(bindRes.binding.patPrefix).not.toBe(rawPat);

      const pushRes = await service.pushContent('user-1', {
        target: 'quick_memo',
        content: '这是一段高价值 AI 分析结论',
        clientId: 'erj_msg_99',
        sourceMeta: { model: 'DeepSeek' },
      });
      expect(pushRes.id).toBe('memo-001');
      expect(pushRes.storageType).toBe('permanent');

      const imReply = await service.tryHandleChannelCommand({
        userId: 'user-1',
        channelType: 'dingtalk',
        instanceId: 'inst-1',
        fromId: 'u-dt-1',
        content: '/memo 钉钉群里的灵感速记',
      });
      expect(imReply).toContain('已存入云笔记随心记');

      const nonCommand = await service.tryHandleChannelCommand({
        userId: 'user-1',
        channelType: 'dingtalk',
        instanceId: 'inst-1',
        fromId: 'u-dt-1',
        content: '今天天气如何',
      });
      expect(nonCommand).toBeNull();

      const memoReqs = receivedRequests.filter(
        (r) => r.url === '/api/quick-notes/text',
      );
      expect(memoReqs).toHaveLength(2);
      expect(memoReqs[0].auth).toBe(`Bearer ${rawPat}`);
      expect(memoReqs[0].body?.clientId).toBe('erj_msg_99');
    } finally {
      server.close();
    }
  });
});
