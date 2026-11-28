import { AppConfig } from './app-config';

const development = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://user:pass@localhost:5434/db',
  APP_ORIGINS: 'http://localhost:3000',
  PUBLIC_APP_URL: 'http://localhost:3000',
  PUBLIC_API_URL: 'http://localhost:3000',
};

const production = {
  ...development,
  NODE_ENV: 'production',
  APP_ORIGINS: 'https://fonqo.example',
  PUBLIC_APP_URL: 'https://fonqo.example',
  PUBLIC_API_URL: 'https://fonqo.example',
  ORIGIN_SHARED_SECRET: 'o'.repeat(48),
  TELEGRAM_UPDATES_MODE: 'webhook',
  TELEGRAM_BOT_TOKEN: '123456:TEST_TOKEN',
  TELEGRAM_BOT_USERNAME: 'fonqo_bot',
  TELEGRAM_WEBHOOK_SECRET: 'a'.repeat(32),
  ADMIN_TELEGRAM_USERNAMES: 'fonqo_admin',
};

const load = (env: Record<string, string>) => AppConfig.fromEnv(env as NodeJS.ProcessEnv);

describe('AppConfig.fromEnv', () => {
  it('accepts a minimal development environment with safe defaults', () => {
    const config = load(development);
    expect(config.port).toBe(4000);
    expect(config.cookieSecure).toBe(false);
    expect(config.telegramEnabled).toBe(false);
    expect(config.swaggerEnabled).toBe(true);
    expect(config.sessionCookieName).toBe('fonqo_session');
    expect(config.loginCookieName).toBe('fonqo_session_login');
    expect(config.sessionTtlMs).toBe(30 * 24 * 60 * 60 * 1000);
  });

  it('accepts a complete production environment', () => {
    const config = load(production);
    expect(config.cookieSecure).toBe(true);
    expect(config.telegramEnabled).toBe(true);
    expect(config.swaggerEnabled).toBe(false);
  });

  it.each([
    ['telegram disabled', { TELEGRAM_UPDATES_MODE: 'disabled' }],
    ['polling mode', { TELEGRAM_UPDATES_MODE: 'polling' }],
    ['dev simulator on', { TELEGRAM_DEV_SIMULATOR: 'true' }],
    ['http api url', { PUBLIC_API_URL: 'http://fonqo.example' }],
    ['http origin', { APP_ORIGINS: 'http://fonqo.example' }],
    ['missing webhook secret', { TELEGRAM_WEBHOOK_SECRET: '' }],
    ['missing bot token', { TELEGRAM_BOT_TOKEN: '' }],
    ['missing origin secret', { ORIGIN_SHARED_SECRET: '' }],
    ['rate limiting off', { RATE_LIMIT_ENABLED: 'false' }],
  ])('refuses to boot in production with %s', (_name, override) => {
    expect(() => load({ ...production, ...override })).toThrow(/Invalid environment configuration/);
  });

  it('boots in production without Telegram only when explicitly allowed', () => {
    const withoutBot = { ...production, TELEGRAM_UPDATES_MODE: 'disabled' };
    expect(() => load(withoutBot)).toThrow(/Telegram login must be enabled/);
    const config = load({ ...withoutBot, ALLOW_TELEGRAM_DISABLED: 'true' });
    expect(config.telegramEnabled).toBe(false);
  });

  it('rejects origins that include a path or trailing slash', () => {
    expect(() => load({ ...development, APP_ORIGINS: 'http://localhost:3000/' })).toThrow(/bare origins/);
  });

  it('requires at least one allowed origin', () => {
    expect(() => load({ ...development, APP_ORIGINS: '' })).toThrow(/At least one allowed origin/);
  });

  it('rejects malformed admin usernames and webhook secrets', () => {
    expect(() => load({ ...development, ADMIN_TELEGRAM_USERNAMES: 'valid_name,not a name' })).toThrow();
    expect(() => load({ ...development, TELEGRAM_WEBHOOK_SECRET: 'short' })).toThrow();
  });

  it('parses trust proxy hops', () => {
    expect(load({ ...development, TRUST_PROXY: '2' }).trustProxy).toBe(2);
    expect(() => load({ ...development, TRUST_PROXY: 'many' })).toThrow(/TRUST_PROXY/);
  });

  describe('admin usernames', () => {
    const config = load({ ...development, ADMIN_TELEGRAM_USERNAMES: '@DODO_26, second_admin' });

    it.each(['DODO_26', 'dodo_26', 'Dodo_26', 'SECOND_ADMIN'])('recognises %s whatever the case', (username) => {
      expect(config.isAdminUsername(username)).toBe(true);
    });

    it.each(['DODOX26', 'dodo_2', 'dodo_266', '@DODO_26', '', null, undefined])('does not recognise %p', (username) => {
      expect(config.isAdminUsername(username)).toBe(false);
    });

    it('recognises nobody when the list is empty', () => {
      expect(load(development).isAdminUsername('DODO_26')).toBe(false);
    });

    it('refuses a production start without an admin', () => {
      expect(() => load({ ...production, ADMIN_TELEGRAM_USERNAMES: '' })).toThrow(/At least one admin/);
    });
  });

  it('accepts a strong origin shared secret and rejects a short one', () => {
    const secret = 'k'.repeat(48);
    expect(load({ ...development, ORIGIN_SHARED_SECRET: secret }).originSharedSecret).toBe(secret);
    expect(load(development).originSharedSecret).toBeUndefined();
    expect(() => load({ ...development, ORIGIN_SHARED_SECRET: 'short' })).toThrow();
  });
});
