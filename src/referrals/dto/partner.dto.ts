import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class RecordReferralVisitDto {
  @IsString()
  @MaxLength(64)
  code: string;
}

export class PartnerReferralsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class PartnerStatsDto {
  visits: number;
  visitsLast30Days: number;
  registrations: number;
  registrationsLast30Days: number;
}

export class PartnerDashboardDto {
  code: string;
  since: string;
  attributionDays: number;
  stats: PartnerStatsDto;
}

export class PartnerReferralDto {
  displayName: string;
  joinedAt: string;
}

export class PartnerReferralPageDto {
  items: PartnerReferralDto[];
  total: number;
  page: number;
  pageCount: number;
}
