import { Module } from '@nestjs/common';
import { TelegramApiModule } from '../telegram/telegram-api.module';
import { AvatarController } from './avatar.controller';
import { AvatarService } from './avatar.service';

@Module({
  imports: [TelegramApiModule],
  controllers: [AvatarController],
  providers: [AvatarService],
  exports: [AvatarService],
})
export class AvatarsModule {}
