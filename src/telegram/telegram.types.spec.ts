import { parseUpdate } from './telegram.types';
import { escapeHtml } from './telegram.messages';

const user = { id: 42, first_name: 'Ірина' };

describe('parseUpdate', () => {
  it('accepts a private /start message', () => {
    const update = parseUpdate({ update_id: 1, message: { message_id: 5, from: user, chat: { id: 42, type: 'private' }, text: '/start abc' } });
    expect(update?.message?.text).toBe('/start abc');
  });

  it('accepts a callback query', () => {
    const update = parseUpdate({ update_id: 2, callback_query: { id: 'q', from: user, data: 'lc:x:y' } });
    expect(update?.callback_query?.data).toBe('lc:x:y');
  });

  it.each([
    ['null', null],
    ['an array', []],
    ['a missing update id', { message: {} }],
    ['a sender with a non-numeric id', { update_id: 1, message: { message_id: 1, from: { id: '42', first_name: 'A' }, chat: { id: 1, type: 'private' } } }],
    ['a sender without a name', { update_id: 1, callback_query: { id: 'q', from: { id: 1, first_name: '' } } }],
    ['a non-string callback payload', { update_id: 1, callback_query: { id: 'q', from: user, data: 5 } }],
    ['an unsafe integer id', { update_id: 1, callback_query: { id: 'q', from: { id: 2 ** 60, first_name: 'A' } } }],
  ])('rejects %s', (_name, payload) => {
    expect(parseUpdate(payload)).toBeNull();
  });
});

describe('escapeHtml', () => {
  it('escapes characters that Telegram HTML mode interprets', () => {
    expect(escapeHtml('<b>"Tom" & Jerry</b>')).toBe('&lt;b&gt;"Tom" &amp; Jerry&lt;/b&gt;');
  });
});
