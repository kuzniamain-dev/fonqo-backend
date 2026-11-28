import { ADMIN, CUSTOMER, loginAs, type TelegramProfile } from './helpers/auth';
import { createTestApp, type TestApp } from './helpers/app';
import { TestClient } from './helpers/client';
import { resetUserData } from './helpers/db';
import { FakeTelegramApi } from './helpers/fake-telegram';
import { TelegramApi } from '../src/telegram/telegram-api.service';
import { UsersService } from '../src/users/users.service';

const PREFIX = '/api/v1';
const ADMIN_ROUTE = `${PREFIX}/admin/users`;

describe('Admin role from ADMIN_TELEGRAM_USERNAMES', () => {
  let ctx: TestApp;

  beforeAll(async () => {
    ctx = await createTestApp({
      customize: (builder) => builder.overrideProvider(TelegramApi).useValue(new FakeTelegramApi()),
    });
  });
  afterAll(() => ctx.close());
  beforeEach(() => resetUserData(ctx.prisma));

  const roleOf = async (profile: TelegramProfile) => {
    const client = await loginAs(ctx.app, profile);
    const session = await client.get(`${PREFIX}/auth/session`).expect(200);
    return { client, role: session.body.user.role as string };
  };

  it('makes the listed username an admin and opens the admin API', async () => {
    const { client, role } = await roleOf(ADMIN);
    expect(role).toBe('admin');
    await client.get(ADMIN_ROUTE).expect(200);
  });

  it('matches the username whatever its case', async () => {
    const { role } = await roleOf({ ...ADMIN, username: 'FONQO_Admin' });
    expect(role).toBe('admin');
  });

  it.each([
    ['another username', 'someone_else'],
    ['a look-alike where the underscore differs', 'fonqoxadmin'],
    ['a longer username', 'fonqo_admin2'],
    ['no username at all', undefined],
  ])('keeps the admin Telegram id out of the panel with %s', async (_name, username) => {
    const { client, role } = await roleOf({ ...ADMIN, username });
    expect(role).toBe('user');
    await client.get(ADMIN_ROUTE).expect(403);
  });

  it('refuses a regular user', async () => {
    const { client, role } = await roleOf(CUSTOMER);
    expect(role).toBe('user');
    await client.get(ADMIN_ROUTE).expect(403);
  });

  it('takes admin away at login when the admin changes username, also from an open session', async () => {
    const { client } = await roleOf(ADMIN);
    await client.get(ADMIN_ROUTE).expect(200);

    await loginAs(ctx.app, { ...ADMIN, username: 'renamed_person' });

    await client.get(ADMIN_ROUTE).expect(403);
    const session = await client.get(`${PREFIX}/auth/session`).expect(200);
    expect(session.body.user.role).toBe('user');
  });

  it('gives admin at login to a user who takes the listed username', async () => {
    const before = await roleOf(CUSTOMER);
    expect(before.role).toBe('user');

    const after = await roleOf({ ...CUSTOMER, username: 'fonqo_admin' });
    expect(after.role).toBe('admin');
  });

  describe('when the API starts', () => {
    const sync = () => ctx.app.get(UsersService).syncAdminRoles();
    const setStored = (
      profile: TelegramProfile,
      data: { telegramUsername?: string | null; role?: 'ADMIN' | 'USER'; lastLoginAt?: Date },
    ) => ctx.prisma.user.updateMany({ where: { telegramId: BigInt(profile.telegramId) }, data });

    it('removes an admin who is no longer listed, without waiting for a login', async () => {
      const { client } = await roleOf(CUSTOMER);
      await setStored(CUSTOMER, { role: 'ADMIN' });
      await client.get(ADMIN_ROUTE).expect(200);

      await sync();

      await client.get(ADMIN_ROUTE).expect(403);
    });

    it('removes an admin without a username', async () => {
      const { client } = await roleOf({ ...CUSTOMER, username: undefined });
      await setStored(CUSTOMER, { role: 'ADMIN' });

      await sync();

      await client.get(ADMIN_ROUTE).expect(403);
    });

    it('keeps the listed admin', async () => {
      const { client } = await roleOf(ADMIN);

      await sync();

      await client.get(ADMIN_ROUTE).expect(200);
    });

    it('opens the panel for a newly listed user in the session they already have, without a new login', async () => {
      const { client } = await roleOf(CUSTOMER);
      await setStored(CUSTOMER, { telegramUsername: 'Fonqo_ADMIN', role: 'USER' });
      await client.get(ADMIN_ROUTE).expect(403);

      await sync();

      await client.get(ADMIN_ROUTE).expect(200);
      const session = await client.get(`${PREFIX}/auth/session`).expect(200);
      expect(session.body.user.role).toBe('admin');
    });

    it.each(['fonqoxadmin', 'fonqo_admin2', 'xfonqo_admin', 'fonqo%admin'])(
      'does not promote the look-alike %s',
      async (telegramUsername) => {
        const { client } = await roleOf(CUSTOMER);
        await setStored(CUSTOMER, { telegramUsername, role: 'USER' });

        await sync();

        await client.get(ADMIN_ROUTE).expect(403);
      },
    );

    it('gives admin only to the most recent login when two accounts carry the same stored username', async () => {
      const older = await roleOf(ADMIN);
      const newer = await roleOf({ ...CUSTOMER, username: 'fonqo_admin' });
      await setStored(ADMIN, { lastLoginAt: new Date('2026-01-01T00:00:00.000Z') });
      await setStored(CUSTOMER, { lastLoginAt: new Date('2026-06-01T00:00:00.000Z') });

      await sync();

      await older.client.get(ADMIN_ROUTE).expect(403);
      await newer.client.get(ADMIN_ROUTE).expect(200);
    });
  });

  it('takes the username only from Telegram, never from the login request', async () => {
    await new TestClient(ctx.app)
      .post(`${PREFIX}/auth/telegram/start`)
      .send({ telegramUsername: 'fonqo_admin' })
      .expect(422);
    await new TestClient(ctx.app).post(`${PREFIX}/auth/telegram/start`).send({ role: 'ADMIN' }).expect(422);

    const { client } = await roleOf(CUSTOMER);
    await client.get(ADMIN_ROUTE).expect(403);
    const user = await ctx.prisma.user.findUniqueOrThrow({
      where: { telegramId: BigInt(CUSTOMER.telegramId) },
    });
    expect(user).toMatchObject({ telegramUsername: CUSTOMER.username, role: 'USER' });
  });
});
