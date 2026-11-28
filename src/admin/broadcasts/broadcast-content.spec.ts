import { AppError } from '../../common/errors/app-error';
import {
  buildSendRequest,
  messageWeight,
  normalizeContent,
  type BroadcastContentInput,
  type MediaKind,
} from './broadcast-content';

const media = (kind: MediaKind, fileId = `${kind}-id`) => ({ kind, fileId });
const url = 'https://fonqo.shop/catalog';

function rejected(input: BroadcastContentInput): AppError {
  try {
    normalizeContent(input);
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error('Expected the content to be rejected');
}

describe('normalizeContent', () => {
  it('requires text or an attachment', () => {
    expect(rejected({ html: '   ' }).code).toBe('invalid_broadcast');
    expect(rejected({ html: '<b> </b>' }).code).toBe('invalid_broadcast');
  });

  it('allows an attachment without a caption and drops an empty caption', () => {
    expect(normalizeContent({ html: '<b> </b>', media: [media('photo')] }).html).toBe('');
  });

  it('counts visible characters, not markup', () => {
    const long = 'я'.repeat(4096);
    expect(normalizeContent({ html: `<b>${long}</b>` }).html).toContain(long);
    expect(rejected({ html: `${long}я` }).message).toContain('4096');
  });

  it('limits captions to 1024 characters', () => {
    expect(normalizeContent({ html: 'я'.repeat(1024), media: [media('photo')] }).media).toHaveLength(1);
    expect(rejected({ html: 'я'.repeat(1025), media: [media('photo')] }).message).toContain('1024');
  });

  it('rejects unsafe markup with a Ukrainian message', () => {
    const error = rejected({ html: '<script>alert(1)</script>' });
    expect(error.status).toBe(422);
    expect(error.message).toMatch(/[а-яіїєґ]/i);
  });

  it.each<[string, MediaKind[]]>([
    ['photo with document', ['photo', 'document']],
    ['audio with document', ['audio', 'document']],
    ['gif in an album', ['animation', 'photo']],
    ['voice in an album', ['voice', 'voice']],
  ])('rejects an album of %s', (_name, kinds) => {
    expect(rejected({ html: 'x', media: kinds.map((kind) => media(kind)) }).code).toBe('invalid_broadcast');
  });

  it.each<[string, MediaKind[]]>([
    ['photos and videos', ['photo', 'video', 'photo']],
    ['documents', ['document', 'document']],
    ['audio', ['audio', 'audio']],
  ])('accepts an album of %s', (_name, kinds) => {
    expect(normalizeContent({ html: 'x', media: kinds.map((kind) => media(kind)) }).media).toHaveLength(
      kinds.length,
    );
  });

  it('limits albums to ten items', () => {
    expect(rejected({ media: Array.from({ length: 11 }, () => media('photo')) }).message).toContain('10');
  });

  it('refuses buttons on an album because Telegram cannot show them', () => {
    const error = rejected({
      media: [media('photo'), media('video')],
      rows: [{ buttons: [{ text: 'Відкрити', url }] }],
    });
    expect(error.message).toContain('альбом');
  });

  it('allows buttons on a single attachment', () => {
    const content = normalizeContent({
      media: [media('photo')],
      rows: [{ buttons: [{ text: 'Відкрити', url }] }],
    });
    expect(content.rows[0][0].url).toBe(url);
  });

  it('validates buttons', () => {
    const row = (button: { text: string; url?: string; copyText?: string }) => ({
      html: 'x',
      rows: [{ buttons: [button] }],
    });
    expect(rejected(row({ text: ' ', url })).code).toBe('invalid_broadcast');
    expect(rejected(row({ text: 'Без дії' })).code).toBe('invalid_broadcast');
    expect(rejected(row({ text: 'Дві дії', url, copyText: 'код' })).code).toBe('invalid_broadcast');
    expect(rejected(row({ text: 'Небезпечна', url: 'javascript:alert(1)' })).code).toBe('invalid_broadcast');
    expect(rejected(row({ text: 'Без схеми', url: 'fonqo.shop' })).code).toBe('invalid_broadcast');
  });

  it('drops empty button rows', () => {
    expect(normalizeContent({ html: 'x', rows: [{ buttons: [] }] }).rows).toEqual([]);
  });

  it('rejects a preview link that is not a web address', () => {
    expect(rejected({ html: 'x', options: { previewUrl: 'tg://user?id=1' } }).code).toBe('invalid_broadcast');
    expect(rejected({ html: 'x', options: { previewUrl: 'javascript:alert(1)' } }).code).toBe(
      'invalid_broadcast',
    );
  });
});

describe('buildSendRequest', () => {
  it('builds a plain formatted message without optional flags', () => {
    const request = buildSendRequest(normalizeContent({ html: '<b>Привіт</b>' }), 42);
    expect(request).toEqual({
      method: 'sendMessage',
      payload: { chat_id: 42, text: '<b>Привіт</b>', parse_mode: 'HTML' },
    });
  });

  it('passes the silent, protect and link preview options', () => {
    const request = buildSendRequest(
      normalizeContent({
        html: 'x',
        options: { silent: true, protect: true, previewUrl: url, previewAboveText: true, previewLarge: true },
      }),
      1,
    );
    expect(request.payload).toMatchObject({
      disable_notification: true,
      protect_content: true,
      link_preview_options: { url, show_above_text: true, prefer_large_media: true },
    });
  });

  it('lets a disabled preview win over the other preview options', () => {
    const request = buildSendRequest(
      normalizeContent({ html: 'x', options: { disablePreview: true, previewUrl: url } }),
      1,
    );
    expect(request.payload.link_preview_options).toEqual({ is_disabled: true });
  });

  it('builds url, copy and coloured buttons', () => {
    const request = buildSendRequest(
      normalizeContent({
        html: 'x',
        rows: [
          {
            buttons: [
              { text: 'Сайт', url, style: 'primary' },
              { text: 'Код', copyText: 'FONQO' },
            ],
          },
          { buttons: [{ text: 'Ще', url }] },
        ],
      }),
      1,
    );
    expect(request.payload.reply_markup).toEqual({
      inline_keyboard: [
        [
          { text: 'Сайт', url, style: 'primary' },
          { text: 'Код', copy_text: { text: 'FONQO' } },
        ],
        [{ text: 'Ще', url }],
      ],
    });
  });

  it.each<[MediaKind, string]>([
    ['photo', 'sendPhoto'],
    ['video', 'sendVideo'],
    ['animation', 'sendAnimation'],
    ['document', 'sendDocument'],
    ['audio', 'sendAudio'],
    ['voice', 'sendVoice'],
  ])('sends a single %s with %s', (kind, method) => {
    const request = buildSendRequest(normalizeContent({ html: '<i>підпис</i>', media: [media(kind)] }), 7);
    expect(request.method).toBe(method);
    expect(request.payload).toMatchObject({
      chat_id: 7,
      [kind]: `${kind}-id`,
      caption: '<i>підпис</i>',
      parse_mode: 'HTML',
    });
  });

  it('adds the spoiler and caption position only to visual media', () => {
    const options = { captionAbove: true, mediaSpoiler: true };
    const photo = buildSendRequest(
      normalizeContent({ html: 'x', media: [media('photo')], options }),
      1,
    ).payload;
    expect(photo).toMatchObject({ has_spoiler: true, show_caption_above_media: true });
    const document = buildSendRequest(
      normalizeContent({ html: 'x', media: [media('document')], options }),
      1,
    ).payload;
    expect(document).not.toHaveProperty('has_spoiler');
    expect(document).not.toHaveProperty('show_caption_above_media');
  });

  it('omits the caption when there is no text', () => {
    const payload = buildSendRequest(normalizeContent({ media: [media('photo')] }), 1).payload;
    expect(payload).not.toHaveProperty('caption');
    expect(payload).not.toHaveProperty('parse_mode');
  });

  it('puts an album caption on the first item only', () => {
    const request = buildSendRequest(
      normalizeContent({
        html: 'підпис',
        media: [media('photo', 'a'), media('video', 'b')],
        options: { protect: true },
      }),
      1,
    );
    expect(request.method).toBe('sendMediaGroup');
    expect(request.payload.protect_content).toBe(true);
    expect(request.payload.media).toEqual([
      { type: 'photo', media: 'a', caption: 'підпис', parse_mode: 'HTML' },
      { type: 'video', media: 'b' },
    ]);
  });
});

describe('messageWeight', () => {
  it('counts each album item against the rate limit', () => {
    expect(messageWeight(normalizeContent({ html: 'x' }))).toBe(1);
    expect(messageWeight(normalizeContent({ media: [media('photo'), media('photo'), media('video')] }))).toBe(
      3,
    );
  });
});
