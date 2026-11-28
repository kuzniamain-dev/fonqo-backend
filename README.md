# fonqo-backend

API for the Fonqo shop (fonqo.shop): Telegram bot login, sessions, partner referrals, and the admin API (users, partners, Telegram broadcasts).

NestJS 12 · Prisma 7 (`prisma-client` generator, `@prisma/adapter-pg`) · PostgreSQL 17 · TypeScript 6 · Jest 30 · Node 24.

## How it fits together

```
browser ──► fonqo.shop (Cloudflare → Fly app fonqo-web, Next.js)
              │  /api/v1/*  is proxied by src/app/api/v1/[...path]/route.ts
              ▼  (adds x-origin-secret and the visitor IP)
            fonqo-api (this repo, Fly private network: fonqo-api.internal:3000)
              │
              ▼
            fonqo-db (Fly Postgres, fonqo-db.flycast)

Telegram ──► https://fonqo.shop/api/v1/telegram/webhook  (same proxy)
```

- The browser only talks to fonqo.shop. Cookies (`fonqo_session`, `fonqo_session_login`) are first-party, so no CORS setup is needed.
- In production the API rejects every request without the `x-origin-secret` header (`ORIGIN_SHARED_SECRET`). The same secret is set on fonqo-web. The API has no public services; fonqo-web reaches it over Fly's private network.
- The Telegram webhook goes through the site proxy as well (`PUBLIC_API_URL=https://fonqo.shop`).

## Telegram login

1. The site calls `POST /auth/telegram/start` (with the site locale and a pending referral code). The API sets a short-lived login cookie and returns a `t.me/fonqo_bot?start=<token>` link.
2. The user presses Start. The bot asks "Signing in to Fonqo?" with the device (browser, system) and Confirm / Cancel buttons, in the site's language.
3. The site polls `POST /auth/telegram/claim`. After the confirmation it receives the session cookie.

Opening the bot directly (`/start` without a token, or any message) replies with an "Open Fonqo" button: a one-time `fonqo.shop/#login=<token>` link (valid 15 minutes) that the site redeems with `POST /auth/telegram/link`.

The bot speaks the 10 site languages (en, sv, de, fr, it, es, no, da, nl, uk; `src/telegram/telegram.copy.ts`). The login prompt and its result follow the language of the site the login started on; direct messages follow the user's Telegram language; everything else falls back to English. People without an account also get links to the terms and privacy pages. On start the API sets the bot's command list and descriptions for every language.

Admins are the Telegram usernames in `ADMIN_TELEGRAM_USERNAMES`. Roles are synced on every login and at boot.

## API

All routes are under `/api/v1`. Swagger UI is at `/api/docs` outside production.

| Area | Routes |
| --- | --- |
| Auth | `GET /auth/methods`, `POST /auth/telegram/start`, `POST /auth/telegram/claim`, `POST /auth/telegram/link`, `GET /auth/session`, `POST /auth/logout` |
| Account | `GET /account/avatar` (Telegram profile photo) |
| Referrals | `POST /referrals/visits`, `GET /partner`, `GET /partner/referrals` |
| Admin: users | `GET /admin/users` (search, `status` = all/active/inactive/referred, sort, pages, `referrerId`), `GET /admin/users/stats`, `GET /admin/users/:id/avatar` |
| Admin: partners | `GET /admin/partners`, `PUT /admin/partners/:userId`, `DELETE /admin/partners/:userId` |
| Admin: broadcasts | `GET /admin/broadcasts/audience`, `POST /admin/broadcasts/media`, `POST /admin/broadcasts/test`, `GET /admin/broadcasts`, `POST /admin/broadcasts`, `POST /admin/broadcasts/:id/cancel`, `POST /admin/broadcasts/:id/resume` |
| Bot | `POST /telegram/webhook` (secret header), `POST /dev/telegram/confirm` (dev simulator only) |
| Health | `GET /health` |

Errors are `{ statusCode, code, message, details? }`: an English `code` and a Ukrainian `message`. The public site shows its own translated text by `code`; the admin panel shows `message`.

"Active" means seen in the last 30 days (a login or a session used). Broadcasts snapshot the audience when they start, send at about 25 messages a second, retry temporary failures, mark blocked users as unreachable and can be cancelled or resumed.

## Local development

Requires Node 24 and PostgreSQL 16+ binaries (Homebrew `postgresql@17`), or Docker.

```bash
npm install
npm run db:up            # isolated Postgres on 127.0.0.1:5434, creates .env with a random local password
npx prisma migrate dev   # apply migrations to the fonqo database
npm run start:dev        # http://localhost:4000 (Swagger at /api/docs)
```

Run the site (`../fonqo`, `npm run dev`) on http://localhost:3000. Its `/api/v1/*` route proxies to http://localhost:4000 by default (`API_ORIGIN`).

Locally the bot is off and `TELEGRAM_DEV_SIMULATOR=true`: the site's login dialog shows test personas that confirm a login without Telegram. `fonqo_admin_dev` is an admin when it is listed in `ADMIN_TELEGRAM_USERNAMES`. Don't run the real bot in polling mode against the production token: polling removes the production webhook.

Checks:

```bash
npm run typecheck
npm test             # unit tests
npm run test:e2e     # end-to-end tests against the fonqo_test database
```

The e2e runner refuses any database whose name does not contain "test".

## Configuration

See `.env.example`. In production the config refuses to boot unless Telegram runs in webhook mode with a webhook secret, there is at least one admin, `ORIGIN_SHARED_SECRET` is set, URLs use https, rate limiting is on and the dev simulator is off.

Public values live in `fly.toml` `[env]`. Secrets on the `fonqo-api` Fly app: `DATABASE_URL` (set by `fly postgres attach`), `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `ORIGIN_SHARED_SECRET`, `ADMIN_TELEGRAM_USERNAMES`. `ORIGIN_SHARED_SECRET` must be identical on `fonqo-web`.

## Deploy (Fly.io, region fra)

| App | What |
| --- | --- |
| `fonqo-api` | this API, one always-on machine (shared-cpu-1x, 512 MB), private only |
| `fonqo-db` | Fly Postgres, single node, 1 GB volume |
| `fonqo-web` | the Next.js site, `API_ORIGIN=http://fonqo-api.internal:3000` |

```bash
npm run deploy:prod   # fly deploy -a fonqo-api --ha=false --remote-only
npm run logs:prod
```

Migrations run automatically before each release (`release_command = "npx prisma migrate deploy"`). Write migrations so the previous API version keeps working while a deploy rolls out.

Change a secret: `fly secrets set NAME=value -a fonqo-api` (restarts the machine). Change the admins the same way with `ADMIN_TELEGRAM_USERNAMES`.

Database access: `fly postgres connect -a fonqo-db -d fonqo`, or `fly proxy 15432:5432 -a fonqo-db` for local tools. Fly takes daily volume snapshots (`fly volumes snapshots list`); this is an unmanaged single-node cluster, so upgrades and extra backups are up to us.

Check the bot: `getWebhookInfo` on the Bot API should show `https://fonqo.shop/api/v1/telegram/webhook` with no recent errors.
