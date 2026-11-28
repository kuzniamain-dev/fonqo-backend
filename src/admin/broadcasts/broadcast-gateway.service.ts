import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config';
import { TelegramApi } from '../../telegram/telegram-api.service';
import {
  buildSendRequest,
  type BroadcastContent,
  type BroadcastMedia,
  type MediaKind,
} from './broadcast-content';
import { toOwnChatError } from './broadcast-errors';

export type BroadcastTransport = 'telegram' | 'simulator' | 'off';

export interface MediaUpload {
  kind: MediaKind;
  data: Buffer;
  fileName: string;
  contentType: string;
}

interface TelegramFile {
  file_id: string;
}

interface UploadedMessage {
  message_id: number;
  photo?: TelegramFile[];
  video?: TelegramFile;
  animation?: TelegramFile;
  document?: TelegramFile;
  audio?: TelegramFile;
  voice?: TelegramFile;
}

const UPLOAD_METHODS: Record<MediaKind, string> = {
  photo: 'sendPhoto',
  video: 'sendVideo',
  animation: 'sendAnimation',
  document: 'sendDocument',
  audio: 'sendAudio',
  voice: 'sendVoice',
};
const KIND_FALLBACK_ORDER: MediaKind[] = ['animation', 'video', 'audio', 'voice', 'document', 'photo'];

function fileIdOf(message: UploadedMessage, kind: MediaKind): string | undefined {
  if (kind === 'photo') return message.photo?.at(-1)?.file_id;
  return message[kind]?.file_id;
}

function storedMedia(
  message: UploadedMessage,
  requested: MediaKind,
): { kind: MediaKind; fileId: string } | null {
  for (const kind of [requested, ...KIND_FALLBACK_ORDER]) {
    const fileId = fileIdOf(message, kind);
    if (fileId) return { kind, fileId };
  }
  return null;
}

@Injectable()
export class BroadcastGateway {
  constructor(
    private readonly config: AppConfig,
    private readonly api: TelegramApi,
  ) {}

  get transport(): BroadcastTransport {
    if (this.api.enabled) return 'telegram';
    return this.config.telegramDevSimulator ? 'simulator' : 'off';
  }

  assertAvailable(): void {
    if (this.transport === 'off') {
      throw new AppError(
        'telegram_unavailable',
        'Telegram-бот не налаштований, тому розсилка зараз недоступна.',
        503,
      );
    }
  }

  async send(content: BroadcastContent, chatId: number): Promise<void> {
    if (this.transport === 'simulator') return;
    const { method, payload } = buildSendRequest(content, chatId);
    await this.api.call(method, payload);
  }

  async upload(file: MediaUpload, chatId: number): Promise<BroadcastMedia> {
    const summary = { fileName: file.fileName, mimeType: file.contentType, size: file.data.length };
    if (this.transport === 'simulator') return { kind: file.kind, fileId: `dev-${randomUUID()}`, ...summary };

    let message: UploadedMessage;
    try {
      message = await this.api.upload<UploadedMessage>(
        UPLOAD_METHODS[file.kind],
        { chat_id: String(chatId), disable_notification: 'true' },
        { field: file.kind, data: file.data, fileName: file.fileName, contentType: file.contentType },
      );
    } catch (error) {
      throw toOwnChatError(error);
    }

    await this.api.safely(() =>
      this.api.call('deleteMessage', { chat_id: chatId, message_id: message.message_id }),
    );
    const stored = storedMedia(message, file.kind);
    if (!stored) throw new AppError('bad_media', 'Telegram не прийняв вкладення. Спробуйте інший файл.', 422);
    return { ...stored, ...summary };
  }
}
