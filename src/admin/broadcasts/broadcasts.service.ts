import { Injectable } from '@nestjs/common';
import { Errors } from '../../common/errors/app-error';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AdminAudit } from '../admin-audit.service';
import {
  audienceWhere,
  DEFAULT_AUDIENCE_DAYS,
  isUsername,
  REGISTRATION_FILTERS,
  SEGMENT_FILTERS,
  type BroadcastAudience,
  type RegistrationFilter,
  type SegmentFilter,
} from './broadcast-audience';
import {
  normalizeContent,
  type BroadcastContent,
  type BroadcastMedia,
  type MediaKind,
} from './broadcast-content';
import { failureMessage, toOwnChatError } from './broadcast-errors';
import { BroadcastGateway } from './broadcast-gateway.service';
import { BroadcastRunner } from './broadcast-runner.service';
import type {
  BroadcastAudienceCountDto,
  BroadcastAudienceDto,
  BroadcastAudienceResponseDto,
  BroadcastContentDto,
  BroadcastDeliveryCountsDto,
  BroadcastDto,
  BroadcastPageDto,
  CreateBroadcastDto,
  ListBroadcastsQueryDto,
} from './broadcasts.dto';

const DEFAULT_PAGE_SIZE = 10;
const MAX_SCHEDULE_MS = 365 * 24 * 60 * 60 * 1000;
const PHOTO_LIMIT_BYTES = 10 * 1024 * 1024;
export const MEDIA_LIMIT_BYTES = 50 * 1024 * 1024;
const MB = 1024 * 1024;

const BROADCAST_INCLUDE = { createdBy: { select: { name: true } } } satisfies Prisma.BroadcastInclude;
type BroadcastRow = Prisma.BroadcastGetPayload<{ include: typeof BROADCAST_INCLUDE }>;

