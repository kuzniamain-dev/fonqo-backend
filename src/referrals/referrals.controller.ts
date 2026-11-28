import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { AuthenticatedUser } from '../common/auth/auth.types';
import { CurrentUser, OptionalAuth } from '../common/auth/decorators';
import {
  PartnerDashboardDto,
  PartnerReferralPageDto,
  PartnerReferralsQueryDto,
  RecordReferralVisitDto,
} from './dto/partner.dto';
import { ReferralsService } from './referrals.service';

@ApiTags('referrals')
@Controller('referrals')
export class ReferralVisitsController {
  constructor(private readonly referrals: ReferralsService) {}

  @OptionalAuth()
  @Post('visits')
  @HttpCode(204)
  @Throttle({ default: { limit: 20, ttl: 10 * 60 * 1000 } })
  async record(@Body() dto: RecordReferralVisitDto, @CurrentUser() viewer: AuthenticatedUser | undefined): Promise<void> {
    await this.referrals.recordVisit(dto.code, viewer?.id ?? null);
  }
}

@ApiTags('partner')
@ApiCookieAuth()
@Controller('partner')
export class PartnerController {
  constructor(private readonly referrals: ReferralsService) {}

  @Get()
  dashboard(@CurrentUser() user: AuthenticatedUser): Promise<PartnerDashboardDto> {
    return this.referrals.dashboard(user.id);
  }

  @Get('referrals')
  list(@CurrentUser() user: AuthenticatedUser, @Query() query: PartnerReferralsQueryDto): Promise<PartnerReferralPageDto> {
    return this.referrals.referrals(user.id, query);
  }
}
