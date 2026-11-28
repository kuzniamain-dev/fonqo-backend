import { Injectable } from '@nestjs/common';
import { AppConfig } from '../config/app-config';
import type { AuthenticatedUser } from '../common/auth/auth.types';
import { randomToken, sha256Hex } from '../common/security/crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AUTH_USER_INCLUDE, toAuthenticatedUser } from '../users/users.service';

const MAX_TOKEN_LENGTH = 128;
const TOUCH_INTERVAL_MS = 10 * 60 * 1000;
const MAX_USER_AGENT_LENGTH = 300;

export interface CreatedSession {
  token: string;
  expiresAt: Date;
}

export interface ValidSession {
  sessionId: string;
  user: AuthenticatedUser;
}

@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {}

  async create(userId: string, userAgent?: string | null): Promise<CreatedSession> {
    const token = randomToken(32);
    const expiresAt = new Date(Date.now() + this.config.sessionTtlMs);
    await this.prisma.session.create({
      data: {
        userId,
        tokenHash: sha256Hex(token),
        expiresAt,
        userAgent: userAgent ? userAgent.slice(0, MAX_USER_AGENT_LENGTH) : null,
      },
    });
    return { token, expiresAt };
  }

  async validate(token: string): Promise<ValidSession | null> {
    if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) return null;
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: sha256Hex(token) },
      include: { user: { include: AUTH_USER_INCLUDE } },
    });
    const now = Date.now();
    if (!session || session.revokedAt || session.expiresAt.getTime() <= now) return null;

    if (now - session.lastUsedAt.getTime() > TOUCH_INTERVAL_MS) {
      void this.prisma.session
        .update({ where: { id: session.id }, data: { lastUsedAt: new Date(now) } })
        .catch(() => undefined);
    }
    return { sessionId: session.id, user: toAuthenticatedUser(session.user) };
  }

  async revoke(sessionId: string): Promise<void> {
    await this.prisma.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async purgeExpired(): Promise<number> {
    const result = await this.prisma.session.deleteMany({
      where: { OR: [{ expiresAt: { lt: new Date() } }, { revokedAt: { lt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } }] },
    });
    return result.count;
  }
}
