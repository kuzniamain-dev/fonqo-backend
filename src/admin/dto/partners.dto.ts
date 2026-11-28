import { IsOptional, IsString, MaxLength } from 'class-validator';

export class SavePartnerDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  code?: string;
}

export class AdminPartnerStatsDto {
  visits: number;
  registrations: number;
}

export class AdminPartnerDto {
  userId: string;
  name: string;
  telegramUsername: string | null;
  code: string;
  since: string;
  revokedAt: string | null;
  stats: AdminPartnerStatsDto;
}

export class AdminPartnerListDto {
  items: AdminPartnerDto[];
  attributionDays: number;
}
