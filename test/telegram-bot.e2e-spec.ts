import { startTokenFrom } from './helpers/auth';
import { createTestApp, type TestApp } from './helpers/app';
import { TestClient } from './helpers/client';
import { resetUserData } from './helpers/db';
import { FakeTelegramApi } from './helpers/fake-telegram';
import { waitFor } from './helpers/wait';
import { TelegramApi } from '../src/telegram/telegram-api.service';

const PREFIX = '/api/v1';
const SECRET = 'webhook_secret_for_tests_1234567890';
const SECRET_HEADER = 'x-telegram-bot-api-secret-token';
const LOCAL_SITE = 'http://localhost:3000';
const CHROME_ON_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0 Safari/537.36';

interface Sender {
  id: number;
  first_name: string;
  username?: string;
  language_code?: string;
}

const IRYNA: Sender = { id: 555, first_name: 'Ірина' };

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

const linksIn = (text: string): string[] => [...text.matchAll(/<a href="([^"]+)">/g)].map((match) => match[1]);

const legalLinks = (site: string, prefix = '') => [`${site}${prefix}/legal/terms`, `${site}${prefix}/legal/privacy`];

const privateText = (updateId: number, from: Sender, text: string) => ({
  update_id: updateId,
  message: { message_id: updateId, from, chat: { id: from.id, type: 'private' }, text },
});

const callback = (updateId: number, from: Sender, data: string) => ({
  update_id: updateId,
  callback_query: {
    id: `cb-${updateId}`,
    from,
    data,
    message: { message_id: 77, chat: { id: from.id, type: 'private' } },
  },
});

const webhookEnv = (extra: Record<string, string> = {}) => ({
  TELEGRAM_UPDATES_MODE: 'webhook',
  TELEGRAM_BOT_TOKEN: '123456:TEST_TOKEN',
  TELEGRAM_WEBHOOK_SECRET: SECRET,
  TELEGRAM_DEV_SIMULATOR: 'false',
  ...extra,
});

