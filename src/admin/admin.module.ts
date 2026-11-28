import { Module } from '@nestjs/common';
import { AvatarsModule } from '../avatars/avatars.module';
import { TelegramApiModule } from '../telegram/telegram-api.module';
import { AdminAudit } from './admin-audit.service';
import { AdminPartnersController } from './admin-partners.controller';
import { AdminPartnersService } from './admin-partners.service';
import { AdminUsersController } from './admin-users.controller';
import { AdminUsersService } from './admin-users.service';
import { AdminBroadcastsController } from './broadcasts/admin-broadcasts.controller';
import { BroadcastGateway } from './broadcasts/broadcast-gateway.service';
import { BroadcastRunner } from './broadcasts/broadcast-runner.service';
import { BroadcastsService } from './broadcasts/broadcasts.service';

@Module({
  imports: [TelegramApiModule, AvatarsModule],
  controllers: [AdminUsersController, AdminPartnersController, AdminBroadcastsController],
  providers: [AdminAudit, AdminUsersService, AdminPartnersService, BroadcastGateway, BroadcastRunner, BroadcastsService],
})
export class AdminModule {}
