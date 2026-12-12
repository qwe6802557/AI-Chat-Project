import { Module } from '@nestjs/common';
import { AiProviderModule } from '../ai-provider/ai-provider.module';
import { ChatModule } from '../chat/chat.module';
import { CreditsModule } from '../credits/credits.module';
import { CodeGatewayController } from './code-gateway.controller';
import { CodeGatewayService } from './code-gateway.service';

@Module({
  imports: [AiProviderModule, ChatModule, CreditsModule],
  controllers: [CodeGatewayController],
  providers: [CodeGatewayService],
  exports: [CodeGatewayService],
})
export class CodeGatewayModule {}
