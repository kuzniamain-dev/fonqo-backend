import {
  ADMIN,
  CUSTOMER,
  OTHER_CUSTOMER,
  loginAs,
  startTokenFrom,
  type TelegramProfile,
} from './helpers/auth';
import { createTestApp, type TestApp } from './helpers/app';
import { TestClient } from './helpers/client';
import { resetUserData } from './helpers/db';
import { FakeTelegramApi } from './helpers/fake-telegram';
import { TelegramApi } from '../src/telegram/telegram-api.service';

const PREFIX = '/api/v1';
const UNKNOWN_UUID = '0199aaaa-bbbb-7ccc-8ddd-eeeeffff0000';
const DAY_MS = 24 * 60 * 60 * 1000;
const NEWCOMER: TelegramProfile = {
  telegramId: '200000001',
  firstName: 'Ірина',
  lastName: 'Бондар',
  username: 'iryna_b',
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = (label: string) => Buffer.concat([Buffer.from(PNG_SIGNATURE), Buffer.from(label)]);

type Item = { id: string; name: string } & Record<string, unknown>;

describe('Admin API', () => {
  let ctx: TestApp;
  const telegram = new FakeTelegramApi();
  let admin: TestClient;
  let customer: TestClient;
  let customerId: string;
  let tokenCounter = 0;

  beforeAll(async () => {
    ctx = await createTestApp({
      customize: (builder) => builder.overrideProvider(TelegramApi).useValue(telegram),
    });
  });
  afterAll(() => ctx.close());
  beforeEach(async () => {
    await resetUserData(ctx.prisma);
    telegram.profilePhoto = null;
    telegram.files.clear();
    admin = await loginAs(ctx.app, ADMIN);
    customer = await loginAs(ctx.app, CUSTOMER, { locale: 'uk' });
    customerId = await idOf(CUSTOMER.telegramId);
  });

  const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);
  const idOf = async (telegramId: string) =>
    (await ctx.prisma.user.findUniqueOrThrow({ where: { telegramId: BigInt(telegramId) } })).id;
  const page = async (query: Record<string, string | number> = {}) =>
    (await admin.get(`${PREFIX}/admin/users`).query(query).expect(200)).body;
  const items = async (query: Record<string, string | number> = {}) => (await page(query)).items as Item[];
  const names = async (query: Record<string, string | number> = {}) =>
    (await items(query)).map((item) => item.name);
  const addUser = (
    telegramId: number,
    name: string,
    data: {
      createdAt?: Date;
      lastLoginAt?: Date | null;
      referredById?: string | null;
      telegramUsername?: string;
    } = {},
  ) =>
    ctx.prisma.user.create({
      data: { telegramId: BigInt(telegramId), firstName: name.split(' ')[0], name, ...data },
    });
  const addSession = (userId: string, lastUsedAt: Date, expiresAt = new Date(Date.now() + DAY_MS)) =>
    ctx.prisma.session.create({
      data: { userId, tokenHash: String(++tokenCounter).padStart(64, '0'), lastUsedAt, expiresAt },
    });
  const offerPhoto = (uniqueId: string, bytes: Buffer) => {
    telegram.profilePhoto = { fileId: `file-${uniqueId}`, uniqueId };
    telegram.files.set(`file-${uniqueId}`, bytes);
  };

  describe('authorization', () => {
    const routes: Array<['get' | 'put' | 'delete', string]> = [
      ['get', '/admin/users'],
      ['get', '/admin/users/stats'],
      ['get', `/admin/users/${UNKNOWN_UUID}/avatar`],
      ['get', '/admin/partners'],
      ['put', `/admin/partners/${UNKNOWN_UUID}`],
      ['delete', `/admin/partners/${UNKNOWN_UUID}`],
      ['get', '/admin/broadcasts'],
    ];

    it.each(routes)('rejects guests on %s %s with 401', async (method, path) => {
      const response = await new TestClient(ctx.app)[method](`${PREFIX}${path}`).send({});
      expect(response.status).toBe(401);
      expect(response.body.code).toBe('unauthorized');
    });

    it.each(routes)('rejects customers on %s %s with 403', async (method, path) => {
      const response = await customer[method](`${PREFIX}${path}`).send({});
      expect(response.status).toBe(403);
      expect(response.body.code).toBe('forbidden');
    });

    it('does not let a user promote themselves through any body field', async () => {
      await new TestClient(ctx.app).post(`${PREFIX}/auth/telegram/start`).send({ role: 'ADMIN' }).expect(422);

      const client = new TestClient(ctx.app);
      const started = await client.post(`${PREFIX}/auth/telegram/start`).expect(200);
      await client
        .post(`${PREFIX}/dev/telegram/confirm`)
        .send({ startToken: startTokenFrom(started.body.deepLink), ...CUSTOMER, role: 'ADMIN' })
        .expect(422);

      expect((await ctx.prisma.user.findUniqueOrThrow({ where: { id: customerId } })).role).toBe('USER');
    });
  });

  describe('users', () => {
    it('returns the profile, activity and partner details of each user, with Telegram ids only as strings', async () => {
      const body = await page();
      expect(body).toMatchObject({
        total: 2,
        page: 1,
        pageCount: 1,
        counts: { all: 2, active: 2, inactive: 0, referred: 0 },
        activeDays: 30,
        referrer: null,
      });

      const entry = (body.items as Item[]).find((item) => item.id === customerId);
      expect(entry).toEqual({
        id: customerId,
        name: 'Олексій Мороз',
        telegramUsername: 'oleksii_m',
        telegramId: CUSTOMER.telegramId,
        languageCode: null,
        locale: 'uk',
        role: 'user',
        avatarVersion: null,
        createdAt: expect.any(String),
        lastLoginAt: expect.any(String),
        lastSeenAt: expect.any(String),
        activeSessions: 1,
        partner: null,
        referredBy: null,
      });
      expect((body.items as Item[]).find((item) => item.role === 'admin')).toMatchObject({
        telegramId: ADMIN.telegramId,
      });
    });

    it('counts only sessions that still work and shows when the user was last seen', async () => {
      const second = await loginAs(ctx.app, CUSTOMER);
      await loginAs(ctx.app, CUSTOMER);
      await second.post(`${PREFIX}/auth/logout`).expect(204);
      const expired = await ctx.prisma.session.findFirstOrThrow({
        where: { userId: customerId, revokedAt: null },
      });
      await ctx.prisma.session.update({ where: { id: expired.id }, data: { expiresAt: daysAgo(1) } });

      const lastLoginAt = daysAgo(10);
      const lastUsedAt = daysAgo(2);
      await ctx.prisma.user.update({ where: { id: customerId }, data: { lastLoginAt } });
      await ctx.prisma.session.updateMany({
        where: { userId: customerId },
        data: { lastUsedAt: daysAgo(20) },
      });
      await addSession(customerId, lastUsedAt);

      const entry = (await items()).find((item) => item.id === customerId);
      expect(entry).toMatchObject({
        activeSessions: 2,
        lastLoginAt: lastLoginAt.toISOString(),
        lastSeenAt: lastUsedAt.toISOString(),
      });
    });

    describe('segments', () => {
      beforeEach(async () => {
        await addUser(300000001, 'Ганна Литвин', { lastLoginAt: daysAgo(29) });
        await addUser(300000002, 'Петро Гуменюк', { lastLoginAt: daysAgo(31) });
        const ivan = await addUser(300000003, 'Іван Кравець', { lastLoginAt: daysAgo(60) });
        await addSession(ivan.id, daysAgo(5));
        await addUser(300000004, 'Марта Новак');
        await addUser(300000005, 'Дарина Шевчук', { referredById: customerId });
      });

      it('splits users into active, inactive and referred, counting every segment', async () => {
        expect((await page()).counts).toEqual({ all: 7, active: 4, inactive: 3, referred: 1 });
        expect((await names({ status: 'active' })).sort()).toEqual(
          ['Ганна Литвин', 'Іван Кравець', 'Марко Бондар', 'Олексій Мороз'].sort(),
        );
        expect((await names({ status: 'inactive' })).sort()).toEqual(
          ['Дарина Шевчук', 'Марта Новак', 'Петро Гуменюк'].sort(),
        );
        expect(await names({ status: 'referred' })).toEqual(['Дарина Шевчук']);
        expect((await page({ status: 'all' })).total).toBe(7);
      });

      it('reports the segment total and the counts for the current search', async () => {
        const inactive = await page({ status: 'inactive' });
        expect(inactive).toMatchObject({ total: 3, counts: { all: 7, active: 4, inactive: 3, referred: 1 } });

        const searched = await page({ query: 'Петро', status: 'active' });
        expect(searched).toMatchObject({
          total: 0,
          items: [],
          counts: { all: 1, active: 0, inactive: 1, referred: 0 },
        });
      });

      it('rejects segments the shop does not have', async () => {
        for (const status of ['paid', 'granted', 'unpaid', 'banana']) {
          await admin.get(`${PREFIX}/admin/users`).query({ status }).expect(422);
        }
      });
    });

    it('reports totals, new and active users for the week and the month, partners and referrals', async () => {
      await addUser(300000001, 'Ганна Литвин', { createdAt: daysAgo(10), lastLoginAt: daysAgo(20) });
      const ivan = await addUser(300000002, 'Іван Кравець', {
        createdAt: daysAgo(40),
        lastLoginAt: daysAgo(40),
      });
      await addSession(ivan.id, daysAgo(3));
      await addUser(300000003, 'Дарина Шевчук', { createdAt: daysAgo(40), referredById: customerId });
      await admin.put(`${PREFIX}/admin/partners/${customerId}`).send({}).expect(200);
      const adminId = await idOf(ADMIN.telegramId);
      await admin.put(`${PREFIX}/admin/partners/${adminId}`).send({}).expect(200);
      await admin.delete(`${PREFIX}/admin/partners/${adminId}`).expect(204);

      const response = await admin.get(`${PREFIX}/admin/users/stats`).expect(200);
      expect(response.body).toEqual({
        total: 5,
        newThisWeek: 2,
        newThisMonth: 3,
        activeThisWeek: 3,
        activeThisMonth: 4,
        partners: 1,
        referred: 1,
      });
    });

    it('searches by name, username (case-insensitive, with or without @), exact Telegram id and user id', async () => {
      expect((await items({ query: 'Мороз' })).map((item) => item.id)).toEqual([customerId]);
      expect((await items({ query: '  Мороз ' })).map((item) => item.id)).toEqual([customerId]);
      expect(await items({ query: 'OLEKSII' })).toHaveLength(1);
      expect(await items({ query: '@oleksii_m' })).toHaveLength(1);
      expect(await items({ query: '@OLEKSII_M' })).toHaveLength(1);
      expect((await items({ query: CUSTOMER.telegramId })).map((item) => item.id)).toEqual([customerId]);
      expect(await items({ query: CUSTOMER.telegramId.slice(0, -1) })).toEqual([]);
      expect((await items({ query: customerId.toUpperCase() })).map((item) => item.id)).toEqual([customerId]);
      expect(await items({ query: customerId.slice(0, 13) })).toEqual([]);
      expect(await items({ query: 'zzzz-nobody' })).toEqual([]);
      await admin
        .get(`${PREFIX}/admin/users`)
        .query({ query: 'я'.repeat(101) })
        .expect(422);
    });

    it('treats LIKE wildcards in the search as plain characters', async () => {
      await ctx.prisma.user.createMany({
        data: [
          { telegramId: 200000001n, firstName: 'A', name: 'Test%User' },
          { telegramId: 200000002n, firstName: 'B', name: 'TestXUser' },
          { telegramId: 200000003n, firstName: 'C', name: 'Under_score' },
          { telegramId: 200000004n, firstName: 'D', name: 'UnderXscore' },
          { telegramId: 200000005n, firstName: 'E', name: 'Back\\slash' },
        ],
      });
      const sorted = async (query: string) => (await names({ query })).sort();

      expect(await sorted('Test%')).toEqual(['Test%User']);
      expect(await sorted('%')).toEqual(['Test%User']);
      expect(await sorted('er_s')).toEqual(['Under_score']);
      expect(await sorted('_')).toContain('Under_score');
      expect(await sorted('_')).not.toContain('UnderXscore');
      expect(await sorted('k\\s')).toEqual(['Back\\slash']);
    });

    it('sorts by registration, last login and name', async () => {
      await ctx.prisma.user.createMany({
        data: [
          {
            telegramId: 500000001n,
            firstName: 'Є',
            name: 'Євген Іваненко',
            createdAt: new Date('2026-01-03T10:00:00Z'),
          },
          {
            telegramId: 500000002n,
            firstName: 'І',
            name: 'Ірина Бондар',
            createdAt: new Date('2026-01-01T10:00:00Z'),
          },
          {
            telegramId: 500000003n,
            firstName: 'А',
            name: 'Андрій Ткач',
            createdAt: new Date('2026-01-02T10:00:00Z'),
            lastLoginAt: new Date('2030-01-01T10:00:00Z'),
          },
        ],
      });

      expect(await names({ sort: 'name', limit: 3 })).toEqual([
        'Андрій Ткач',
        'Євген Іваненко',
        'Ірина Бондар',
      ]);
      expect(await names({ sort: 'name', limit: 3, page: 2 })).toEqual(['Марко Бондар', 'Олексій Мороз']);
      expect((await names({ sort: 'oldest' })).slice(0, 3)).toEqual([
        'Ірина Бондар',
        'Андрій Ткач',
        'Євген Іваненко',
      ]);
      expect((await names({ sort: 'newest' })).slice(-3)).toEqual([
        'Євген Іваненко',
        'Андрій Ткач',
        'Ірина Бондар',
      ]);
      expect(await names()).toEqual(await names({ sort: 'newest' }));
      expect((await names({ sort: 'last_login' }))[0]).toBe('Андрій Ткач');
      expect((await names({ sort: 'last_login' })).slice(-2)).toEqual(['Євген Іваненко', 'Ірина Бондар']);
      await admin.get(`${PREFIX}/admin/users`).query({ sort: 'progress' }).expect(422);
    });

    it('paginates by page number, clamps pages past the end and validates the query', async () => {
      await ctx.prisma.user.createMany({
        data: Array.from({ length: 4 }, (_, index) => ({
          telegramId: BigInt(300000000 + index),
          firstName: `U${index}`,
          name: `Покупець ${index}`,
        })),
      });
      const first = await admin.get(`${PREFIX}/admin/users?limit=4`).expect(200);
      expect(first.body).toMatchObject({ total: 6, page: 1, pageCount: 2 });
      expect(first.body.items).toHaveLength(4);
      const second = await admin.get(`${PREFIX}/admin/users?limit=4&page=2`).expect(200);
      expect(second.body.items).toHaveLength(2);
      const ids = new Set([...first.body.items, ...second.body.items].map((item: { id: string }) => item.id));
      expect(ids.size).toBe(6);
      const past = await admin.get(`${PREFIX}/admin/users?limit=4&page=9`).expect(200);
      expect(past.body.page).toBe(2);
      expect(past.body.items).toHaveLength(2);

      await admin.get(`${PREFIX}/admin/users?limit=abc`).expect(422);
      await admin.get(`${PREFIX}/admin/users?limit=51`).expect(422);
      await admin.get(`${PREFIX}/admin/users?page=0`).expect(422);
      await admin.get(`${PREFIX}/admin/users?sort=banana`).expect(422);
      await admin.get(`${PREFIX}/admin/users?extra=1`).expect(422);
    });

    it('filters by the partner who invited the user, together with search and segments', async () => {
      const code = (
        await admin.put(`${PREFIX}/admin/partners/${customerId}`).send({ code: 'oleksii' }).expect(200)
      ).body.code;
      await loginAs(ctx.app, NEWCOMER, { referralCode: code });
      await addUser(300000001, 'Дарина Шевчук', { referredById: customerId, lastLoginAt: daysAgo(90) });
      await addUser(300000002, 'Марта Новак');

      const filtered = await page({ referrerId: customerId });
      expect(filtered).toMatchObject({
        total: 2,
        counts: { all: 2, active: 1, inactive: 1, referred: 2 },
        referrer: { id: customerId, name: 'Олексій Мороз', telegramUsername: 'oleksii_m', code: 'oleksii' },
      });
      expect((filtered.items as Item[]).map((item) => item.name).sort()).toEqual(
        ['Дарина Шевчук', 'Ірина Бондар'].sort(),
      );
      expect((filtered.items as Item[]).find((item) => item.name === 'Ірина Бондар')?.referredBy).toEqual({
        id: customerId,
        name: 'Олексій Мороз',
        telegramUsername: 'oleksii_m',
        code: 'oleksii',
      });

      expect(await names({ referrerId: customerId, status: 'inactive' })).toEqual(['Дарина Шевчук']);
      expect(await names({ referrerId: customerId, query: 'Ірина' })).toEqual(['Ірина Бондар']);
      expect(await names({ referrerId: customerId, query: 'Марта' })).toEqual([]);
      expect((await page({ referrerId: customerId.toUpperCase() })).total).toBe(2);

      const unknown = await page({ referrerId: UNKNOWN_UUID });
      expect(unknown).toMatchObject({ total: 0, items: [], referrer: null });
      await admin.get(`${PREFIX}/admin/users`).query({ referrerId: 'not-a-uuid' }).expect(422);
    });
  });

  describe('user avatar', () => {
    const avatarPath = (id: string) => `${PREFIX}/admin/users/${id}/avatar`;

    it('serves the stored Telegram photo to admins with private caching and an ETag that matches the listed version', async () => {
      const photo = png('admin-view');
      offerPhoto('u1', photo);
      await loginAs(ctx.app, OTHER_CUSTOMER);
      const otherId = await idOf(OTHER_CUSTOMER.telegramId);
      const version = (await items()).find((item) => item.id === otherId)?.avatarVersion;
      expect(typeof version).toBe('number');

      const response = await admin.get(avatarPath(otherId)).expect(200);
      expect(response.headers['content-type']).toBe('image/png');
      expect(response.headers['cache-control']).toBe('private, max-age=86400');
      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers.etag).toBe(`W/"${version}"`);
      expect(Buffer.from(response.body).equals(photo)).toBe(true);

      await admin.get(avatarPath(otherId)).set('If-None-Match', response.headers.etag).expect(304);
    });

    it('changes the ETag when the photo changes', async () => {
      offerPhoto('u1', png('one'));
      await loginAs(ctx.app, OTHER_CUSTOMER);
      const otherId = await idOf(OTHER_CUSTOMER.telegramId);
      const before = (await admin.get(avatarPath(otherId)).expect(200)).headers.etag;

      await new Promise((resolve) => setTimeout(resolve, 5));
      const changed = png('two');
      offerPhoto('u2', changed);
      await loginAs(ctx.app, OTHER_CUSTOMER);

      const after = await admin.get(avatarPath(otherId)).set('If-None-Match', before).expect(200);
      expect(after.headers.etag).not.toBe(before);
      expect(Buffer.from(after.body).equals(changed)).toBe(true);
    });

    it('answers 404 for a user without a photo, an unknown user and a malformed id', async () => {
      const missing = await admin.get(avatarPath(customerId)).expect(404);
      expect(missing.body.code).toBe('avatar_not_found');
      expect(missing.body.message).toBe('Фото профілю не знайдено.');
      expect((await admin.get(avatarPath(UNKNOWN_UUID)).expect(404)).body.code).toBe('avatar_not_found');
      expect((await admin.get(avatarPath('not-a-uuid')).expect(404)).body.code).toBe('not_found');
    });

    it('is closed to customers, even for their own photo, and to guests', async () => {
      offerPhoto('u1', png('own'));
      const owner = await loginAs(ctx.app, OTHER_CUSTOMER);
      const otherId = await idOf(OTHER_CUSTOMER.telegramId);

      expect((await owner.get(avatarPath(otherId)).expect(403)).body.code).toBe('forbidden');
      await customer.get(avatarPath(otherId)).expect(403);
      await new TestClient(ctx.app).get(avatarPath(otherId)).expect(401);
      await owner.get(`${PREFIX}/account/avatar`).expect(200);
    });
  });

  describe('partners', () => {
    const save = (userId: string, body: Record<string, unknown> = {}) =>
      admin.put(`${PREFIX}/admin/partners/${userId}`).send(body);
    const partnerOf = async (userId: string) => (await items()).find((item) => item.id === userId)?.partner;
    const visit = (code: string) =>
      new TestClient(ctx.app).post(`${PREFIX}/referrals/visits`).send({ code }).expect(204);

    it('grants, changes the code, revokes and restores a partner, showing each step in the users list and the session', async () => {
      const granted = await save(customerId).expect(200);
      expect(granted.body.code).toMatch(/^[a-hj-km-np-z2-9]{8}$/);
      expect(await partnerOf(customerId)).toEqual({
        code: granted.body.code,
        since: expect.any(String),
        revokedAt: null,
        referrals: 0,
      });

      const changed = await save(customerId, { code: '  Mega-Phone ' }).expect(200);
      expect(changed.body).toMatchObject({
        userId: customerId,
        code: 'mega-phone',
        since: granted.body.since,
        revokedAt: null,
      });
      expect((await customer.get(`${PREFIX}/auth/session`).expect(200)).body.user.partner).toEqual({
        code: 'mega-phone',
      });
      await visit(granted.body.code);
      await visit('mega-phone');
      expect(await ctx.prisma.referralVisit.count()).toBe(1);

      expect((await save(customerId, { code: 'mega-phone' }).expect(200)).body.code).toBe('mega-phone');

      await admin.delete(`${PREFIX}/admin/partners/${customerId}`).expect(204);
      expect((await partnerOf(customerId)) as Record<string, unknown>).toMatchObject({
        code: 'mega-phone',
        revokedAt: expect.any(String),
      });
      expect((await customer.get(`${PREFIX}/auth/session`).expect(200)).body.user.partner).toBeNull();
      expect((await admin.get(`${PREFIX}/admin/users/stats`).expect(200)).body.partners).toBe(0);

      const restored = await save(customerId, { code: 'phone-deals' }).expect(200);
      expect(restored.body).toMatchObject({
        code: 'phone-deals',
        revokedAt: null,
        stats: { visits: 1, registrations: 0 },
      });
      expect((await admin.get(`${PREFIX}/admin/users/stats`).expect(200)).body.partners).toBe(1);
    });

    it('refuses a code another partner holds, also when changing an existing code', async () => {
      await loginAs(ctx.app, OTHER_CUSTOMER);
      const otherId = await idOf(OTHER_CUSTOMER.telegramId);
      await save(customerId, { code: 'first-shop' }).expect(200);
      const other = (await save(otherId).expect(200)).body.code;

      const taken = await save(otherId, { code: 'FIRST-SHOP' }).expect(409);
      expect(taken.body).toMatchObject({
        code: 'referral_code_taken',
        message: 'Цей код уже використовує інший партнер. Оберіть інший.',
      });
      expect((await ctx.prisma.partner.findUniqueOrThrow({ where: { userId: otherId } })).code).toBe(other);

      const invalid = await save(otherId, { code: 'no spaces' }).expect(422);
      expect(invalid.body.code).toBe('invalid_referral_code');
      await save(otherId, { code: 'x'.repeat(65) }).expect(422);
      await save(otherId, { code: 'ok-code', extra: true }).expect(422);
    });

    it('lists active partners by registrations then visits, and revoked ones last', async () => {
      await loginAs(ctx.app, OTHER_CUSTOMER);
      const otherId = await idOf(OTHER_CUSTOMER.telegramId);
      const adminId = await idOf(ADMIN.telegramId);
      const customerCode = (await save(customerId, { code: 'oleksii' }).expect(200)).body.code;
      const otherCode = (await save(otherId, { code: 'sofiia' }).expect(200)).body.code;
      const adminCode = (await save(adminId, { code: 'marko' }).expect(200)).body.code;

      await loginAs(ctx.app, NEWCOMER, { referralCode: customerCode });
      for (let index = 0; index < 3; index += 1) await visit(otherCode);
      for (let index = 0; index < 5; index += 1) await visit(adminCode);
      await admin.delete(`${PREFIX}/admin/partners/${adminId}`).expect(204);

      const response = await admin.get(`${PREFIX}/admin/partners`).expect(200);
      expect(response.body.attributionDays).toBe(90);
      expect(
        response.body.items.map(
          (item: {
            code: string;
            revokedAt: string | null;
            stats: { visits: number; registrations: number };
          }) => [item.code, item.stats.registrations, item.stats.visits, item.revokedAt === null],
        ),
      ).toEqual([
        ['oleksii', 1, 0, true],
        ['sofiia', 0, 3, true],
        ['marko', 0, 5, false],
      ]);
      expect(response.body.items[0]).toEqual({
        userId: customerId,
        name: 'Олексій Мороз',
        telegramUsername: 'oleksii_m',
        code: 'oleksii',
        since: expect.any(String),
        revokedAt: null,
        stats: { visits: 0, registrations: 1 },
      });
    });

    it('answers 404 for an unknown user, a non-partner and a malformed id', async () => {
      expect((await save(UNKNOWN_UUID).expect(404)).body.code).toBe('user_not_found');
      await admin.delete(`${PREFIX}/admin/partners/${customerId}`).expect(404);
      await admin.delete(`${PREFIX}/admin/partners/not-a-uuid`).expect(404);
      await save('not-a-uuid').expect(404);
    });
  });

  describe('audit trail', () => {
    it('logs one structured line per partner change without names, and nothing for no-ops', async () => {
      const lines: string[] = [];
      const { Logger } = await import('@nestjs/common');
      const spy = jest.spyOn(Logger.prototype, 'log').mockImplementation((message: unknown) => {
        lines.push(String(message));
      });
      try {
        await admin.put(`${PREFIX}/admin/partners/${customerId}`).send({}).expect(200);
        await admin.put(`${PREFIX}/admin/partners/${customerId}`).send({}).expect(200);
        await admin.put(`${PREFIX}/admin/partners/${customerId}`).send({ code: 'oleksii-m' }).expect(200);
        await admin.delete(`${PREFIX}/admin/partners/${customerId}`).expect(204);
        await admin.delete(`${PREFIX}/admin/partners/${customerId}`).expect(204);
        await admin.put(`${PREFIX}/admin/partners/${customerId}`).send({}).expect(200);
      } finally {
        spy.mockRestore();
      }
      const audit = lines.filter((line) => line.includes('"action"')).map((line) => JSON.parse(line));
      expect(audit.map((entry) => entry.action)).toEqual([
        'partner.grant',
        'partner.code',
        'partner.revoke',
        'partner.grant',
      ]);
      const adminId = await idOf(ADMIN.telegramId);
      for (const entry of audit)
        expect(entry).toEqual({ action: entry.action, adminId, targetId: customerId });
      expect(lines.join('\n')).not.toMatch(/Олексій|oleksii_m/);
    });
  });
});
