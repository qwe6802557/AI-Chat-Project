import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule } from '@nestjs/bullmq';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ChatModule } from './modules/chat/chat.module';
import { UserModule } from './modules/user/user.module';
import { AuthModule } from './modules/auth/auth.module';
import { AiProviderModule } from './modules/ai-provider/ai-provider.module';
import { FilesModule } from './modules/files/files.module';
import { CreditsModule } from './modules/credits/credits.module';
import { ImagesModule } from './modules/images/images.module';
import { VoiceModule } from './modules/voice/voice.module';
import { OpenaiGatewayModule } from './modules/openai-gateway/openai-gateway.module';
import { AppVersionModule } from './modules/app-version/app-version.module';
import { ToolsModule } from './modules/tools/tools.module';
import { KnowledgeBaseModule } from './modules/knowledge-base/knowledge-base.module';
import { VideoModule } from './modules/video/video.module';
import { ChannelModule } from './modules/channel/channel.module';
import { MemoryModule } from './modules/memory/memory.module';
import { ObservabilityModule } from './modules/observability/observability.module';
import { WorkflowModule } from './modules/workflow/workflow.module';
import { CodeGatewayModule } from './modules/code-gateway/code-gateway.module';
import { CodeControlModule } from './modules/code-control/code-control.module';
import { ApiKeysModule } from './modules/api-keys/api-keys.module';
import { CloudNotesIntegrationModule } from './modules/cloud-notes-integration/cloud-notes-integration.module';
import { DatabaseSeederService } from './common/services/database-seeder.service';
import { RedisModule } from './common/redis/redis.module';
import { buildBullRedisConnection } from './common/redis/redis-connection.util';
import databaseConfig from './config/database.config';
import { buildDatabaseCoreOptions } from './config/database-options';

@Module({
  imports: [
    // 配置模块
    ConfigModule.forRoot({
      isGlobal: true, // ConfigModule 全局可用
      envFilePath: ['.env', 'aiChatNode/.env', '../.env'], // 指定 .env 文件路径
      load: [databaseConfig], // 加载数据库配置
    }),
    // TypeORM 模块
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const enableSynchronize =
          configService.get('DB_SYNCHRONIZE') === 'true';

        return {
          ...buildDatabaseCoreOptions(configService),
          autoLoadEntities: true,
          entities: [__dirname + '/**/*.entity{.ts,.js}'],
          migrations: [__dirname + '/database/migrations/*{.ts,.js}'],
          synchronize: enableSynchronize,
        };
      },
    }),
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        connection: buildBullRedisConnection(configService),
      }),
    }),
    RedisModule,
    UserModule,
    AuthModule,
    CreditsModule,
    ChatModule,
    FilesModule,
    AiProviderModule,
    ImagesModule,
    VoiceModule,
    OpenaiGatewayModule,
    AppVersionModule,
    ToolsModule,
    KnowledgeBaseModule,
    VideoModule,
    ChannelModule,
    MemoryModule,
    ObservabilityModule,
    WorkflowModule,
    CodeGatewayModule,
    CodeControlModule,
    ApiKeysModule,
    CloudNotesIntegrationModule,
  ],
  controllers: [AppController],
  providers: [AppService, DatabaseSeederService],
})
export class AppModule {}
