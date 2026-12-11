import * as path from 'node:path';
import {
  resolveAppProcessRole,
  shouldRegisterIngestWorker,
} from './process-role.util';
import { buildKnowledgeBaseProviders } from '../../modules/knowledge-base/knowledge-base.module';
import { KnowledgeIngestProcessor } from '../../modules/knowledge-base/processors/knowledge-ingest.processor';
import { KnowledgeBaseService } from '../../modules/knowledge-base/services/knowledge-base.service';
import { KnowledgeProgressService } from '../../modules/knowledge-base/services/knowledge-progress.service';

describe('ProcessRole & KnowledgeBase Worker 进程隔离 (P0-4)', () => {
  it('默认角色为 all，兼容本地单进程开发模式并挂载 KnowledgeIngestProcessor', () => {
    expect(resolveAppProcessRole(undefined)).toBe('all');
    expect(resolveAppProcessRole('')).toBe('all');
    expect(shouldRegisterIngestWorker(undefined)).toBe(true);

    const providers = buildKnowledgeBaseProviders(undefined);
    expect(providers).toContain(KnowledgeIngestProcessor);
    expect(providers).toContain(KnowledgeBaseService);
    expect(providers).toContain(KnowledgeProgressService);
  });

  it('APP_PROCESS_ROLE=api 时剥离重度 PDF/Canvas/Sharp 消费器，保留队列投递与进度订阅服务', () => {
    expect(resolveAppProcessRole('api')).toBe('api');
    expect(shouldRegisterIngestWorker('api')).toBe(false);

    const apiProviders = buildKnowledgeBaseProviders('api');
    expect(apiProviders).not.toContain(KnowledgeIngestProcessor);
    expect(apiProviders).toContain(KnowledgeBaseService);
    expect(apiProviders).toContain(KnowledgeProgressService);
  });

  it('APP_PROCESS_ROLE=worker 与 ecosystem.config.cjs 正确声明双进程隔离拓扑', () => {
    expect(resolveAppProcessRole('worker')).toBe('worker');
    expect(shouldRegisterIngestWorker('worker')).toBe(true);
    expect(buildKnowledgeBaseProviders('worker')).toContain(
      KnowledgeIngestProcessor,
    );

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ecosystem = require(
      path.resolve(__dirname, '../../../ecosystem.config.cjs'),
    ) as {
      apps: Array<{
        name: string;
        script: string;
        env: Record<string, string>;
      }>;
    };

    expect(ecosystem.apps).toHaveLength(2);
    const apiApp = ecosystem.apps.find((a) => a.name === 'aichat-backend');
    const workerApp = ecosystem.apps.find((a) => a.name === 'aichat-worker');

    expect(apiApp?.script).toBe('dist/main.js');
    expect(apiApp?.env.APP_PROCESS_ROLE).toBe('api');
    expect(workerApp?.script).toBe('dist/worker.js');
    expect(workerApp?.env.APP_PROCESS_ROLE).toBe('worker');
  });
});
