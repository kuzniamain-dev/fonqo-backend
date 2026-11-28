import { randomUUID } from 'node:crypto';
import { ADMIN, CUSTOMER, loginAs } from './helpers/auth';
import { createTestApp, type TestApp } from './helpers/app';
import { TestClient } from './helpers/client';
import { resetUserData } from './helpers/db';
import { FakeTelegramApi } from './helpers/fake-telegram';
import { BroadcastRunner } from '../src/admin/broadcasts/broadcast-runner.service';
import { TelegramApi, TelegramApiError } from '../src/telegram/telegram-api.service';

const PREFIX = '/api/v1/admin/broadcasts';
const UNKNOWN_UUID = '0199aaaa-bbbb-7ccc-8ddd-eeeeffff0000';
const DAY_MS = 24 * 60 * 60 * 1000;
const CONTENT = { html: '<b>Новинки</b> у Fonqo' };

const OLD_QUIET = 200000001;
const NEW_REFERRED = 200000002;
const OLD_ACTIVE = 200000003;
const OLD_REFERRED = 200000004;

describe('Admin broadcasts API', () => {
  let ctx: TestApp;
  const telegram = new FakeTelegramApi();
  let admin: TestClient;
  let customer: TestClient;
  let customerId: string;
  let runner: BroadcastRunner;

  beforeAll(async () => {
    ctx = await createTestApp({
      customize: (builder) => builder.overrideProvider(TelegramApi).useValue(telegram),
    });
    runner = ctx.app.get(BroadcastRunner);
  });
  afterAll(() => ctx.close());

  const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);

  const addUser = (
    telegramId: number,
    ageDays: number,
    profile: { telegramUsername?: string; lastLoginAt?: Date; referred?: boolean } = {},
  ) => {
    const { referred, ...rest } = profile;
    return ctx.prisma.user.create({
      data: {
        telegramId: BigInt(telegramId),
        firstName: 'Тест',
        name: `Користувач ${telegramId}`,
        createdAt: daysAgo(ageDays),
        referredById: referred ? customerId : null,
        ...rest,
      },
    });
  };

  const send = (overrides: Record<string, unknown> = {}) =>
    admin.post(PREFIX).send({ requestId: randomUUID(), audience: {}, content: CONTENT, ...overrides });

  const list = async () => (await admin.get(PREFIX).expect(200)).body.items as Array<Record<string, any>>;
  const latest = async () => (await list())[0];
  const sendCalls = () => telegram.calls.filter((call) => call.method.startsWith('send'));
  const chatIds = () =>
    sendCalls()
      .map((call) => Number(call.payload.chat_id))
      .sort((a, b) => a - b);

  beforeEach(async () => {
    await resetUserData(ctx.prisma);
    telegram.calls = [];
    telegram.uploads = [];
    telegram.callHook = undefined;
    telegram.enabled = true;
    admin = await loginAs(ctx.app, ADMIN);
    customer = await loginAs(ctx.app, CUSTOMER);
    customerId = (
      await ctx.prisma.user.findUniqueOrThrow({ where: { telegramId: BigInt(CUSTOMER.telegramId) } })
    ).id;
    await addUser(OLD_QUIET, 30);
    await addUser(NEW_REFERRED, 3, { referred: true, lastLoginAt: daysAgo(1) });
    await addUser(OLD_ACTIVE, 40, { lastLoginAt: daysAgo(2) });
    await addUser(OLD_REFERRED, 50, { referred: true, lastLoginAt: daysAgo(45) });
  });

  describe('authorization', () => {
    const routes: Array<['get' | 'post', string]> = [
      ['get', PREFIX],
      ['post', PREFIX],
      ['get', `${PREFIX}/audience`],
      ['post', `${PREFIX}/media`],
      ['post', `${PREFIX}/test`],
      ['post', `${PREFIX}/${UNKNOWN_UUID}/cancel`],
      ['post', `${PREFIX}/${UNKNOWN_UUID}/resume`],
    ];

    it.each(routes)('rejects guests on %s %s with 401', async (method, path) => {
      const response = await new TestClient(ctx.app)[method](path).send({});
      expect(response.status).toBe(401);
      expect(response.body.code).toBe('unauthorized');
    });

    it.each(routes)('rejects non-admin users on %s %s with 403', async (method, path) => {
      const response = await customer[method](path).send({});
      expect(response.status).toBe(403);
      expect(response.body.code).toBe('forbidden');
    });

    it('does not let a customer send anything, even with a valid body', async () => {
      await customer
        .post(PREFIX)
        .send({ requestId: randomUUID(), audience: {}, content: CONTENT })
        .expect(403);
      await customer.post(`${PREFIX}/test`).send({ content: CONTENT }).expect(403);
      await customer
        .post(`${PREFIX}/media`)
        .field('kind', 'photo')
        .attach('file', Buffer.from('x'), 'a.png')
        .expect(403);
      await runner.drain();
      expect(await ctx.prisma.broadcast.count()).toBe(0);
      expect(telegram.calls).toEqual([]);
      expect(telegram.uploads).toEqual([]);
    });
  });

  describe('audience', () => {
    const count = async (query: Record<string, string>) =>
      (await admin.get(`${PREFIX}/audience`).query(query).expect(200)).body;

    it.each<[string, Record<string, string>, number]>([
      ['all users', {}, 6],
      ['users seen in the last 30 days', { segment: 'active' }, 4],
      ['users not seen for 30 days', { segment: 'inactive' }, 2],
      ['users who came through a partner', { segment: 'referred' }, 2],
      ['new users, last 14 days by default', { registration: 'new' }, 3],
      ['old users, over 14 days by default', { registration: 'old' }, 3],
      ['new users with a custom window', { registration: 'new', days: '35' }, 4],
      ['old users with a custom window', { registration: 'old', days: '35' }, 2],
      ['new active users', { segment: 'active', registration: 'new' }, 3],
      ['old referred users', { segment: 'referred', registration: 'old' }, 1],
      ['new inactive users', { segment: 'inactive', registration: 'new' }, 0],
    ])('counts %s', async (_name, query, expected) => {
      expect((await count(query)).count).toBe(expected);
    });

    it('returns the counts for every filter option next to the current one', async () => {
      const body = await count({ registration: 'old' });
      expect(body.segment).toEqual({ all: 3, active: 1, inactive: 2, referred: 1 });
      expect(body.registration).toEqual({ all: 6, new: 3, old: 3 });
      expect(body.transport).toBe('telegram');
      expect(body).not.toHaveProperty('payment');
    });

    it('counts a user as active from a recently used session even after an old login', async () => {
      const quiet = await ctx.prisma.user.findUniqueOrThrow({ where: { telegramId: BigInt(OLD_QUIET) } });
      await ctx.prisma.session.create({
        data: {
          userId: quiet.id,
          tokenHash: 'a'.repeat(64),
          expiresAt: new Date(Date.now() + DAY_MS),
          lastUsedAt: daysAgo(3),
        },
      });
      expect((await count({ segment: 'active' })).count).toBe(5);
      expect((await count({ segment: 'inactive' })).count).toBe(1);
    });

    it('rejects unknown filters, including the old payment groups', async () => {
      await admin.get(`${PREFIX}/audience`).query({ segment: 'everyone' }).expect(422);
      await admin.get(`${PREFIX}/audience`).query({ segment: 'paid' }).expect(422);
      await admin.get(`${PREFIX}/audience`).query({ payment: 'paid' }).expect(422);
      await admin.get(`${PREFIX}/audience`).query({ days: '0' }).expect(422);
    });
  });

  describe('sending', () => {
    it('delivers one message to every user and reports the result', async () => {
      const created = await send().expect(201);
      expect(created.body.status).toBe('scheduled');
      await runner.drain();

      expect(sendCalls()).toHaveLength(6);
      expect(
        sendCalls().every((call) => call.method === 'sendMessage' && call.payload.text === CONTENT.html),
      ).toBe(true);
      expect(new Set(chatIds()).size).toBe(6);

      const row = await latest();
      expect(row.status).toBe('completed');
      expect(row.recipientCount).toBe(6);
      expect(row.counts).toEqual({ pending: 0, sent: 6, unreachable: 0, failed: 0 });
      expect(row.finishedAt).not.toBeNull();
      expect(row.createdByName).toBeTruthy();
    });

    it('sends only to the chosen group', async () => {
      await send({ audience: { segment: 'referred' } }).expect(201);
      await runner.drain();
      expect(chatIds()).toEqual([NEW_REFERRED, OLD_REFERRED]);
    });

    it('sends to active users only', async () => {
      await send({ audience: { segment: 'active' } }).expect(201);
      await runner.drain();
      expect(chatIds()).toEqual(
        [Number(CUSTOMER.telegramId), NEW_REFERRED, OLD_ACTIVE, Number(ADMIN.telegramId)].sort(
          (a, b) => a - b,
        ),
      );
    });

    it('sends to new users only', async () => {
      await send({ audience: { registration: 'new' } }).expect(201);
      await runner.drain();
      expect(chatIds()).toEqual(
        [Number(CUSTOMER.telegramId), NEW_REFERRED, Number(ADMIN.telegramId)].sort((a, b) => a - b),
      );
    });

    it('sends to old inactive users only', async () => {
      await send({ audience: { segment: 'inactive', registration: 'old' } }).expect(201);
      await runner.drain();
      expect(chatIds()).toEqual([OLD_QUIET, OLD_REFERRED]);
    });

    it('does not send twice when the same request arrives twice', async () => {
      const requestId = randomUUID();
      const first = await send({ requestId }).expect(201);
      const second = await send({ requestId }).expect(201);
      expect(second.body.id).toBe(first.body.id);
      await runner.drain();
      expect(sendCalls()).toHaveLength(6);
      expect(await ctx.prisma.broadcast.count()).toBe(1);
    });

    it('does not send twice when drained again', async () => {
      await send().expect(201);
      await runner.drain();
      await runner.drain();
      expect(sendCalls()).toHaveLength(6);
    });

    it('refuses an empty group', async () => {
      const response = await send({ audience: { segment: 'inactive', registration: 'new' } }).expect(422);
      expect(response.body.code).toBe('broadcast_no_recipients');
    });

    it('pages the history', async () => {
      for (let index = 0; index < 3; index += 1)
        await send({ audience: { segment: 'referred' } }).expect(201);
      const page = await admin.get(PREFIX).query({ limit: 2, page: 2 }).expect(200);
      expect(page.body).toMatchObject({ total: 3, page: 2, pageCount: 2 });
      expect(page.body.items).toHaveLength(1);
    });
  });

  describe('one exact user', () => {
    const ONE = 200000050;
    const OTHER = 200000051;
    const future = (hours: number) => new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
    const audienceFor = async (username: string) =>
      (await admin.get(`${PREFIX}/audience`).query({ username }).expect(200)).body;

    it.each(['olena_k', 'OLENA_K', '@Olena_K', ' @olena_k ', 'https://t.me/olena_k', 't.me/olena_k/'])(
      'finds the user from "%s"',
      async (input) => {
        await addUser(ONE, 1, { telegramUsername: 'Olena_K' });
        const body = await audienceFor(input);
        expect(body.count).toBe(1);
        expect(body.recipient).toEqual({ name: `Користувач ${ONE}`, username: 'Olena_K' });
      },
    );

    it('keeps the group counts next to the search result', async () => {
      await addUser(ONE, 1, { telegramUsername: 'olena_k' });
      const body = await audienceFor('olena_k');
      expect(body.segment.referred).toBe(2);
      expect(body.registration.all).toBe(7);
    });

    it.each(['nobody_here', 'мій_нік', 'olena%', '%', '_lena_k', 'olenaxk'])(
      'finds nobody for "%s"',
      async (input) => {
        await addUser(ONE, 1, { telegramUsername: 'olena_k' });
        const body = await audienceFor(input);
        expect(body.count).toBe(0);
        expect(body.recipient).toBeNull();
      },
    );

    it('rejects a value too long to be a username or a link to one', async () => {
      await admin
        .get(`${PREFIX}/audience`)
        .query({ username: 'a'.repeat(65) })
        .expect(422);
    });

    it('sends only to that user, ignoring the group filters', async () => {
      await addUser(ONE, 1, { telegramUsername: 'olena_k' });
      await addUser(OTHER, 1, { telegramUsername: 'olenaxk', referred: true });
      const created = await send({
        audience: { segment: 'referred', registration: 'old', username: '@OLENA_K' },
      }).expect(201);
      expect(created.body.audience).toEqual({
        segment: 'all',
        registration: 'all',
        days: 14,
        username: 'olena_k',
      });
      await runner.drain();

      expect(chatIds()).toEqual([ONE]);
      const row = await latest();
      expect(row.status).toBe('completed');
      expect(row.recipientCount).toBe(1);
      expect(row.counts).toEqual({ pending: 0, sent: 1, unreachable: 0, failed: 0 });
      expect(row.audience.username).toBe('olena_k');
      expect(row.audience).not.toHaveProperty('userId');
    });

    it('reaches only the latest owner when an old profile still holds the same username', async () => {
      const now = Date.now();
      await addUser(OTHER, 50, {
        telegramUsername: 'olena_k',
        lastLoginAt: new Date(now - 30 * DAY_MS),
      });
      await addUser(ONE, 1, { telegramUsername: 'Olena_K', lastLoginAt: new Date(now - DAY_MS) });

      expect((await audienceFor('olena_k')).recipient.name).toBe(`Користувач ${ONE}`);
      await send({ audience: { username: 'olena_k' } }).expect(201);
      await runner.drain();
      expect(chatIds()).toEqual([ONE]);
    });

    it('refuses an unknown user, now or scheduled, and creates nothing', async () => {
      const now = await send({ audience: { username: 'nobody_here' } }).expect(422);
      expect(now.body.code).toBe('broadcast_user_not_found');
      expect(now.body.message).toContain('@nobody_here');
      const later = await send({ audience: { username: 'nobody_here' }, scheduledAt: future(2) }).expect(422);
      expect(later.body.code).toBe('broadcast_user_not_found');
      await runner.drain();
      expect(await ctx.prisma.broadcast.count()).toBe(0);
      expect(telegram.calls).toEqual([]);
    });

    it('keeps a scheduled message with the chosen person when the username moves to someone else', async () => {
      const user = await addUser(ONE, 1, { telegramUsername: 'olena_k' });
      const { body } = await send({ audience: { username: 'olena_k' }, scheduledAt: future(2) }).expect(201);

      await ctx.prisma.user.update({ where: { id: user.id }, data: { telegramUsername: 'olena_new' } });
      await addUser(OTHER, 1, { telegramUsername: 'olena_k', lastLoginAt: new Date() });
      await ctx.prisma.broadcast.update({
        where: { id: body.id },
        data: { scheduledAt: new Date(Date.now() - 1000) },
      });
      await runner.drain();
      expect(chatIds()).toEqual([ONE]);
    });

    it('sends the same content again when the request id is new', async () => {
      await addUser(ONE, 1, { telegramUsername: 'olena_k' });
      await send({ audience: { username: 'olena_k' } }).expect(201);
      await send({ audience: { username: 'olena_k' } }).expect(201);
      await runner.drain();
      expect(chatIds()).toEqual([ONE, ONE]);
    });

    it('still reads older broadcasts that have no username', async () => {
      await send({ audience: { segment: 'referred' } }).expect(201);
      const row = await latest();
      expect(row.audience).toEqual({ segment: 'referred', registration: 'all', days: 14 });
    });
  });

  describe('delivery problems', () => {
    const failFor = (chatId: number, error: () => Error) => {
      telegram.callHook = (method, payload) => {
        if (method.startsWith('send') && Number(payload.chat_id) === chatId) throw error();
      };
    };

    it('counts a user who blocked the bot as unreachable and carries on', async () => {
      failFor(
        OLD_ACTIVE,
        () => new TelegramApiError('sendMessage', 403, 'Forbidden: bot was blocked by the user'),
      );
      await send().expect(201);
      await runner.drain();

      const row = await latest();
      expect(row.status).toBe('completed');
      expect(row.counts).toEqual({ pending: 0, sent: 5, unreachable: 1, failed: 0 });
      const delivery = await ctx.prisma.broadcastDelivery.findFirstOrThrow({
        where: { status: 'UNREACHABLE' },
      });
      expect(delivery.errorCode).toBe('bot_blocked');
    });

    it('waits and retries after a flood error without losing the message', async () => {
      let flooded = false;
      telegram.callHook = (method) => {
        if (method.startsWith('send') && !flooded) {
          flooded = true;
          throw new TelegramApiError('sendMessage', 429, 'Too Many Requests', 1);
        }
      };
      await send().expect(201);
      await runner.drain();

      const row = await latest();
      expect(row.counts).toEqual({ pending: 0, sent: 6, unreachable: 0, failed: 0 });
      expect(sendCalls()).toHaveLength(7);
    });

    it('stops at once when Telegram rejects the very first message', async () => {
      telegram.callHook = (method) => {
        if (method.startsWith('send'))
          throw new TelegramApiError('sendMessage', 400, "Bad Request: can't parse entities");
      };
      await send().expect(201);
      await runner.drain();

      expect(sendCalls()).toHaveLength(1);
      const row = await latest();
      expect(row.status).toBe('failed');
      expect(row.failureCode).toBe('bad_formatting');
      expect(row.failureMessage).toMatch(/форматування/);
      expect(row.counts).toEqual({ pending: 5, sent: 0, unreachable: 0, failed: 1 });
    });

    it('resumes a failed broadcast for those still waiting, without resending', async () => {
      telegram.callHook = (method) => {
        if (method.startsWith('send')) throw new TelegramApiError('sendMessage', 401, 'Unauthorized');
      };
      await send().expect(201);
      await runner.drain();
      const failed = await latest();
      expect(failed.status).toBe('failed');
      expect(failed.failureCode).toBe('bot_unauthorized');
      expect(failed.counts.pending).toBe(6);

      telegram.callHook = undefined;
      telegram.calls = [];
      await admin.post(`${PREFIX}/${failed.id}/resume`).expect(200);
      await runner.drain();
      expect(sendCalls()).toHaveLength(6);
      expect((await latest()).status).toBe('completed');
    });

    it('treats a rejection after a success as one user failing, not the whole broadcast', async () => {
      let delivered = 0;
      telegram.callHook = (method) => {
        if (!method.startsWith('send')) return;
        delivered += 1;
        if (delivered === 3) throw new TelegramApiError('sendMessage', 400, 'Bad Request: something odd');
      };
      await send().expect(201);
      await runner.drain();
      const row = await latest();
      expect(row.status).toBe('completed');
      expect(row.counts).toEqual({ pending: 0, sent: 5, unreachable: 0, failed: 1 });
    });

    it('retries a network error and then gives up on that user', async () => {
      failFor(OLD_ACTIVE, () => new TelegramApiError('sendMessage', undefined, 'network error'));
      await send().expect(201);
      await runner.drain();
      const row = await latest();
      expect(row.status).toBe('completed');
      expect(row.counts).toEqual({ pending: 0, sent: 5, unreachable: 0, failed: 1 });
      expect(sendCalls().filter((call) => Number(call.payload.chat_id) === OLD_ACTIVE)).toHaveLength(3);
    });

    it('stops when Telegram is down, keeping everyone else waiting', async () => {
      for (let index = 0; index < 20; index += 1) await addUser(300000000 + index, 1);
      telegram.callHook = (method) => {
        if (method.startsWith('send')) throw new TelegramApiError('sendMessage', 502, 'Bad Gateway');
      };
      await send().expect(201);
      await runner.drain();

      const row = await latest();
      expect(row.status).toBe('failed');
      expect(row.failureCode).toBe('telegram_unavailable');
      expect(row.counts.sent).toBe(0);
      expect(row.counts.pending).toBeGreaterThan(0);
      expect(sendCalls()).toHaveLength(10);
    });

    it('never resends a message that was in flight when the server stopped', async () => {
      await send().expect(201);
      const interrupted = await ctx.prisma.broadcast.findFirstOrThrow();
      const users = await ctx.prisma.user.findMany({ select: { id: true, telegramId: true } });
      await ctx.prisma.broadcast.update({
        where: { id: interrupted.id },
        data: { status: 'SENDING', startedAt: new Date(), recipientCount: users.length },
      });
      await ctx.prisma.broadcastDelivery.createMany({
        data: users.map((user, index) => ({
          broadcastId: interrupted.id,
          userId: user.id,
          status: index === 0 ? ('SENDING' as const) : index === 1 ? ('SENT' as const) : ('PENDING' as const),
        })),
      });

      await runner.drain();

      expect(sendCalls()).toHaveLength(users.length - 2);
      expect(chatIds()).not.toContain(Number(users[0].telegramId));
      expect(chatIds()).not.toContain(Number(users[1].telegramId));
      const row = await latest();
      expect(row.status).toBe('completed');
      expect(row.counts).toEqual({ pending: 0, sent: users.length - 1, unreachable: 0, failed: 1 });
    });
  });

  describe('cancelling', () => {
    it('cancels before anything is sent', async () => {
      const { body } = await send().expect(201);
      const cancelled = await admin.post(`${PREFIX}/${body.id}/cancel`).expect(200);
      expect(cancelled.body.status).toBe('cancelled');
      await runner.drain();
      expect(sendCalls()).toEqual([]);
    });

    it('stops part-way through when cancelled mid-send', async () => {
      for (let index = 0; index < 60; index += 1) await addUser(300000000 + index, 1);
      const { body } = await send().expect(201);
      let delivered = 0;
      let cancelling: Promise<unknown> = Promise.resolve();
      telegram.callHook = (method) => {
        if (method.startsWith('send') && ++delivered === 1) {
          cancelling = admin.post(`${PREFIX}/${body.id}/cancel`).then((response) => response.status);
        }
      };
      await runner.drain();
      await expect(cancelling).resolves.toBe(200);

      const row = await latest();
      expect(row.status).toBe('cancelled');
      expect(row.counts.pending).toBeGreaterThan(0);
      expect(sendCalls().length).toBeLessThan(66);
    });

    it('refuses to cancel a finished broadcast', async () => {
      const { body } = await send().expect(201);
      await runner.drain();
      const response = await admin.post(`${PREFIX}/${body.id}/cancel`).expect(409);
      expect(response.body.code).toBe('broadcast_not_cancellable');
    });

    it('returns 404 for an unknown broadcast', async () => {
      await admin.post(`${PREFIX}/${UNKNOWN_UUID}/cancel`).expect(404);
      await admin.post(`${PREFIX}/not-a-uuid/cancel`).expect(404);
    });
  });

  describe('scheduling', () => {
    const future = (hours: number) => new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();

    it('holds a scheduled broadcast until its time and picks recipients then', async () => {
      const { body } = await send({ scheduledAt: future(2), audience: { segment: 'referred' } }).expect(201);
      expect(body.status).toBe('scheduled');
      await runner.drain();
      expect(sendCalls()).toEqual([]);
      expect((await latest()).status).toBe('scheduled');

      await addUser(200000099, 1, { referred: true });
      await ctx.prisma.broadcast.update({
        where: { id: body.id },
        data: { scheduledAt: new Date(Date.now() - 1000) },
      });
      await runner.drain();
      expect(chatIds()).toEqual([NEW_REFERRED, OLD_REFERRED, 200000099].sort((a, b) => a - b));
    });

    it('accepts a scheduled broadcast for a group that is empty today', async () => {
      await send({ scheduledAt: future(2), audience: { segment: 'inactive', registration: 'new' } }).expect(
        201,
      );
    });

    it('cancels a scheduled broadcast', async () => {
      const { body } = await send({ scheduledAt: future(2) }).expect(201);
      await admin.post(`${PREFIX}/${body.id}/cancel`).expect(200);
      await ctx.prisma.broadcast.update({
        where: { id: body.id },
        data: { scheduledAt: new Date(Date.now() - 1000) },
      });
      await runner.drain();
      expect(sendCalls()).toEqual([]);
    });

    it('rejects a time in the past or too far ahead', async () => {
      await send({ scheduledAt: new Date(Date.now() - DAY_MS).toISOString() }).expect(422);
      await send({ scheduledAt: new Date(Date.now() + 400 * DAY_MS).toISOString() }).expect(422);
      await send({ scheduledAt: 'завтра' }).expect(422);
    });
  });

  describe('validation', () => {
    it.each<[string, Record<string, unknown>]>([
      ['empty content', {}],
      ['a script tag', { html: '<script>alert(1)</script>' }],
      ['a dangerous link', { html: '<a href="javascript:alert(1)">клік</a>' }],
      [
        'a dangerous button',
        { html: 'x', rows: [{ buttons: [{ text: 'Клік', url: 'javascript:alert(1)' }] }] },
      ],
      ['too long a text', { html: 'я'.repeat(4097) }],
      ['too long a caption', { html: 'я'.repeat(1025), media: [{ kind: 'photo', fileId: 'abc' }] }],
      [
        'buttons on an album',
        {
          media: [
            { kind: 'photo', fileId: 'a' },
            { kind: 'photo', fileId: 'b' },
          ],
          rows: [{ buttons: [{ text: 'Клік', url: 'https://fonqo.shop' }] }],
        },
      ],
      [
        'a file id that is really a url',
        { media: [{ kind: 'photo', fileId: 'https://evil.example/a.png' }] },
      ],
      ['an unknown media kind', { media: [{ kind: 'sticker', fileId: 'abc' }] }],
      ['an unknown field', { html: 'x', chat_id: 1 }],
    ])('rejects %s and sends nothing', async (_name, content) => {
      await send({ content }).expect(422);
      await runner.drain();
      expect(telegram.calls).toEqual([]);
    });

    it('requires a request id so a retry cannot send twice', async () => {
      await admin.post(PREFIX).send({ audience: {}, content: CONTENT }).expect(422);
    });
  });

  describe('test send', () => {
    it('goes only to the admin who asked and leaves no broadcast behind', async () => {
      await admin.post(`${PREFIX}/test`).send({ content: CONTENT }).expect(204);
      expect(chatIds()).toEqual([Number(ADMIN.telegramId)]);
      expect(await ctx.prisma.broadcast.count()).toBe(0);
    });

    it('explains what to do when the admin never started the bot', async () => {
      telegram.callHook = () => {
        throw new TelegramApiError(
          'sendMessage',
          403,
          "Forbidden: bot can't initiate conversation with a user",
        );
      };
      const response = await admin.post(`${PREFIX}/test`).send({ content: CONTENT }).expect(422);
      expect(response.body.code).toBe('bot_not_started');
      expect(response.body.message).toContain('Start');
    });

    it('reports a message Telegram rejects', async () => {
      telegram.callHook = () => {
        throw new TelegramApiError('sendMessage', 400, 'Bad Request: BUTTON_URL_INVALID');
      };
      const response = await admin.post(`${PREFIX}/test`).send({ content: CONTENT }).expect(422);
      expect(response.body.code).toBe('bad_button');
    });
  });

  describe('media upload', () => {
    const upload = (kind: string, size = 16, name = 'file.bin') =>
      admin
        .post(`${PREFIX}/media`)
        .field('kind', kind)
        .attach('file', Buffer.alloc(size, 1), { filename: name, contentType: 'image/png' });

    it('uploads through the admin chat, keeps the largest photo and removes the temporary message', async () => {
      const response = await upload('photo', 16, 'banner.png').expect(201);
      expect(response.body).toMatchObject({
        kind: 'photo',
        fileId: 'photo-large',
        fileName: 'banner.png',
        size: 16,
      });
      expect(telegram.uploads).toHaveLength(1);
      expect(telegram.uploads[0]).toMatchObject({ method: 'sendPhoto', field: 'photo' });
      expect(telegram.uploads[0].fields).toMatchObject({
        chat_id: ADMIN.telegramId,
        disable_notification: 'true',
      });
      expect(telegram.calls).toContainEqual({
        method: 'deleteMessage',
        payload: { chat_id: Number(ADMIN.telegramId), message_id: 77 },
      });
    });

    it('keeps Ukrainian file names readable', async () => {
      const response = await upload('document', 16, 'каталог-смартфонів.pdf').expect(201);
      expect(response.body.fileName).toBe('каталог-смартфонів.pdf');
    });

    it('sends an uploaded file to recipients by its id', async () => {
      const media = (await upload('photo').expect(201)).body;
      await send({ audience: { segment: 'referred' }, content: { html: 'Підпис', media: [media] } }).expect(
        201,
      );
      await runner.drain();
      const calls = sendCalls();
      expect(calls).toHaveLength(2);
      expect(calls[0].method).toBe('sendPhoto');
      expect(calls[0].payload).toMatchObject({ photo: 'photo-large', caption: 'Підпис' });
    });

    it('rejects a photo over the Telegram limit', async () => {
      const response = await upload('photo', 10 * 1024 * 1024 + 1).expect(422);
      expect(response.body.code).toBe('media_too_large');
      expect(telegram.uploads).toEqual([]);
    });

    it('rejects a request without a file or with an unknown kind', async () => {
      await admin.post(`${PREFIX}/media`).field('kind', 'photo').expect(422);
      await upload('sticker').expect(422);
    });
  });

  describe('without a live bot', () => {
    beforeEach(() => {
      telegram.enabled = false;
    });

    it('simulates locally and never calls Telegram', async () => {
      const audience = await admin.get(`${PREFIX}/audience`).expect(200);
      expect(audience.body.transport).toBe('simulator');

      const media = (
        await admin
          .post(`${PREFIX}/media`)
          .field('kind', 'photo')
          .attach('file', Buffer.alloc(8, 1), 'a.png')
          .expect(201)
      ).body;
      expect(media.fileId).toMatch(/^dev-/);
      await admin.post(`${PREFIX}/test`).send({ content: CONTENT }).expect(204);
      await send().expect(201);
      await runner.drain();

      expect(telegram.calls).toEqual([]);
      expect(telegram.uploads).toEqual([]);
      expect((await latest()).counts.sent).toBe(6);
    });
  });
});
