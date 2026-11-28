import { Injectable, Logger } from '@nestjs/common';
import { AppConfig } from '../config/app-config';
import { TelegramLoginService, type TelegramSender } from '../auth/telegram-login.service';
import { resolveLocale, type Locale } from '../common/i18n/locale';
import { TelegramApi } from './telegram-api.service';
import { loginKeyboard, loginLinkKeyboard, messages, openSiteKeyboard } from './telegram.messages';
import { parseUpdate, type TelegramCallbackQuery, type TelegramMessage, type TelegramUser } from './telegram.types';

const START_PATTERN = /^\/start(?:@[A-Za-z0-9_]+)?(?:\s+([A-Za-z0-9_-]{16,64}))?\s*$/;
const CALLBACK_PATTERN = /^lc:([0-9a-f-]{36}):(y|n)$/;

function toSender(user: TelegramUser): TelegramSender {
  return {
    id: BigInt(user.id),
    firstName: user.first_name,
    lastName: user.last_name ?? null,
    username: user.username ?? null,
    languageCode: user.language_code ?? null,
  };
}

@Injectable()
export class TelegramBotService {
  private readonly logger = new Logger('TelegramBot');

  constructor(
    private readonly config: AppConfig,
    private readonly api: TelegramApi,
    private readonly logins: TelegramLoginService,
  ) {}

  async handleUpdate(raw: unknown): Promise<void> {
    const update = parseUpdate(raw);
    if (!update) return;
    try {
      if (update.message) await this.handleMessage(update.message);
      else if (update.callback_query) await this.handleCallback(update.callback_query);
    } catch (error) {
      this.logger.error(`Update handling failed: ${error instanceof Error ? error.name : 'unknown error'}`);
    }
  }

  private async handleMessage(message: TelegramMessage): Promise<void> {
    if (message.chat.type !== 'private' || !message.from || message.from.is_bot) return;
    const text = message.text ?? '';
    const chatId = message.chat.id;
    const start = START_PATTERN.exec(text);
    const userLocale = resolveLocale(message.from.language_code);
    const appUrl = this.config.publicAppUrl;

    const token = start?.[1];
    if (!token) {
      const link = await this.logins.createLink(toSender(message.from));
      const reply = start
        ? messages.greeting(userLocale, appUrl, link.token, link.isNewUser)
        : messages.help(userLocale, appUrl, link.token, link.isNewUser);
      await this.api.safely(() =>
        this.api.sendMessage(chatId, reply, { inlineKeyboard: loginLinkKeyboard(userLocale, appUrl, link.token) }),
      );
      return;
    }

    const result = await this.logins.registerStart(token, toSender(message.from));
    if (result.kind === 'invalid') {
      await this.api.safely(() => this.api.sendMessage(chatId, messages.invalid(userLocale)));
      return;
    }
    const locale: Locale = result.locale ?? userLocale;
    if (result.kind === 'already_used') {
      await this.api.safely(() => this.api.sendMessage(chatId, messages.alreadyUsed(locale)));
      return;
    }
    await this.api.safely(() =>
      this.api.sendMessage(chatId, messages.loginPrompt(locale, result.device, result.isNewUser, appUrl), {
        inlineKeyboard: loginKeyboard(locale, result.loginId),
      }),
    );
  }

  private async handleCallback(query: TelegramCallbackQuery): Promise<void> {
    await this.api.safely(() => this.api.answerCallbackQuery(query.id));
    const match = CALLBACK_PATTERN.exec(query.data ?? '');
    if (!match || query.from.is_bot) return;

    const decision = await this.logins.decide(match[1], toSender(query.from), match[2] === 'y');
    const locale = decision.locale ?? resolveLocale(query.from.language_code);
    const appUrl = this.config.publicAppUrl;
    const text =
      decision.status === 'confirmed'
        ? messages.confirmed(locale, appUrl)
        : decision.status === 'cancelled'
          ? messages.cancelled(locale)
          : decision.status === 'expired'
            ? messages.expired(locale)
            : messages.invalid(locale);

    const inlineKeyboard = decision.status === 'confirmed' ? openSiteKeyboard(locale, appUrl) : undefined;
    const original = query.message;
    if (original) await this.api.safely(() => this.api.editMessageText(original.chat.id, original.message_id, text, { inlineKeyboard }));
    else await this.api.safely(() => this.api.sendMessage(query.from.id, text, { inlineKeyboard }));
  }
}
