import { TelegramApiError } from '../../telegram/telegram-api.service';
import { classifySendError, failureMessage, toOwnChatError } from './broadcast-errors';

const telegramError = (status: number | undefined, description: string, retryAfter?: number) =>
  new TelegramApiError('sendMessage', status, description, retryAfter);

describe('classifySendError', () => {
  it.each<[number, string, string]>([
    [403, 'Forbidden: bot was blocked by the user', 'bot_blocked'],
    [403, 'Forbidden: user is deactivated', 'user_deactivated'],
    [403, "Forbidden: bot can't initiate conversation with a user", 'never_started'],
    [400, 'Bad Request: chat not found', 'chat_not_found'],
    [400, 'Bad Request: PEER_ID_INVALID', 'chat_not_found'],
  ])('treats %s "%s" as an unreachable user', (status, description, code) => {
    expect(classifySendError(telegramError(status, description))).toEqual({ kind: 'unreachable', code });
  });

  it.each<[string, string]>([
    ["Bad Request: can't parse entities: Unsupported start tag", 'bad_formatting'],
    ['Bad Request: inline keyboard button URL is invalid: Wrong HTTP URL', 'bad_button'],
    ['Bad Request: BUTTON_URL_INVALID', 'bad_button'],
    ['Bad Request: wrong file identifier/HTTP URL specified', 'bad_media'],
    ['Bad Request: message is too long', 'too_long'],
    ['Bad Request: something new', 'rejected'],
  ])('treats "%s" as a problem with the content', (description, code) => {
    expect(classifySendError(telegramError(400, description))).toEqual({ kind: 'content', code });
  });

  it('reads the flood wait', () => {
    expect(classifySendError(telegramError(429, 'Too Many Requests', 17))).toEqual({
      kind: 'flood',
      code: 'flood',
      retryAfterSeconds: 17,
    });
    expect(classifySendError(telegramError(429, 'Too Many Requests')).retryAfterSeconds).toBe(5);
  });

  it('treats a revoked token as an auth problem', () => {
    expect(classifySendError(telegramError(401, 'Unauthorized')).kind).toBe('auth');
    expect(classifySendError(telegramError(404, 'Not Found')).kind).toBe('auth');
  });

  it('treats outages and unknown errors as transient', () => {
    expect(classifySendError(telegramError(undefined, 'network error')).kind).toBe('transient');
    expect(classifySendError(telegramError(502, 'Bad Gateway')).kind).toBe('transient');
    expect(classifySendError(new Error('boom')).kind).toBe('transient');
  });
});

describe('failure messages', () => {
  it('are Ukrainian and never expose the raw Telegram description', () => {
    expect(failureMessage('bad_formatting')).toMatch(/[а-яіїєґ]/i);
    expect(failureMessage('unknown_code')).toBe(failureMessage('rejected'));
    expect(failureMessage(null)).toBeNull();
  });

  it('tell the admin to open the bot when their own chat is unreachable', () => {
    const error = toOwnChatError(
      telegramError(403, "Forbidden: bot can't initiate conversation with a user"),
    );
    expect(error.code).toBe('bot_not_started');
    expect(error.message).toContain('Start');
    expect(error.message).not.toContain('Forbidden');
  });
});
