import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Length } from 'class-validator';
import { SUPPORTED_LOCALES, toLocale, type Locale } from '../../common/i18n/locale';
import { normalizeReferralCode } from '../../referrals/referral-code';
import { SessionUserDto } from './session-user.dto';

export class StartTelegramLoginDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => normalizeReferralCode(value) ?? undefined)
  @IsString()
  referralCode?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => toLocale(value) ?? undefined)
  @IsIn(SUPPORTED_LOCALES)
  locale?: Locale;
}

export class RedeemTelegramLinkDto {
  @IsString()
  @Length(20, 100)
  token: string;
}

export class StartTelegramLoginResponseDto {
  loginId: string;
  deepLink: string | null;
  appLink: string | null;
  expiresAt: string;
  pollIntervalMs: number;
}

export class ClaimTelegramLoginResponseDto {
  status: 'pending' | 'confirmed' | 'cancelled' | 'expired';
  expiresAt?: string;
  user?: SessionUserDto;
}
