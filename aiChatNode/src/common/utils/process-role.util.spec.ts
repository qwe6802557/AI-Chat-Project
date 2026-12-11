import * as path from 'node:path';
import 'reflect-metadata';
import { MODULE_METADATA } from '@nestjs/common/constants';
import {
  resolveAppProcessRole,
  shouldRegisterIngestWorker,
} from './process-role.util';
import { WorkerModule } from '../../worker.module';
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

    // 递归校验 WorkerModule 全树模块元数据无任何循环引用导致的 undefined 项
    const visited = new Set<unknown>();
    const assertModuleTreeDefined = (mod: unknown, trail: string) => {
      expect(mod).toBeDefined();
      const target =
        typeof mod === 'object' && mod !== null && 'forwardRef' in mod
          ? (mod as { forwardRef: () => unknown }).forwardRef()
          : typeof mod === 'object' && mod !== null && 'module' in mod
            ? (mod as { module: unknown }).module
            : mod;
      expect(target).toBeDefined();
      if (typeof target !== 'function' || visited.has(target)) return;
      visited.add(target);
      const imports: unknown[] =
        (Reflect.getMetadata(MODULE_METADATA.IMPORTS, target) as unknown[]) ||
        [];
      imports.forEach((child, idx) => {
        if (child === undefined) {
          throw new Error(`Undefined import at ${trail}[${idx}]`);
        }
        assertModuleTreeDefined(child, `${trail}->${target.name}`);
      });
    };

    assertModuleTreeDefined(WorkerModule, 'WorkerModule');
  });
});
