import { Module } from '@nestjs/common';
import { AvatarsModule } from '../avatars/avatars.module';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { MaintenanceService } from './maintenance.service';
import { SessionService } from './session.service';
import { TelegramLoginService } from './telegram-login.service';

@Module({
  imports: [AvatarsModule],
  controllers: [AuthController],
  providers: [SessionService, TelegramLoginService, MaintenanceService, AuthGuard],
  exports: [SessionService, TelegramLoginService, AuthGuard],
})
export class AuthModule {}
