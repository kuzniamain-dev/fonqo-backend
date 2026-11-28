import { testDatabaseUrl } from './test-env';

Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: testDatabaseUrl(),
  APP_ORIGINS: 'http://localhost:3000',
  PUBLIC_APP_URL: 'http://localhost:3000',
  PUBLIC_API_URL: 'http://localhost:4000',
  SESSION_COOKIE_NAME: 'fonqo_session',
  TELEGRAM_BOT_USERNAME: 'fonqo_test_bot',
  TELEGRAM_UPDATES_MODE: 'disabled',
  TELEGRAM_DEV_SIMULATOR: 'true',
  ADMIN_TELEGRAM_USERNAMES: 'fonqo_admin',
  RATE_LIMIT_ENABLED: 'false',
  SWAGGER_ENABLED: 'false',
});
delete process.env.TELEGRAM_BOT_TOKEN;
delete process.env.TELEGRAM_WEBHOOK_SECRET;
