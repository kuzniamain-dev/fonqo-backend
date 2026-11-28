import { Injectable } from '@nestjs/common';
import { AppError, Errors } from '../common/errors/app-error';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { generateReferralCode, normalizeReferralCode } from '../referrals/referral-code';
import { REFERRAL_ATTRIBUTION_DAYS } from '../referrals/referrals.constants';
import { AdminAudit } from './admin-audit.service';
import type { AdminPartnerDto, AdminPartnerListDto, SavePartnerDto } from './dto/partners.dto';

const MAX_CODE_ATTEMPTS = 5;
const MAX_PARTNERS = 500;

const PARTNER_SELECT = {
  userId: true,
  code: true,
  createdAt: true,
  revokedAt: true,
  user: { select: { name: true, telegramUsername: true } },
} satisfies Prisma.PartnerSelect;

type PartnerRow = Prisma.PartnerGetPayload<{ select: typeof PARTNER_SELECT }>;

interface PartnerCounts {
  visits: Map<string, number>;
  registrations: Map<string, number>;
}

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

function codeTaken(): AppError {
  return Errors.conflict('referral_code_taken', 'Цей код уже використовує інший партнер. Оберіть інший.');
}

function toPartnerDto(row: PartnerRow, counts: PartnerCounts): AdminPartnerDto {
  return {
    userId: row.userId,
    name: row.user.name,
    telegramUsername: row.user.telegramUsername,
    code: row.code,
    since: row.createdAt.toISOString(),
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    stats: {
      visits: counts.visits.get(row.userId) ?? 0,
      registrations: counts.registrations.get(row.userId) ?? 0,
    },
  };
}

@Injectable()
export class AdminPartnersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAudit,
  ) {}

  async list(): Promise<AdminPartnerListDto> {
    const rows = await this.prisma.partner.findMany({
      select: PARTNER_SELECT,
      orderBy: [{ revokedAt: { sort: 'desc', nulls: 'first' } }, { createdAt: 'desc' }],
      take: MAX_PARTNERS,
    });
    const counts = await this.countsFor(rows.map((row) => row.userId));
    const items = rows
      .map((row) => toPartnerDto(row, counts))
      .sort(
        (a, b) =>
          Number(a.revokedAt !== null) - Number(b.revokedAt !== null) ||
          b.stats.registrations - a.stats.registrations ||
          b.stats.visits - a.stats.visits,
      );
    return { items, attributionDays: REFERRAL_ATTRIBUTION_DAYS };
  }

  async get(userId: string): Promise<AdminPartnerDto> {
    const row = await this.prisma.partner.findUnique({ where: { userId }, select: PARTNER_SELECT });
    if (!row) throw Errors.notFound('Цей користувач не є партнером.');
    return toPartnerDto(row, await this.countsFor([userId]));
  }

  async save(adminId: string, userId: string, dto: SavePartnerDto): Promise<AdminPartnerDto> {
    const requested = dto.code === undefined ? null : normalizeReferralCode(dto.code);
    if (dto.code !== undefined && !requested) {
      throw Errors.invalid(
        'invalid_referral_code',
        'Код має містити від 3 до 32 символів: латинські літери, цифри або дефіс (не на початку й не в кінці).',
      );
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!user) throw new AppError('user_not_found', 'Користувача не знайдено.', 404);

    const existing = await this.prisma.partner.findUnique({ where: { userId }, select: { code: true, revokedAt: true } });
    if (existing) {
      const changes: Prisma.PartnerUpdateInput = {};
      if (existing.revokedAt) changes.revokedAt = null;
      if (requested && requested !== existing.code) changes.code = requested;
      if (Object.keys(changes).length > 0) {
        try {
          await this.prisma.partner.update({ where: { userId }, data: changes });
        } catch (error) {
          if (isUniqueViolation(error)) throw codeTaken();
          throw error;
        }
        if (changes.code) this.audit.record('partner.code', adminId, userId);
        if (existing.revokedAt) this.audit.record('partner.grant', adminId, userId);
      }
      return this.get(userId);
    }

    await this.create(adminId, userId, requested);
    this.audit.record('partner.grant', adminId, userId);
    return this.get(userId);
  }

  async revoke(adminId: string, userId: string): Promise<void> {
    const result = await this.prisma.partner.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (result.count === 0) {
      const exists = await this.prisma.partner.findUnique({ where: { userId }, select: { userId: true } });
      if (!exists) throw Errors.notFound('Цей користувач не є партнером.');
      return;
    }
    this.audit.record('partner.revoke', adminId, userId);
  }

  private async create(adminId: string, userId: string, requested: string | null): Promise<void> {
    const attempts = requested ? 1 : MAX_CODE_ATTEMPTS;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        await this.prisma.partner.create({
          data: { userId, code: requested ?? generateReferralCode(), createdById: adminId },
        });
        return;
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        const raced = await this.prisma.partner.findUnique({ where: { userId }, select: { userId: true } });
        if (raced) return;
        if (requested) throw codeTaken();
      }
    }
    throw Errors.internal();
  }

  private async countsFor(ids: string[]): Promise<PartnerCounts> {
    if (ids.length === 0) return { visits: new Map(), registrations: new Map() };
    const [visits, registrations] = await Promise.all([
      this.prisma.referralVisit.groupBy({ by: ['partnerId'], where: { partnerId: { in: ids } }, _count: { _all: true } }),
      this.prisma.user.groupBy({ by: ['referredById'], where: { referredById: { in: ids } }, _count: { _all: true } }),
    ]);
    return {
      visits: new Map(visits.map((row) => [row.partnerId, row._count._all])),
      registrations: new Map(
        registrations.flatMap((row) => (row.referredById ? [[row.referredById, row._count._all] as const] : [])),
      ),
    };
  }
}
