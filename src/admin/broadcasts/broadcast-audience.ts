import type { Prisma } from '../../generated/prisma/client';
import { segmentWhere } from '../admin-users.service';
import { USER_SEGMENTS, type UserSegment } from '../dto/users.dto';

export const SEGMENT_FILTERS = USER_SEGMENTS;
export type SegmentFilter = UserSegment;

export const REGISTRATION_FILTERS = ['all', 'new', 'old'] as const;
export type RegistrationFilter = (typeof REGISTRATION_FILTERS)[number];

export const DEFAULT_AUDIENCE_DAYS = 14;
export const MAX_USERNAME_INPUT_LENGTH = 64;
const DAY_MS = 24 * 60 * 60 * 1000;
const USERNAME_PATTERN = /^[A-Za-z0-9_]{1,32}$/;
const TELEGRAM_LINK_PREFIX = /^(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.me\//i;

export interface BroadcastAudience {
  segment: SegmentFilter;
  registration: RegistrationFilter;
  days: number;
  username?: string;
  userId?: string;
}

export function normalizeUsername(value: string): string {
  return value.trim().replace(TELEGRAM_LINK_PREFIX, '').replace(/^@/, '').replace(/\/$/, '');
}

export function isUsername(value: string): boolean {
  return USERNAME_PATTERN.test(value);
}

export function audienceWhere(audience: BroadcastAudience, now: Date): Prisma.UserWhereInput {
  if (audience.userId) return { id: audience.userId };
  const clauses: Prisma.UserWhereInput[] = [];
  if (audience.segment !== 'all') clauses.push(segmentWhere(audience.segment, now));
  if (audience.registration !== 'all') {
    const boundary = new Date(now.getTime() - audience.days * DAY_MS);
    clauses.push({ createdAt: audience.registration === 'new' ? { gte: boundary } : { lt: boundary } });
  }
  return clauses.length > 0 ? { AND: clauses } : {};
}
