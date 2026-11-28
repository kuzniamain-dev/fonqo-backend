export interface TelegramUser {
  id: number;
  is_bot?: boolean;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

export interface TelegramMessage {
  message_id: number;
  from?: TelegramUser;
  chat: { id: number; type: string };
  text?: string;
}

export interface TelegramCallbackQuery {
  id: string;
  from: TelegramUser;
  message?: TelegramMessage;
  data?: string;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTelegramUser(value: unknown): value is TelegramUser {
  return (
    isRecord(value) &&
    typeof value.id === 'number' &&
    Number.isSafeInteger(value.id) &&
    value.id > 0 &&
    typeof value.first_name === 'string' &&
    value.first_name.length > 0 &&
    value.first_name.length <= 256
  );
}

function isMessage(value: unknown): value is TelegramMessage {
  return (
    isRecord(value) &&
    typeof value.message_id === 'number' &&
    isRecord(value.chat) &&
    typeof value.chat.id === 'number' &&
    typeof value.chat.type === 'string' &&
    (value.from === undefined || isTelegramUser(value.from)) &&
    (value.text === undefined || typeof value.text === 'string')
  );
}

export function parseUpdate(value: unknown): TelegramUpdate | null {
  if (!isRecord(value) || typeof value.update_id !== 'number') return null;
  const update: TelegramUpdate = { update_id: value.update_id };

  if (value.message !== undefined) {
    if (!isMessage(value.message)) return null;
    update.message = value.message;
  }
  if (value.callback_query !== undefined) {
    const query = value.callback_query;
    if (!isRecord(query) || typeof query.id !== 'string' || !isTelegramUser(query.from)) return null;
    if (query.data !== undefined && typeof query.data !== 'string') return null;
    if (query.message !== undefined && !isMessage(query.message)) return null;
    update.callback_query = query as unknown as TelegramCallbackQuery;
  }
  return update;
}
