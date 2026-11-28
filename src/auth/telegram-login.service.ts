import { Injectable } from '@nestjs/common';
import { AvatarService } from '../avatars/avatar.service';
import { AppConfig } from '../config/app-config';
import { randomToken, safeEqual, sha256Hex } from '../common/security/crypto';
import { describeDevice, type DeviceInfo } from '../common/util/device';
import { toLocale, type Locale } from '../common/i18n/locale';
import { PrismaService } from '../prisma/prisma.service';
import { normalizeReferralCode } from '../referrals/referral-code';
import { UsersService, type AuthUserRecord } from '../users/users.service';
import { SessionService } from './session.service';

const CONFIRMED_GRACE_MS = 2 * 60 * 1000;
const MAX_USER_AGENT_LENGTH = 300;
const LINK_TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,100}$/;

export const LOGIN_LINK_TTL_MINUTES = 15;

export interface TelegramSender {
  id: bigint;
  firstName: string;
  lastName?: string | null;
  username?: string | null;
  languageCode?: string | null;
}

export interface StartedLogin {
  loginId: string;
  startToken: string;
  claimSecret: string;
  expiresAt: Date;
}

export type RegisterStartResult =
  | { kind: 'invalid' }
  | { kind: 'already_used'; locale: Locale | null }
  | { kind: 'ready'; loginId: string; device: DeviceInfo; locale: Locale | null; isNewUser: boolean };

export type DecisionStatus = 'confirmed' | 'cancelled' | 'expired' | 'invalid';

export interface DecisionResult {
  status: DecisionStatus;
  locale: Locale | null;
}

export interface StartOptions {
  userAgent?: string | null;
  referralCode?: string | null;
  locale?: string | null;
}

export interface SignedIn {
  user: AuthUserRecord;
  sessionToken: string;
  sessionExpiresAt: Date;
}

export type ClaimResult =
  | { status: 'invalid' }
  | { status: 'pending'; expiresAt: Date }
  | { status: 'cancelled' }
  | { status: 'expired' }
  | ({ status: 'confirmed' } & SignedIn);

export interface LoginLink {
  token: string;
  isNewUser: boolean;
}

interface TelegramProfile {
  telegramId: bigint;
  firstName: string;
  lastName: string | null;
  username: string | null;
  languageCode: string | null;
}

