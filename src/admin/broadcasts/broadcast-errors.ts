import { AppError } from '../../common/errors/app-error';
import { TelegramApiError } from '../../telegram/telegram-api.service';

export type SendFailureKind = 'flood' | 'unreachable' | 'content' | 'auth' | 'transient';

export interface SendFailure {
  kind: SendFailureKind;
  code: string;
  retryAfterSeconds?: number;
}

const FAILURE_MESSAGES: Record<string, string> = {
  bad_formatting: 'Telegram не зміг розібрати форматування. Спростіть текст і спробуйте ще раз.',
  bad_button:
    'Telegram не прийняв кнопку. Перевірте її посилання: адреси на кшталт localhost не підтримуються.',
  bad_media: 'Telegram не прийняв вкладення. Завантажте файл ще раз.',
  too_long: 'Повідомлення задовге для Telegram. Скоротіть текст.',
  rejected: 'Telegram відхилив повідомлення. Перевірте текст, вкладення й кнопки.',
  bot_unauthorized: 'Telegram не приймає токен бота. Перевірте налаштування бота.',
  telegram_unavailable: 'Telegram тимчасово недоступний. Спробуйте ще раз за кілька хвилин.',
};

const OWN_CHAT_MESSAGE =
  'Спочатку відкрийте бота в Telegram і натисніть «Start», щоб він міг надсилати вам повідомлення.';
const FLOOD_MESSAGE = 'Telegram просить трохи зачекати. Спробуйте ще раз за хвилину.';

function unreachableCode(status: number, description: string): string | null {
  if (status === 403) {
    if (/blocked/i.test(description)) return 'bot_blocked';
    if (/deactivated/i.test(description)) return 'user_deactivated';
    if (/can't initiate/i.test(description)) return 'never_started';
    return 'forbidden';
  }
  if (
    status === 400 &&
    /chat not found|peer_id_invalid|user not found|user_id_invalid|bots? can't send messages to bots/i.test(
      description,
    )
  ) {
    return 'chat_not_found';
  }
  return null;
}

function contentCode(description: string): string {
  if (/can't parse entities|unsupported start tag|can't find end tag/i.test(description))
    return 'bad_formatting';
  if (/button|wrong http url|reply markup/i.test(description)) return 'bad_button';
  if (
    /file identifier|file_id|file reference|remote file|wrong type|document_invalid|photo_invalid/i.test(
      description,
    )
  )
    return 'bad_media';
  if (/too long|too_long/i.test(description)) return 'too_long';
  return 'rejected';
}

export function classifySendError(error: unknown): SendFailure {
  if (!(error instanceof TelegramApiError)) return { kind: 'transient', code: 'telegram_unavailable' };
  const status = error.errorCode;
  if (status === 429) {
    return { kind: 'flood', code: 'flood', retryAfterSeconds: error.retryAfterSeconds ?? 5 };
  }
  if (status === 401 || status === 404) return { kind: 'auth', code: 'bot_unauthorized' };
  if (status === undefined || status >= 500) return { kind: 'transient', code: 'telegram_unavailable' };

  const unreachable = unreachableCode(status, error.message);
  if (unreachable) return { kind: 'unreachable', code: unreachable };
  return { kind: 'content', code: contentCode(error.message) };
}

export function failureMessage(code: string | null): string | null {
  if (!code) return null;
  return FAILURE_MESSAGES[code] ?? FAILURE_MESSAGES.rejected;
}

export function toOwnChatError(error: unknown): AppError {
  const failure = classifySendError(error);
  if (failure.kind === 'unreachable') return new AppError('bot_not_started', OWN_CHAT_MESSAGE, 422);
  if (failure.kind === 'flood') return new AppError('rate_limited', FLOOD_MESSAGE, 429);
  if (failure.kind === 'content')
    return new AppError(failure.code, failureMessage(failure.code) as string, 422);
  return new AppError(failure.code, failureMessage(failure.code) as string, 502);
}
