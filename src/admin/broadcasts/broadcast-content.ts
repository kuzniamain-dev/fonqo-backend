import { AppError, Errors } from '../../common/errors/app-error';
import { isAllowedLink, parseTelegramHtml, TelegramHtmlError } from './telegram-html';

export const MEDIA_KINDS = ['photo', 'video', 'animation', 'document', 'audio', 'voice'] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

export const BUTTON_STYLES = ['primary', 'success', 'danger'] as const;
export type ButtonStyle = (typeof BUTTON_STYLES)[number];

export const MAX_TEXT_LENGTH = 4096;
export const MAX_CAPTION_LENGTH = 1024;
export const MAX_ALBUM_ITEMS = 10;
export const MAX_BUTTON_ROWS = 10;
export const MAX_BUTTONS_PER_ROW = 8;
export const MAX_BUTTONS_TOTAL = 100;

const SEND_METHODS: Record<MediaKind, string> = {
  photo: 'sendPhoto',
  video: 'sendVideo',
  animation: 'sendAnimation',
  document: 'sendDocument',
  audio: 'sendAudio',
  voice: 'sendVoice',
};
const VISUAL_KINDS: ReadonlySet<MediaKind> = new Set(['photo', 'video', 'animation']);

export interface BroadcastMedia {
  kind: MediaKind;
  fileId: string;
  fileName: string | null;
  mimeType: string | null;
  size: number | null;
}

export interface BroadcastButton {
  text: string;
  url: string | null;
  copyText: string | null;
  style: ButtonStyle | null;
}

export interface BroadcastOptions {
  silent: boolean;
  protect: boolean;
  disablePreview: boolean;
  previewAboveText: boolean;
  previewLarge: boolean;
  previewUrl: string | null;
  captionAbove: boolean;
  mediaSpoiler: boolean;
}

export interface BroadcastContent {
  html: string;
  media: BroadcastMedia[];
  rows: BroadcastButton[][];
  options: BroadcastOptions;
}

export interface BroadcastContentInput {
  html?: string;
  media?: Array<{
    kind: MediaKind;
    fileId: string;
    fileName?: string | null;
    mimeType?: string | null;
    size?: number | null;
  }>;
  rows?: Array<{
    buttons: Array<{
      text: string;
      url?: string | null;
      copyText?: string | null;
      style?: ButtonStyle | null;
    }>;
  }>;
  options?: Partial<BroadcastOptions>;
}

export interface SendRequest {
  method: string;
  payload: Record<string, unknown>;
}

function invalid(message: string): AppError {
  return Errors.invalid('invalid_broadcast', message);
}

export function visibleText(html: string): string {
  return parseTelegramHtml(html).trim();
}

function normalizeHtml(html: string | undefined, hasMedia: boolean): string {
  const source = (html ?? '').trim();
  let text: string;
  try {
    text = visibleText(source);
  } catch (error) {
    if (error instanceof TelegramHtmlError)
      throw invalid('Форматування тексту містить помилку. Оновіть сторінку й спробуйте ще раз.');
    throw error;
  }
  if (!hasMedia && text === '') throw invalid('Додайте текст або вкладення.');
  const limit = hasMedia ? MAX_CAPTION_LENGTH : MAX_TEXT_LENGTH;
  if (text.length > limit) {
    throw invalid(
      hasMedia
        ? `Підпис до вкладення може містити до ${MAX_CAPTION_LENGTH} символів, а зараз їх ${text.length}.`
        : `Повідомлення може містити до ${MAX_TEXT_LENGTH} символів, а зараз їх ${text.length}.`,
    );
  }
  return text === '' ? '' : source;
}

function checkAlbum(media: BroadcastMedia[]): void {
  if (media.length > MAX_ALBUM_ITEMS) throw invalid(`В альбомі може бути до ${MAX_ALBUM_ITEMS} вкладень.`);
  if (media.length < 2) return;
  const kinds = new Set(media.map((item) => item.kind));
  const visual = [...kinds].every((kind) => kind === 'photo' || kind === 'video');
  const sameFiles = kinds.size === 1 && (kinds.has('document') || kinds.has('audio'));
  if (!visual && !sameFiles) {
    throw invalid(
      'В альбомі можна поєднувати фото з відео. Файли й аудіо надсилаються окремим альбомом, а GIF і голосові – лише поодинці.',
    );
  }
}

