import { TelegramApi } from '../../src/telegram/telegram-api.service';

export interface SentMessage {
  chatId: number;
  text: string;
  keyboard?: Array<Array<{ text: string; callback_data?: string; url?: string }>>;
}

function assertTelegramAcceptsButtons(keyboard: SentMessage['keyboard'] | undefined): void {
  for (const button of keyboard?.flat() ?? []) {
    if (!button.url) continue;
    const parsed = new URL(button.url);
    const host = parsed.hostname;
    const ipv4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
    const named = host.includes('.') && !host.endsWith('.localhost') && !host.endsWith('.local');
    if (!/^https?:$/.test(parsed.protocol) || !(ipv4 || named)) {
      throw new Error('Bad Request: inline keyboard button URL is invalid: Wrong HTTP URL');
    }
  }
}

export class FakeTelegramApi {
  enabled = true;
  sent: SentMessage[] = [];
  edited: Array<{ chatId: number; messageId: number; text: string; keyboard?: SentMessage['keyboard'] }> = [];
  answered: string[] = [];
  calls: Array<{ method: string; payload: Record<string, unknown> }> = [];
  profilePhoto: { fileId: string; uniqueId: string } | null = null;
  files = new Map<string, Buffer>();
  downloads: string[] = [];
  uploads: Array<{
    method: string;
    fields: Record<string, string>;
    field: string;
    fileName: string;
    size: number;
  }> = [];
  callHook?: (method: string, payload: Record<string, unknown>) => void;

  async call<T>(method: string, payload: Record<string, unknown> = {}): Promise<T> {
    this.calls.push({ method, payload });
    this.callHook?.(method, payload);
    return {} as T;
  }

  async upload<T>(
    method: string,
    fields: Record<string, string>,
    file: { field: string; data: Buffer; fileName: string; contentType: string },
  ): Promise<T> {
    this.uploads.push({ method, fields, field: file.field, fileName: file.fileName, size: file.data.length });
    this.callHook?.(method, fields);
    const media =
      file.field === 'photo'
        ? [{ file_id: 'photo-small' }, { file_id: 'photo-large' }]
        : { file_id: `${file.field}-id` };
    return { message_id: 77, [file.field]: media } as T;
  }

  async sendMessage(
    chatId: number,
    text: string,
    options: { inlineKeyboard?: SentMessage['keyboard'] } = {},
  ): Promise<unknown> {
    assertTelegramAcceptsButtons(options.inlineKeyboard);
    this.sent.push({ chatId, text, keyboard: options.inlineKeyboard });
    return {};
  }

  async editMessageText(
    chatId: number,
    messageId: number,
    text: string,
    options: { inlineKeyboard?: SentMessage['keyboard'] } = {},
  ): Promise<unknown> {
    assertTelegramAcceptsButtons(options.inlineKeyboard);
    this.edited.push({ chatId, messageId, text, keyboard: options.inlineKeyboard });
    return {};
  }

  async answerCallbackQuery(callbackQueryId: string): Promise<unknown> {
    this.answered.push(callbackQueryId);
    return {};
  }

  async getProfilePhoto(_userId: number): Promise<{ fileId: string; uniqueId: string } | null> {
    return this.profilePhoto;
  }

  async downloadFile(fileId: string, maxBytes: number): Promise<Buffer | null> {
    this.downloads.push(fileId);
    const file = this.files.get(fileId);
    return file && file.length <= maxBytes ? file : null;
  }

  async safely(action: () => Promise<unknown>): Promise<void> {
    await action();
  }
}

export const fakeTelegramProvider = (fake: FakeTelegramApi) => ({ provide: TelegramApi, useValue: fake });
