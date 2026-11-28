import { AvatarService } from '../src/avatars/avatar.service';
import { TelegramApi } from '../src/telegram/telegram-api.service';
import { OTHER_CUSTOMER, CUSTOMER, loginAs, startTokenFrom } from './helpers/auth';
import { createTestApp, type TestApp } from './helpers/app';
import { TestClient } from './helpers/client';
import { resetUserData } from './helpers/db';
import { FakeTelegramApi } from './helpers/fake-telegram';

const PREFIX = '/api/v1';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = (label: string, padding = 0) =>
  Buffer.concat([Buffer.from(PNG_SIGNATURE), Buffer.from(label), Buffer.alloc(padding)]);
const jpeg = (label: string) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(label)]);

describe('Profile photo from Telegram', () => {
  const telegram = new FakeTelegramApi();
  let ctx: TestApp;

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
    telegram.downloads.length = 0;
  });
  afterEach(() => jest.restoreAllMocks());

  const userId = async (telegramId: string) =>
    (await ctx.prisma.user.findUniqueOrThrow({ where: { telegramId: BigInt(telegramId) } })).id;
  const avatarVersion = async (client: TestClient) =>
    (await client.get(`${PREFIX}/auth/session`).expect(200)).body.user.avatarVersion as number | null;
  const offerPhoto = (uniqueId: string, bytes: Buffer) => {
    telegram.profilePhoto = { fileId: `file-${uniqueId}`, uniqueId };
    telegram.files.set(`file-${uniqueId}`, bytes);
  };

  it('is saved at login and served only to its owner with private caching', async () => {
    const photo = png('first');
    offerPhoto('u1', photo);
    const client = await loginAs(ctx.app, CUSTOMER);

    expect(typeof (await avatarVersion(client))).toBe('number');
    const response = await client.get(`${PREFIX}/account/avatar`).expect(200);
    expect(response.headers['content-type']).toBe('image/png');
    expect(response.headers['cache-control']).toBe('private, max-age=86400');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.from(response.body).equals(photo)).toBe(true);

    await client.get(`${PREFIX}/account/avatar`).set('If-None-Match', response.headers.etag).expect(304);
    await new TestClient(ctx.app).get(`${PREFIX}/account/avatar`).expect(401);

    telegram.profilePhoto = null;
    const other = await loginAs(ctx.app, OTHER_CUSTOMER);
    const missing = await other.get(`${PREFIX}/account/avatar`).expect(404);
    expect(missing.body.code).toBe('avatar_not_found');
    expect(await avatarVersion(other)).toBeNull();
  });

  it('includes the version in the confirmed login response', async () => {
    offerPhoto('u1', jpeg('portrait'));
    const client = new TestClient(ctx.app);
    const started = await client.post(`${PREFIX}/auth/telegram/start`).expect(200);
    await client
      .post(`${PREFIX}/dev/telegram/confirm`)
      .send({ startToken: startTokenFrom(started.body.deepLink), ...CUSTOMER })
      .expect(200);
    const claimed = await client.post(`${PREFIX}/auth/telegram/claim`).expect(200);

    expect(typeof claimed.body.user.avatarVersion).toBe('number');
    const served = await client.get(`${PREFIX}/account/avatar`).expect(200);
    expect(served.headers['content-type']).toBe('image/jpeg');
  });

  it('is downloaded again only when the Telegram photo changes', async () => {
    offerPhoto('u1', png('one'));
    const first = await loginAs(ctx.app, CUSTOMER);
    const firstVersion = await avatarVersion(first);
    expect(telegram.downloads).toHaveLength(1);

    await loginAs(ctx.app, CUSTOMER);
    expect(telegram.downloads).toHaveLength(1);

    await new Promise((resolve) => setTimeout(resolve, 5));
    const changed = png('two');
    offerPhoto('u2', changed);
    const again = await loginAs(ctx.app, CUSTOMER);
    expect(telegram.downloads).toHaveLength(2);
    expect(await avatarVersion(again)).toBeGreaterThan(firstVersion as number);
    const served = await again.get(`${PREFIX}/account/avatar`).expect(200);
    expect(Buffer.from(served.body).equals(changed)).toBe(true);
    expect(await ctx.prisma.userAvatar.count()).toBe(1);
  });

  it('is removed when the Telegram account no longer has a photo', async () => {
    offerPhoto('u1', png('one'));
    await loginAs(ctx.app, CUSTOMER);
    telegram.profilePhoto = null;

    const client = await loginAs(ctx.app, CUSTOMER);
    expect(await avatarVersion(client)).toBeNull();
    await client.get(`${PREFIX}/account/avatar`).expect(404);
    expect(await ctx.prisma.userAvatar.count()).toBe(0);
  });

  it('keeps the previous photo when the new download is not a usable image', async () => {
    offerPhoto('u1', png('good'));
    const client = await loginAs(ctx.app, CUSTOMER);
    const version = await avatarVersion(client);

    offerPhoto('u2', Buffer.from('<html><script>alert(1)</script></html>'));
    const again = await loginAs(ctx.app, CUSTOMER);
    expect(await avatarVersion(again)).toBe(version);
  });

  it.each([
    ['an HTML page', Buffer.from('<html><script>alert(1)</script></html>')],
    ['an SVG image', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')],
    ['an image over 512 KB', png('big', 600 * 1024)],
  ])('is ignored when the file is %s', async (_label, bytes) => {
    offerPhoto('u1', bytes);
    const client = await loginAs(ctx.app, CUSTOMER);
    expect(await avatarVersion(client)).toBeNull();
    await client.get(`${PREFIX}/account/avatar`).expect(404);
  });

  it('does not block the login when Telegram fails', async () => {
    telegram.getProfilePhoto = async () => {
      throw new Error('Telegram is down');
    };
    try {
      const client = await loginAs(ctx.app, CUSTOMER);
      expect(await avatarVersion(client)).toBeNull();
    } finally {
      delete (telegram as { getProfilePhoto?: unknown }).getProfilePhoto;
    }
  });

  it('is removed together with the user record', async () => {
    offerPhoto('u1', png('bye'));
    await loginAs(ctx.app, CUSTOMER);
    expect(await ctx.prisma.userAvatar.count()).toBe(1);

    await ctx.prisma.user.delete({ where: { id: await userId(CUSTOMER.telegramId) } });
    expect(await ctx.prisma.userAvatar.count()).toBe(0);
  });

  describe('from a picture URL (site login)', () => {
    const PICTURE = 'https://cdn4.telesco.pe/file/portrait.jpg';
    let avatars: AvatarService;
    let id: string;

    beforeEach(async () => {
      avatars = ctx.app.get(AvatarService);
      await loginAs(ctx.app, CUSTOMER);
      id = await userId(CUSTOMER.telegramId);
    });

    const respond = (body: Buffer | string, init: ResponseInit = { status: 200 }) =>
      jest
        .spyOn(globalThis, 'fetch')
        .mockImplementation(async () => new Response(new Uint8Array(Buffer.from(body)), init));

    it('downloads, validates and stores the picture once', async () => {
      const spy = respond(jpeg('url-photo'));
      await avatars.syncFromPicture(id, PICTURE);
      await avatars.syncFromPicture(id, PICTURE);

      expect(spy).toHaveBeenCalledTimes(1);
      const stored = await ctx.prisma.userAvatar.findUniqueOrThrow({ where: { userId: id } });
      expect(stored.contentType).toBe('image/jpeg');
      expect((await ctx.prisma.user.findUniqueOrThrow({ where: { id } })).avatarUpdatedAt).not.toBeNull();
    });

    it('never fetches addresses outside the Telegram hosts', async () => {
      const spy = respond(jpeg('x'));
      for (const url of [
        'https://evil.example/p.jpg',
        'http://cdn4.telesco.pe/p.jpg',
        'https://127.0.0.1/p.jpg',
        'https://telesco.pe.evil.example/p.jpg',
      ]) {
        await avatars.syncFromPicture(id, url);
      }
      expect(spy).not.toHaveBeenCalled();
      expect(await ctx.prisma.userAvatar.count()).toBe(0);
    });

    it('does not follow a redirect to another host', async () => {
      const spy = jest
        .spyOn(globalThis, 'fetch')
        .mockImplementation(
          async () =>
            new Response(null, { status: 302, headers: { location: 'https://evil.example/p.jpg' } }),
        );
      await avatars.syncFromPicture(id, PICTURE);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(await ctx.prisma.userAvatar.count()).toBe(0);
    });

    it('follows a redirect that stays on a Telegram host', async () => {
      const spy = jest
        .spyOn(globalThis, 'fetch')
        .mockImplementationOnce(
          async () =>
            new Response(null, { status: 302, headers: { location: 'https://cdn5.telesco.pe/p.jpg' } }),
        )
        .mockImplementationOnce(
          async () => new Response(new Uint8Array(jpeg('redirected')), { status: 200 }),
        );
      await avatars.syncFromPicture(id, PICTURE);
      expect(spy).toHaveBeenCalledTimes(2);
      expect(await ctx.prisma.userAvatar.count()).toBe(1);
    });

    it.each([
      ['a non-image body', Buffer.from('<html></html>'), { status: 200 }],
      ['an error status', jpeg('x'), { status: 404 }],
      [
        'a declared size over the limit',
        jpeg('x'),
        { status: 200, headers: { 'content-length': String(2 * 1024 * 1024) } },
      ],
    ])('stores nothing for %s', async (_label, body, init) => {
      respond(body, init);
      await avatars.syncFromPicture(id, PICTURE);
      expect(await ctx.prisma.userAvatar.count()).toBe(0);
    });

    it('removes the stored photo when the profile has no picture any more', async () => {
      respond(jpeg('url-photo'));
      await avatars.syncFromPicture(id, PICTURE);
      expect(await ctx.prisma.userAvatar.count()).toBe(1);

      await avatars.syncFromPicture(id, undefined);
      expect(await ctx.prisma.userAvatar.count()).toBe(0);
      expect((await ctx.prisma.user.findUniqueOrThrow({ where: { id } })).avatarUpdatedAt).toBeNull();
    });

    it('survives a network failure', async () => {
      jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
      await expect(avatars.syncFromPicture(id, PICTURE)).resolves.toBeUndefined();
      expect(await ctx.prisma.userAvatar.count()).toBe(0);
    });
  });
});