function normalizeRows(input: BroadcastContentInput['rows'], isAlbum: boolean): BroadcastButton[][] {
  const rows = (input ?? []).map((row) => row.buttons).filter((buttons) => buttons.length > 0);
  if (rows.length === 0) return [];
  if (isAlbum)
    throw invalid(
      'Telegram не дозволяє додавати кнопки до альбому. Залиште одне вкладення або приберіть кнопки.',
    );
  if (rows.length > MAX_BUTTON_ROWS) throw invalid(`Можна додати до ${MAX_BUTTON_ROWS} рядів кнопок.`);
  if (rows.some((buttons) => buttons.length > MAX_BUTTONS_PER_ROW))
    throw invalid(`В одному ряду може бути до ${MAX_BUTTONS_PER_ROW} кнопок.`);
  if (rows.flat().length > MAX_BUTTONS_TOTAL) throw invalid(`Можна додати до ${MAX_BUTTONS_TOTAL} кнопок.`);

  return rows.map((buttons) =>
    buttons.map((button) => {
      const text = button.text.trim();
      const url = button.url?.trim() || null;
      const copyText = button.copyText || null;
      if (text === '') throw invalid('Вкажіть текст для кожної кнопки.');
      if (Boolean(url) === Boolean(copyText))
        throw invalid(`Кнопка «${text}» має вести на посилання або копіювати текст.`);
      if (url && !isAllowedLink(url))
        throw invalid(`Перевірте посилання кнопки «${text}»: воно має починатися з https://.`);
      return { text, url, copyText, style: button.style ?? null };
    }),
  );
}

function normalizeOptions(input: Partial<BroadcastOptions> | undefined): BroadcastOptions {
  const previewUrl = input?.previewUrl?.trim() || null;
  if (previewUrl && (!isAllowedLink(previewUrl) || previewUrl.startsWith('tg:'))) {
    throw invalid('Перевірте посилання для попереднього перегляду: воно має починатися з https://.');
  }
  return {
    silent: Boolean(input?.silent),
    protect: Boolean(input?.protect),
    disablePreview: Boolean(input?.disablePreview),
    previewAboveText: Boolean(input?.previewAboveText),
    previewLarge: Boolean(input?.previewLarge),
    previewUrl,
    captionAbove: Boolean(input?.captionAbove),
    mediaSpoiler: Boolean(input?.mediaSpoiler),
  };
}

export function normalizeContent(input: BroadcastContentInput): BroadcastContent {
  const media: BroadcastMedia[] = (input.media ?? []).map((item) => ({
    kind: item.kind,
    fileId: item.fileId,
    fileName: item.fileName ?? null,
    mimeType: item.mimeType ?? null,
    size: item.size ?? null,
  }));
  checkAlbum(media);
  return {
    html: normalizeHtml(input.html, media.length > 0),
    media,
    rows: normalizeRows(input.rows, media.length > 1),
    options: normalizeOptions(input.options),
  };
}

function replyMarkup(rows: BroadcastButton[][]): Record<string, unknown> {
  if (rows.length === 0) return {};
  return {
    reply_markup: {
      inline_keyboard: rows.map((buttons) =>
        buttons.map((button) => ({
          text: button.text,
          ...(button.url ? { url: button.url } : { copy_text: { text: button.copyText } }),
          ...(button.style ? { style: button.style } : {}),
        })),
      ),
    },
  };
}

function linkPreview(options: BroadcastOptions): Record<string, unknown> {
  if (options.disablePreview) return { link_preview_options: { is_disabled: true } };
  const preview = {
    ...(options.previewUrl ? { url: options.previewUrl } : {}),
    ...(options.previewAboveText ? { show_above_text: true } : {}),
    ...(options.previewLarge && options.previewUrl ? { prefer_large_media: true } : {}),
  };
  return Object.keys(preview).length > 0 ? { link_preview_options: preview } : {};
}

function captionFields(html: string): Record<string, unknown> {
  return html ? { caption: html, parse_mode: 'HTML' } : {};
}

function visualFields(kind: MediaKind, options: BroadcastOptions): Record<string, unknown> {
  if (!VISUAL_KINDS.has(kind)) return {};
  return {
    ...(options.captionAbove ? { show_caption_above_media: true } : {}),
    ...(options.mediaSpoiler ? { has_spoiler: true } : {}),
  };
}

export function buildSendRequest(content: BroadcastContent, chatId: number): SendRequest {
  const { html, media, rows, options } = content;
  const common = {
    chat_id: chatId,
    ...(options.silent ? { disable_notification: true } : {}),
    ...(options.protect ? { protect_content: true } : {}),
  };

  if (media.length === 0) {
    return {
      method: 'sendMessage',
      payload: { ...common, text: html, parse_mode: 'HTML', ...linkPreview(options), ...replyMarkup(rows) },
    };
  }

  if (media.length === 1) {
    const [item] = media;
    return {
      method: SEND_METHODS[item.kind],
      payload: {
        ...common,
        [item.kind]: item.fileId,
        ...captionFields(html),
        ...visualFields(item.kind, options),
        ...replyMarkup(rows),
      },
    };
  }

  return {
    method: 'sendMediaGroup',
    payload: {
      ...common,
      media: media.map((item, index) => ({
        type: item.kind,
        media: item.fileId,
        ...(index === 0 ? captionFields(html) : {}),
        ...visualFields(item.kind, options),
      })),
    },
  };
}

export function messageWeight(content: BroadcastContent): number {
  return Math.max(1, content.media.length);
}
