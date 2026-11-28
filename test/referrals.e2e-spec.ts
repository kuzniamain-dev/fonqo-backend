import {
  ADMIN,
  OTHER_CUSTOMER,
  CUSTOMER,
  loginAs,
  startTokenFrom,
  type TelegramProfile,
} from './helpers/auth';
import { createTestApp, type TestApp } from './helpers/app';
import { TestClient } from './helpers/client';
import { resetUserData } from './helpers/db';

const PREFIX = '/api/v1';
const UNKNOWN_UUID = '0199aaaa-bbbb-7ccc-8ddd-eeeeffff0000';

const NEWCOMER: TelegramProfile = {
  telegramId: '200000001',
  firstName: 'Ірина',
  lastName: 'Бондар',
  username: 'iryna_b',
};
const SECOND_NEWCOMER: TelegramProfile = { telegramId: '200000002', firstName: 'Тарас' };

describe('Partners and referrals', () => {
  let ctx: TestApp;
  let admin: TestClient;
  let partner: TestClient;
  let partnerId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(() => ctx.close());
  beforeEach(async () => {
    await resetUserData(ctx.prisma);
    admin = await loginAs(ctx.app, ADMIN);
    partner = await loginAs(ctx.app, CUSTOMER);
    partnerId = (
      await ctx.prisma.user.findUniqueOrThrow({ where: { telegramId: BigInt(CUSTOMER.telegramId) } })
    ).id;
  });

  async function signUp(profile: TelegramProfile, referralCode?: unknown): Promise<TestClient> {
    const client = new TestClient(ctx.app);
    const started = await client
      .post(`${PREFIX}/auth/telegram/start`)
      .send(referralCode === undefined ? {} : { referralCode })
      .expect(200);
    await client
      .post(`${PREFIX}/dev/telegram/confirm`)
      .send({ startToken: startTokenFrom(started.body.deepLink), ...profile })
      .expect(200);
    const claimed = await client.post(`${PREFIX}/auth/telegram/claim`).expect(200);
    expect(claimed.body.status).toBe('confirmed');
    return client;
  }

  const referrerOf = async (profile: TelegramProfile) =>
    (await ctx.prisma.user.findUniqueOrThrow({ where: { telegramId: BigInt(profile.telegramId) } }))
      .referredById;

  async function makePartner(code?: string): Promise<string> {
    const response = await admin
      .put(`${PREFIX}/admin/partners/${partnerId}`)
      .send(code === undefined ? {} : { code })
      .expect(200);
    return response.body.code as string;
  }

  describe('admin', () => {
    const routes: Array<['get' | 'put' | 'delete', string]> = [
      ['get', '/admin/partners'],
      ['put', `/admin/partners/${UNKNOWN_UUID}`],
      ['delete', `/admin/partners/${UNKNOWN_UUID}`],
    ];

    it.each(routes)('rejects guests on %s %s', async (method, path) => {
      await new TestClient(ctx.app)[method](`${PREFIX}${path}`).send({}).expect(401);
    });

    it.each(routes)('rejects non-admins on %s %s', async (method, path) => {
      const response = await partner[method](`${PREFIX}${path}`).send({});
      expect(response.status).toBe(403);
      expect(response.body.code).toBe('forbidden');
    });

    it('makes a user a partner with a generated code and shows it in their session', async () => {
      const response = await admin.put(`${PREFIX}/admin/partners/${partnerId}`).send({}).expect(200);
      expect(response.body).toMatchObject({
        userId: partnerId,
        name: 'Олексій Мороз',
        telegramUsername: 'oleksii_m',
        revokedAt: null,
        stats: { visits: 0, registrations: 0 },
      });
      expect(Object.keys(response.body.stats).sort()).toEqual(['registrations', 'visits']);
      expect(response.body.code).toMatch(/^[a-hj-km-np-z2-9]{8}$/);

      const session = await partner.get(`${PREFIX}/auth/session`).expect(200);
      expect(session.body.user.partner).toEqual({ code: response.body.code });

      const again = await admin.put(`${PREFIX}/admin/partners/${partnerId}`).send({}).expect(200);
      expect(again.body.code).toBe(response.body.code);
    });

    it('accepts a custom code, normalises it and rejects invalid or taken codes', async () => {
      expect(await makePartner('  Oleksii-M ')).toBe('oleksii-m');

      for (const code of ['ab', '-abc', 'код', 'a b c', 'x'.repeat(33)]) {
        const response = await admin.put(`${PREFIX}/admin/partners/${partnerId}`).send({ code });
        expect(response.status).toBe(422);
      }
      const invalid = await admin
        .put(`${PREFIX}/admin/partners/${partnerId}`)
        .send({ code: '-abc' })
        .expect(422);
      expect(invalid.body.code).toBe('invalid_referral_code');

      const other = await loginAs(ctx.app, OTHER_CUSTOMER);
      const otherId = (await other.get(`${PREFIX}/auth/session`)).body.user.id as string;
      const taken = await admin
        .put(`${PREFIX}/admin/partners/${otherId}`)
        .send({ code: 'oleksii-m' })
        .expect(409);
      expect(taken.body.code).toBe('referral_code_taken');
      expect(await ctx.prisma.partner.findUnique({ where: { userId: otherId } })).toBeNull();
    });

    it('returns 404 for an unknown user and when revoking a non-partner', async () => {
      const missing = await admin.put(`${PREFIX}/admin/partners/${UNKNOWN_UUID}`).send({}).expect(404);
      expect(missing.body.code).toBe('user_not_found');
      await admin.delete(`${PREFIX}/admin/partners/${partnerId}`).expect(404);
    });

    it('revokes and restores a partner, keeping the same code', async () => {
      const code = await makePartner();
      await admin.delete(`${PREFIX}/admin/partners/${partnerId}`).expect(204);
      await admin.delete(`${PREFIX}/admin/partners/${partnerId}`).expect(204);

      expect((await partner.get(`${PREFIX}/auth/session`)).body.user.partner).toBeNull();
      const forbidden = await partner.get(`${PREFIX}/partner`).expect(403);
      expect(forbidden.body.code).toBe('not_partner');

      await signUp(NEWCOMER, code);
      expect(await referrerOf(NEWCOMER)).toBeNull();

      const restored = await admin.put(`${PREFIX}/admin/partners/${partnerId}`).send({}).expect(200);
      expect(restored.body).toMatchObject({ code, revokedAt: null });
    });

    it('lists partners with their visits and registrations only', async () => {
      const code = await makePartner('olena');
      await new TestClient(ctx.app).post(`${PREFIX}/referrals/visits`).send({ code }).expect(204);
      await new TestClient(ctx.app).post(`${PREFIX}/referrals/visits`).send({ code }).expect(204);
      await signUp(NEWCOMER, code);
      await signUp(SECOND_NEWCOMER, code);

      const response = await admin.get(`${PREFIX}/admin/partners`).expect(200);
      expect(response.body.attributionDays).toBe(90);
      expect(response.body.items).toEqual([
        {
          userId: partnerId,
          name: 'Олексій Мороз',
          telegramUsername: 'oleksii_m',
          code: 'olena',
          since: expect.any(String),
          revokedAt: null,
          stats: { visits: 2, registrations: 2 },
        },
      ]);
    });

    it('shows who invited each user, filters by partner and counts referrals in the stats', async () => {
      const code = await makePartner();
      await signUp(NEWCOMER, code);
      await signUp(SECOND_NEWCOMER);

      const all = await admin.get(`${PREFIX}/admin/users`).expect(200);
      expect(all.body.referrer).toBeNull();
      const byName = new Map(all.body.items.map((item: { name: string }) => [item.name, item]));
      expect(byName.get('Ірина Бондар')).toMatchObject({
        referredBy: { id: partnerId, name: 'Олексій Мороз', telegramUsername: 'oleksii_m', code },
        partner: null,
      });
      expect(byName.get('Тарас')).toMatchObject({ referredBy: null });
      expect(byName.get('Олексій Мороз')).toMatchObject({ partner: { code, revokedAt: null, referrals: 1 } });

      const filtered = await admin.get(`${PREFIX}/admin/users?referrerId=${partnerId}`).expect(200);
      expect(filtered.body.items.map((item: { name: string }) => item.name)).toEqual(['Ірина Бондар']);
      expect(filtered.body.counts.all).toBe(1);
      expect(filtered.body.referrer).toMatchObject({ id: partnerId, code });

      const searched = await admin
        .get(`${PREFIX}/admin/users?referrerId=${partnerId}&query=Тарас`)
        .expect(200);
      expect(searched.body.total).toBe(0);

      await admin.get(`${PREFIX}/admin/users?referrerId=not-a-uuid`).expect(422);

      const stats = await admin.get(`${PREFIX}/admin/users/stats`).expect(200);
      expect(stats.body).toMatchObject({ partners: 1, referred: 1 });
    });
  });

  describe('attribution at sign-up', () => {
    it('ties a new account to the partner whose code was sent at the start of the login', async () => {
      const code = await makePartner();
      await signUp(NEWCOMER, code.toUpperCase());
      expect(await referrerOf(NEWCOMER)).toBe(partnerId);
    });

    it('never re-assigns an existing account', async () => {
      const code = await makePartner();
      await signUp(OTHER_CUSTOMER);
      await signUp(OTHER_CUSTOMER, code);
      expect(await referrerOf(OTHER_CUSTOMER)).toBeNull();
    });

    it('ignores unknown and malformed codes without blocking the login', async () => {
      await makePartner();
      await signUp(NEWCOMER, 'nobody-here');
      await signUp(SECOND_NEWCOMER, '<script>');
      expect(await referrerOf(NEWCOMER)).toBeNull();
      expect(await referrerOf(SECOND_NEWCOMER)).toBeNull();
    });

    it('rejects unknown fields on the login start', async () => {
      await new TestClient(ctx.app).post(`${PREFIX}/auth/telegram/start`).send({ referrer: 'x' }).expect(422);
    });

    it('keeps the referred user when the partner record is deleted, as an unattributed user', async () => {
      const code = await makePartner();
      await signUp(NEWCOMER, code);
      await ctx.prisma.user.delete({ where: { id: partnerId } });
      expect(await referrerOf(NEWCOMER)).toBeNull();
      expect(await ctx.prisma.partner.count()).toBe(0);
      expect(await ctx.prisma.referralVisit.count()).toBe(0);
    });

    it('ties the account to the partner when the login goes through the bot with a site language', async () => {
      const code = await makePartner();
      await loginAs(ctx.app, NEWCOMER, { referralCode: code, locale: 'sv' });
      expect(
        await ctx.prisma.user.findUniqueOrThrow({ where: { telegramId: BigInt(NEWCOMER.telegramId) } }),
      ).toMatchObject({
        referredById: partnerId,
        locale: 'sv',
      });
    });
  });

  describe('visits', () => {
    const visit = (client: TestClient, code: unknown) =>
      client.post(`${PREFIX}/referrals/visits`).send({ code });

    it('counts visits for an active partner only, answering 204 either way', async () => {
      const code = await makePartner();
      await visit(new TestClient(ctx.app), code).expect(204);
      await visit(new TestClient(ctx.app), 'unknown-code').expect(204);
      await visit(new TestClient(ctx.app), '!!').expect(204);
      await visit(new TestClient(ctx.app), 42).expect(422);
      expect(await ctx.prisma.referralVisit.count()).toBe(1);

      await admin.delete(`${PREFIX}/admin/partners/${partnerId}`).expect(204);
      await visit(new TestClient(ctx.app), code).expect(204);
      expect(await ctx.prisma.referralVisit.count()).toBe(1);
    });

    it('does not count the partner opening their own link', async () => {
      const code = await makePartner();
      await visit(partner, code).expect(204);
      await visit(admin, code).expect(204);
      expect(await ctx.prisma.referralVisit.count()).toBe(1);
    });
  });

  describe('partner dashboard', () => {
    it('requires a session and partner status', async () => {
      await new TestClient(ctx.app).get(`${PREFIX}/partner`).expect(401);
      await new TestClient(ctx.app).get(`${PREFIX}/partner/referrals`).expect(401);
      const response = await partner.get(`${PREFIX}/partner`).expect(403);
      expect(response.body.code).toBe('not_partner');
      await partner.get(`${PREFIX}/partner/referrals`).expect(403);
    });

    it('shows the code, the funnel and masked referrals, newest first', async () => {
      const code = await makePartner();
      await new TestClient(ctx.app).post(`${PREFIX}/referrals/visits`).send({ code }).expect(204);
      await signUp(NEWCOMER, code);
      await signUp(SECOND_NEWCOMER, code);
      await signUp(OTHER_CUSTOMER);

      const dashboard = await partner.get(`${PREFIX}/partner`).expect(200);
      expect(dashboard.body).toEqual({
        code,
        since: expect.any(String),
        attributionDays: 90,
        stats: { visits: 1, visitsLast30Days: 1, registrations: 2, registrationsLast30Days: 2 },
      });

      const page = await partner.get(`${PREFIX}/partner/referrals`).expect(200);
      expect(page.body).toEqual({
        items: [
          { displayName: 'Тарас', joinedAt: expect.any(String) },
          { displayName: 'Ірина Б.', joinedAt: expect.any(String) },
        ],
        total: 2,
        page: 1,
        pageCount: 1,
      });
      expect(JSON.stringify(page.body)).not.toMatch(/iryna_b|200000001|Бондар/);

      const paged = await partner.get(`${PREFIX}/partner/referrals?limit=1&page=2`).expect(200);
      expect(paged.body).toMatchObject({ total: 2, page: 2, pageCount: 2 });
      expect(paged.body.items).toHaveLength(1);
    });

    it('counts only the last 30 days in the recent numbers', async () => {
      const code = await makePartner();
      await new TestClient(ctx.app).post(`${PREFIX}/referrals/visits`).send({ code }).expect(204);
      await new TestClient(ctx.app).post(`${PREFIX}/referrals/visits`).send({ code }).expect(204);
      await signUp(NEWCOMER, code);
      await signUp(SECOND_NEWCOMER, code);
      const longAgo = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
      const [oldVisit] = await ctx.prisma.referralVisit.findMany({ take: 1 });
      await ctx.prisma.referralVisit.update({ where: { id: oldVisit.id }, data: { createdAt: longAgo } });
      await ctx.prisma.user.update({
        where: { telegramId: BigInt(NEWCOMER.telegramId) },
        data: { createdAt: longAgo },
      });

      const dashboard = await partner.get(`${PREFIX}/partner`).expect(200);
      expect(dashboard.body.stats).toEqual({
        visits: 2,
        visitsLast30Days: 1,
        registrations: 2,
        registrationsLast30Days: 1,
      });
    });
  });
});
