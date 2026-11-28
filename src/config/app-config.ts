import { Injectable } from '@nestjs/common';
import { envSchema, type Env } from './env.schema';

export type TelegramUpdatesMode = Env['TELEGRAM_UPDATES_MODE'];

@Injectable()
export class AppConfig {
  readonly nodeEnv: Env['NODE_ENV'];
  readonly isProduction: boolean;
  readonly isTest: boolean;
  readonly port: number;
  readonly databaseUrl: string;
  readonly appOrigins: string[];
  readonly publicAppUrl: string;
  readonly publicApiUrl: string;
  readonly trustProxy: boolean | number;
  readonly originSharedSecret?: string;
  readonly sessionCookieName: string;
  readonly loginCookieName: string;
  readonly sessionTtlMs: number;
  readonly cookieDomain?: string;
  readonly telegramBotToken?: string;
  readonly telegramBotUsername?: string;
  readonly telegramWebhookSecret?: string;
  readonly telegramUpdatesMode: TelegramUpdatesMode;
  readonly telegramDevSimulator: boolean;
  readonly loginTtlMs: number;
  readonly adminUsernames: ReadonlySet<string>;
  readonly rateLimitEnabled: boolean;
  readonly swaggerEnabled: boolean;

  constructor(env: Env) {
    this.nodeEnv = env.NODE_ENV;
    this.isProduction = env.NODE_ENV === 'production';
    this.isTest = env.NODE_ENV === 'test';
    this.port = env.PORT;
    this.databaseUrl = env.DATABASE_URL;
    this.appOrigins = env.APP_ORIGINS;
    this.publicAppUrl = env.PUBLIC_APP_URL.replace(/\/$/, '');
    this.publicApiUrl = env.PUBLIC_API_URL.replace(/\/$/, '');
    this.trustProxy = parseTrustProxy(env.TRUST_PROXY);
    this.originSharedSecret = env.ORIGIN_SHARED_SECRET;
    this.sessionCookieName = env.SESSION_COOKIE_NAME;
    this.loginCookieName = `${env.SESSION_COOKIE_NAME}_login`;
    this.sessionTtlMs = env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;
    this.cookieDomain = env.COOKIE_DOMAIN;
    this.telegramBotToken = env.TELEGRAM_BOT_TOKEN;
    this.telegramBotUsername = env.TELEGRAM_BOT_USERNAME;
    this.telegramWebhookSecret = env.TELEGRAM_WEBHOOK_SECRET;
    this.telegramUpdatesMode = env.TELEGRAM_UPDATES_MODE;
    this.telegramDevSimulator = env.TELEGRAM_DEV_SIMULATOR;
    this.loginTtlMs = env.LOGIN_TTL_SECONDS * 1000;
    this.adminUsernames = new Set(env.ADMIN_TELEGRAM_USERNAMES.map((name) => name.toLowerCase()));
    this.rateLimitEnabled = env.RATE_LIMIT_ENABLED;
    this.swaggerEnabled = env.SWAGGER_ENABLED ? env.SWAGGER_ENABLED === 'true' : !this.isProduction;
  }

  static fromEnv(source: NodeJS.ProcessEnv): AppConfig {
    const result = envSchema.safeParse(source);
    if (!result.success) {
      const lines = result.error.issues.map(
        (issue) => `  ${issue.path.join('.') || 'env'}: ${issue.message}`,
      );
      throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
    }
    return new AppConfig(result.data);
  }

  isAdminUsername(username: string | null | undefined): boolean {
    return username ? this.adminUsernames.has(username.toLowerCase()) : false;
  }

  get cookieSecure(): boolean {
    return this.isProduction;
  }

  get telegramEnabled(): boolean {
    return this.telegramUpdatesMode !== 'disabled' && Boolean(this.telegramBotToken);
  }
}

function parseTrustProxy(value: string): boolean | number {
  if (value === 'true') return true;
  if (value === 'false' || value === '') return false;
  const hops = Number(value);
  if (Number.isInteger(hops) && hops >= 0 && hops <= 10) return hops;
  throw new Error(
    'Invalid environment configuration:\n  TRUST_PROXY: use true, false or a number of proxy hops',
  );
}
