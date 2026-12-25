import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule } from '@nestjs/bullmq';
import { RedisModule } from './common/redis/redis.module';
import { buildBullRedisConnection } from './common/redis/redis-connection.util';
import databaseConfig from './config/database.config';
import { buildDatabaseCoreOptions } from './config/database-options';
import { ChatModule } from './modules/chat/chat.module';
import { AiProviderModule } from './modules/ai-provider/ai-provider.module';
import { CloudNotesIntegrationModule } from './modules/cloud-notes-integration/cloud-notes-integration.module';
import { KnowledgeBaseModule } from './modules/knowledge-base/knowledge-base.module';

/**
 * 独立后台队列 Worker 宿主模块
 * 仅装配知识库多模态文档解析、向量化及模型客户端依赖，不绑定 HTTP 端口，不启动 IM 机器人长连接与视频轮询定时器
 */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', 'aiChatNode/.env', '../.env'],
      load: [databaseConfig],
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        ...buildDatabaseCoreOptions(configService),
        autoLoadEntities: true,
        entities: [__dirname + '/**/*.entity{.ts,.js}'],
        // Worker 进程固定禁用 schema 自动同步，避免与 API 主进程发生 DDL 竞争
        synchronize: false,
      }),
    }),
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        connection: buildBullRedisConnection(configService),
      }),
    }),
    RedisModule,
    ChatModule,
    AiProviderModule,
    KnowledgeBaseModule,
    CloudNotesIntegrationModule,
  ],
})
export class WorkerModule {}
