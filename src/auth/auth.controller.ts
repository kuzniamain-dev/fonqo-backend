import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { CurrentSessionId, CurrentUser, OptionalAuth, Public } from '../common/auth/decorators';
import type { AuthenticatedUser } from '../common/auth/auth.types';
import { AppError } from '../common/errors/app-error';
import { loginCookieOptions, sessionCookieOptions } from '../common/http/cookies';
import { AppConfig } from '../config/app-config';
import { toAuthenticatedUser } from '../users/users.service';
import { AuthMethodsDto } from './dto/auth-methods.dto';
import {
  ClaimTelegramLoginResponseDto,
  RedeemTelegramLinkDto,
  StartTelegramLoginDto,
  StartTelegramLoginResponseDto,
} from './dto/telegram-login.dto';
import { SessionResponseDto, toSessionUser } from './dto/session-user.dto';
import { SessionService } from './session.service';
import { TelegramLoginService } from './telegram-login.service';

const POLL_INTERVAL_MS = 1000;

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly config: AppConfig,
    private readonly logins: TelegramLoginService,
    private readonly sessions: SessionService,
  ) {}

  @Public()
  @Get('methods')
  methods(): AuthMethodsDto {
    return {
      telegramBot: this.config.telegramEnabled || this.config.telegramDevSimulator,
      botUsername: this.config.telegramBotUsername ?? null,
    };
  }

  @Public()
  @Post('telegram/start')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 10 * 60 * 1000 } })
  async start(
    @Req() request: Request,
    @Body() dto: StartTelegramLoginDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StartTelegramLoginResponseDto> {
    if (!this.config.telegramEnabled && !this.config.telegramDevSimulator) {
      throw new AppError('telegram_unavailable', 'Вхід через Telegram тимчасово недоступний. Спробуйте пізніше.', 503);
    }

    const started = await this.logins.start({
      userAgent: request.get('user-agent'),
      referralCode: dto.referralCode,
      locale: dto.locale,
    });
    response.cookie(
      this.config.loginCookieName,
      `${started.loginId}.${started.claimSecret}`,
      loginCookieOptions(this.config, this.config.loginTtlMs),
    );

    const username = this.config.telegramBotUsername;
    return {
      loginId: started.loginId,
      deepLink: username ? `https://t.me/${username}?start=${started.startToken}` : null,
      appLink: username ? `tg://resolve?domain=${username}&start=${started.startToken}` : null,
      expiresAt: started.expiresAt.toISOString(),
      pollIntervalMs: POLL_INTERVAL_MS,
    };
  }

  @Public()
  @Post('telegram/claim')
  @HttpCode(200)
  @Throttle({ default: { limit: 120, ttl: 60 * 1000 } })
  async claim(@Req() request: Request, @Res({ passthrough: true }) response: Response): Promise<ClaimTelegramLoginResponseDto> {
    const cookie: unknown = request.cookies?.[this.config.loginCookieName];
    const result = await this.logins.claim(typeof cookie === 'string' ? cookie : undefined, request.get('user-agent'));

    if (result.status === 'invalid') {
      response.clearCookie(this.config.loginCookieName, loginCookieOptions(this.config));
      throw new AppError('login_not_found', 'Спробу входу не знайдено. Почніть вхід заново.', 401);
    }
    if (result.status === 'pending') return { status: 'pending', expiresAt: result.expiresAt.toISOString() };

    response.clearCookie(this.config.loginCookieName, loginCookieOptions(this.config));
    if (result.status !== 'confirmed') return { status: result.status };

    response.cookie(
      this.config.sessionCookieName,
      result.sessionToken,
      sessionCookieOptions(this.config, result.sessionExpiresAt.getTime() - Date.now()),
    );
    return { status: 'confirmed', user: toSessionUser(toAuthenticatedUser(result.user)) };
  }

  @Public()
  @Post('telegram/link')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 10 * 60 * 1000 } })
  async redeemLink(
    @Req() request: Request,
    @Body() dto: RedeemTelegramLinkDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SessionResponseDto> {
    const signedIn = await this.logins.redeemLink(dto.token, request.get('user-agent'));
    if (!signedIn) {
      throw new AppError('login_link_invalid', 'Посилання для входу вже не діє. Надішліть боту /start, щоб отримати нове.', 401);
    }

    response.cookie(
      this.config.sessionCookieName,
      signedIn.sessionToken,
      sessionCookieOptions(this.config, signedIn.sessionExpiresAt.getTime() - Date.now()),
    );
    return { user: toSessionUser(toAuthenticatedUser(signedIn.user)) };
  }

  @OptionalAuth()
  @ApiCookieAuth()
  @Get('session')
  async session(@CurrentUser() user: AuthenticatedUser | undefined): Promise<SessionResponseDto> {
    return { user: user ? toSessionUser(user) : null };
  }

  @OptionalAuth()
  @ApiCookieAuth()
  @Post('logout')
  @HttpCode(204)
  async logout(@CurrentSessionId() sessionId: string | undefined, @Res({ passthrough: true }) response: Response): Promise<void> {
    if (sessionId) await this.sessions.revoke(sessionId);
    response.clearCookie(this.config.sessionCookieName, sessionCookieOptions(this.config));
  }
}
