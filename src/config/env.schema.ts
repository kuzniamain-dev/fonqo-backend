import { z } from 'zod';

const emptyToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const flag = z
  .enum(['true', 'false'])
  .optional()
  .transform((value) => value === 'true');

const csv = z
  .string()
  .optional()
  .transform((value) =>
    (value ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );

const optionalString = z.preprocess(emptyToUndefined, z.string().optional());

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    DATABASE_URL: z.string().min(1),
    APP_ORIGINS: csv,
    PUBLIC_APP_URL: z.url(),
    PUBLIC_API_URL: z.url(),
    TRUST_PROXY: z.string().optional().default('false'),
    ORIGIN_SHARED_SECRET: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .regex(/^[A-Za-z0-9_-]{32,256}$/)
        .optional(),
    ),
    SESSION_COOKIE_NAME: z
      .string()
      .regex(/^[A-Za-z0-9_]{3,40}$/)
      .default('fonqo_session'),
    SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    COOKIE_DOMAIN: optionalString,
    TELEGRAM_BOT_TOKEN: optionalString,
    TELEGRAM_BOT_USERNAME: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .regex(/^[A-Za-z0-9_]{5,32}$/)
        .optional(),
    ),
    TELEGRAM_WEBHOOK_SECRET: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .regex(/^[A-Za-z0-9_-]{16,256}$/)
        .optional(),
    ),
    TELEGRAM_UPDATES_MODE: z.enum(['webhook', 'polling', 'disabled']).default('disabled'),
    TELEGRAM_DEV_SIMULATOR: flag,
    ALLOW_TELEGRAM_DISABLED: flag,
    LOGIN_TTL_SECONDS: z.coerce.number().int().min(60).max(900).default(300),
    ADMIN_TELEGRAM_USERNAMES: csv
      .transform((names) => names.map((name) => name.replace(/^@/, '')))
      .refine(
        (names) => names.every((name) => /^[A-Za-z0-9_]{3,32}$/.test(name)),
        'ADMIN_TELEGRAM_USERNAMES must be Telegram usernames',
      ),
    RATE_LIMIT_ENABLED: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) => value !== 'false'),
    SWAGGER_ENABLED: z.enum(['true', 'false']).optional(),
  })
  .superRefine((env, ctx) => {
    const problem = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });

    if (env.APP_ORIGINS.length === 0) problem('APP_ORIGINS', 'At least one allowed origin is required');
    for (const origin of env.APP_ORIGINS) {
      try {
        const parsed = new URL(origin);
        if (parsed.origin !== origin)
          problem('APP_ORIGINS', `Use bare origins without a path or trailing slash: ${origin}`);
      } catch {
        problem('APP_ORIGINS', `Invalid origin: ${origin}`);
      }
    }

    if (env.TELEGRAM_UPDATES_MODE !== 'disabled') {
      if (!env.TELEGRAM_BOT_TOKEN)
        problem('TELEGRAM_BOT_TOKEN', 'Required when TELEGRAM_UPDATES_MODE is not disabled');
      if (!env.TELEGRAM_BOT_USERNAME)
        problem('TELEGRAM_BOT_USERNAME', 'Required when TELEGRAM_UPDATES_MODE is not disabled');
    }
    if (env.TELEGRAM_UPDATES_MODE === 'webhook' && !env.TELEGRAM_WEBHOOK_SECRET) {
      problem('TELEGRAM_WEBHOOK_SECRET', 'Required in webhook mode');
    }

    if (env.NODE_ENV === 'production') {
      if (env.ADMIN_TELEGRAM_USERNAMES.length === 0)
        problem('ADMIN_TELEGRAM_USERNAMES', 'At least one admin is required in production');
      if (env.TELEGRAM_UPDATES_MODE === 'disabled' && !env.ALLOW_TELEGRAM_DISABLED)
        problem('TELEGRAM_UPDATES_MODE', 'Telegram login must be enabled in production');
      if (env.TELEGRAM_UPDATES_MODE === 'polling')
        problem('TELEGRAM_UPDATES_MODE', 'Use webhook mode in production');
      if (env.TELEGRAM_DEV_SIMULATOR) problem('TELEGRAM_DEV_SIMULATOR', 'Must be off in production');
      if (!env.RATE_LIMIT_ENABLED) problem('RATE_LIMIT_ENABLED', 'Rate limiting must stay on in production');
      if (!env.ORIGIN_SHARED_SECRET)
        problem('ORIGIN_SHARED_SECRET', 'Required in production: the API only accepts requests from the site proxy');
      if (!env.PUBLIC_API_URL.startsWith('https://'))
        problem('PUBLIC_API_URL', 'Must use https in production');
      if (!env.PUBLIC_APP_URL.startsWith('https://'))
        problem('PUBLIC_APP_URL', 'Must use https in production');
      for (const origin of env.APP_ORIGINS) {
        if (!origin.startsWith('https://')) problem('APP_ORIGINS', `Must use https in production: ${origin}`);
      }
    }
  });

export type Env = z.infer<typeof envSchema>;
