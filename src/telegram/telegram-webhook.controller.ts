import { Body, Controller, Headers, HttpCode, Logger, Post } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../common/auth/decorators';
import { Errors } from '../common/errors/app-error';
import { safeEqual } from '../common/security/crypto';
import { AppConfig } from '../config/app-config';
import { TelegramBotService } from './telegram-bot.service';

@ApiExcludeController()
@Controller('telegram')
export class TelegramWebhookController {
  private readonly logger = new Logger('TelegramWebhook');

  constructor(
    private readonly config: AppConfig,
    private readonly bot: TelegramBotService,
  ) {}

  @Public()
  @SkipThrottle()
  @Post('webhook')
  @HttpCode(200)
  webhook(@Headers('x-telegram-bot-api-secret-token') secret: string | undefined, @Body() body: unknown): { ok: true } {
    const expected = this.config.telegramWebhookSecret;
    if (this.config.telegramUpdatesMode !== 'webhook' || !expected) throw Errors.notFound();
    if (typeof secret !== 'string' || !safeEqual(secret, expected)) throw Errors.forbidden();

    this.bot.handleUpdate(body).catch(() => this.logger.error('Webhook update failed'));
    return { ok: true };
  }
}