export interface UploadedMediaFile {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

interface Recipient {
  id: string;
  name: string;
  username: string;
}

function toAudience(dto: BroadcastAudienceDto | undefined): BroadcastAudience {
  return {
    segment: dto?.segment ?? 'all',
    registration: dto?.registration ?? 'all',
    days: dto?.days ?? DEFAULT_AUDIENCE_DAYS,
  };
}

function toAudienceDto(audience: BroadcastAudience): BroadcastAudienceResponseDto {
  const { segment, registration, days, username } = audience;
  return username ? { segment, registration, days, username } : { segment, registration, days };
}

function emptyCounts(): BroadcastDeliveryCountsDto {
  return { pending: 0, sent: 0, unreachable: 0, failed: 0 };
}

function decodeFileName(name: string): string {
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  const usable = decoded.includes('�') ? name : decoded;
  return usable.replace(/[\\/\u0000-\u001f]/g, '_').slice(-200) || 'file';
}

function toContentDto(content: BroadcastContent): BroadcastContentDto {
  return { ...content, rows: content.rows.map((buttons) => ({ buttons })) };
}

function toDto(row: BroadcastRow, counts: BroadcastDeliveryCountsDto): BroadcastDto {
  return {
    id: row.id,
    status: row.status.toLowerCase() as BroadcastDto['status'],
    audience: toAudienceDto(row.audience as unknown as BroadcastAudience),
    content: toContentDto(row.content as unknown as BroadcastContent),
    scheduledAt: row.scheduledAt.toISOString(),
    startedAt: row.startedAt?.toISOString() ?? null,
    finishedAt: row.finishedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    createdByName: row.createdBy?.name ?? null,
    recipientCount: row.recipientCount,
    counts,
    failureCode: row.failureCode,
    failureMessage: failureMessage(row.failureCode),
  };
}

@Injectable()
export class BroadcastsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: BroadcastGateway,
    private readonly runner: BroadcastRunner,
    private readonly audit: AdminAudit,
  ) {}

  async audience(dto: BroadcastAudienceDto): Promise<BroadcastAudienceCountDto> {
    const audience = toAudience(dto);
    const now = new Date();
    const countFor = (next: BroadcastAudience) => this.prisma.user.count({ where: audienceWhere(next, now) });

    const [groupCount, segmentCounts, registrationCounts, recipient] = await Promise.all([
      countFor(audience),
      Promise.all(SEGMENT_FILTERS.map((segment) => countFor({ ...audience, segment }))),
      Promise.all(REGISTRATION_FILTERS.map((registration) => countFor({ ...audience, registration }))),
      dto.username ? this.findRecipient(dto.username) : null,
    ]);

    return {
      count: dto.username ? (recipient ? 1 : 0) : groupCount,
      segment: Object.fromEntries(SEGMENT_FILTERS.map((key, index) => [key, segmentCounts[index]])) as Record<
        SegmentFilter,
        number
      >,
      registration: Object.fromEntries(
        REGISTRATION_FILTERS.map((key, index) => [key, registrationCounts[index]]),
      ) as Record<RegistrationFilter, number>,
      recipient: recipient && { name: recipient.name, username: recipient.username },
      transport: this.gateway.transport,
    };
  }

  async upload(
    adminTelegramId: bigint,
    kind: MediaKind,
    file: UploadedMediaFile | undefined,
  ): Promise<BroadcastMedia> {
    this.gateway.assertAvailable();
    if (!file || file.size === 0) throw Errors.invalid('invalid_media', 'Оберіть файл для завантаження.');
    const limit = kind === 'photo' ? PHOTO_LIMIT_BYTES : MEDIA_LIMIT_BYTES;
    if (file.size > limit) {
      throw Errors.invalid('media_too_large', `Telegram приймає такі файли розміром до ${limit / MB} МБ.`);
    }
    return this.gateway.upload(
      {
        kind,
        data: file.buffer,
        fileName: decodeFileName(file.originalname),
        contentType: file.mimetype || 'application/octet-stream',
      },
      Number(adminTelegramId),
    );
  }

  async sendTest(adminId: string, adminTelegramId: bigint, dto: BroadcastContentDto): Promise<void> {
    this.gateway.assertAvailable();
    const content = normalizeContent(dto);
    try {
      await this.gateway.send(content, Number(adminTelegramId));
    } catch (error) {
      throw toOwnChatError(error);
    }
    this.audit.record('broadcast.test', adminId, adminId);
  }

  async create(adminId: string, dto: CreateBroadcastDto): Promise<BroadcastDto> {
    this.gateway.assertAvailable();
    const existing = await this.findByRequest(dto.requestId);
    if (existing) return existing;

    const content = normalizeContent(dto.content);
    const audience = await this.resolveAudience(dto.audience);
    const now = new Date();
    const scheduledAt = this.resolveSchedule(dto.scheduledAt, now);

    if (!dto.scheduledAt) {
      const recipients = await this.prisma.user.count({ where: audienceWhere(audience, now) });
      if (recipients === 0)
        throw Errors.invalid('broadcast_no_recipients', 'У цій групі поки немає отримувачів.');
    }

    let row: BroadcastRow;
    try {
      row = await this.prisma.broadcast.create({
        data: {
          requestId: dto.requestId,
          createdById: adminId,
          audience: audience as unknown as Prisma.InputJsonValue,
          content: content as unknown as Prisma.InputJsonValue,
          scheduledAt,
        },
        include: BROADCAST_INCLUDE,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const raced = await this.findByRequest(dto.requestId);
        if (raced) return raced;
      }
      throw error;
    }

    this.audit.record('broadcast.create', adminId, row.id);
    this.runner.wake();
    return toDto(row, emptyCounts());
  }

  async list(query: ListBroadcastsQueryDto): Promise<BroadcastPageDto> {
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const total = await this.prisma.broadcast.count();
    const pageCount = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(query.page ?? 1, pageCount);
    const rows = await this.prisma.broadcast.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
      include: BROADCAST_INCLUDE,
    });
    const counts = await this.countDeliveries(rows.map((row) => row.id));
    return {
      items: rows.map((row) => toDto(row, counts.get(row.id) ?? emptyCounts())),
      total,
      page,
      pageCount,
    };
  }

  async cancel(adminId: string, id: string): Promise<BroadcastDto> {
    const result = await this.prisma.broadcast.updateMany({
      where: { id, status: { in: ['SCHEDULED', 'SENDING'] } },
      data: { status: 'CANCELLED', finishedAt: new Date() },
    });
    if (result.count === 0) {
      await this.requireExisting(id);
      throw Errors.conflict(
        'broadcast_not_cancellable',
        'Цю розсилку вже завершено, тому її не можна скасувати.',
      );
    }
    this.audit.record('broadcast.cancel', adminId, id);
    this.runner.wake();
    return this.read(id);
  }

  async resume(adminId: string, id: string): Promise<BroadcastDto> {
    this.gateway.assertAvailable();
    const pending = await this.prisma.broadcastDelivery.count({
      where: { broadcastId: id, status: 'PENDING' },
    });
    const result =
      pending === 0
        ? { count: 0 }
        : await this.prisma.broadcast.updateMany({
            where: { id, status: 'FAILED' },
            data: { status: 'SENDING', failureCode: null, finishedAt: null },
          });
    if (result.count === 0) {
      await this.requireExisting(id);
      throw Errors.conflict(
        'broadcast_not_resumable',
        'Цю розсилку не можна продовжити: у ній немає отримувачів, що очікують.',
      );
    }
    this.audit.record('broadcast.resume', adminId, id);
    this.runner.wake();
    return this.read(id);
  }

  private async resolveAudience(dto: BroadcastAudienceDto | undefined): Promise<BroadcastAudience> {
    if (!dto?.username) return toAudience(dto);
    const recipient = await this.findRecipient(dto.username);
    if (!recipient) {
      throw Errors.invalid('broadcast_user_not_found', `Не знайшли @${dto.username} серед користувачів.`);
    }
    return { ...toAudience(undefined), username: recipient.username, userId: recipient.id };
  }

  private async findRecipient(username: string): Promise<Recipient | null> {
    if (!isUsername(username)) return null;
    const lowered = username.toLowerCase();
    const candidates = await this.prisma.user.findMany({
      where: { telegramUsername: { equals: username, mode: 'insensitive' } },
      orderBy: [{ lastLoginAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
      select: { id: true, name: true, telegramUsername: true },
    });
    const match = candidates.find((user) => user.telegramUsername?.toLowerCase() === lowered);
    return match ? { id: match.id, name: match.name, username: match.telegramUsername ?? username } : null;
  }

  private resolveSchedule(value: string | undefined, now: Date): Date {
    if (!value) return now;
    const scheduledAt = new Date(value);
    if (Number.isNaN(scheduledAt.getTime()))
      throw Errors.invalid('invalid_schedule', 'Вкажіть коректні дату й час.');
    if (scheduledAt.getTime() <= now.getTime())
      throw Errors.invalid('invalid_schedule', 'Оберіть час у майбутньому.');
    if (scheduledAt.getTime() - now.getTime() > MAX_SCHEDULE_MS) {
      throw Errors.invalid('invalid_schedule', 'Розсилку можна запланувати не більш ніж на рік наперед.');
    }
    return scheduledAt;
  }

  private async findByRequest(requestId: string): Promise<BroadcastDto | null> {
    const row = await this.prisma.broadcast.findUnique({ where: { requestId }, include: BROADCAST_INCLUDE });
    if (!row) return null;
    const counts = await this.countDeliveries([row.id]);
    return toDto(row, counts.get(row.id) ?? emptyCounts());
  }

  private async read(id: string): Promise<BroadcastDto> {
    const row = await this.prisma.broadcast.findUniqueOrThrow({ where: { id }, include: BROADCAST_INCLUDE });
    const counts = await this.countDeliveries([id]);
    return toDto(row, counts.get(id) ?? emptyCounts());
  }

  private async requireExisting(id: string): Promise<void> {
    const found = await this.prisma.broadcast.findUnique({ where: { id }, select: { id: true } });
    if (!found) throw Errors.notFound('Не вдалося знайти цю розсилку.');
  }

  private async countDeliveries(ids: string[]): Promise<Map<string, BroadcastDeliveryCountsDto>> {
    const result = new Map<string, BroadcastDeliveryCountsDto>();
    if (ids.length === 0) return result;
    const groups = await this.prisma.broadcastDelivery.groupBy({
      by: ['broadcastId', 'status'],
      where: { broadcastId: { in: ids } },
      _count: { _all: true },
    });
    for (const group of groups) {
      const counts = result.get(group.broadcastId) ?? emptyCounts();
      const amount = group._count._all;
      if (group.status === 'SENT') counts.sent += amount;
      else if (group.status === 'UNREACHABLE') counts.unreachable += amount;
      else if (group.status === 'FAILED') counts.failed += amount;
      else counts.pending += amount;
      result.set(group.broadcastId, counts);
    }
    return result;
  }
}
