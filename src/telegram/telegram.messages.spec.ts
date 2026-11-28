import { SUPPORTED_LOCALES } from '../common/i18n/locale';
import { BOT_COPY } from './telegram.copy';
import {
  copyFor,
  deviceLabel,
  escapeHtml,
  isTelegramButtonUrl,
  loginKeyboard,
  loginLinkKeyboard,
  loginLinkUrl,
  messages,
  openSiteKeyboard,
  openSiteUrl,
} from './telegram.messages';

const PUBLIC_SITE = 'https://fonqo.shop';
const LOCAL_SITE = 'http://localhost:3000';
const TOKEN = 'a'.repeat(43);
const LOGIN_ID = '01a1a1d8-ae76-7252-81fb-e1963bc5eba4';

describe('isTelegramButtonUrl', () => {
  it.each([
    'https://fonqo.shop',
    'https://app.fonqo.example/path',
    'https://fonqo.shop:8443',
    'http://fonqo.shop',
    'http://127.0.0.1:3000',
    'http://192.168.0.10:3000',
  ])('accepts %s', (url) => {
    expect(isTelegramButtonUrl(url)).toBe(true);
  });

  it.each([
    'https://localhost',
    'https://localhost:3000',
    'http://localhost:3000',
    'https://[::1]',
    'https://printer.local',
    'https://app.localhost',
    'tg://resolve?domain=x',
    'javascript:alert(1)',
    'ftp://fonqo.shop',
    'not a url',
    '',
  ])('rejects %s because Telegram refuses it as a button link', (url) => {
    expect(isTelegramButtonUrl(url)).toBe(false);
  });
});

describe('escapeHtml', () => {
  it('escapes the characters Telegram HTML mode interprets and leaves the rest alone', () => {
    expect(escapeHtml('<b>"Tom" & Jerry\'s</b>')).toBe('&lt;b&gt;"Tom" &amp; Jerry\'s&lt;/b&gt;');
    expect(escapeHtml('Привіт, світе')).toBe('Привіт, світе');
  });
});

describe('copyFor', () => {
  it('falls back to English without a locale', () => {
    expect(copyFor(null)).toBe(BOT_COPY.en);
    expect(copyFor(undefined)).toBe(BOT_COPY.en);
    expect(copyFor('uk')).toBe(BOT_COPY.uk);
  });
});

describe('site links', () => {
  it.each(SUPPORTED_LOCALES.filter((locale) => locale !== 'en'))(
    'opens the %s version of the site under its own path',
    (locale) => {
      expect(loginLinkUrl(PUBLIC_SITE, locale, TOKEN)).toBe(`${PUBLIC_SITE}/${locale}#login=${TOKEN}`);
      expect(openSiteUrl(PUBLIC_SITE, locale)).toBe(`${PUBLIC_SITE}/${locale}?login=telegram`);
    },
  );

  it('opens the English site at the root', () => {
    expect(loginLinkUrl(PUBLIC_SITE, 'en', TOKEN)).toBe(`${PUBLIC_SITE}/#login=${TOKEN}`);
    expect(openSiteUrl(PUBLIC_SITE, 'en')).toBe(`${PUBLIC_SITE}/?login=telegram`);
  });
});

describe('loginKeyboard', () => {
  it.each(SUPPORTED_LOCALES)('has only the confirm and cancel buttons in %s', (locale) => {
    expect(loginKeyboard(locale, LOGIN_ID)).toEqual([
      [{ text: BOT_COPY[locale].confirmButton, callback_data: `lc:${LOGIN_ID}:y` }],
      [{ text: BOT_COPY[locale].cancelButton, callback_data: `lc:${LOGIN_ID}:n` }],
    ]);
  });

  it('speaks English and Ukrainian as written', () => {
    expect(
      loginKeyboard('en', LOGIN_ID)
        .flat()
        .map((button) => button.text),
    ).toEqual(['Confirm sign-in', 'Cancel']);
    expect(
      loginKeyboard('uk', LOGIN_ID)
        .flat()
        .map((button) => button.text),
    ).toEqual(['Підтвердити вхід', 'Скасувати']);
  });

  it("keeps every callback payload within Telegram's 64 byte limit", () => {
    for (const button of loginKeyboard('en', LOGIN_ID).flat()) {
      expect(Buffer.byteLength(button.callback_data ?? '')).toBeLessThanOrEqual(64);
    }
  });
});

describe('openSiteKeyboard', () => {
  it('opens the site so it can finish the login', () => {
    expect(openSiteKeyboard('en', PUBLIC_SITE)).toEqual([
      [{ text: 'Open Fonqo', url: `${PUBLIC_SITE}/?login=telegram` }],
    ]);
    expect(openSiteKeyboard('de', PUBLIC_SITE)).toEqual([
      [{ text: 'Fonqo öffnen', url: `${PUBLIC_SITE}/de?login=telegram` }],
    ]);
  });

  it('also works on a local IP address, which Telegram accepts', () => {
    expect(openSiteKeyboard('uk', 'http://127.0.0.1:3000')).toEqual([
      [{ text: 'Відкрити Fonqo', url: 'http://127.0.0.1:3000/uk?login=telegram' }],
    ]);
  });

  it.each(SUPPORTED_LOCALES)('has no button in %s when Telegram would reject the address', (locale) => {
    expect(openSiteKeyboard(locale, LOCAL_SITE)).toBeUndefined();
  });
});

