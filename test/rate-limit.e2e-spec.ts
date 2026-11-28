import { createTestApp, type TestApp } from './helpers/app';
import { TestClient } from './helpers/client';
import { resetUserData } from './helpers/db';

const PREFIX = '/api/v1';

describe('Rate limiting', () => {
  let ctx: TestApp;

  beforeAll(async () => {
    ctx = await createTestApp({ env: { RATE_LIMIT_ENABLED: 'true' } });
  });
  afterAll(() => ctx.close());
  beforeEach(() => resetUserData(ctx.prisma));

  it('limits login starts per client and answers in Ukrainian with a stable error code', async () => {
    const client = new TestClient(ctx.app);
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await client.post(`${PREFIX}/auth/telegram/start`).expect(200);
    }
    const blocked = await client.post(`${PREFIX}/auth/telegram/start`).expect(429);
    expect(blocked.body).toMatchObject({ statusCode: 429, code: 'rate_limited' });
    expect(blocked.body.message).toMatch(/Забагато/);
    expect(await ctx.prisma.telegramLogin.count()).toBe(10);
  });
});
