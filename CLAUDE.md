# fonqo-backend: project instructions

Backend for the Fonqo shop. The site lives in `../fonqo` (Next.js); its `src/app/api/v1/[...path]/route.ts` proxies `/api/v1/*` here, and its admin panel (`/admin`) and login dialog are the main clients. See `README.md` for the architecture, commands and deployment.

The global rules from `~/.claude/CLAUDE.md` still apply (no Russian content anywhere, no new code comments).

## Languages

- The site has 10 locales: en (default), sv, de, fr, it, es, no, da, nl, uk. Anything the bot sends to customers is written for all 10 in `src/telegram/telegram.copy.ts`; the copy spec fails when a locale or key is missing.
- API error `message` values are Ukrainian (the admin panel shows them). The public site never shows them: it maps the English `code` to its own translations. Keep codes stable.
- Ukrainian text: address the reader as "ви", correct literary Ukrainian, no letters outside the Ukrainian alphabet, only the en dash with spaces.
- Machine values stay English: codes, field names, enums, routes, logs, commit messages.
- Never put personal data, tokens or secrets in logs or error messages.

## Architecture rules

- Modules: `auth` (bot login, link login, sessions, maintenance), `telegram` (bot, webhook, polling, dev simulator, bot profile), `users`, `avatars`, `referrals` (partner dashboard, visits), `admin` (users, partners, broadcasts), `health`. Shared code is in `src/common`.
- Authentication is a global guard: every route needs a session unless it is marked `@Public()` or `@OptionalAuth()`. Admin routes use `@Roles(UserRole.ADMIN)`. `OriginGuard` blocks cookie-carrying writes from foreign origins.
- Never return Prisma entities or `BigInt` values; map to DTOs.
- Errors are `AppError(code, message, status)`.
- Secrets only through environment variables; never commit `.env` or `.env.secrets`.
- Never run the bot in polling mode with the production token (it deletes the production webhook).
