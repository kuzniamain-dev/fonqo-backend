import { ADMIN, CUSTOMER, OTHER_CUSTOMER, loginAs, startTokenFrom } from './helpers/auth';
import { createTestApp, type TestApp } from './helpers/app';
import { APP_ORIGIN, TestClient } from './helpers/client';
import { resetUserData } from './helpers/db';

const PREFIX = '/api/v1';
const CHROME_ON_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0 Safari/537.36';

describe('Telegram login (simulator)', () => {
  let ctx: TestApp;

  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(() => ctx.close());
  beforeEach(() => resetUserData(ctx.prisma));

  const userOf = (telegramId: string) =>
    ctx.prisma.user.findUniqueOrThrow({ where: { telegramId: BigInt(telegramId) } });

  it('lists the Telegram bot as the sign-in method', async () => {
    const response = await new TestClient(ctx.app).get(`${PREFIX}/auth/methods`).expect(200);
    expect(response.body).toEqual({ telegramBot: true, botUsername: 'fonqo_test_bot' });
  });

  it('starts a login with an HttpOnly cookie scoped to the auth path and a bot deep link', async () => {
    const client = new TestClient(ctx.app);
    const response = await client.post(`${PREFIX}/auth/telegram/start`).expect(200);

    expect(response.body.deepLink).toMatch(/^https:\/\/t\.me\/fonqo_test_bot\?start=[A-Za-z0-9_-]{32}$/);
    expect(response.body.appLink).toMatch(/^tg:\/\/resolve\?domain=fonqo_test_bot&start=/);
    expect(response.body.pollIntervalMs).toBeGreaterThan(0);
    expect(response.headers['cache-control']).toBe('no-store');

    const cookie = (response.headers['set-cookie'] as unknown as string[]).find((value) =>
      value.startsWith('fonqo_session_login='),
    );
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Path=/api/v1/auth/telegram');
    expect(cookie).toContain('SameSite=Lax');
  });

  it('stores only hashes of the start token and claim secret', async () => {
    const client = new TestClient(ctx.app);
    const response = await client.post(`${PREFIX}/auth/telegram/start`).expect(200);
    const token = startTokenFrom(response.body.deepLink);
    const rows = await ctx.prisma.telegramLogin.findMany();
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows[0])).not.toContain(token);
    expect(rows[0].startTokenHash).toHaveLength(64);
  });

  it('remembers the browser, the system and the site language of a login, never the raw user agent', async () => {
    const client = new TestClient(ctx.app);
    await client
      .post(`${PREFIX}/auth/telegram/start`)
      .set('User-Agent', CHROME_ON_MAC)
      .send({ locale: 'de' })
      .expect(200);

    const login = await ctx.prisma.telegramLogin.findFirstOrThrow();
    expect(login).toMatchObject({ deviceBrowser: 'Chrome', deviceSystem: 'macOS', locale: 'de' });
    expect(JSON.stringify(login)).not.toContain('AppleWebKit');
  });

  it('leaves the device empty when the user agent says nothing useful', async () => {
    await new TestClient(ctx.app)
      .post(`${PREFIX}/auth/telegram/start`)
      .set('User-Agent', 'curl/8.0')
      .expect(200);
    expect(await ctx.prisma.telegramLogin.findFirstOrThrow()).toMatchObject({
      deviceBrowser: null,
      deviceSystem: null,
      locale: null,
    });
  });

  it.each<[unknown, string | null]>([
    ['uk', 'uk'],
    ['de-AT', 'de'],
    ['NB', 'no'],
    ['pt', null],
    ['', null],
    [42, null],
  ])('maps the site language %p to %p', async (locale, expected) => {
    await new TestClient(ctx.app).post(`${PREFIX}/auth/telegram/start`).send({ locale }).expect(200);
    expect((await ctx.prisma.telegramLogin.findFirstOrThrow()).locale).toBe(expected);
  });

  it('saves the site language on the account and keeps it when a later login does not send one', async () => {
    await loginAs(ctx.app, CUSTOMER, { locale: 'de' });
    expect((await userOf(CUSTOMER.telegramId)).locale).toBe('de');

    await loginAs(ctx.app, CUSTOMER, { locale: 'uk' });
    expect((await userOf(CUSTOMER.telegramId)).locale).toBe('uk');

    await loginAs(ctx.app, CUSTOMER);
    expect((await userOf(CUSTOMER.telegramId)).locale).toBe('uk');
  });

  it('reports pending until the bot side confirms, then signs the browser in', async () => {
    const client = new TestClient(ctx.app);
    const started = await client.post(`${PREFIX}/auth/telegram/start`).expect(200);

    const pending = await client.post(`${PREFIX}/auth/telegram/claim`).expect(200);
    expect(pending.body.status).toBe('pending');

    await client
      .post(`${PREFIX}/dev/telegram/confirm`)
      .send({ startToken: startTokenFrom(started.body.deepLink), ...CUSTOMER })
      .expect(200);

    const claimed = await client.post(`${PREFIX}/auth/telegram/claim`).expect(200);
    expect(claimed.body.status).toBe('confirmed');
    expect(claimed.body.user).toEqual({
      id: expect.any(String),
      name: 'Олексій Мороз',
      telegramUsername: 'oleksii_m',
      avatarVersion: null,
      role: 'user',
      createdAt: expect.any(String),
      partner: null,
    });
    expect(JSON.stringify(claimed.body)).not.toContain(CUSTOMER.telegramId);

    const sessionCookie = (claimed.headers['set-cookie'] as unknown as string[]).find((value) =>
      value.startsWith('fonqo_session='),
    );
    expect(sessionCookie).toContain('HttpOnly');
    expect(sessionCookie).toContain('SameSite=Lax');

    const session = await client.get(`${PREFIX}/auth/session`).expect(200);
    expect(session.body.user).toEqual(claimed.body.user);
  });

  it('allows a login to be claimed only once', async () => {
    const client = await loginAs(ctx.app, CUSTOMER);
    const again = await client.post(`${PREFIX}/auth/telegram/claim`).expect(401);
    expect(again.body.code).toBe('login_not_found');
  });

  it('rejects claims without the browser-bound secret', async () => {
    const attacker = new TestClient(ctx.app);
    const victim = new TestClient(ctx.app);
    const started = await victim.post(`${PREFIX}/auth/telegram/start`).expect(200);
    await victim
      .post(`${PREFIX}/dev/telegram/confirm`)
      .send({ startToken: startTokenFrom(started.body.deepLink), ...CUSTOMER })
      .expect(200);

    await attacker.post(`${PREFIX}/auth/telegram/claim`).expect(401);
    await attacker
      .post(`${PREFIX}/auth/telegram/claim`)
      .set('Cookie', `fonqo_session_login=${started.body.loginId}.${'A'.repeat(43)}`)
      .expect(401);
    await attacker
      .post(`${PREFIX}/auth/telegram/claim`)
      .set('Cookie', 'fonqo_session_login=garbage')
      .expect(401);
  });

  it('makes a deep link single-use once an account has confirmed it', async () => {
    const client = new TestClient(ctx.app);
    const started = await client.post(`${PREFIX}/auth/telegram/start`).expect(200);
    const startToken = startTokenFrom(started.body.deepLink);

    const first = await client
      .post(`${PREFIX}/dev/telegram/confirm`)
      .send({ startToken, ...CUSTOMER })
      .expect(200);
    expect(first.body.status).toBe('confirmed');

    const second = await client
      .post(`${PREFIX}/dev/telegram/confirm`)
      .send({ startToken, ...OTHER_CUSTOMER })
      .expect(200);
    expect(second.body.status).toBe('invalid');

    const claimed = await client.post(`${PREFIX}/auth/telegram/claim`).expect(200);
    expect(claimed.body.user.name).toBe('Олексій Мороз');
  });

  it('expires pending logins', async () => {
    const client = new TestClient(ctx.app);
    await client.post(`${PREFIX}/auth/telegram/start`).expect(200);
    await ctx.prisma.telegramLogin.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });

    const claimed = await client.post(`${PREFIX}/auth/telegram/claim`).expect(200);
    expect(claimed.body.status).toBe('expired');
  });

  it('refuses to confirm an expired login from the bot side', async () => {
    const client = new TestClient(ctx.app);
    const started = await client.post(`${PREFIX}/auth/telegram/start`).expect(200);
    await ctx.prisma.telegramLogin.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });

    const result = await client
      .post(`${PREFIX}/dev/telegram/confirm`)
      .send({ startToken: startTokenFrom(started.body.deepLink), ...CUSTOMER })
      .expect(200);
    expect(result.body.status).toBe('invalid');
  });

  it('creates regular users and promotes configured admins', async () => {
    const customer = await loginAs(ctx.app, CUSTOMER);
    const user = await userOf(CUSTOMER.telegramId);
    expect(user.role).toBe('USER');
    expect(user.lastLoginAt).not.toBeNull();

    const admin = await loginAs(ctx.app, ADMIN);
    const session = await admin.get(`${PREFIX}/auth/session`).expect(200);
    expect(session.body.user.role).toBe('admin');
    expect((await customer.get(`${PREFIX}/auth/session`).expect(200)).body.user.role).toBe('user');
  });

  it('keeps the same user and display name on a repeat login', async () => {
    await loginAs(ctx.app, CUSTOMER);
    await ctx.prisma.user.updateMany({ data: { name: 'Власне імʼя' } });
    await loginAs(ctx.app, { ...CUSTOMER, firstName: 'Олекса' });

    expect(await ctx.prisma.user.count()).toBe(1);
    const user = await ctx.prisma.user.findFirstOrThrow();
    expect(user.name).toBe('Власне імʼя');
    expect(user.firstName).toBe('Олекса');
  });

  it('logs out and invalidates the session server-side', async () => {
    const client = await loginAs(ctx.app, CUSTOMER);

    const before = await ctx.prisma.session.findFirstOrThrow();
    await client.post(`${PREFIX}/auth/logout`).expect(204);

    const session = await client.get(`${PREFIX}/auth/session`).expect(200);
    expect(session.body.user).toBeNull();
    const after = await ctx.prisma.session.findUniqueOrThrow({ where: { id: before.id } });
    expect(after.revokedAt).not.toBeNull();
  });

  it('rejects a replayed session cookie after logout', async () => {
    const client = new TestClient(ctx.app);
    const started = await client.post(`${PREFIX}/auth/telegram/start`).expect(200);
    await client
      .post(`${PREFIX}/dev/telegram/confirm`)
      .send({ startToken: startTokenFrom(started.body.deepLink), ...CUSTOMER })
      .expect(200);
    const claimed = await client.post(`${PREFIX}/auth/telegram/claim`).expect(200);
    const raw = (claimed.headers['set-cookie'] as unknown as string[])
      .find((value) => value.startsWith('fonqo_session='))!
      .split(';')[0];

    await client.post(`${PREFIX}/auth/logout`).expect(204);

    const replay = new TestClient(ctx.app);
    const session = await replay.get(`${PREFIX}/auth/session`).set('Cookie', raw).expect(200);
    expect(session.body.user).toBeNull();
    await replay.get(`${PREFIX}/account/avatar`).set('Cookie', raw).expect(401);
  });

  it.each(['/account/avatar', '/partner', '/admin/users'])('requires authentication for %s', async (path) => {
    const response = await new TestClient(ctx.app).get(`${PREFIX}${path}`).expect(401);
    expect(response.body).toMatchObject({ statusCode: 401, code: 'unauthorized' });
    expect(response.body.message).toMatch(/Увійдіть/);
  });

  it('blocks state-changing requests that carry cookies from a foreign origin', async () => {
    const client = await loginAs(ctx.app, CUSTOMER);
    const response = await client
      .post(`${PREFIX}/auth/logout`)
      .set('Origin', 'https://evil.example')
      .expect(403);
    expect(response.body.code).toBe('origin_not_allowed');

    await client.post(`${PREFIX}/auth/logout`).set('Origin', APP_ORIGIN).expect(204);
  });

  it('exposes a health check without authentication', async () => {
    const client = new TestClient(ctx.app);
    const response = await client.get(`${PREFIX}/health`).expect(200);
    expect(response.body).toEqual({ status: 'ok' });
  });

  it('hides the webhook when the bot runs without webhook mode', async () => {
    const client = new TestClient(ctx.app);
    await client.post(`${PREFIX}/telegram/webhook`).send({ update_id: 1 }).expect(404);
  });
});

describe('Telegram login without a bot', () => {
  let ctx: TestApp;

  beforeAll(async () => {
    ctx = await createTestApp({ env: { TELEGRAM_DEV_SIMULATOR: 'false', TELEGRAM_BOT_USERNAME: '' } });
  });
  afterAll(() => ctx.close());

  it('offers no sign-in method and refuses to start a login, explaining why in Ukrainian', async () => {
    const client = new TestClient(ctx.app);
    expect((await client.get(`${PREFIX}/auth/methods`).expect(200)).body).toEqual({
      telegramBot: false,
      botUsername: null,
    });

    const response = await client.post(`${PREFIX}/auth/telegram/start`).expect(503);
    expect(response.body.code).toBe('telegram_unavailable');
    expect(response.body.message).toMatch(/Вхід через Telegram/);
  });
});