describe('Telegram login (bot flow through the webhook)', () => {
  let ctx: TestApp;
  const telegram = new FakeTelegramApi();

  beforeAll(async () => {
    ctx = await createTestApp({
      env: webhookEnv(),
      customize: (builder) => builder.overrideProvider(TelegramApi).useValue(telegram),
    });
  });
  afterAll(() => ctx.close());
  beforeEach(async () => {
    await resetUserData(ctx.prisma);
    telegram.sent = [];
    telegram.edited = [];
    telegram.answered = [];
  });

  const webhook = (client: TestClient, body: unknown) =>
    client
      .post(`${PREFIX}/telegram/webhook`)
      .set(SECRET_HEADER, SECRET)
      .send(body as object);

  async function beginLogin(
    client: TestClient,
    from: Sender = IRYNA,
    start: { locale?: string; userAgent?: string } = {},
  ) {
    let request = client.post(`${PREFIX}/auth/telegram/start`);
    if (start.userAgent) request = request.set('User-Agent', start.userAgent);
    const started = await request.send(start.locale ? { locale: start.locale } : {}).expect(200);
    await webhook(client, privateText(1, from, `/start ${startTokenFrom(started.body.deepLink)}`)).expect(
      200,
    );
    const prompt = await waitFor(() => telegram.sent.find((message) => message.chatId === from.id));
    const buttons = prompt.keyboard?.flat() ?? [];
    const confirmData = buttons.find((button) => button.callback_data?.endsWith(':y'))?.callback_data;
    const declineData = buttons.find((button) => button.callback_data?.endsWith(':n'))?.callback_data;
    return {
      prompt,
      confirmData: confirmData!,
      declineData: declineData!,
      loginId: started.body.loginId as string,
    };
  }

  const buttonTexts = (keyboard: Array<Array<{ text: string }>> | undefined) =>
    keyboard?.map((row) => row.map((button) => button.text));

  it('registered the webhook with the secret at boot and left the bot profile alone in tests', () => {
    const call = telegram.calls.find((entry) => entry.method === 'setWebhook');
    expect(call?.payload).toMatchObject({
      secret_token: SECRET,
      url: 'http://localhost:4000/api/v1/telegram/webhook',
    });
    expect(telegram.calls.filter((entry) => entry.method.startsWith('setMy'))).toEqual([]);
  });

  it('rejects webhook calls with a missing or wrong secret', async () => {
    const client = new TestClient(ctx.app);
    await client.post(`${PREFIX}/telegram/webhook`).send({ update_id: 1 }).expect(403);
    await client
      .post(`${PREFIX}/telegram/webhook`)
      .set(SECRET_HEADER, 'wrong_secret_value_wrong_secret')
      .send({ update_id: 1 })
      .expect(403);
  });

  it('is not reachable through the dev simulator when it is switched off', async () => {
    const client = new TestClient(ctx.app);
    await client
      .post(`${PREFIX}/dev/telegram/confirm`)
      .send({ startToken: 'x'.repeat(32), telegramId: '1', firstName: 'A' })
      .expect(404);
  });

  it('shows a confirmation prompt with the device, then signs in on approval', async () => {
    const client = new TestClient(ctx.app);
    const { prompt, confirmData } = await beginLogin(client, IRYNA, { userAgent: CHROME_ON_MAC });

    expect(prompt.text.split('\n')[0]).toBe('<b>Signing in to Fonqo?</b>');
    expect(prompt.text).toContain('Sign-in request from: <b>Chrome, macOS</b>.');
    expect(buttonTexts(prompt.keyboard)).toEqual([['Confirm sign-in'], ['Cancel']]);

    expect((await client.post(`${PREFIX}/auth/telegram/claim`).expect(200)).body.status).toBe('pending');

    await webhook(client, callback(2, IRYNA, confirmData)).expect(200);
    const edit = await waitFor(() => telegram.edited[0]);
    expect(edit.text).toContain('Confirmed. Go back to the website to finish signing in.');
    expect(telegram.answered).toContain('cb-2');

    const claimed = await client.post(`${PREFIX}/auth/telegram/claim`).expect(200);
    expect(claimed.body.status).toBe('confirmed');
    expect(claimed.body.user.name).toBe('Ірина');
    expect(await ctx.prisma.user.findFirstOrThrow()).toMatchObject({ languageCode: null, locale: null });
  });

  it.each<[string, string]>([
    ['curl/8.0', 'unknown device'],
    ['Mozilla/5.0 (X11; Linux x86_64)', 'unknown browser, Linux'],
    ['Mozilla/5.0 Firefox/130.0', 'Firefox, unknown system'],
  ])('names what it cannot recognise in the user agent %p', async (userAgent, label) => {
    const { prompt } = await beginLogin(new TestClient(ctx.app), IRYNA, { userAgent });
    expect(prompt.text).toContain(`<b>${label}</b>`);
  });

  it('still delivers the prompt when the site address is not public, linking the site in the text instead of a button Telegram would reject', async () => {
    const client = new TestClient(ctx.app);
    const { prompt, confirmData } = await beginLogin(client);

    expect(prompt.keyboard?.flat().some((button) => button.url)).toBe(false);
    expect(linksIn(prompt.text)).toEqual(legalLinks(LOCAL_SITE));

    await webhook(client, callback(2, IRYNA, confirmData)).expect(200);
    const edit = await waitFor(() => telegram.edited[0]);
    expect(edit.keyboard).toBeUndefined();
    expect(edit.text).toContain(`<a href="${LOCAL_SITE}/?login=telegram">Open Fonqo</a>`);
  });

  describe('language', () => {
    it('asks and confirms in the language of the site the login started from, even if Telegram speaks another one', async () => {
      const client = new TestClient(ctx.app);
      const from: Sender = { ...IRYNA, language_code: 'uk' };
      const { prompt, confirmData } = await beginLogin(client, from, {
        locale: 'de',
        userAgent: CHROME_ON_MAC,
      });

      expect(prompt.text.split('\n')[0]).toBe('<b>Melden Sie sich bei Fonqo an?</b>');
      expect(prompt.text).toContain('Anmeldeanfrage von: <b>Chrome, macOS</b>.');
      expect(buttonTexts(prompt.keyboard)).toEqual([['Anmeldung bestätigen'], ['Abbrechen']]);

      await webhook(client, callback(2, from, confirmData)).expect(200);
      const edit = await waitFor(() => telegram.edited[0]);
      expect(edit.text).toBe(
        `Bestätigt. Kehren Sie zur Website zurück, um die Anmeldung abzuschließen.\n\n<a href="${LOCAL_SITE}/de?login=telegram">Fonqo öffnen</a>`,
      );

      await client.post(`${PREFIX}/auth/telegram/claim`).expect(200);
      expect(await ctx.prisma.user.findFirstOrThrow()).toMatchObject({ languageCode: 'uk', locale: 'de' });
    });

    it('falls back to the Telegram language when the site sent none', async () => {
      const client = new TestClient(ctx.app);
      const from: Sender = { ...IRYNA, language_code: 'uk' };
      const { prompt, declineData } = await beginLogin(client, from);

      expect(prompt.text.split('\n')[0]).toBe('<b>Ви входите в Fonqo?</b>');
      expect(prompt.text).toContain('Запит на вхід із пристрою: <b>невідомий пристрій</b>.');
      expect(buttonTexts(prompt.keyboard)).toEqual([['Підтвердити вхід'], ['Скасувати']]);

      await webhook(client, callback(2, from, declineData)).expect(200);
      const edit = await waitFor(() => telegram.edited[0]);
      expect(edit.text).toBe('Вхід скасовано. Якщо це були не ви, нічого робити не потрібно.');
    });

    it('uses English for a Telegram language the site does not offer', async () => {
      const { prompt } = await beginLogin(new TestClient(ctx.app), { ...IRYNA, language_code: 'pt-br' });
      expect(prompt.text.split('\n')[0]).toBe('<b>Signing in to Fonqo?</b>');
      expect(buttonTexts(prompt.keyboard)).toEqual([['Confirm sign-in'], ['Cancel']]);
    });

    it('tells the user the time ran out, in the language of the site', async () => {
      const client = new TestClient(ctx.app);
      const { confirmData } = await beginLogin(client, IRYNA, { locale: 'it' });
      await ctx.prisma.telegramLogin.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });

      await webhook(client, callback(2, IRYNA, confirmData)).expect(200);
      const edit = await waitFor(() => telegram.edited[0]);
      expect(edit.text).toBe('Il tempo per confermare è scaduto. Torna sul sito e riprova.');
      expect(edit.keyboard).toBeUndefined();
      expect((await client.post(`${PREFIX}/auth/telegram/claim`).expect(200)).body.status).toBe('expired');
    });

    it('answers a made-up start token in the Telegram language', async () => {
      const client = new TestClient(ctx.app);
      await webhook(
        client,
        privateText(5, { ...IRYNA, language_code: 'de' }, `/start ${'x'.repeat(32)}`),
      ).expect(200);
      const reply = await waitFor(() => telegram.sent[0]);
      expect(reply.text).toBe(
        'Dieser Link ist nicht mehr gültig. Kehren Sie zur Website zurück und starten Sie die Anmeldung neu.',
      );
      expect(reply.keyboard).toBeUndefined();
    });
  });

  it('cancels the login when the user answers "not me"', async () => {
    const client = new TestClient(ctx.app);
    const { declineData } = await beginLogin(client);

    await webhook(client, callback(3, IRYNA, declineData)).expect(200);
    const edit = await waitFor(() => telegram.edited[0]);
    expect(edit.text).toBe("Sign-in cancelled. If this wasn't you, there's nothing else to do.");
    expect(edit.keyboard).toBeUndefined();

    expect((await client.post(`${PREFIX}/auth/telegram/claim`).expect(200)).body.status).toBe('cancelled');
  });

  it.each<[string, string | undefined, string]>([
    ['English', undefined, 'This link is no longer valid.'],
    ['Ukrainian', 'uk', 'Це посилання вже не діє.'],
  ])(
    'ignores a confirmation pressed by a different Telegram account, answering in its language (%s)',
    async (_name, language, text) => {
      const client = new TestClient(ctx.app);
      const { confirmData } = await beginLogin(client, IRYNA, { locale: 'de' });

      await webhook(
        client,
        callback(4, { id: 556, first_name: 'Зловмисник', language_code: language }, confirmData),
      ).expect(200);
      const edit = await waitFor(() => telegram.edited[0]);
      expect(edit.text).toContain(text);

      expect((await client.post(`${PREFIX}/auth/telegram/claim`).expect(200)).body.status).toBe('pending');
    },
  );

  it.each<[string, string | undefined, string]>([
    ['the language of the site', 'fr', 'Ce lien a déjà été utilisé.'],
    ['the Telegram language without a site language', undefined, 'Це посилання вже використано.'],
  ])('refuses a forwarded link that another account already opened, in %s', async (_name, locale, text) => {
    const client = new TestClient(ctx.app);
    const started = await client
      .post(`${PREFIX}/auth/telegram/start`)
      .send(locale ? { locale } : {})
      .expect(200);
    const token = startTokenFrom(started.body.deepLink);

    await webhook(client, privateText(10, IRYNA, `/start ${token}`)).expect(200);
    await waitFor(() => telegram.sent.find((message) => message.chatId === IRYNA.id));
    await webhook(
      client,
      privateText(11, { id: 556, first_name: 'Дмитро', language_code: 'uk' }, `/start ${token}`),
    ).expect(200);
    const refusal = await waitFor(() => telegram.sent.find((message) => message.chatId === 556));
    expect(refusal.text).toBe(text);
  });

  it('ignores group chats, bots and malformed payloads without crashing', async () => {
    const client = new TestClient(ctx.app);
    const started = await client.post(`${PREFIX}/auth/telegram/start`).expect(200);
    const token = startTokenFrom(started.body.deepLink);

    await webhook(client, {
      update_id: 20,
      message: {
        message_id: 1,
        from: { id: 9, first_name: 'Group' },
        chat: { id: -100, type: 'supergroup' },
        text: `/start ${token}`,
      },
    }).expect(200);
    await webhook(client, {
      update_id: 21,
      message: {
        message_id: 2,
        from: { id: 10, first_name: 'Bot', is_bot: true },
        chat: { id: 10, type: 'private' },
        text: `/start ${token}`,
      },
    }).expect(200);
    await webhook(client, { nonsense: true }).expect(200);
    await webhook(client, [] as unknown).expect(200);
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(telegram.sent).toHaveLength(0);
    expect((await client.post(`${PREFIX}/auth/telegram/claim`).expect(200)).body.status).toBe('pending');
  });

  it('answers a plain /start with a greeting and unknown text with help', async () => {
    const client = new TestClient(ctx.app);
    const from: Sender = { id: 777, first_name: 'Марія' };
    await webhook(client, privateText(30, from, '/start')).expect(200);
    const greeting = await waitFor(() => telegram.sent[0]);
    expect(greeting.text.startsWith("Hi! I'm the Fonqo bot. Tap “Open Fonqo”")).toBe(true);
    expect(greeting.text).toContain('The link is valid for 15 minutes.');
    expect(greeting.text).toMatch(
      /<a href="http:\/\/localhost:3000\/#login=[A-Za-z0-9_-]{43}">Open Fonqo<\/a>$/,
    );
    expect(greeting.keyboard).toBeUndefined();

    await webhook(client, privateText(31, from, 'привіт')).expect(200);
    const help = await waitFor(() => telegram.sent[1]);
    expect(help.text.startsWith('Tap “Open Fonqo” and we')).toBe(true);
    expect(help.text).not.toContain('Hi!');
    expect(help.text).toMatch(/#login=[A-Za-z0-9_-]{43}/);
  });

  it.each<[string | undefined, string, string, string]>([
    ['uk', 'Привіт! Я бот Fonqo. Натисніть «Відкрити Fonqo»', '/uk', 'Відкрити Fonqo'],
    ['de', 'Hallo! Ich bin der Fonqo-Bot. Tippen Sie auf „Fonqo öffnen“', '/de', 'Fonqo öffnen'],
    ['nb', 'Hei! Jeg er Fonqo-boten. Trykk på «Åpne Fonqo»', '/no', 'Åpne Fonqo'],
    ['pt-br', "Hi! I'm the Fonqo bot. Tap “Open Fonqo”", '/', 'Open Fonqo'],
    [undefined, "Hi! I'm the Fonqo bot. Tap “Open Fonqo”", '/', 'Open Fonqo'],
  ])(
    'greets a Telegram user with language %p in their language and links that version of the site',
    async (language, lead, path, label) => {
      const client = new TestClient(ctx.app);
      await webhook(
        client,
        privateText(32, { id: 778, first_name: 'Марко', language_code: language }, '/start'),
      ).expect(200);
      const greeting = await waitFor(() => telegram.sent[0]);
      expect(greeting.text.startsWith(lead)).toBe(true);
      expect(greeting.text).toMatch(
        new RegExp(`<a href="${escapeRegExp(`${LOCAL_SITE}${path}`)}#login=[A-Za-z0-9_-]{43}">${label}</a>$`),
      );
    },
  );

  describe('login link from a direct /start', () => {
    const from: Sender = { id: 888, first_name: 'Оксана', username: 'oksana', language_code: 'uk' };
    const tokenFrom = (text: string) => /#login=([A-Za-z0-9_-]+)/.exec(text)?.[1] as string;

    async function linkToken(client: TestClient, updateId: number): Promise<string> {
      const before = telegram.sent.length;
      await webhook(client, privateText(updateId, from, '/start')).expect(200);
      const greeting = await waitFor(() =>
        telegram.sent
          .slice(before)
          .find((message) => message.chatId === from.id && message.text.includes('#login=')),
      );
      return tokenFrom(greeting.text);
    }

    it('signs a new user in once, keeping the Telegram language but no site language', async () => {
      const bot = new TestClient(ctx.app);
      const token = await linkToken(bot, 50);

      const browser = new TestClient(ctx.app);
      const response = await browser.post(`${PREFIX}/auth/telegram/link`).send({ token }).expect(200);
      expect(response.body.user.name).toBe('Оксана');
      expect((await browser.get(`${PREFIX}/auth/session`).expect(200)).body.user.name).toBe('Оксана');
      expect(await ctx.prisma.user.findFirstOrThrow()).toMatchObject({
        telegramUsername: 'oksana',
        languageCode: 'uk',
        locale: null,
      });

      const reused = await new TestClient(ctx.app)
        .post(`${PREFIX}/auth/telegram/link`)
        .send({ token })
        .expect(401);
      expect(reused.body.code).toBe('login_link_invalid');
    });

    it('gives a fresh link on every /start, each one signing in the same account', async () => {
      const client = new TestClient(ctx.app);
      const first = await linkToken(client, 60);
      const second = await linkToken(client, 61);
      expect(second).not.toBe(first);

      await new TestClient(ctx.app).post(`${PREFIX}/auth/telegram/link`).send({ token: first }).expect(200);
      await new TestClient(ctx.app).post(`${PREFIX}/auth/telegram/link`).send({ token: second }).expect(200);
      expect(await ctx.prisma.user.count()).toBe(1);
      expect(await ctx.prisma.session.count()).toBe(2);
    });

    it('refuses an expired link and a made-up one', async () => {
      const client = new TestClient(ctx.app);
      const token = await linkToken(client, 70);
      await ctx.prisma.telegramLoginLink.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });

      expect((await client.post(`${PREFIX}/auth/telegram/link`).send({ token }).expect(401)).body.code).toBe(
        'login_link_invalid',
      );
      await client
        .post(`${PREFIX}/auth/telegram/link`)
        .send({ token: 'x'.repeat(43) })
        .expect(401);
      await client.post(`${PREFIX}/auth/telegram/link`).send({ token: 'short' }).expect(422);
      expect((await client.get(`${PREFIX}/auth/session`).expect(200)).body.user).toBeNull();
    });
  });

  it('escapes HTML in values echoed back to the user', async () => {
    const client = new TestClient(ctx.app);
    const started = await client
      .post(`${PREFIX}/auth/telegram/start`)
      .set('User-Agent', 'Mozilla/5.0 (Macintosh) <script>alert(1)</script>')
      .expect(200);
    await webhook(client, privateText(40, IRYNA, `/start ${startTokenFrom(started.body.deepLink)}`)).expect(
      200,
    );
    const prompt = await waitFor(() => telegram.sent[0]);
    expect(prompt.text).not.toContain('<script>');
    expect(prompt.text).toContain('<b>unknown browser, macOS</b>');
  });
});

