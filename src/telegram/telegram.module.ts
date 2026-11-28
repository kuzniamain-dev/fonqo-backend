import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DevTelegramController } from './dev-telegram.controller';
import { TelegramApiModule } from './telegram-api.module';
import { TelegramBotService } from './telegram-bot.service';
import { TelegramUpdatesService } from './telegram-updates.service';
import { TelegramWebhookController } from './telegram-webhook.controller';

@Module({
  imports: [AuthModule, TelegramApiModule],
  controllers: [TelegramWebhookController, DevTelegramController],
  providers: [TelegramBotService, TelegramUpdatesService],
  exports: [TelegramApiModule],
})
export class TelegramModule {}
