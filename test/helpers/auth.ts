import type { NestExpressApplication } from '@nestjs/platform-express';
import { TestClient } from './client';

export interface TelegramProfile {
  telegramId: string;
  firstName: string;
  lastName?: string;
  username?: string;
}

export interface LoginStart {
  referralCode?: unknown;
  locale?: unknown;
}

export const CUSTOMER: TelegramProfile = {
  telegramId: '100000001',
  firstName: 'Олексій',
  lastName: 'Мороз',
  username: 'oleksii_m',
};
export const OTHER_CUSTOMER: TelegramProfile = {
  telegramId: '100000002',
  firstName: 'Софія',
  lastName: 'Ковальчук',
};
export const ADMIN: TelegramProfile = {
  telegramId: '900000001',
  firstName: 'Марко',
  lastName: 'Бондар',
  username: 'fonqo_admin',
};

export function startTokenFrom(deepLink: string | null): string {
  const token = deepLink ? new URL(deepLink).searchParams.get('start') : null;
  if (!token) throw new Error('Login response did not include a start token');
  return token;
}

export async function loginAs(
  app: NestExpressApplication,
  profile: TelegramProfile,
  start: LoginStart = {},
): Promise<TestClient> {
  const client = new TestClient(app);
  const started = await client.post('/api/v1/auth/telegram/start').send(start).expect(200);
  await client
    .post('/api/v1/dev/telegram/confirm')
    .send({ startToken: startTokenFrom(started.body.deepLink), ...profile })
    .expect(200);
  const claimed = await client.post('/api/v1/auth/telegram/claim').expect(200);
  if (claimed.body.status !== 'confirmed') throw new Error(`Login failed: ${claimed.body.status}`);
  return client;
}
