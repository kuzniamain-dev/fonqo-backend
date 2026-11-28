import type { CookieOptions } from 'express';
import type { AppConfig } from '../../config/app-config';

export const LOGIN_COOKIE_PATH = '/api/v1/auth/telegram';

export function sessionCookieOptions(config: AppConfig, maxAgeMs?: number): CookieOptions {
  return {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'lax',
    path: '/',
    domain: config.cookieDomain,
    ...(maxAgeMs === undefined ? {} : { maxAge: maxAgeMs }),
  };
}

export function loginCookieOptions(config: AppConfig, maxAgeMs?: number): CookieOptions {
  return {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'lax',
    path: LOGIN_COOKIE_PATH,
    domain: config.cookieDomain,
    ...(maxAgeMs === undefined ? {} : { maxAge: maxAgeMs }),
  };
}