describe('loginLinkKeyboard', () => {
  it('opens the site with the one-time login token in the fragment', () => {
    expect(loginLinkKeyboard('en', PUBLIC_SITE, TOKEN)).toEqual([
      [{ text: 'Open Fonqo', url: `${PUBLIC_SITE}/#login=${TOKEN}` }],
    ]);
    expect(loginLinkKeyboard('sv', PUBLIC_SITE, TOKEN)).toEqual([
      [{ text: 'Öppna Fonqo', url: `${PUBLIC_SITE}/sv#login=${TOKEN}` }],
    ]);
  });

  it.each(SUPPORTED_LOCALES)('has no button in %s when Telegram would reject the address', (locale) => {
    expect(loginLinkKeyboard(locale, LOCAL_SITE, TOKEN)).toBeUndefined();
  });
});

describe('deviceLabel', () => {
  it.each<[string | null, string | null, string]>([
    ['Chrome', 'macOS', 'Chrome, macOS'],
    ['Firefox', null, 'Firefox, unknown system'],
    [null, 'Android', 'unknown browser, Android'],
    [null, null, 'unknown device'],
  ])('describes %p on %p as %p', (browser, system, label) => {
    expect(deviceLabel({ browser, system }, BOT_COPY.en)).toBe(label);
  });

  it('names the unknown parts in the language of the message', () => {
    expect(deviceLabel({ browser: null, system: 'iOS' }, BOT_COPY.uk)).toBe('невідомий браузер, iOS');
    expect(deviceLabel({ browser: 'Safari', system: null }, BOT_COPY.de)).toBe('Safari, unbekanntes System');
    expect(deviceLabel({ browser: null, system: null }, BOT_COPY.fr)).toBe('appareil inconnu');
  });
});

describe('messages', () => {
  describe.each(['greeting', 'help'] as const)('%s', (name) => {
    it('tells the user the button signs them in, with the link lifetime and no inline link', () => {
      const text = messages[name]('en', PUBLIC_SITE, TOKEN);
      expect(text).toContain('Tap “Open Fonqo” and we');
      expect(text).toContain('The link is valid for 15 minutes.');
      expect(text).not.toContain('<a ');
      expect(text).not.toContain('#login=');
    });

    it.each(SUPPORTED_LOCALES)('is written in %s', (locale) => {
      const copy = BOT_COPY[locale];
      expect(messages[name](locale, PUBLIC_SITE, TOKEN)).toContain(copy.siteLoginHint(copy.openSite, 15));
    });

    it.each(SUPPORTED_LOCALES)(
      'puts the %s login link inside the text when a button is not possible',
      (locale) => {
        const url = loginLinkUrl(LOCAL_SITE, locale, TOKEN);
        expect(
          messages[name](locale, LOCAL_SITE, TOKEN).endsWith(
            `\n\n<a href="${url}">${BOT_COPY[locale].openSite}</a>`,
          ),
        ).toBe(true);
      },
    );
  });

  it('greets first and keeps the help to the point', () => {
    expect(messages.greeting('en', PUBLIC_SITE, TOKEN).startsWith("Hi! I'm the Fonqo bot. ")).toBe(true);
    expect(messages.greeting('uk', PUBLIC_SITE, TOKEN).startsWith('Привіт! Я бот Fonqo. ')).toBe(true);
    expect(messages.help('en', PUBLIC_SITE, TOKEN).startsWith('Tap “Open Fonqo”')).toBe(true);
  });

  it.each(SUPPORTED_LOCALES)('asks the %s sign-in question in bold, then names the device', (locale) => {
    const copy = BOT_COPY[locale];
    const text = messages.loginPrompt(locale, { browser: 'Chrome', system: 'Windows' });
    expect(text).toBe(`<b>${copy.loginTitle}</b>\n\n${copy.loginBody('Chrome, Windows')}`);
  });

  it('escapes the device it echoes back', () => {
    const text = messages.loginPrompt('en', { browser: '<b>Chrome</b>', system: 'A&B' });
    expect(text).toContain('<b>&lt;b&gt;Chrome&lt;/b&gt;, A&amp;B</b>');
    expect(messages.loginPrompt('en', { browser: null, system: null })).toContain('<b>unknown device</b>');
  });

  it('confirms with plain text where the button opens the site', () => {
    expect(messages.confirmed('en', PUBLIC_SITE)).toBe(
      'Confirmed. Go back to the website to finish signing in.',
    );
    expect(messages.confirmed('uk', PUBLIC_SITE)).toBe(
      'Підтвердження прийнято. Поверніться на сайт, щоб завершити вхід.',
    );
  });

  it.each(SUPPORTED_LOCALES)(
    'adds a link to the %s site inside the confirmation when a button is not possible',
    (locale) => {
      const copy = BOT_COPY[locale];
      expect(messages.confirmed(locale, LOCAL_SITE)).toBe(
        `${copy.confirmed}\n\n<a href="${openSiteUrl(LOCAL_SITE, locale)}">${copy.openSite}</a>`,
      );
    },
  );

  it('escapes the address it puts into a link', () => {
    const text = messages.confirmed('en', 'http://localhost:3000/x?a=1&b="2"');
    expect(text).toContain('href="http://localhost:3000/x?a=1&amp;b=&quot;2&quot;/?login=telegram"');
    expect(text).not.toContain('b="2"');
  });

  it.each(SUPPORTED_LOCALES)('reports the outcomes in %s', (locale) => {
    const copy = BOT_COPY[locale];
    expect(messages.cancelled(locale)).toBe(copy.cancelled);
    expect(messages.expired(locale)).toBe(copy.expired);
    expect(messages.invalid(locale)).toBe(copy.invalid);
    expect(messages.alreadyUsed(locale)).toBe(copy.alreadyUsed);
  });
});
