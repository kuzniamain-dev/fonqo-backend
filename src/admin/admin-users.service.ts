import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type {
  AdminReferrerDto,
  AdminUserDto,
  AdminUserPageDto,
  AdminUserStatsDto,
  ListUsersQueryDto,
  UserSegment,
  UserSort,
} from './dto/users.dto';
import { DEFAULT_PAGE_SIZE } from './pagination';

const DAY_MS = 24 * 60 * 60 * 1000;
export const ACTIVE_DAYS = 30;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nameCollator = new Intl.Collator('uk', { sensitivity: 'base', numeric: true });

export function seenSince(cutoff: Date): Prisma.UserWhereInput {
  return { OR: [{ lastLoginAt: { gte: cutoff } }, { sessions: { some: { lastUsedAt: { gte: cutoff } } } }] };
}

export function segmentWhere(segment: Exclude<UserSegment, 'all'>, now: Date): Prisma.UserWhereInput {
  const cutoff = new Date(now.getTime() - ACTIVE_DAYS * DAY_MS);
  switch (segment) {
    case 'active':
      return seenSince(cutoff);
    case 'inactive':
      return {
        AND: [
          { OR: [{ lastLoginAt: null }, { lastLoginAt: { lt: cutoff } }] },
          { sessions: { none: { lastUsedAt: { gte: cutoff } } } },
        ],
      };
    case 'referred':
      return { referredById: { not: null } };
  }
}

const ORDER_BY: Record<Exclude<UserSort, 'name'>, Prisma.UserOrderByWithRelationInput[]> = {
  newest: [{ createdAt: 'desc' }, { id: 'desc' }],
  oldest: [{ createdAt: 'asc' }, { id: 'asc' }],
  last_login: [{ lastLoginAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }, { id: 'desc' }],
};

const REFERRER_SELECT = {
  id: true,
  name: true,
  telegramUsername: true,
  partner: { select: { code: true } },
} satisfies Prisma.UserSelect;

type ReferrerRow = Prisma.UserGetPayload<{ select: typeof REFERRER_SELECT }>;

function toReferrer(row: ReferrerRow): AdminReferrerDto {
  return { id: row.id, name: row.name, telegramUsername: row.telegramUsername, code: row.partner?.code ?? null };
}

function detailSelect(now: Date) {
  return {
    id: true,
    name: true,
    telegramUsername: true,
    telegramId: true,
    languageCode: true,
    locale: true,
    role: true,
    avatarUpdatedAt: true,
    createdAt: true,
    lastLoginAt: true,
    sessions: { select: { lastUsedAt: true }, orderBy: { lastUsedAt: 'desc' }, take: 1 },
    partner: { select: { code: true, createdAt: true, revokedAt: true } },
    referredBy: { select: REFERRER_SELECT },
    _count: {
      select: {
        sessions: { where: { revokedAt: null, expiresAt: { gt: now } } },
        referrals: true,
      },
    },
  } satisfies Prisma.UserSelect;
}

type UserRow = Prisma.UserGetPayload<{ select: ReturnType<typeof detailSelect> }>;

const time = (value: Date | null): number => (value ? value.getTime() : 0);

function newestFirst(a: { id: string; createdAt: Date }, b: { id: string; createdAt: Date }): number {
  return time(b.createdAt) - time(a.createdAt) || b.id.localeCompare(a.id);
}

function byName(a: { id: string; name: string; createdAt: Date }, b: { id: string; name: string; createdAt: Date }): number {
  return nameCollator.compare(a.name, b.name) || newestFirst(a, b);
}

function latest(...values: Array<Date | null | undefined>): Date | null {
  return values.reduce<Date | null>((best, value) => (value && (!best || value > best) ? value : best), null);
}

