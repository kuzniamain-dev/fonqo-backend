import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { AppConfig } from '../../config/app-config';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { audienceWhere, type BroadcastAudience } from './broadcast-audience';
import { messageWeight, type BroadcastContent } from './broadcast-content';
import { classifySendError, type SendFailure } from './broadcast-errors';
import { BroadcastGateway } from './broadcast-gateway.service';

const MESSAGE_INTERVAL_MS = 40;
const BATCH_SIZE = 25;
const MAX_ATTEMPTS = 3;
const MAX_CONSECUTIVE_OUTAGES = 10;
const OUTAGE_BACKOFF_MS = 2_000;
const FLOOD_MARGIN_SECONDS = 1;
const ERROR_RETRY_MS = 60_000;
const MAX_TIMER_MS = 24 * 24 * 60 * 60 * 1000;
const SNAPSHOT_TIMEOUT_MS = 60_000;
const INSERT_CHUNK = 1000;

type RowOutcome = 'next' | 'stop';

interface RunState {
  broadcastId: string;
  content: BroadcastContent;
  hasSent: boolean;
  outages: number;
  intervalMs: number;
  lastSentAt: number;
}

@Injectable()
export class BroadcastRunner implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('BroadcastRunner');
  private busy: Promise<void> | null = null;
  private wakeAgain = false;
  private stopping = false;
  private timer?: NodeJS.Timeout;
  private cancelSleep?: () => void;

  constructor(
    private readonly config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly gateway: BroadcastGateway,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.isTest) this.wake();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearTimeout(this.timer);
    this.cancelSleep?.();
    await this.busy;
  }

  wake(): void {
    if (this.config.isTest || this.stopping) return;
    if (this.busy) {
      this.wakeAgain = true;
      return;
    }
    this.busy = this.cycle().finally(() => {
      this.busy = null;
      if (this.wakeAgain) {
        this.wakeAgain = false;
        this.wake();
      }
    });
  }

  async drain(): Promise<void> {
    for (;;) {
      if (this.stopping) return;
      const due = await this.nextDue();
      if (!due) return;
      await this.run(due);
    }
  }

  private async cycle(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    try {
      await this.drain();
      await this.armTimer();
    } catch (error) {
      this.logger.warn(`Broadcast cycle failed: ${error instanceof Error ? error.name : 'unknown error'}`);
      if (!this.stopping) this.setTimer(ERROR_RETRY_MS);
    }
  }

  private async armTimer(): Promise<void> {
    if (this.stopping) return;
    const next = await this.prisma.broadcast.findFirst({
      where: { status: 'SCHEDULED' },
      orderBy: { scheduledAt: 'asc' },
      select: { scheduledAt: true },
    });
    if (next) this.setTimer(next.scheduledAt.getTime() - Date.now());
  }

  private setTimer(delayMs: number): void {
    this.timer = setTimeout(() => this.wake(), Math.min(Math.max(delayMs, 0), MAX_TIMER_MS));
    this.timer.unref();
  }

  private async nextDue(): Promise<{
    id: string;
    status: string;
    audience: Prisma.JsonValue;
    content: Prisma.JsonValue;
  } | null> {
    const select = { id: true, status: true, audience: true, content: true } as const;
    const sending = await this.prisma.broadcast.findFirst({
      where: { status: 'SENDING' },
      orderBy: { createdAt: 'asc' },
      select,
    });
    if (sending) return sending;
    return this.prisma.broadcast.findFirst({
      where: { status: 'SCHEDULED', scheduledAt: { lte: new Date() } },
      orderBy: { scheduledAt: 'asc' },
      select,
    });
  }

  private async run(broadcast: {
    id: string;
    status: string;
    audience: Prisma.JsonValue;
    content: Prisma.JsonValue;
  }): Promise<void> {
    if (broadcast.status === 'SCHEDULED') {
      const started = await this.start(broadcast.id, broadcast.audience as unknown as BroadcastAudience);
      if (!started) return;
    }

    await this.prisma.broadcastDelivery.updateMany({
      where: { broadcastId: broadcast.id, status: 'SENDING' },
      data: { status: 'FAILED', errorCode: 'interrupted' },
    });

    const content = broadcast.content as unknown as BroadcastContent;
    const state: RunState = {
      broadcastId: broadcast.id,
      content,
      hasSent:
        (await this.prisma.broadcastDelivery.count({
          where: { broadcastId: broadcast.id, status: 'SENT' },
        })) > 0,
      outages: 0,
      intervalMs: MESSAGE_INTERVAL_MS * messageWeight(content),
      lastSentAt: 0,
    };

    for (;;) {
      if (this.stopping || !(await this.isStillSending(state.broadcastId))) return;
      const batch = await this.prisma.broadcastDelivery.findMany({
        where: { broadcastId: state.broadcastId, status: 'PENDING' },
        orderBy: { userId: 'asc' },
        take: BATCH_SIZE,
        select: { userId: true, attempts: true, user: { select: { telegramId: true } } },
      });
      if (batch.length === 0) {
        await this.finish(state.broadcastId, 'COMPLETED', null);
        return;
      }
      for (const row of batch) {
        if (this.stopping) return;
        const outcome = await this.deliver(state, row.userId, row.attempts, Number(row.user.telegramId));
        if (outcome === 'stop') return;
      }
    }
  }

  private async start(broadcastId: string, audience: BroadcastAudience): Promise<boolean> {
    return this.prisma.$transaction(
      async (tx) => {
        const now = new Date();
        const claimed = await tx.broadcast.updateMany({
          where: { id: broadcastId, status: 'SCHEDULED' },
          data: { status: 'SENDING', startedAt: now },
        });
        if (claimed.count === 0) return false;

        const users = await tx.user.findMany({ where: audienceWhere(audience, now), select: { id: true } });
        for (let index = 0; index < users.length; index += INSERT_CHUNK) {
          await tx.broadcastDelivery.createMany({
            data: users.slice(index, index + INSERT_CHUNK).map((user) => ({ broadcastId, userId: user.id })),
          });
        }
        await tx.broadcast.update({ where: { id: broadcastId }, data: { recipientCount: users.length } });
        return true;
      },
      { timeout: SNAPSHOT_TIMEOUT_MS },
    );
  }

  private async isStillSending(broadcastId: string): Promise<boolean> {
    const current = await this.prisma.broadcast.findUnique({
      where: { id: broadcastId },
      select: { status: true },
    });
    return current?.status === 'SENDING';
  }

  private async finish(
    broadcastId: string,
    status: 'COMPLETED' | 'FAILED',
    failureCode: string | null,
  ): Promise<void> {
    await this.prisma.broadcast.updateMany({
      where: { id: broadcastId, status: 'SENDING' },
      data: { status, failureCode, finishedAt: new Date() },
    });
  }

  private async deliver(
    state: RunState,
    userId: string,
    attempts: number,
    chatId: number,
  ): Promise<RowOutcome> {
    await this.pace(state);
    const key = { broadcastId: state.broadcastId, userId };
    const claimed = await this.prisma.broadcastDelivery.updateMany({
      where: { ...key, status: 'PENDING' },
      data: { status: 'SENDING', attempts: { increment: 1 } },
    });
    if (claimed.count === 0) return 'next';

    let failure: SendFailure | null = null;
    try {
      await this.gateway.send(state.content, chatId);
    } catch (error) {
      failure = classifySendError(error);
    }
    state.lastSentAt = Date.now();

    if (!failure) {
      state.hasSent = true;
      state.outages = 0;
      await this.prisma.broadcastDelivery.updateMany({
        where: key,
        data: { status: 'SENT', sentAt: new Date(), errorCode: null },
      });
      return 'next';
    }
    return this.handleFailure(state, key, attempts + 1, failure);
  }

  private async handleFailure(
    state: RunState,
    key: { broadcastId: string; userId: string },
    attempts: number,
    failure: SendFailure,
  ): Promise<RowOutcome> {
    const requeue = () =>
      this.prisma.broadcastDelivery.updateMany({
        where: key,
        data: { status: 'PENDING', attempts: attempts - 1 },
      });
    const close = (status: 'UNREACHABLE' | 'FAILED') =>
      this.prisma.broadcastDelivery.updateMany({ where: key, data: { status, errorCode: failure.code } });

    switch (failure.kind) {
      case 'flood':
        await requeue();
        await this.sleep(((failure.retryAfterSeconds ?? 5) + FLOOD_MARGIN_SECONDS) * 1000);
        return 'next';
      case 'unreachable':
        state.outages = 0;
        await close('UNREACHABLE');
        return 'next';
      case 'auth':
        await requeue();
        await this.finish(state.broadcastId, 'FAILED', failure.code);
        return 'stop';
      case 'content':
        await close('FAILED');
        if (state.hasSent) return 'next';
        await this.finish(state.broadcastId, 'FAILED', failure.code);
        return 'stop';
      case 'transient':
        state.outages += 1;
        if (state.outages >= MAX_CONSECUTIVE_OUTAGES) {
          await requeue();
          await this.finish(state.broadcastId, 'FAILED', failure.code);
          return 'stop';
        }
        if (attempts >= MAX_ATTEMPTS) await close('FAILED');
        else await this.prisma.broadcastDelivery.updateMany({ where: key, data: { status: 'PENDING' } });
        await this.sleep(OUTAGE_BACKOFF_MS * state.outages);
        return 'next';
    }
  }

  private async pace(state: RunState): Promise<void> {
    const wait = state.lastSentAt + state.intervalMs - Date.now();
    if (wait > 0) await this.sleep(wait);
  }

  private sleep(ms: number): Promise<void> {
    if (this.config.isTest) return Promise.resolve();
    return new Promise((resolve) => {
      const timeout = setTimeout(resolve, ms);
      this.cancelSleep = () => {
        clearTimeout(timeout);
        resolve();
      };
    });
  }
}
