import { Module } from '@nestjs/common';
import { PartnerController, ReferralVisitsController } from './referrals.controller';
import { ReferralsService } from './referrals.service';

@Module({
  controllers: [ReferralVisitsController, PartnerController],
  providers: [ReferralsService],
})
export class ReferralsModule {}