function describeBotButtons(appUrl: string): void {
  describe(`Telegram login bot messages with buttons at ${appUrl}`, () => {
    let ctx: TestApp;
    const telegram = new FakeTelegramApi();

    beforeAll(async () => {
      ctx = await createTestApp({
        env: webhookEnv({ PUBLIC_APP_URL: appUrl }),
        customize: (builder) => builder.overrideProvider(TelegramApi).useValue(telegram),
      });
    });
    afterAll(() => ctx.close());
    beforeEach(async () => {
      await resetUserData(ctx.prisma);
      telegram.sent = [];
      telegram.edited = [];
    });

    const send = (client: TestClient, body: unknown) =>
      client
        .post(`${PREFIX}/telegram/webhook`)
        .set(SECRET_HEADER, SECRET)
        .send(body as object)
        .expect(200);

    async function prompt(client: TestClient, locale?: string) {
      const started = await client
        .post(`${PREFIX}/auth/telegram/start`)
        .send(locale ? { locale } : {})
        .expect(200);
      await send(client, privateText(1, IRYNA, `/start ${startTokenFrom(started.body.deepLink)}`));
      return waitFor(() => telegram.sent.find((message) => message.chatId === IRYNA.id));
    }

    it('keeps the prompt free of links and offers to open the site after the confirmation', async () => {
      const client = new TestClient(ctx.app);
      const first = await prompt(client);

      expect(first.keyboard?.map((row) => row.map((button) => button.text))).toEqual([
        ['Confirm sign-in'],
        ['Cancel'],
      ]);
      expect(linksIn(first.text)).toEqual(legalLinks(appUrl));
      expect(first.text).toContain('By confirming the sign-in, you agree to the');

      const confirm = first.keyboard?.[0][0].callback_data as string;
      await send(client, callback(2, IRYNA, confirm));
      const edit = await waitFor(() => telegram.edited[0]);
      expect(edit.text).toBe('Confirmed. Go back to the website to finish signing in.');
      expect(edit.keyboard).toEqual([[{ text: 'Open Fonqo', url: `${appUrl}/?login=telegram` }]]);
    });

    it('opens the language version of the site the login came from', async () => {
      const client = new TestClient(ctx.app);
      const first = await prompt(client, 'fr');
      const confirm = first.keyboard?.[0][0].callback_data as string;
      await send(client, callback(2, IRYNA, confirm));
      const edit = await waitFor(() => telegram.edited[0]);
      expect(edit.text).toBe('C’est confirmé. Revenez sur le site pour terminer la connexion.');
      expect(edit.keyboard).toEqual([[{ text: 'Ouvrir Fonqo', url: `${appUrl}/fr?login=telegram` }]]);
    });

    it.each<[string | undefined, string, string]>([
      [undefined, '/', 'Open Fonqo'],
      ['sv', '/sv', 'Öppna Fonqo'],
    ])(
      'offers a site button with the greeting and the help when the bot is opened directly (language %p)',
      async (language, path, label) => {
        const client = new TestClient(ctx.app);
        const from: Sender = { ...IRYNA, language_code: language };
        await send(client, privateText(5, from, '/start'));
        const greeting = await waitFor(() => telegram.sent[0]);
        expect(greeting.text).not.toContain('#login=');
        expect(linksIn(greeting.text)).toEqual(legalLinks(appUrl, path === '/' ? '' : path));
        expect(greeting.keyboard?.[0][0].text).toBe(label);
        expect(greeting.keyboard?.[0][0].url).toMatch(
          new RegExp(`^${escapeRegExp(`${appUrl}${path}`)}#login=[A-Za-z0-9_-]{43}$`),
        );

        await send(client, privateText(6, from, 'hello'));
        const help = await waitFor(() => telegram.sent[1]);
        expect(help.keyboard?.[0][0].url).toMatch(/#login=[A-Za-z0-9_-]{43}$/);
        expect(help.keyboard?.[0][0].url).not.toBe(greeting.keyboard?.[0][0].url);
      },
    );

    it('shows the legal consent only to people who have no account yet', async () => {
      const client = new TestClient(ctx.app);
      const first = await prompt(client, 'de');
      expect(linksIn(first.text)).toEqual(legalLinks(appUrl, '/de'));
      expect(first.text).toContain('Mit der Bestätigung stimmen Sie den');
      await send(client, callback(2, IRYNA, first.keyboard?.[0][0].callback_data as string));
      await waitFor(() => telegram.edited[0]);
      await client.post(`${PREFIX}/auth/telegram/claim`).expect(200);

      telegram.sent.length = 0;
      const again = await prompt(new TestClient(ctx.app), 'de');
      expect(linksIn(again.text)).toEqual([]);

      await send(client, privateText(9, { ...IRYNA, language_code: 'de' }, '/start'));
      const greeting = await waitFor(() => telegram.sent.find((message) => message.text.startsWith('Hallo')));
      expect(linksIn(greeting.text)).toEqual([]);
    });

    it('shows no site button after a cancelled login', async () => {
      const client = new TestClient(ctx.app);
      const first = await prompt(client);
      const decline = first.keyboard?.[1][0].callback_data as string;
      await send(client, callback(3, IRYNA, decline));
      const edit = await waitFor(() => telegram.edited[0]);
      expect(edit.text).toContain('Sign-in cancelled.');
      expect(edit.keyboard).toBeUndefined();
    });
  });
}

describeBotButtons('https://fonqo.example');
describeBotButtons('http://127.0.0.1:3000');
