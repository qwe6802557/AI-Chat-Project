import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { RedisModule } from '../../common/redis/redis.module';
import { AiProviderModule } from '../ai-provider/ai-provider.module';
import { ApiKeysModule } from '../api-keys/api-keys.module';
import { ChatModule } from '../chat/chat.module';
import { CreditsModule } from '../credits/credits.module';
import { FilesModule } from '../files/files.module';
import { KnowledgeBaseModule } from '../knowledge-base/knowledge-base.module';
import { ToolsModule } from '../tools/tools.module';
import { VoiceModule } from '../voice/voice.module';
import { WebSearchModule } from '../web-search/web-search.module';
import { GatewayAuthGuard } from './guards/gateway-auth.guard';
import { OpenaiGatewayController } from './openai-gateway.controller';
import { OpenaiGatewayService } from './openai-gateway.service';
import { GatewayHeavyToolsService } from './services/gateway-heavy-tools.service';

@Module({
  imports: [
    ConfigModule,
    RedisModule,
    ChatModule,
    AiProviderModule,
    CreditsModule,
    ApiKeysModule,
    KnowledgeBaseModule,
    ToolsModule,
    FilesModule,
    WebSearchModule,
    VoiceModule,
  ],
  controllers: [OpenaiGatewayController],
  providers: [OpenaiGatewayService, GatewayHeavyToolsService, GatewayAuthGuard],
  exports: [OpenaiGatewayService, GatewayHeavyToolsService],
})
export class OpenaiGatewayModule {}
