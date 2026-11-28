import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, type Locale } from '../common/i18n/locale';
import { AppConfig } from '../config/app-config';
import { TelegramApi } from './telegram-api.service';
import { BOT_COPY } from './telegram.copy';
import { TelegramBotService } from './telegram-bot.service';
import type { TelegramUpdate } from './telegram.types';

const ALLOWED_UPDATES = ['message', 'callback_query'];
const LONG_POLL_SECONDS = 25;
const TELEGRAM_LANGUAGE_CODES: Record<Locale, string[]> = {
  en: ['en'],
  sv: ['sv'],
  de: ['de'],
  fr: ['fr'],
  it: ['it'],
  es: ['es'],
  no: ['nb', 'no'],
  da: ['da'],
  nl: ['nl'],
  uk: ['uk'],
};

@Injectable()
export class TelegramUpdatesService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('TelegramUpdates');
  private running = false;

  constructor(
    private readonly config: AppConfig,
    private readonly api: TelegramApi,
    private readonly bot: TelegramBotService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.api.enabled) return;
    if (!this.config.isTest) void this.configureProfile();
    if (this.config.telegramUpdatesMode === 'webhook') void this.registerWebhook();
    if (this.config.telegramUpdatesMode === 'polling') {
      this.running = true;
      void this.pollLoop();
    }
  }

  onApplicationShutdown(): void {
    this.running = false;
  }

  private async configureProfile(): Promise<void> {
    const targets: Array<{ copy: (typeof BOT_COPY)[Locale]; languageCode?: string }> = [
      { copy: BOT_COPY[DEFAULT_LOCALE] },
      ...SUPPORTED_LOCALES.flatMap((locale) =>
        TELEGRAM_LANGUAGE_CODES[locale].map((languageCode) => ({ copy: BOT_COPY[locale], languageCode })),
      ),
    ];
    for (const { copy, languageCode } of targets) {
      const language = languageCode ? { language_code: languageCode } : {};
      await this.api.safely(() =>
        this.api.call('setMyCommands', { commands: [{ command: 'start', description: copy.startCommand }], ...language }),
      );
      await this.api.safely(() => this.api.call('setMyShortDescription', { short_description: copy.shortDescription, ...language }));
      await this.api.safely(() => this.api.call('setMyDescription', { description: copy.description, ...language }));
    }
    this.logger.log('Telegram bot profile updated');
  }

  private async registerWebhook(): Promise<void> {
    try {
      await this.api.call('setWebhook', {
        url: `${this.config.publicApiUrl}/api/v1/telegram/webhook`,
        secret_token: this.config.telegramWebhookSecret,
        allowed_updates: ALLOWED_UPDATES,
        max_connections: 20,
      });
      this.logger.log('Telegram webhook registered');
    } catch (error) {
      this.logger.error(`Could not register the Telegram webhook: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }

  private async pollLoop(): Promise<void> {
    try {
      await this.api.call('deleteWebhook', { drop_pending_updates: false });
    } catch (error) {
      this.logger.error(`Could not switch Telegram to polling: ${error instanceof Error ? error.message : 'unknown error'}`);
      return;
    }
    this.logger.log('Telegram long polling started');

    let offset = 0;
    let backoffMs = 1000;
    while (this.running) {
      try {
        const updates = await this.api.call<TelegramUpdate[]>(
          'getUpdates',
          { offset, timeout: LONG_POLL_SECONDS, allowed_updates: ALLOWED_UPDATES },
          (LONG_POLL_SECONDS + 10) * 1000,
        );
        backoffMs = 1000;
        for (const update of updates) {
          offset = update.update_id + 1;
          await this.bot.handleUpdate(update);
        }
      } catch (error) {
        this.logger.warn(`Polling failed, retrying: ${error instanceof Error ? error.message : 'unknown error'}`);
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
        backoffMs = Math.min(backoffMs * 2, 30_000);
      }
    }
  }
}