function toAdminUser(row: UserRow): AdminUserDto {
  const lastSeenAt = latest(row.lastLoginAt, row.sessions[0]?.lastUsedAt);
  return {
    id: row.id,
    name: row.name,
    telegramUsername: row.telegramUsername,
    telegramId: row.telegramId.toString(),
    languageCode: row.languageCode,
    locale: row.locale,
    role: row.role === 'ADMIN' ? 'admin' : 'user',
    avatarVersion: row.avatarUpdatedAt ? row.avatarUpdatedAt.getTime() : null,
    createdAt: row.createdAt.toISOString(),
    lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
    lastSeenAt: lastSeenAt ? lastSeenAt.toISOString() : null,
    activeSessions: row._count.sessions,
    partner: row.partner
      ? {
          code: row.partner.code,
          since: row.partner.createdAt.toISOString(),
          revokedAt: row.partner.revokedAt ? row.partner.revokedAt.toISOString() : null,
          referrals: row._count.referrals,
        }
      : null,
    referredBy: row.referredBy ? toReferrer(row.referredBy) : null,
  };
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

function searchFilter(query: string | undefined, referrerId: string | undefined): Prisma.UserWhereInput {
  const text = textFilter(query);
  if (!referrerId) return text;
  const byReferrer: Prisma.UserWhereInput = { referredById: referrerId.toLowerCase() };
  return query ? { AND: [text, byReferrer] } : byReferrer;
}

function textFilter(query: string | undefined): Prisma.UserWhereInput {
  if (!query) return {};
  const username = query.startsWith('@') ? query.slice(1) : query;
  const clauses: Prisma.UserWhereInput[] = [
    { name: { contains: escapeLike(query), mode: 'insensitive' } },
    { telegramUsername: { contains: escapeLike(username), mode: 'insensitive' } },
  ];
  if (/^\d{1,15}$/.test(query)) clauses.push({ telegramId: BigInt(query) });
  if (UUID_PATTERN.test(query)) clauses.push({ id: query.toLowerCase() });
  return { OR: clauses };
}

function withSegment(search: Prisma.UserWhereInput, segment: UserSegment, now: Date): Prisma.UserWhereInput {
  return segment === 'all' ? search : { AND: [search, segmentWhere(segment, now)] };
}

@Injectable()
export class AdminUsersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: ListUsersQueryDto): Promise<AdminUserPageDto> {
    const now = new Date();
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const segment = query.status ?? 'all';
    const search = searchFilter(query.query, query.referrerId);

    const [all, active, inactive, referred, referrer] = await Promise.all([
      this.prisma.user.count({ where: search }),
      this.prisma.user.count({ where: withSegment(search, 'active', now) }),
      this.prisma.user.count({ where: withSegment(search, 'inactive', now) }),
      this.prisma.user.count({ where: withSegment(search, 'referred', now) }),
      query.referrerId
        ? this.prisma.user.findUnique({ where: { id: query.referrerId.toLowerCase() }, select: REFERRER_SELECT })
        : Promise.resolve(null),
    ]);
    const counts = { all, active, inactive, referred };
    const total = counts[segment];
    const pageCount = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(query.page ?? 1, pageCount);

    const ids =
      total === 0 ? [] : await this.pageIds(withSegment(search, segment, now), query.sort ?? 'newest', (page - 1) * limit, limit);
    const rows =
      ids.length === 0 ? [] : await this.prisma.user.findMany({ where: { id: { in: ids } }, select: detailSelect(now) });
    const byId = new Map(rows.map((row) => [row.id, row]));
    const items = ids.flatMap((id) => {
      const row = byId.get(id);
      return row ? [toAdminUser(row)] : [];
    });

    return {
      items,
      referrer: referrer ? toReferrer(referrer) : null,
      total,
      page,
      pageCount,
      counts,
      activeDays: ACTIVE_DAYS,
    };
  }

  async stats(): Promise<AdminUserStatsDto> {
    const now = Date.now();
    const weekAgo = new Date(now - 7 * DAY_MS);
    const monthAgo = new Date(now - ACTIVE_DAYS * DAY_MS);
    const [total, newThisWeek, newThisMonth, activeThisWeek, activeThisMonth, partners, referred] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { createdAt: { gte: weekAgo } } }),
      this.prisma.user.count({ where: { createdAt: { gte: monthAgo } } }),
      this.prisma.user.count({ where: seenSince(weekAgo) }),
      this.prisma.user.count({ where: seenSince(monthAgo) }),
      this.prisma.partner.count({ where: { revokedAt: null } }),
      this.prisma.user.count({ where: { referredById: { not: null } } }),
    ]);
    return { total, newThisWeek, newThisMonth, activeThisWeek, activeThisMonth, partners, referred };
  }

  private async pageIds(where: Prisma.UserWhereInput, sort: UserSort, skip: number, take: number): Promise<string[]> {
    if (sort === 'name') {
      const keys = await this.prisma.user.findMany({ where, select: { id: true, name: true, createdAt: true } });
      return keys.sort(byName).slice(skip, skip + take).map((key) => key.id);
    }
    const rows = await this.prisma.user.findMany({ where, select: { id: true }, orderBy: ORDER_BY[sort], skip, take });
    return rows.map((row) => row.id);
  }
}
