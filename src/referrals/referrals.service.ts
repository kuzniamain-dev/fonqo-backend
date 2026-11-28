import { Injectable } from '@nestjs/common';
import { AppError } from '../common/errors/app-error';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { PartnerDashboardDto, PartnerReferralPageDto, PartnerReferralsQueryDto } from './dto/partner.dto';
import { maskName, normalizeReferralCode } from './referral-code';
import { REFERRAL_ATTRIBUTION_DAYS } from './referrals.constants';

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_PAGE_SIZE = 20;

@Injectable()
export class ReferralsService {
  constructor(private readonly prisma: PrismaService) {}

  async recordVisit(rawCode: unknown, viewerId: string | null): Promise<void> {
    const code = normalizeReferralCode(rawCode);
    if (!code) return;
    const partner = await this.prisma.partner.findUnique({ where: { code }, select: { userId: true, revokedAt: true } });
    if (!partner || partner.revokedAt || partner.userId === viewerId) return;
    await this.prisma.referralVisit.create({ data: { partnerId: partner.userId } });
  }

  async dashboard(userId: string): Promise<PartnerDashboardDto> {
    const partner = await this.requirePartner(userId);
    const monthAgo = new Date(Date.now() - 30 * DAY_MS);
    const [visits, visitsLast30Days, registrations, registrationsLast30Days] = await Promise.all([
      this.prisma.referralVisit.count({ where: { partnerId: userId } }),
      this.prisma.referralVisit.count({ where: { partnerId: userId, createdAt: { gte: monthAgo } } }),
      this.prisma.user.count({ where: { referredById: userId } }),
      this.prisma.user.count({ where: { referredById: userId, createdAt: { gte: monthAgo } } }),
    ]);
    return {
      code: partner.code,
      since: partner.createdAt.toISOString(),
      attributionDays: REFERRAL_ATTRIBUTION_DAYS,
      stats: { visits, visitsLast30Days, registrations, registrationsLast30Days },
    };
  }

  async referrals(userId: string, query: PartnerReferralsQueryDto): Promise<PartnerReferralPageDto> {
    await this.requirePartner(userId);
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const where = { referredById: userId } satisfies Prisma.UserWhereInput;
    const total = await this.prisma.user.count({ where });
    const pageCount = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(query.page ?? 1, pageCount);

    const rows =
      total === 0
        ? []
        : await this.prisma.user.findMany({
            where,
            select: { name: true, createdAt: true },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            skip: (page - 1) * limit,
            take: limit,
          });

    return {
      items: rows.map((row) => ({ displayName: maskName(row.name), joinedAt: row.createdAt.toISOString() })),
      total,
      page,
      pageCount,
    };
  }

  private async requirePartner(userId: string): Promise<{ code: string; createdAt: Date }> {
    const partner = await this.prisma.partner.findUnique({
      where: { userId },
      select: { code: true, createdAt: true, revokedAt: true },
    });
    if (!partner || partner.revokedAt) {
      throw new AppError('not_partner', 'Партнерський кабінет доступний лише партнерам Fonqo.', 403);
    }
    return partner;
  }
}
