import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

export const USER_SEGMENTS = ['all', 'active', 'inactive', 'referred'] as const;
export type UserSegment = (typeof USER_SEGMENTS)[number];

export const USER_SORTS = ['newest', 'oldest', 'last_login', 'name'] as const;
export type UserSort = (typeof USER_SORTS)[number];

export class ListUsersQueryDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(100)
  query?: string;

  @IsOptional()
  @IsIn(USER_SEGMENTS)
  status?: UserSegment;

  @IsOptional()
  @IsIn(USER_SORTS)
  sort?: UserSort;

  @IsOptional()
  @IsUUID()
  referrerId?: string;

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

export class AdminUserPartnerDto {
  code: string;
  since: string;
  revokedAt: string | null;
  referrals: number;
}

export class AdminReferrerDto {
  id: string;
  name: string;
  telegramUsername: string | null;
  code: string | null;
}

export class AdminUserDto {
  id: string;
  name: string;
  telegramUsername: string | null;
  telegramId: string;
  languageCode: string | null;
  locale: string | null;
  role: 'user' | 'admin';
  avatarVersion: number | null;
  createdAt: string;
  lastLoginAt: string | null;
  lastSeenAt: string | null;
  activeSessions: number;
  partner: AdminUserPartnerDto | null;
  referredBy: AdminReferrerDto | null;
}

export class AdminUserCountsDto {
  all: number;
  active: number;
  inactive: number;
  referred: number;
}

export class AdminUserPageDto {
  items: AdminUserDto[];
  referrer: AdminReferrerDto | null;
  total: number;
  page: number;
  pageCount: number;
  counts: AdminUserCountsDto;
  activeDays: number;
}

export class AdminUserStatsDto {
  total: number;
  newThisWeek: number;
  newThisMonth: number;
  activeThisWeek: number;
  activeThisMonth: number;
  partners: number;
  referred: number;
}
