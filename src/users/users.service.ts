import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { Prisma, User, UserRole } from '../generated/prisma/client';
import { AppConfig } from '../config/app-config';
import type { AuthenticatedUser } from '../common/auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { normalizeReferralCode } from '../referrals/referral-code';

export interface TelegramProfile {
  telegramId: bigint;
  firstName: string;
  lastName?: string | null;
  username?: string | null;
  languageCode?: string | null;
}

export interface SignUpContext {
  referralCode?: string | null;
  locale?: string | null;
}

const MAX_NAME_LENGTH = 60;

export const AUTH_USER_INCLUDE = {
  partner: { select: { code: true, revokedAt: true } },
} satisfies Prisma.UserInclude;

export type AuthUserRecord = Prisma.UserGetPayload<{ include: typeof AUTH_USER_INCLUDE }>;

export function toAuthenticatedUser(user: AuthUserRecord): AuthenticatedUser {
  return {
    id: user.id,
    telegramId: user.telegramId,
    telegramUsername: user.telegramUsername,
    name: user.name,
    role: user.role,
    avatarUpdatedAt: user.avatarUpdatedAt,
    partnerCode: user.partner && !user.partner.revokedAt ? user.partner.code : null,
    createdAt: user.createdAt,
  };
}

@Injectable()
export class UsersService implements OnApplicationBootstrap {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.syncAdminRoles();
  }

  async syncAdminRoles(): Promise<void> {
    const candidates = await this.prisma.user.findMany({
      where: {
        OR: [...this.config.adminUsernames].map((name) => ({
          telegramUsername: { equals: name, mode: 'insensitive' as const },
        })),
      },
      select: { id: true, telegramUsername: true, lastLoginAt: true },
    });

    const latestByUsername = new Map<string, (typeof candidates)[number]>();
    for (const candidate of candidates) {
      if (!this.config.isAdminUsername(candidate.telegramUsername)) continue;
      const key = candidate.telegramUsername!.toLowerCase();
      const current = latestByUsername.get(key);
      if (!current || (candidate.lastLoginAt?.getTime() ?? 0) > (current.lastLoginAt?.getTime() ?? 0)) {
        latestByUsername.set(key, candidate);
      }
    }
    const adminIds = [...latestByUsername.values()].map((admin) => admin.id);

    await this.prisma.$transaction([
      this.prisma.user.updateMany({ where: { role: 'ADMIN', id: { notIn: adminIds } }, data: { role: 'USER' } }),
      this.prisma.user.updateMany({ where: { role: 'USER', id: { in: adminIds } }, data: { role: 'ADMIN' } }),
    ]);
  }

  findByTelegramId(telegramId: bigint): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { telegramId } });
  }

  findForSession(id: string): Promise<AuthUserRecord | null> {
    return this.prisma.user.findUnique({ where: { id }, include: AUTH_USER_INCLUDE });
  }

  async upsertFromTelegram(
    profile: TelegramProfile,
    context: SignUpContext = {},
  ): Promise<{ user: User; created: boolean }> {
    const role: UserRole = this.config.isAdminUsername(profile.username) ? 'ADMIN' : 'USER';
    const existing = await this.findByTelegramId(profile.telegramId);
    const now = new Date();

    if (existing) {
      const user = await this.prisma.user.update({
        where: { id: existing.id },
        data: {
          firstName: profile.firstName,
          lastName: profile.lastName ?? null,
          telegramUsername: profile.username ?? null,
          ...(profile.languageCode ? { languageCode: profile.languageCode } : {}),
          ...(context.locale ? { locale: context.locale } : {}),
          lastLoginAt: now,
          role,
        },
      });
      return { user, created: false };
    }

    const displayName = [profile.firstName, profile.lastName].filter(Boolean).join(' ').trim().slice(0, MAX_NAME_LENGTH);
    const referredById = await this.resolveReferrer(context.referralCode);
    const user = await this.prisma.user.create({
      data: {
        telegramId: profile.telegramId,
        firstName: profile.firstName,
        lastName: profile.lastName ?? null,
        telegramUsername: profile.username ?? null,
        languageCode: profile.languageCode ?? null,
        name: displayName || profile.firstName.slice(0, MAX_NAME_LENGTH),
        locale: context.locale ?? null,
        role,
        lastLoginAt: now,
        referredById,
      },
    });
    return { user, created: true };
  }

  private async resolveReferrer(rawCode: string | null | undefined): Promise<string | null> {
    const code = normalizeReferralCode(rawCode);
    if (!code) return null;
    const partner = await this.prisma.partner.findUnique({ where: { code }, select: { userId: true, revokedAt: true } });
    return partner && !partner.revokedAt ? partner.userId : null;
  }
}
