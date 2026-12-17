import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { RedisModule } from '../../common/redis/redis.module';
import { AiProviderModule } from '../ai-provider/ai-provider.module';
import { ApiKeysModule } from '../api-keys/api-keys.module';
import { ChatModule } from '../chat/chat.module';
import { CreditsModule } from '../credits/credits.module';
import { GatewayAuthGuard } from './guards/gateway-auth.guard';
import { OpenaiGatewayController } from './openai-gateway.controller';
import { OpenaiGatewayService } from './openai-gateway.service';

@Module({
  imports: [
    ConfigModule,
    RedisModule,
    ChatModule,
    AiProviderModule,
    CreditsModule,
    ApiKeysModule,
  ],
  controllers: [OpenaiGatewayController],
  providers: [OpenaiGatewayService, GatewayAuthGuard],
  exports: [OpenaiGatewayService],
})
export class OpenaiGatewayModule {}
