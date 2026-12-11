import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module';

async function bootstrapWorker() {
  process.env.APP_PROCESS_ROLE = 'worker';
  const logger = new Logger('KnowledgeWorkerBootstrap');

  const appContext = await NestFactory.createApplicationContext(WorkerModule);
  appContext.enableShutdownHooks();

  logger.log('独立 BullMQ 知识库解析 Worker 已启动 (APP_PROCESS_ROLE=worker)');

  const shutdown = async (signal: string) => {
    logger.log(`接收到 ${signal}，正在平滑关闭 Worker 进程...`);
    await appContext.close();
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

void bootstrapWorker();
