import { Module } from '@nestjs/common';
import { TelegramApi } from './telegram-api.service';

@Module({
  providers: [TelegramApi],
  exports: [TelegramApi],
})
export class TelegramApiModule {}
