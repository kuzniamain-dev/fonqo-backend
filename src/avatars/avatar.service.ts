import { Injectable, Logger } from '@nestjs/common';
import { readLimited } from '../common/http/read-limited';
import { sha256Hex } from '../common/security/crypto';
import { PrismaService } from '../prisma/prisma.service';
import { TelegramApi } from '../telegram/telegram-api.service';
import {
  AVATAR_MAX_BYTES,
  isAllowedPictureUrl,
  sniffImageType,
  type AvatarContentType,
} from './avatar-source';

const SYNC_BUDGET_MS = 4000;
const FETCH_TIMEOUT_MS = 5000;
const MAX_REDIRECTS = 2;

export interface StoredAvatar {
  contentType: string;
  data: Buffer;
  updatedAt: Date;
}

@Injectable()
export class AvatarService {
  private readonly logger = new Logger('Avatars');

  constructor(
    private readonly prisma: PrismaService,
    private readonly telegram: TelegramApi,
  ) {}

  async find(userId: string): Promise<StoredAvatar | null> {
    const row = await this.prisma.userAvatar.findUnique({ where: { userId } });
    return row
      ? { contentType: row.contentType, data: Buffer.from(row.data), updatedAt: row.updatedAt }
      : null;
  }

  async syncFromPicture(userId: string, pictureUrl: string | null | undefined): Promise<void> {
    await this.guarded('picture', async () => {
      if (!pictureUrl) {
        await this.clear(userId);
        return;
      }
      if (!isAllowedPictureUrl(pictureUrl)) return;
      const sourceKey = `url:${sha256Hex(pictureUrl)}`;
      if (await this.isCurrent(userId, sourceKey)) return;
      const bytes = await this.fetchPicture(pictureUrl);
      if (bytes) await this.store(userId, sourceKey, bytes);
    });
  }

  async syncFromBot(userId: string, telegramId: bigint): Promise<void> {
    if (!this.telegram.enabled) return;
    await this.guarded('bot', async () => {
      const photo = await this.telegram.getProfilePhoto(Number(telegramId));
      if (!photo) {
        await this.clear(userId);
        return;
      }
      const sourceKey = `bot:${photo.uniqueId}`;
      if (await this.isCurrent(userId, sourceKey)) return;
      const bytes = await this.telegram.downloadFile(photo.fileId, AVATAR_MAX_BYTES);
      if (bytes) await this.store(userId, sourceKey, bytes);
    });
  }

  private async guarded(source: string, work: () => Promise<void>): Promise<void> {
    const task = work().catch(() => {
      this.logger.warn(`Avatar sync failed (${source})`);
    });
    const budget = new Promise<void>((resolve) => setTimeout(resolve, SYNC_BUDGET_MS).unref());
    await Promise.race([task, budget]);
  }

  private async isCurrent(userId: string, sourceKey: string): Promise<boolean> {
    const row = await this.prisma.userAvatar.findUnique({ where: { userId }, select: { sourceKey: true } });
    return row?.sourceKey === sourceKey;
  }

  private async fetchPicture(startUrl: string): Promise<Buffer | null> {
    let url = startUrl;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const response = await fetch(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: { accept: 'image/jpeg,image/png,image/webp' },
      });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) return null;
        const next = new URL(location, url).toString();
        if (!isAllowedPictureUrl(next)) return null;
        url = next;
        continue;
      }
      if (!response.ok) return null;
      return readLimited(response, AVATAR_MAX_BYTES);
    }
    return null;
  }

  private async store(userId: string, sourceKey: string, bytes: Buffer): Promise<void> {
    const contentType: AvatarContentType | null = sniffImageType(bytes);
    if (!contentType || bytes.length === 0 || bytes.length > AVATAR_MAX_BYTES) return;
    const now = new Date();
    const data = new Uint8Array(bytes);
    await this.prisma.$transaction([
      this.prisma.userAvatar.upsert({
        where: { userId },
        create: { userId, contentType, data, sourceKey, updatedAt: now },
        update: { contentType, data, sourceKey, updatedAt: now },
      }),
      this.prisma.user.update({ where: { id: userId }, data: { avatarUpdatedAt: now } }),
    ]);
  }

  private async clear(userId: string): Promise<void> {
    const removed = await this.prisma.userAvatar.deleteMany({ where: { userId } });
    if (removed.count > 0)
      await this.prisma.user.update({ where: { id: userId }, data: { avatarUpdatedAt: null } });
  }
}
