import { SUPPORTED_LOCALES } from '../common/i18n/locale';
import { BOT_COPY, type BotCopy } from './telegram.copy';

const KEYS = Object.keys(BOT_COPY.en).sort() as Array<keyof BotCopy>;

function render(copy: BotCopy, key: keyof BotCopy): string {
  const value = copy[key];
  if (key === 'siteLoginHint') return copy.siteLoginHint('LABEL', 15);
  if (key === 'loginBody') return copy.loginBody('DEVICE');
  if (key === 'confirmConsent') return copy.confirmConsent('TERMS', 'PRIVACY');
  if (key === 'visitConsent') return copy.visitConsent('TERMS', 'PRIVACY');
  return value as string;
}

describe('BOT_COPY', () => {
  it('has a copy for every site locale and nothing else', () => {
    expect(Object.keys(BOT_COPY).sort()).toEqual([...SUPPORTED_LOCALES].sort());
  });

  describe.each(SUPPORTED_LOCALES)('%s', (locale) => {
    const copy = BOT_COPY[locale];

    it('has exactly the English keys', () => {
      expect(Object.keys(copy).sort()).toEqual(KEYS);
    });

    it('links both legal documents in each consent line', () => {
      for (const line of [copy.confirmConsent('TERMS', 'PRIVACY'), copy.visitConsent('TERMS', 'PRIVACY')]) {
        expect(line).toContain('TERMS');
        expect(line).toContain('PRIVACY');
        expect(line.indexOf('TERMS')).toBeLessThan(line.indexOf('PRIVACY'));
      }
    });

    it('fills every key with the same kind of value as English', () => {
      expect(KEYS.filter((key) => typeof copy[key] !== typeof BOT_COPY.en[key])).toEqual([]);
      expect(KEYS.filter((key) => render(copy, key).trim() === '')).toEqual([]);
    });

    it('puts the button label, the minutes and the device into the sentences', () => {
      const hint = copy.siteLoginHint('LABEL', 15);
      expect(hint).toContain('LABEL');
      expect(hint).toContain('15');
      expect(copy.loginBody('DEVICE')).toContain('<b>DEVICE</b>');
    });

    it('is safe to send in Telegram HTML mode', () => {
      for (const key of KEYS) {
        const text = render(copy, key).replace('<b>DEVICE</b>', 'DEVICE');
        expect(text).not.toMatch(/[<>&]/);
      }
    });

    it('fits the Telegram limits for the bot profile', () => {
      expect(copy.startCommand.length).toBeLessThanOrEqual(256);
      expect(copy.shortDescription.length).toBeLessThanOrEqual(120);
      expect(copy.description.length).toBeLessThanOrEqual(512);
    });
  });

  it.each(SUPPORTED_LOCALES.filter((locale) => locale !== 'en'))(
    'translates the %s sign-in question instead of copying the English one',
    (locale) => {
      expect(BOT_COPY[locale].loginTitle).not.toBe(BOT_COPY.en.loginTitle);
      expect(BOT_COPY[locale].confirmed).not.toBe(BOT_COPY.en.confirmed);
    },
  );
});