@Injectable()
export class TelegramLoginService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly users: UsersService,
    private readonly sessions: SessionService,
    private readonly avatars: AvatarService,
  ) {}

  async start({ userAgent, referralCode, locale }: StartOptions = {}): Promise<StartedLogin> {
    const startToken = randomToken(24);
    const claimSecret = randomToken(32);
    const expiresAt = new Date(Date.now() + this.config.loginTtlMs);
    const device = describeDevice(userAgent ? userAgent.slice(0, MAX_USER_AGENT_LENGTH) : null);
    const login = await this.prisma.telegramLogin.create({
      data: {
        startTokenHash: sha256Hex(startToken),
        claimSecretHash: sha256Hex(claimSecret),
        deviceBrowser: device.browser,
        deviceSystem: device.system,
        locale: toLocale(locale),
        referralCode: normalizeReferralCode(referralCode),
        expiresAt,
      },
    });
    return { loginId: login.id, startToken, claimSecret, expiresAt };
  }

  async registerStart(startToken: string, sender: TelegramSender): Promise<RegisterStartResult> {
    const login = await this.prisma.telegramLogin.findUnique({ where: { startTokenHash: sha256Hex(startToken) } });
    const now = new Date();
    if (!login || login.status !== 'PENDING' || login.expiresAt <= now) return { kind: 'invalid' };
    const locale = toLocale(login.locale);
    if (login.pendingTelegramId !== null && login.pendingTelegramId !== sender.id) return { kind: 'already_used', locale };

    const claimed = await this.prisma.telegramLogin.updateMany({
      where: {
        id: login.id,
        status: 'PENDING',
        expiresAt: { gt: now },
        OR: [{ pendingTelegramId: null }, { pendingTelegramId: sender.id }],
      },
      data: { pendingTelegramId: sender.id },
    });
    if (claimed.count !== 1) return { kind: 'already_used', locale };

    const existing = await this.users.findByTelegramId(sender.id);
    return {
      kind: 'ready',
      loginId: login.id,
      device: { browser: login.deviceBrowser, system: login.deviceSystem },
      locale,
      isNewUser: existing === null,
    };
  }

  async decide(loginId: string, sender: TelegramSender, accept: boolean): Promise<DecisionResult> {
    const login = await this.prisma.telegramLogin.findUnique({ where: { id: loginId } });
    if (!login || login.status !== 'PENDING' || login.pendingTelegramId !== sender.id) return { status: 'invalid', locale: null };
    const locale = toLocale(login.locale);
    const now = new Date();
    if (login.expiresAt <= now) return { status: 'expired', locale };

    if (!accept) {
      const cancelled = await this.prisma.telegramLogin.updateMany({
        where: { id: login.id, status: 'PENDING', pendingTelegramId: sender.id },
        data: { status: 'CANCELLED' },
      });
      return { status: cancelled.count === 1 ? 'cancelled' : 'invalid', locale };
    }

    const confirmed = await this.prisma.telegramLogin.updateMany({
      where: { id: login.id, status: 'PENDING', pendingTelegramId: sender.id, expiresAt: { gt: now } },
      data: {
        status: 'CONFIRMED',
        telegramId: sender.id,
        telegramUsername: sender.username ?? null,
        firstName: sender.firstName,
        lastName: sender.lastName ?? null,
        languageCode: sender.languageCode ?? null,
        confirmedAt: now,
      },
    });
    return { status: confirmed.count === 1 ? 'confirmed' : 'expired', locale };
  }

  async claim(cookieValue: string | undefined, userAgent?: string | null): Promise<ClaimResult> {
    const parsed = this.parseCookie(cookieValue);
    if (!parsed) return { status: 'invalid' };

    const login = await this.prisma.telegramLogin.findUnique({ where: { id: parsed.loginId } });
    if (!login || !safeEqual(sha256Hex(parsed.secret), login.claimSecretHash)) return { status: 'invalid' };

    const now = new Date();
    switch (login.status) {
      case 'CONSUMED':
        return { status: 'invalid' };
      case 'CANCELLED':
        return { status: 'cancelled' };
      case 'PENDING':
        return login.expiresAt <= now ? { status: 'expired' } : { status: 'pending', expiresAt: login.expiresAt };
      case 'CONFIRMED':
        break;
    }

    if (!login.confirmedAt || now.getTime() - login.confirmedAt.getTime() > CONFIRMED_GRACE_MS) return { status: 'expired' };
    if (login.telegramId === null || login.firstName === null) return { status: 'invalid' };

    const consumed = await this.prisma.telegramLogin.updateMany({
      where: { id: login.id, status: 'CONFIRMED' },
      data: { status: 'CONSUMED', consumedAt: now },
    });
    if (consumed.count !== 1) return { status: 'invalid' };

    const signedIn = await this.signIn(
      {
        telegramId: login.telegramId,
        firstName: login.firstName,
        lastName: login.lastName,
        username: login.telegramUsername,
        languageCode: login.languageCode,
      },
      { referralCode: login.referralCode, locale: login.locale },
      userAgent,
    );
    return signedIn ? { status: 'confirmed', ...signedIn } : { status: 'invalid' };
  }

  async createLink(sender: TelegramSender): Promise<LoginLink> {
    const token = randomToken(32);
    await this.prisma.telegramLoginLink.create({
      data: {
        tokenHash: sha256Hex(token),
        telegramId: sender.id,
        telegramUsername: sender.username ?? null,
        firstName: sender.firstName,
        lastName: sender.lastName ?? null,
        languageCode: sender.languageCode ?? null,
        expiresAt: new Date(Date.now() + LOGIN_LINK_TTL_MINUTES * 60 * 1000),
      },
    });
    const existing = await this.users.findByTelegramId(sender.id);
    return { token, isNewUser: existing === null };
  }

  async redeemLink(token: string, userAgent?: string | null): Promise<SignedIn | null> {
    if (!LINK_TOKEN_PATTERN.test(token)) return null;
    const tokenHash = sha256Hex(token);
    const now = new Date();
    const consumed = await this.prisma.telegramLoginLink.updateMany({
      where: { tokenHash, consumedAt: null, expiresAt: { gt: now } },
      data: { consumedAt: now },
    });
    if (consumed.count !== 1) return null;

    const link = await this.prisma.telegramLoginLink.findUnique({ where: { tokenHash } });
    if (!link) return null;
    return this.signIn(
      {
        telegramId: link.telegramId,
        firstName: link.firstName,
        lastName: link.lastName,
        username: link.telegramUsername,
        languageCode: link.languageCode,
      },
      { referralCode: null, locale: null },
      userAgent,
    );
  }

  async purgeExpired(): Promise<number> {
    const cutoff = new Date(Date.now() - 60 * 60 * 1000);
    const [logins, links] = await Promise.all([
      this.prisma.telegramLogin.deleteMany({ where: { expiresAt: { lt: cutoff } } }),
      this.prisma.telegramLoginLink.deleteMany({ where: { expiresAt: { lt: cutoff } } }),
    ]);
    return logins.count + links.count;
  }

  private async signIn(
    profile: TelegramProfile,
    context: { referralCode: string | null; locale: string | null },
    userAgent?: string | null,
  ): Promise<SignedIn | null> {
    const { user } = await this.users.upsertFromTelegram(profile, {
      referralCode: context.referralCode,
      locale: toLocale(context.locale),
    });
    const session = await this.sessions.create(user.id, userAgent);
    await this.avatars.syncFromBot(user.id, profile.telegramId);
    const fresh = await this.users.findForSession(user.id);
    if (!fresh) return null;
    return { user: fresh, sessionToken: session.token, sessionExpiresAt: session.expiresAt };
  }

  private parseCookie(value: string | undefined): { loginId: string; secret: string } | null {
    if (!value || value.length > 200) return null;
    const separator = value.indexOf('.');
    if (separator <= 0) return null;
    const loginId = value.slice(0, separator);
    const secret = value.slice(separator + 1);
    if (!/^[0-9a-f-]{36}$/.test(loginId) || !/^[A-Za-z0-9_-]{20,100}$/.test(secret)) return null;
    return { loginId, secret };
  }
}
