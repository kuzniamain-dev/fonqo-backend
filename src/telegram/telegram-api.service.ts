import { Injectable, Logger } from '@nestjs/common';
import { readLimited } from '../common/http/read-limited';
import { AppConfig } from '../config/app-config';

export class TelegramApiError extends Error {
  constructor(
    readonly method: string,
    readonly errorCode: number | undefined,
    description: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(`${method}: ${description}`);
    this.name = 'TelegramApiError';
  }
}

interface TelegramResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
  parameters?: { retry_after?: number };
}

export interface InlineKeyboardButton {
  text: string;
  callback_data?: string;
  url?: string;
}

export interface SendMessageOptions {
  inlineKeyboard?: InlineKeyboardButton[][];
}

interface TelegramPhotoSize {
  file_id: string;
  file_unique_id: string;
  width: number;
}

export interface TelegramUploadFile {
  field: string;
  data: Buffer;
  fileName: string;
  contentType: string;
}

export interface TelegramProfilePhoto {
  fileId: string;
  uniqueId: string;
}

const PREFERRED_PHOTO_WIDTH = 256;
const FILE_PATH_PATTERN = /^[A-Za-z0-9_\-./]+$/;

@Injectable()
export class TelegramApi {
  private readonly logger = new Logger('TelegramApi');

  constructor(private readonly config: AppConfig) {}

  get enabled(): boolean {
    return this.config.telegramEnabled;
  }

  async call<T>(method: string, payload: Record<string, unknown> = {}, timeoutMs = 10_000): Promise<T> {
    const token = this.config.telegramBotToken;
    if (!token) throw new TelegramApiError(method, undefined, 'bot token is not configured');

    let response: Response;
    try {
      response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const reason = error instanceof Error && error.name === 'TimeoutError' ? 'request timed out' : 'network error';
      throw new TelegramApiError(method, undefined, reason);
    }

    return this.readResult<T>(method, response);
  }

  async upload<T>(method: string, fields: Record<string, string>, file: TelegramUploadFile, timeoutMs = 120_000): Promise<T> {
    const token = this.config.telegramBotToken;
    if (!token) throw new TelegramApiError(method, undefined, 'bot token is not configured');

    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.append(name, value);
    form.append(file.field, new Blob([new Uint8Array(file.data)], { type: file.contentType }), file.fileName);

    let response: Response;
    try {
      response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const reason = error instanceof Error && error.name === 'TimeoutError' ? 'request timed out' : 'network error';
      throw new TelegramApiError(method, undefined, reason);
    }
    return this.readResult<T>(method, response);
  }

  private async readResult<T>(method: string, response: Response): Promise<T> {
    let body: TelegramResponse<T>;
    try {
      body = (await response.json()) as TelegramResponse<T>;
    } catch {
      throw new TelegramApiError(method, response.status, 'invalid response');
    }
    if (!body.ok || body.result === undefined) {
      throw new TelegramApiError(
        method,
        body.error_code ?? response.status,
        body.description ?? 'request failed',
        body.parameters?.retry_after,
      );
    }
    return body.result;
  }

  sendMessage(chatId: number, text: string, options: SendMessageOptions = {}): Promise<unknown> {
    return this.call('sendMessage', {
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      ...(options.inlineKeyboard ? { reply_markup: { inline_keyboard: options.inlineKeyboard } } : {}),
    });
  }

  editMessageText(chatId: number, messageId: number, text: string, options: SendMessageOptions = {}): Promise<unknown> {
    return this.call('editMessageText', {
      chat_id: chatId,
      message_id: messageId,
      text,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      reply_markup: { inline_keyboard: options.inlineKeyboard ?? [] },
    });
  }

  answerCallbackQuery(callbackQueryId: string, text?: string): Promise<unknown> {
    return this.call('answerCallbackQuery', { callback_query_id: callbackQueryId, ...(text ? { text } : {}) });
  }

  async getProfilePhoto(userId: number): Promise<TelegramProfilePhoto | null> {
    const result = await this.call<{ photos: TelegramPhotoSize[][] }>('getUserProfilePhotos', { user_id: userId, limit: 1 });
    const sizes = result.photos[0];
    if (!sizes || sizes.length === 0) return null;
    const enough = sizes.filter((size) => size.width >= PREFERRED_PHOTO_WIDTH).sort((a, b) => a.width - b.width);
    const chosen = enough[0] ?? sizes.reduce((best, size) => (size.width > best.width ? size : best));
    return { fileId: chosen.file_id, uniqueId: chosen.file_unique_id };
  }

  async downloadFile(fileId: string, maxBytes: number, timeoutMs = 10_000): Promise<Buffer | null> {
    const token = this.config.telegramBotToken;
    if (!token) throw new TelegramApiError('downloadFile', undefined, 'bot token is not configured');

    const file = await this.call<{ file_path?: string; file_size?: number }>('getFile', { file_id: fileId });
    if (!file.file_path || !FILE_PATH_PATTERN.test(file.file_path) || file.file_path.includes('..')) return null;
    if (file.file_size !== undefined && file.file_size > maxBytes) return null;

    let response: Response;
    try {
      response = await fetch(`https://api.telegram.org/file/bot${token}/${file.file_path}`, {
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new TelegramApiError('downloadFile', undefined, 'network error');
    }
    if (!response.ok) throw new TelegramApiError('downloadFile', response.status, 'download failed');
    return readLimited(response, maxBytes);
  }

  async safely(action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
    } catch (error) {
      if (error instanceof TelegramApiError) this.logger.warn(`Telegram call failed: ${error.method} (${error.errorCode ?? 'n/a'})`);
      else this.logger.warn('Telegram call failed');
    }
  }
}
